// Personen beim Eingang abgleichen: bekannt (gleiche E-Mail/Nummer) → ergänzen, unbekannt → anlegen, nur gleicher Name → nachfragen.
// Gilt für Website-Leads, Mietanfragen aus Portalen und die Schnellerfassung. Vorhandene Angaben werden nie überschrieben.
import * as db from '../db.js';
import { fullName, today } from '../util.js';
import { finde, telKern, mailKern, nameKern, verweise } from '../abgleich.js';

const klon = o => JSON.parse(JSON.stringify(o));
/** Mehrere Änderungen als ein Schritt – zurueck() stellt den Stand davor wieder her (für „Rückgängig“) */
export function schritt() {
  const L = [], merke = (col, id) => { const a = db.get(col, id); L.push([col, id, a ? klon(a) : null]); };
  return {
    async save(col, rec) { if (rec.id) merke(col, rec.id); const r = await db.save(col, rec); if (!L.some(x => x[0] === col && x[1] === r.id)) L.push([col, r.id, null]); return r; },
    async del(col, id) { merke(col, id); await db.del(col, id); },
    async zurueck() { for (const [col, id, alt] of L.reverse()) { if (alt) await db.save(col, alt); else if (db.get(col, id)) await db.del(col, id); } L.length = 0; },
  };
}
export const nameTeile = n => { const p = String(n || '').trim().replace(/^(Herr|Frau)\s+/i, '').split(/\s+/).filter(Boolean); return p.length > 1 ? { vorname: p.slice(0, -1).join(' '), nachname: p[p.length - 1] } : { vorname: '', nachname: p[0] || '' }; };
/** Handynummern ins Feld „Mobil“, alles andere ins Feld „Telefon“ */
export const telFelder = t => !String(t || '').trim() ? {} : /^1[5-7]/.test(telKern(t)) ? { mobil: String(t).trim() } : { tel: String(t).trim() };
export const INV = [['brutto', 'Brutto'], ['netto', 'Netto'], ['ek', 'Eigenkapital'], ['ziel', 'Ziel'], ['horizont', 'Horizont']];

/** Bekannten Kontakt ergänzen: leere Felder füllen, Abweichungen zurückgeben ([['E-Mail', 'neu@…'], …]) statt zu überschreiben */
export async function ergaenzen(c, q, s = db) {
  const p = {}, ab = [], name = q.name || [q.vorname, q.nachname].filter(Boolean).join(' '), hat = nameKern([c.vorname, c.nachname].filter(Boolean).join(' '));
  let gleicherName = true;
  if (nameKern(name)) {
    if (!hat || /@/.test(c.nachname || '')) Object.assign(p, nameTeile(name));
    else if (!c.vorname && nameTeile(name).vorname && nameKern(nameTeile(name).nachname) === hat) p.vorname = nameTeile(name).vorname;
    else if (nameKern(name) !== hat && !hat.split(' ').includes(nameKern(name))) { gleicherName = false; ab.push(['Name', name]); }
  }
  const mail = mailKern(q.email), mails = [c.email, c.email2, ...(c.emails || [])].map(mailKern).filter(Boolean);
  if (mail && !mails.length) p.email = mail;
  else if (mail && !mails.includes(mail)) { ab.push(['E-Mail', mail]); if (gleicherName) p.emails = [...(c.emails || []), mail]; }   // zweite Adresse merken: beim nächsten Mal wird die Person auch darüber erkannt
  const tel = telKern(q.tel), tels = [c.mobil, c.tel, ...(c.telefone || [])].map(telKern).filter(Boolean);
  if (tel && !tels.includes(tel)) {
    const [f] = Object.keys(telFelder(q.tel));
    if (!c[f]) p[f] = String(q.tel).trim(); else { ab.push(['Telefon', String(q.tel).trim()]); if (gleicherName) p.telefone = [...(c.telefone || []), String(q.tel).trim()]; }
  }
  if (!c.quelle && q.quelle) p.quelle = q.quelle;
  if (!c.anrede && q.anrede) p.anrede = q.anrede;
  for (const [k, l] of INV) { const v = q.inv?.[k]; if (!v) continue; if (!c['inv_' + k]) { p['inv_' + k] = v; p.inv_am = q.am || today(); } else if (c['inv_' + k] !== v) ab.push([l, v]); }
  if (c.status === 'Archiv') p.status = 'Aktiv';   // meldet sich wieder → zurück aus dem Archiv
  return { c: Object.keys(p).length ? await s.save('contacts', { ...c, ...p }) : c, ergaenzt: Object.keys(p), abweichend: ab };
}
/** Person einordnen. neu(q) liefert den Datensatz für einen neuen Kontakt (mit fester ID).
 *  → { c, neu, abweichend, doppelt }  – doppelt = ID eines Kontakts mit nur gleichem Namen („Gleiche Person?“) */
export async function einordnen(q, neu, s = db) {
  const T = finde({ email: q.email, tel: q.tel, name: q.name || [q.vorname, q.nachname].filter(Boolean).join(' ') }), basis = neu(q);
  const k = T.find(t => t.sicher)?.c || (basis.id && db.get('contacts', basis.id));
  if (k) return { ...(await ergaenzen(k, q, s)), neu: false, doppelt: '' };
  const inv = Object.fromEntries(INV.filter(([f]) => q.inv?.[f]).map(([f]) => ['inv_' + f, q.inv[f]]));
  const c = await s.save('contacts', { status: 'Aktiv', ...basis, ...inv, ...(Object.keys(inv).length ? { inv_am: q.am || today() } : {}) });
  return { c, neu: true, ergaenzt: [], abweichend: [], doppelt: T.find(t => t.c.id !== c.id)?.c.id || '' };
}
export const abweichungText = ab => ab?.length ? 'Weicht vom Kontakt ab: ' + ab.map(([l, v]) => `${l} ${v}`).join(' · ') : '';

/** Zwei Kontakte zusammenlegen: Angaben von „behalten“ gehen vor (eine Stelle für alles: kontakte/daten.js). Liefert eine Funktion zum Rückgängigmachen. */
export async function zusammenlegen(behalten, weg) {
  const alt = db.get('contacts', behalten), neu = db.get('contacts', weg); if (!alt || !neu || behalten === weg) throw new Error('Kontakt nicht gefunden');
  const { zusammenfuehren, ausMail } = await import('../kontakte/daten.js');
  const notiz = [...new Set([alt.notiz, neu.notiz].filter(Boolean))].join('\n\n'), felder = notiz ? { notiz } : {};
  if (ausMail(alt) || !ausMail(neu)) return (await zusammenfuehren(alt, neu, felder)).zurueck;
  // Der neue Datensatz trägt die feste ID aus der E-Mail-Adresse und muss bleiben – die bekannten Angaben gewinnen trotzdem
  for (const [k, v] of Object.entries(alt)) if (['string', 'number'].includes(typeof v) && v !== '' && !['id', 'created', 'updated', 'notiz', 'status', 'tags', 'email2'].includes(k)) felder[k] = v;
  return (await zusammenfuehren(neu, alt, felder)).zurueck;
}
