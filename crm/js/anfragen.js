// Website-Anfragen → CRM: Formulare der Website legen eine Zeile in `website_anfragen` ab (lead-sync.js).
// Hier wird sie abgeholt, mit den Kontakten abgeglichen und als Eintrag unter „Anfragen“ (typ:'lead') angelegt –
// verbunden mit Kontakt, Karte im Board, Verlauf und bei Checks/Rückrufen einer Rückruf-Aufgabe für heute.
import * as db from './db.js';
import { toast, today, idFor, contactIdFor, fullName } from './util.js';
import { lesen, kanalAus } from './anfragen/formular.js';
import { einordnen, nameTeile, telFelder, abweichungText, INV } from './anfragen/person.js';
import { karteSichern, rueckrufAufgaben } from './anfragen/leads.js';
import { findeObjekt } from './schnellerfassung.js';
import * as portal from './portal.js';
export { kanalAus };

let busy = false, started = false;
export const status = { ok: null, fehler: '', zuletzt: null, neu: 0 };
const digits = s => String(s || '').replace(/\D/g, '').replace(/^(0049|49)/, '0');   // nur für feste Kontakt-IDs – Schema nicht ändern

/** Eine Zeile aus website_anfragen übernehmen. Alle IDs hängen an row.id: zweimal aufgerufen entsteht nichts doppelt. */
export async function verarbeite(row) {
  const a = lesen(row), eingang = isNaN(Date.parse(row.created_at)) ? new Date().toISOString() : new Date(row.created_at).toISOString(), id = idFor(a.miete ? 'anf-web' : 'lead', row.id);
  if (db.get('anfragen', id)) return db.get('anfragen', id);                 // schon übernommen
  if (!a.name && !a.email && !a.tel) {                                       // ohne Kontaktdaten: trotzdem zeigen, nichts verschwindet
    if (!a.text && !a.betreff) return null;
    return db.save('anfragen', { id: idFor('lead', row.id), typ: 'lead', status: 'neu', eingang, importiert: new Date().toISOString(), name: '', email: '', tel: '', formular: a.formular, betreff: a.betreff, nachricht: a.nachricht || a.text, seite: a.seite, kanal: a.kanal, quelle: a.kanal || 'Website', inv: a.inv, extra: a.extra, contactId: '', dealId: '' });
  }
  const quelle = a.kanal || 'Website', objekt = a.objekt ? findeObjekt(a.objekt, { eindeutig: true }) : null;
  const notiz = [`Website-Anfrage (${a.betreff || a.formular})`, a.wunsch && `Wunschzeit: ${a.wunsch}`, a.seite && `Seite: ${a.seite}`, a.kanal && `Kam über: ${a.kanal}`, a.text].filter(Boolean).join('\n');
  // gleiche ID wie beim Mail-Abgleich (c- + sha1(E-Mail)) → derselbe Mensch wird nie zweimal angelegt
  const p = await einordnen({ name: a.name, email: a.email, tel: a.tel, inv: a.inv, quelle, am: eingang.slice(0, 10) }, () => ({
    id: a.email ? contactIdFor(a.email) : a.tel ? idFor('c', 'tel:' + digits(a.tel)) : idFor('c', 'wa:' + row.id),
    ...nameTeile(a.name || a.email), email: a.email, ...telFelder(a.tel), kategorie: a.miete ? 'Interessent (Miete)' : 'Interessent (Kauf)', quelle, quelleSeite: a.seite, created: eingang, notiz }));
  const c = p.c, nm = fullName(c), ref = { contactId: c.id, ...(objekt ? { propertyId: objekt.id } : {}) };
  if (p.neu) await db.save('activities', { id: idFor('wa-neu', row.id), art: 'system', text: `🌐 Neue Website-Anfrage: ${a.betreff || a.formular}`, datum: eingang, contactId: c.id });
  // Text beginnt immer mit 🌐 – daran erkennt der Mail-Abgleich auf dem Server, dass die Anfrage schon hier ist
  await db.save('activities', { id: idFor('wa-notiz', row.id), art: 'notiz', eingehend: true, text: [`🌐 ${notiz}`, abweichungText(p.abweichend)].filter(Boolean).join('\n\n'), datum: eingang, ...ref });

  if (a.miete) {   // Mietanfrage über die Website → zu den Mietanfragen (Ordner des Objekts, falls es einen gibt)
    const ord = objekt && portal.inserate().find(i => i.propertyId === objekt.id);
    const r = await db.save('anfragen', { id, quelle: 'Website', eingang, importiert: new Date().toISOString(), status: 'neu', name: a.name || nm, email: a.email, tel: a.tel, inseratNr: '', inseratTitel: a.objekt || 'Website', ...(ord ? { ordner: ord.k } : {}), ...(objekt ? { propertyId: objekt.id } : {}), nachricht: a.nachricht, angaben: { ...(a.inv.netto ? { Einkommen: a.inv.netto } : {}), ...a.extra }, contactId: c.id, doppelt: p.doppelt, abweichend: p.abweichend });
    await portal.vorgaengeAnlegen(); return r;
  }
  let dealId = '';
  if (a.art !== 'vorab') {
    const k = await karteSichern(c.id, { id: idFor('wa-deal', row.id), titel: `${a.kanal ? a.kanal + '-' : 'Website-'}Anfrage: ${nm}`, quelle, propertyId: objekt?.id || '', wert: objekt?.preis || '', notiz: a.text, angefragtAm: eingang });
    dealId = k.d.id;
    if (k.neu) await db.save('activities', { id: idFor('wa-deallog', row.id), art: 'system', text: `Vorgang „${k.d.titel}“ angelegt (Anfrage)`, datum: new Date().toISOString(), contactId: c.id, dealId });
  }
  if (a.dringend || (!p.neu && a.art !== 'vorab')) {
    const titel = a.formular === 'Erstgespräch' || a.formular === 'Terminanfrage' ? `📅 Termin bestätigen: ${nm}${a.wunsch ? ' · ' + a.wunsch : ''}`
      : a.dringend ? `📞 Rückruf: ${nm}${a.tel ? ' · ' + a.tel : ''}${a.wunsch && !/Egal/i.test(a.wunsch) ? ' (' + a.wunsch + ')' : ''}` : `Neue Website-Anfrage beantworten: ${nm}`;
    // Schlüssel ni:/mail: – so hakt sich die Aufgabe nach Anruf oder Mail von selbst ab, und die Regel „Erstkontakt“ legt keine zweite an
    const offen = rueckrufAufgaben(c.id)[0];
    await db.save('tasks', { ...(offen || { id: idFor('wa-task', row.id), auto: p.neu ? 'ni:' + c.id : 'mail:wa:' + row.id }), created: new Date().toISOString(), titel, faellig: today(), prio: 'hoch', done: false, contactId: c.id, ...(dealId ? { dealId } : {}), notiz: [INV.filter(([k]) => a.inv[k]).map(([k, l]) => `${l}: ${a.inv[k]}`).join(' · '), a.nachricht].filter(Boolean).join('\n') || a.text });
  }
  return db.save('anfragen', { id, typ: 'lead', status: 'neu', eingang, importiert: new Date().toISOString(), name: a.name, email: a.email, tel: a.tel, formular: a.formular, art: a.art, betreff: a.betreff, ergebnis: a.ergebnis, stufe: a.stufe, inv: a.inv, extra: a.extra, wunsch: a.wunsch, objekt: a.objekt, propertyId: objekt?.id || '', nachricht: a.nachricht, seite: a.seite, kanal: a.kanal, quelle, contactId: c.id, dealId, bekannt: !p.neu, abweichend: p.abweichend, doppelt: p.doppelt });
}

// Sicherheitsnetz: Bevor eine Zeile auf dem Server gelöscht wird, liegt sie hier auf dem Gerät – und bleibt es, bis sie
// verarbeitet oder zurückgelegt ist. Bricht dazwischen das Netz weg oder schließt sich die App, geht nichts verloren.
const NETZ = 'kre-crm-wa-offen';
const netz = () => { try { return JSON.parse(localStorage.getItem(NETZ)) || []; } catch { return []; } };
const netzSetzen = L => { try { L.length ? localStorage.setItem(NETZ, JSON.stringify(L)) : localStorage.removeItem(NETZ); } catch { /* Speicher gesperrt: dann wie bisher ohne Netz */ } };
const merken = row => netzSetzen([...netz().filter(r => r.id !== row.id), row]), vergessen = id => netzSetzen(netz().filter(r => r.id !== id));

export async function pull({ manual = false } = {}) {
  const sb = db.client(); if (busy || !sb || !db.isCloud() || !db.syncState().synced || !navigator.onLine) return 0;   // erst wenn der Gerätestand mit dem Server abgeglichen ist
  busy = true; let n = 0;
  try {
    const { data, error } = await sb.from('website_anfragen').select('*').order('created_at', { ascending: true }).limit(50);
    if (error) { status.ok = false; status.fehler = /relation|schema cache|does not exist|PGRST205|42P01/i.test(error.message + error.code) ? 'nicht eingerichtet' : error.message; return 0; }
    status.ok = true; status.fehler = ''; status.zuletzt = new Date().toISOString();
    const uebernehmen = async row => {
      try { await verarbeite(row); vergessen(row.id); n++; }
      catch (e) {
        console.error('Anfrage nicht verarbeitet', e); status.fehler = e.message;
        const z = await sb.from('website_anfragen').insert({ id: row.id, created_at: row.created_at, quelle: row.quelle, betreff: row.betreff, daten: row.daten });   // zurücklegen
        if (!z?.error || z.error.code === '23505') vergessen(row.id);        // liegt wieder auf dem Server; sonst bleibt sie im Netz
      }
    };
    // Reste vom letzten Mal: auf dem Server schon gelöscht, hier aber nicht fertig verarbeitet
    for (const row of netz()) if (!data.some(r => r.id === row.id)) await uebernehmen(row);
    for (const row of data) {
      if (String(row.quelle || '').startsWith('/selbsttest-')) continue;     // gehört dem Selbsttest unten, der räumt selbst auf
      // Erst übernehmen (Zeile löschen und zurückbekommen), dann verarbeiten: Sind Handy und Mac gleichzeitig offen,
      // bekommt nur eines der Geräte die Anfrage.
      merken(row);
      const r = await sb.from('website_anfragen').delete().eq('id', row.id).select('id');
      if (r.error) { status.fehler = r.error.message; continue; }
      if (!r.data?.length) { vergessen(row.id); continue; }                  // ein anderes Gerät war schneller
      await uebernehmen(row);
    }
    status.neu += n;
    if (n) toast(`🌐 ${n} neue Website-Anfrage${n > 1 ? 'n' : ''}`, '', { label: 'Ansehen', fn: () => { location.hash = '#/anfragen/alle'; } });
  } finally { busy = false; }
  return n;
}

/** Website-Anfragen der letzten 60 Tage, die vor dem gemeinsamen Eingang kamen, einmalig als Eintrag nachtragen (feste ID aus dem Verlaufseintrag) */
export async function nachtragen() {
  const ab = new Date(Date.now() - 60 * 864e5).toISOString(), frisch = new Date(Date.now() - 10 * 864e5).toISOString(); let n = 0;
  for (const x of db.all('activities').filter(x => /^wa-notiz-/.test(x.id || '') && (x.datum || '') > ab)) {
    const hash = x.id.slice(9), id = 'lead-' + hash, c = db.get('contacts', x.contactId);
    if (!c || db.get('anfragen', id) || db.get('anfragen', 'anf-web-' + hash)) continue;
    const z = String(x.text || '').split('\n'), betreff = (/\((.*)\)\s*$/.exec(z[0]) || [])[1] || '', kopf = /^(🌐 )?Website-Anfrage \(|^(Wunschzeit|Seite|Kam über): /, feld = k => (z.find(l => l.startsWith(k + ': ')) || '').slice(k.length + 2);
    const a = lesen({ betreff, quelle: feld('Seite'), daten: { message: z.filter(l => !kopf.test(l)).join('\n') } }), kanal = kanalAus(feld('Kam über'));
    await db.save('anfragen', { id, typ: 'lead', status: x.datum > frisch ? 'neu' : 'archiv', eingang: x.datum, importiert: new Date().toISOString(), name: a.name || fullName(c), email: a.email || c.email || '', tel: a.tel || c.mobil || c.tel || '', formular: a.formular, art: a.art, betreff, ergebnis: a.ergebnis, stufe: a.stufe, inv: a.inv, extra: a.extra, wunsch: feld('Wunschzeit'), objekt: a.objekt, nachricht: a.nachricht, seite: feld('Seite'), kanal, quelle: kanal || 'Website', contactId: c.id, dealId: db.get('deals', 'wa-deal-' + hash)?.id || '', bekannt: !db.get('activities', 'wa-neu-' + hash) });
    n++;
  }
  return n;
}
// Selbsttest: prüft jeden Schritt einzeln und sagt, woran es hängt. Löst bei aktivem Telegram-Trigger eine Test-Nachricht aus.
export async function selbsttest() {
  const out = [], sb = db.client(), c = db.cfg(), tag = '/selbsttest-' + Date.now();
  const ok = (t, hint = '') => out.push({ ok: true, t, hint }), no = (t, hint) => out.push({ ok: false, t, hint });
  if (!sb || !db.isCloud()) { no('Cloud-Verbindung', 'Das CRM läuft im lokalen Modus. Öffne es mit ?cloud=1 und melde dich an.'); return out; }
  ok('Angemeldet (Cloud-Modus)');
  try {
    const r = await fetch(c.url + '/rest/v1/website_anfragen', { method: 'POST', headers: { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ quelle: tag, betreff: 'Selbsttest', daten: { name: 'Test Tester', Telefon: '0170 0000000', Wunschzeit: 'Selbsttest' } }) });
    if (r.status === 201 || r.status === 204) ok('Website darf Anfragen einfügen (anonym)');
    else { const b = await r.text(); no(`Website kann nicht einfügen (HTTP ${r.status})`, /42P01|PGRST205|does not exist|schema cache/.test(b) ? 'Die Tabelle fehlt: SQL „Website-Anfragen“ in Supabase ausführen.' : /42501|row-level|permission|policy/i.test(b) ? 'Rechte fehlen: das Anfragen-SQL (Policy „Website darf senden“ und grant insert to anon) erneut ausführen.' : r.status === 401 ? 'Der öffentliche Schlüssel wird abgelehnt (Einstellungen → Cloud prüfen).' : b.slice(0, 160)); return out; }
  } catch (e) { no('Supabase nicht erreichbar', 'Internetverbindung oder Adblocker? ' + e.message); return out; }
  const { data, error } = await sb.from('website_anfragen').select('id').eq('quelle', tag);
  if (error) no('Das CRM kann Anfragen nicht lesen', 'Policy „Inhaber verwaltet“ fehlt oder du bist nicht der Inhaber der Daten: Anfragen-SQL erneut ausführen. ' + error.message);
  else if (!data.length) no('Das CRM sieht die Test-Anfrage nicht', 'Policy „Inhaber verwaltet“ greift nicht. Gibt es schon Datensätze in deinem Konto (Kontakte/Aufgaben)? Dann Anfragen-SQL erneut ausführen.');
  else {
    ok('CRM kann Anfragen lesen');
    const d = await sb.from('website_anfragen').delete().eq('quelle', tag);
    d.error ? no('CRM kann Anfragen nicht löschen', d.error.message) : ok('CRM kann Anfragen löschen');
  }
  out.push({ ok: null, t: 'Telegram', hint: 'Ist der Telegram-Trigger eingerichtet, kam jetzt eine Nachricht „Selbsttest / Test Tester“ aufs Handy. Falls nicht: Bot mit /start gestartet? Chat-ID richtig? Telegram-SQL ohne Fehler gelaufen?' });
  return out;
}

export function start() {
  if (started) return; started = true;
  setInterval(() => pull(), 2 * 60000);
  window.addEventListener('focus', () => pull());
  // Sobald der Abgleich steht: einmal holen und live auf neue Anfragen hören (kommt sofort statt erst beim nächsten Intervall)
  let live = false;
  db.onStatus(st => {
    if (!st.synced || live) return;
    live = true; nachtragen().catch(e => console.warn('Nachtragen', e)).then(() => pull());
    const sb = db.client(); if (!sb) return;
    let t = 0;
    sb.channel('crm-anfragen').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'website_anfragen' }, () => { clearTimeout(t); t = setTimeout(() => pull(), 300 + Math.random() * 700); }).subscribe();
  });
}
