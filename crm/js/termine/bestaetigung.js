// Terminbestätigung: ein Tipp schickt dem Kunden „Hiermit bestätige ich Ihnen den Termin …“ mit Adresse, Uhrzeit und Bestätigungslink.
// Der Kunde bestätigt auf keuerleber-immobilien.de/k/#… (oder sagt ab) – das steht danach am Termin im Kalender.
// Verschickt wird nur auf deinen Tipp. Link = Sammlung „links“ (typ bestaetigung), Antwort = „linkstatus“ (Feld termin).
import * as db from '../db.js';
import * as mail from '../mail.js';
import * as KL from '../kundenlinks.js';
import { html, raw, modal, toast, today, addDays, fullName, idFor } from '../util.js';
import { haptik } from '../haptik.js';
import { vorWann } from '../kontakt.js';
import { gilt, abgesagt, WT, wtag, minuten, istVorbei, istAdresse, telVon, vorOrt } from './zeit.js';

const TAG = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const tagLang = d => TAG.format(new Date(d + 'T12:00:00')), tagKurz = d => `${WT[wtag(d)]} ${+d.slice(8)}.${+d.slice(5, 7)}.`;
const telNr = t => String(t || '').replace(/[^\d+]/g, '').replace(/^\+/, '').replace(/^00/, '').replace(/^0/, '49');

/** An wen: verknüpfter Kontakt, sonst die Angaben aus der Online-Buchung */
export function empfaenger(e) {
  const c = e.contactId && db.get('contacts', e.contactId), name = c ? fullName(c) : e.gastName || '';
  return { c, name, email: (c?.email || e.gastEmail || '').trim(), tel: telVon(c) || e.gastTel || '', anrede: c && /^(Herr|Frau)$/.test(c.anrede || '') && c.nachname ? `${c.anrede} ${c.nachname}` : name };
}
/** alle Objekte des Termins (das erste steht in propertyId) */
export const objekte = e => [...new Set([e.propertyId, ...(e.mitObjekte || [])])].map(id => id && db.get('properties', id)).filter(Boolean);
/** Bezeichnung für den Kunden (die Adresse steht ohnehin unter „Wo“) und kurz fürs CRM */
export const objektName = p => /wohnung/i.test(p.art || '') && p.zimmer ? [`${String(p.zimmer).replace('.', ',')}-Zimmer-Wohnung`, p.etage || p.einheit].filter(Boolean).join(', ') : p.titel || p.art || 'Objekt';
export const kurzName = p => p.strasse && (p.etage || p.einheit) ? `${p.strasse}, ${p.etage || p.einheit}` : p.titel || p.strasse || 'Objekt';
const linkZu = e => (e.bestaetigung?.linkId && db.get('links', e.bestaetigung.linkId)) || null;
const antwortZu = e => (e.bestaetigung?.linkId && db.get('linkstatus', e.bestaetigung.linkId + ':s')) || {};

/** { k: '' | offen | ja | nein | geaendert, text, zeit, … } */
export function zustand(e) {
  const b = e?.bestaetigung; if (!b?.gesendet) return { k: '' };
  const S = antwortZu(e), t = S.termin;
  if (t && t.fuer === gilt(e)) return { k: t.ja ? 'ja' : 'nein', text: t.text || '', zeit: t.zeit };
  return b.fuer !== gilt(e) ? { k: 'geaendert', zeit: b.gesendet } : { k: 'offen', zeit: b.gesendet, auf: S.letzter || '' };
}
const ZEICHEN = { ja: ['✓', 'bestätigt'], nein: ['✕', 'kann nicht'], offen: ['…', 'wartet auf Bestätigung'], geaendert: ['↻', 'geändert, neu bestätigen'] };
/** Stand fürs Auge: 'frage' (vorgemerkt, noch nicht bestätigt) · 'ja' (bestätigt oder selbst gebucht) · 'ab' (abgesagt) · '' (kein Kundentermin) */
export function status(e) {
  const k = zustand(e).k; if (k === 'nein') return 'ab'; if (k === 'ja' || (!k && e.quelle === 'online')) return 'ja';
  return e.start && (e.contactId || e.gastName) && !istVorbei(e) && (k || e.source !== 'google') ? 'frage' : '';
}
const MARKE = { frage: ['?', 'Vorgemerkt, noch nicht vom Kunden bestätigt'], ja: ['✓', 'Vom Kunden bestätigt'], ab: ['✕', 'Vom Kunden abgesagt'] };
/** Kreis für Kalender, Listen und Karten: blaues Fragezeichen, grüner Haken, graues Kreuz */
export function marke(e) { const s = status(e), m = MARKE[s]; return m ? html`<i class="tb-k ${s}" role="img" title="${m[1]}" aria-label="${m[1]}">${m[0]}</i>` : ''; }
export const klasse = e => { const s = status(e); return s === 'ab' ? 'abgesagt' : s === 'frage' ? 'vorgemerkt' : ''; };
export const moeglich = e => !!(e && e.id && e.start && !istVorbei(e) && (empfaenger(e).email || empfaenger(e).tel));

// ---------------------------------------------------------------- Text
const ANLASS = { 'Besichtigung': 'den Termin zur Besichtigung', 'Beratungsgespräch': 'den Termin zum Beratungsgespräch', 'Notartermin': 'den Termin beim Notar', 'Übergabe': 'den Termin zur Übergabe', 'Bewertungstermin': 'den Termin zur Bewertung' };
export function nachricht(e) {
  const E = empfaenger(e), S = db.settings(), O = objekte(e), z = zustand(e), fern = e.ort === 'Telefon' ? 'telefonisch, ich rufe Sie an' : e.ort === 'Video' ? 'per Video, den Zugang schicke ich Ihnen vorher' : '';
  const uhr = e.ende && e.ende !== e.start && minuten(e.ende) - minuten(e.start) >= 90 ? `${e.start} bis ${e.ende} Uhr` : `${e.start} Uhr`;
  const was = ANLASS[e.art] || (e.ort === 'Telefon' ? 'unser Telefonat' : 'den Termin'), neu = z.k === 'geaendert';
  const text = [`Guten Tag${E.anrede ? ' ' + E.anrede : ''},`, '',
    neu ? `unser Termin hat sich geändert. Hiermit bestätige ich Ihnen ${was} mit den neuen Angaben:` : `hiermit bestätige ich Ihnen ${was}:`, '',
    `Wann: ${tagLang(e.datum)}, ${uhr}`, ...(fern || e.ort ? [`Wo: ${fern || e.ort}`] : []), ...(O.length ? [`${O.length > 1 ? 'Objekte' : 'Objekt'}: ${O.map(objektName).join(' und ')}`] : []), '',
    'Bitte bestätigen Sie mir den Termin kurz über diesen Link:', '{link}', '',
    'Falls Ihnen etwas dazwischenkommt, können Sie mir dort auch Bescheid geben.', '', 'Ich freue mich auf den Termin.', '',
    'Mit freundlichen Grüßen', S.inhaber || '', S.firma || '', ...(S.tel ? ['Tel. ' + S.tel] : [])].join('\n');
  return { betreff: `${neu ? 'Neuer Termin' : 'Terminbestätigung'}: ${tagLang(e.datum)}, ${e.start} Uhr`, text };
}

// ---------------------------------------------------------------- Verschicken
/** Link anlegen oder auf den heutigen Stand bringen und warten, bis er beim Server ist (sonst liefe der Kunde ins Leere) */
async function linkBereit(id) {
  let e = db.get('events', id); if (!e) throw new Error('Diesen Termin gibt es nicht mehr.');
  if (!e.ort) { const ort = vorOrt({ propertyId: e.propertyId }); if (ort) e = await db.save('events', { ...e, ort }); }
  const E = empfaenger(e), O = objekte(e), alt = linkZu(e);
  const felder = { eventId: e.id, contactId: e.contactId || '', propertyId: e.propertyId || '', name: E.anrede || '', email: E.email, tel: E.tel, titel: O.map(objektName).join(' und ') || '', absender: KL.absender(), aktiv: true, gueltigBis: addDays(e.datum, 60) };
  const l = alt ? await db.save('links', { ...alt, ...felder }) : await KL.anlegen('bestaetigung', { ...felder, gesendet: '' });
  if (!alt) await db.save('events', { ...db.get('events', id), bestaetigung: { linkId: l.id } });
  if (db.isCloud()) { for (let i = 0; i < 40 && !(db.gesichert(l.id) && db.gesichert(id)); i++) { await db.flush(); if (!navigator.onLine) break; await new Promise(ok => setTimeout(ok, 200)); }
    if (!db.gesichert(l.id) || !db.gesichert(id)) throw new Error('Keine Verbindung. Bitte gleich noch einmal versuchen.'); }
  return l;
}
async function gesendet(id, weg) {
  const e = db.get('events', id), l = linkZu(e), jetzt = new Date().toISOString();
  await db.save('events', { ...e, bestaetigung: { linkId: l.id, gesendet: jetzt, weg, fuer: gilt(e) } });
  await db.save('links', { ...l, gesendet: jetzt });
  await db.log('system', `Terminbestätigung geschickt (${weg}): ${tagKurz(e.datum)}, ${e.start} Uhr`, { contactId: e.contactId || '', propertyId: e.propertyId || '' });
}
const laeuft = new Set();
/** Ein Tipp: schickt die Bestätigung per E-Mail. Ohne E-Mail-Adresse (oder ohne eigenes Postfach) öffnet sich das Fenster mit WhatsApp. */
export async function senden(id, { betreff, text } = {}) {
  const e = db.get('events', id); if (!e || laeuft.has(id)) return false;
  if (!e.start) { toast('Bitte erst eine Uhrzeit eintragen', 'err'); return false; }
  const E = empfaenger(e);
  if (!E.email || !mail.verfuegbar()) { ansehen(id); return false; }
  laeuft.add(id); malen(id, true);
  try {
    const l = await linkBereit(id), N = nachricht(db.get('events', id)), url = KL.adresse(l);
    await mail.senden({ an: E.email, betreff: betreff || N.betreff, text: (text || N.text).replace('{link}', url), knopf: { url, text: 'Termin bestätigen' }, contactId: e.contactId || '', propertyId: e.propertyId || '' });
    await gesendet(id, 'E-Mail'); haptik('erfolg'); toast(`✓ Terminbestätigung an ${E.name || E.email} geschickt`); return true;
  } catch (x) { console.error(x); toast(x.message || 'Senden fehlgeschlagen', 'err'); return false; }
  finally { laeuft.delete(id); malen(id); }
}
/** Fenster: Text ansehen oder ändern, dann per E-Mail oder WhatsApp verschicken */
export function ansehen(id) {
  const e = db.get('events', id); if (!e) return; if (!e.start) { toast('Bitte erst eine Uhrzeit eintragen', 'err'); return; }
  const E = empfaenger(e), N = nachricht(e), direkt = !!E.email && mail.verfuegbar();
  modal('Terminbestätigung', html`
    <p class="full tb-an">An <b>${E.name || 'Kunde'}</b> <span class="muted">${E.email || E.tel || ''}</span></p>
    ${!istAdresse(e.ort) && !['Telefon', 'Video'].includes(e.ort) && !vorOrt({ propertyId: e.propertyId }) ? html`<p class="full tf-warn">Bei diesem Termin steht noch keine Adresse.</p>` : ''}
    <label class="f full"><span>Nachricht</span><textarea name="text" rows="15">${N.text.replace('{link}', '[Bestätigungslink]')}</textarea></label>
    ${E.tel ? html`<div class="full"><button type="button" class="btn ${E.email ? '' : 'primary'} tb-wa" data-tb-wa>💬 Per WhatsApp schicken</button></div>` : ''}
    <p class="full muted small">Der persönliche Link wird beim Verschicken eingesetzt. ${E.email ? '' : 'Beim Kontakt ist keine E-Mail-Adresse hinterlegt.'}</p>`, {
    wide: true, saveLabel: direkt ? '✉ Jetzt senden' : E.email ? '✉ Im Mail-Programm öffnen' : 'Schließen',
    onMount: (m, close) => {
      const b = m.querySelector('[data-tb-wa]'); if (!b) return;
      b.onclick = async () => {
        // Fenster sofort öffnen (sonst blockt das iPhone), die Adresse kommt, sobald der Link beim Server ist
        const w = window.open('', '_blank'); b.disabled = true;
        try {
          const l = await linkBereit(id), url = `https://wa.me/${telNr(E.tel)}?text=${encodeURIComponent(einsetzen(m.querySelector('[name=text]').value, KL.adresse(l)))}`;
          if (w) { w.opener = null; w.location.href = url; } else location.href = url;
          await gesendet(id, 'WhatsApp'); close(); toast('WhatsApp geöffnet. Bitte dort noch auf Senden tippen.');
        } catch (x) { w?.close(); b.disabled = false; toast(x.message, 'err'); }
      };
    },
    onSave: async v => {
      if (!E.email) return;
      if (direkt) return (await senden(id, { text: v.text.includes('[Bestätigungslink]') ? v.text.replace('[Bestätigungslink]', '{link}') : v.text + '\n\nTermin bestätigen: {link}' })) || false;
      try { const l = await linkBereit(id); await gesendet(id, 'E-Mail'); location.href = `mailto:${E.email}?subject=${encodeURIComponent(N.betreff)}&body=${encodeURIComponent(einsetzen(v.text, KL.adresse(l)))}`; }
      catch (x) { toast(x.message, 'err'); return false; }
    },
  });
}
const einsetzen = (t, url) => t.includes('[Bestätigungslink]') ? t.replace('[Bestätigungslink]', url) : `${t}\n\nTermin bestätigen: ${url}`;

// ---------------------------------------------------------------- Anzeige
const SATZ = {
  ja: (z, n) => `${n} hat den Termin bestätigt`, nein: (z, n) => `${n} hat abgesagt. Der Termin zählt nicht mehr und die Zeit ist wieder frei.`,
  offen: z => `Bestätigung geschickt ${vorWann(z.zeit)}${z.auf ? ', schon geöffnet' : ', noch nicht geöffnet'}`,
  geaendert: () => 'Der Termin wurde geändert. Die alte Bestätigung gilt nicht mehr.',
};
const innen = (e, busy) => {
  const z = zustand(e), E = empfaenger(e), geht = !!(E.email || E.tel), per = E.email ? '✉' : '💬';
  const haupt = z.k === 'nein' ? html`<button type="button" class="btn primary tb-los" data-tb="neu:${e.id}">▦ Neuen Termin eintragen</button>` : !geht ? '' : z.k === '' || z.k === 'geaendert' ? html`<button type="button" class="btn primary tb-los" data-tb="los:${e.id}" ${busy ? raw('disabled') : ''}>${busy ? 'Wird geschickt …' : `${per} ${z.k ? 'Neue Bestätigung senden' : 'Terminbestätigung senden'}`}</button>` : '';
  return html`${z.k ? html`<p class="tb-satz ${z.k}"><i aria-hidden="true">${ZEICHEN[z.k][0]}</i><span>${SATZ[z.k](z, E.name || 'Der Kunde')}${z.text ? html`<q>${z.text}</q>` : ''}</span></p>` : ''}
    ${haupt}${z.k === 'nein' ? '' : geht ? html`<span class="tb-neben"><small>${z.k === '' || z.k === 'geaendert' ? `an ${E.email || E.tel}` : ''}</small><button type="button" class="lnk" data-tb="text:${e.id}">${z.k === 'offen' || z.k === 'ja' ? 'Noch einmal schicken' : 'Text ansehen'}</button></span>` : html`<small class="muted">Für die Bestätigung fehlt beim Kontakt eine E-Mail-Adresse oder Handynummer.</small>`}`;
};
/** Bereich für Termin-Vorschau, Anfrage und Kontakt */
export const bereich = e => e?.id && e.start && !istVorbei(e) && (e.contactId || e.gastName) ? html`<div class="tb" data-tb-von="${e.id}">${innen(e, laeuft.has(e.id))}</div>` : '';
function malen(id, busy = false) { const e = db.get('events', id); if (e) document.querySelectorAll(`[data-tb-von="${CSS.escape(id)}"]`).forEach(x => { x.innerHTML = String(innen(e, busy)); }); }
document.addEventListener('click', ev => {
  const b = ev.target.closest?.('[data-tb]'); if (!b) return;
  ev.preventDefault(); ev.stopPropagation(); const i = b.dataset.tb.indexOf(':'), id = b.dataset.tb.slice(i + 1);
  if (b.dataset.tb.startsWith('neu')) { b.closest('.modal-bg')?.querySelector('[data-close]')?.click(); neuerTermin(id); return; }
  b.dataset.tb.startsWith('los') ? senden(id) : ansehen(id);
}, true);
db.onChange?.(() => document.querySelectorAll('.modal [data-tb-von]').forEach(x => malen(x.dataset.tbVon, laeuft.has(x.dataset.tbVon))));   // offene Vorschau: Antwort erscheint sofort

/** Nach einer Absage: gleicher Kunde, gleiche Wohnung, neue Zeit – der alte Termin bleibt grau stehen */
async function neuerTermin(id) { const e = db.get('events', id); if (!e) return; const { eventForm } = await import('../forms.js'); eventForm({ art: e.art, contactId: e.contactId || '', propertyId: e.propertyId || '', ...(e.mitObjekte ? { mitObjekte: e.mitObjekte } : {}), ...(e.anfrageId ? { anfrageId: e.anfrageId } : {}), notiz: e.notiz || '' }); }
/** nächster anstehender Termin eines Kontakts / einer Anfrage */
export const naechster = (contactId, anfrageIds = []) => db.all('events').filter(e => ((contactId && e.contactId === contactId) || (e.anfrageId && anfrageIds.includes(e.anfrageId))) && e.datum >= today() && !istVorbei(e)).sort((a, b) => abgesagt(a) - abgesagt(b) || (a.datum + (a.start || '')).localeCompare(b.datum + (b.start || '')))[0];
export const zeile = e => html`<button type="button" class="tb-wann" data-tb-auf="${e.id}"><b>${tagKurz(e.datum)}${e.start ? `, ${e.start} Uhr` : ''}</b><span>${[e.art === 'Sonstiges' ? 'Termin' : e.art, objekte(e).map(kurzName).join(' + ') || e.ort].filter(Boolean).join(' · ')}</span></button>`;
document.addEventListener('click', async ev => { const b = ev.target.closest?.('[data-tb-auf]'); if (b) (await import('./vorschau.js')).terminVorschau(b.dataset.tbAuf); });

/** Antworten übernehmen: am Termin vermerken (geht so auch in den Google-Kalender) und in den Verlauf schreiben */
export async function antwortenVerarbeiten() {
  const neu = [];
  for (const e of db.all('events')) {
    if (!e.bestaetigung?.linkId) continue; const t = antwortZu(e).termin; if (!t?.zeit || e.antwort?.zeit === t.zeit) continue;
    const E = empfaenger(e); await db.save('events', { ...e, antwort: { ja: !!t.ja, zeit: t.zeit, fuer: t.fuer } });
    await db.save('activities', { id: idFor('tb', e.id + t.zeit), art: 'system', datum: t.zeit, contactId: e.contactId || '', propertyId: e.propertyId || '', text: `${t.ja ? '✓ Termin vom Kunden bestätigt' : '✕ Termin vom Kunden abgesagt'}: ${tagKurz(t.datum || e.datum)}, ${t.start || e.start} Uhr${t.text ? ` – „${t.text}“` : ''}` });
    neu.push(`${t.ja ? '✓' : '✕'} ${E.name || 'Kunde'} ${t.ja ? 'hat den Termin bestätigt' : 'hat den Termin abgesagt'} (${tagKurz(t.datum || e.datum)}, ${t.start || e.start})`);
  }
  neu.slice(0, 3).forEach(t => toast(t)); return neu.length;
}
/** Darstellung im Google-Kalender: vorgemerkt mit Fragezeichen, bestätigt mit Haken, abgesagt grau und ohne die Zeit zu belegen */
export function fuerGoogle(e) {
  const s = status(e), titel = ({ frage: '? ', ja: '✓ ', ab: '✕ Abgesagt: ' }[s] || '') + e.titel;
  return { summary: titel, status: s === 'frage' ? 'tentative' : 'confirmed', ...(s === 'ab' ? { colorId: '8', transparency: 'transparent', reminders: { useDefault: false, overrides: [] } } : {}) };
}
