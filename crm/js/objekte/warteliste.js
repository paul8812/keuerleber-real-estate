// Warteliste, Merkliste und Suchkunden je Objekt.
// Gespeichert am Objekt: warteliste [{ contactId, wunschId, name, tel, email, seit, notiz }] in der Reihenfolge der Plätze.
// Dazu kommen (hinten angestellt) neue Anfragen von der Kundenseite, die der Server mit warteliste:true markiert hat.
// Es wird nichts verschickt und keine Aufgabe erzeugt.
import { ohneWeb } from '../website.js';
import * as db from '../db.js';
import { html, inp, modal, toast, today, addDays, fmtDate, fullName } from '../util.js';
import { kontaktFeld } from '../auswahl.js';
import { sicher } from '../abgleich.js';
import { anlegen } from '../kontakte/daten.js';
import { nameTeile, telFelder } from '../anfragen/person.js';
import { istKauf } from './felder.js';
import * as V from './vertrieb.js';

const P = id => db.get('properties', id), K = id => (id && db.get('contacts', id)) || null;
export const FRIST = 14;
export const wuensche = () => db.all('wuensche') || [];
export const zuObjekt = p => wuensche().filter(w => w.propertyId === p.id);
/** Bekannte Person zu einer Anfrage oder einem Wartelisten-Platz (gelöschter Kontakt → über E-Mail/Nummer) */
export const person = x => K(x.contactId) || (x.email || x.tel ? sicher({ email: x.email, tel: x.tel }) : null) || null;
export const nameVon = x => { const c = person(x); return c ? fullName(c) : x.name || x.email || x.tel || 'Jemand'; };
/** „Jahnstr. 10, WE 3“ */
export const kurzTitel = p => p ? [p.strasse || p.titel || p.nr || 'Objekt', p.einheit].filter(Boolean).join(', ') : '';
/** Kontakt holen oder anlegen; Neuanlage hängt am selben „Rückgängig“ */
export async function kontaktFuer(M, x, p) {
  const c = person(x); if (c) return c.id;
  const r = await anlegen({ anrede: (/^(Herr|Frau)\s/.exec(x.name || '') || ['', ''])[1], ...nameTeile(x.name || x.email || x.tel || ''), email: x.email || '', ...telFelder(x.tel), kategorie: p && !istKauf(p) ? 'Interessent (Miete)' : 'Interessent (Kauf)' }, { text: 'Kontakt aus Kundenlink angelegt' });
  M.dazu(r.zurueck); return r.rec.id;
}

// ---------- Warteliste ----------
/** alle Plätze in Reihenfolge: { contactId, wunschId, name, tel, email, seit, notiz } */
export function liste(p) {
  const out = [], da = new Set(), dazu = e => { const c = person(e), k = c?.id || e.wunschId; if (!k || (!c && !e.name && !e.tel && !e.email) || da.has(k) || (c && c.id === p.reserviertFuer)) return; da.add(k); out.push({ ...e, contactId: c?.id || '' }); };
  for (const e of p.warteliste || []) { const w = e.wunschId && db.get('wuensche', e.wunschId); if (!w || w.status !== 'zurueck') dazu(e); }
  for (const w of zuObjekt(p).filter(w => w.art === 'reservierung' && w.warteliste && w.status === 'neu').sort((a, b) => (a.created || '').localeCompare(b.created || ''))) dazu(ausWunsch(w));
  return out;
}
const ausWunsch = w => ({ contactId: w.contactId || '', wunschId: w.id, name: w.name || '', tel: w.tel || '', email: w.email || '', seit: (w.created || '').slice(0, 10) || today(), notiz: '' });
/** Reihenfolge festschreiben. Wer drinsteht, dessen Anfrage ist gesehen. */
async function schreiben(M, p, L) {
  await M.save('properties', ohneWeb(P(p.id), { warteliste: L, freiWeg: '' }));
  for (const e of L) { const w = e.wunschId && db.get('wuensche', e.wunschId); if (w?.status === 'neu') await M.save('wuensche', { ...w, status: 'erledigt', erledigtAm: new Date().toISOString() }); }
}
/** x = Anfrage (mit art) oder { contactId, notiz } */
export async function aufnehmen(p, x, M = V.merker()) {
  const akt = P(p.id), e = x.art ? ausWunsch(x) : { contactId: x.contactId, wunschId: '', name: '', tel: '', email: '', seit: today(), notiz: x.notiz || '' };
  e.contactId = await kontaktFuer(M, e, akt);
  const L = liste(akt), i = L.findIndex(y => y.contactId === e.contactId); if (i < 0) L.push(e); else L[i] = { ...L[i], wunschId: L[i].wunschId || e.wunschId, notiz: e.notiz || L[i].notiz };
  if (x.art) await M.save('wuensche', { ...x, contactId: e.contactId, status: 'erledigt', erledigtAm: new Date().toISOString() });
  await schreiben(M, akt, L); const platz = L.findIndex(y => y.contactId === e.contactId) + 1;
  if (i < 0 || x.art) await M.log('system', `Auf Warteliste, Platz ${platz}`, { contactId: e.contactId, propertyId: p.id });
  M.toast(`${nameVon(e)}: Warteliste Platz ${platz}`);
}
export async function hoch(p, i) {
  const akt = P(p.id), L = liste(akt); if (i < 1 || !L[i]) return; [L[i - 1], L[i]] = [L[i], L[i - 1]];
  const M = V.merker(); await schreiben(M, akt, L); M.toast(`${nameVon(L[i - 1])} jetzt auf Platz ${i}`);
}
export async function entfernen(p, i) {
  const akt = P(p.id), L = liste(akt), [e] = L.splice(i, 1); if (!e) return; const M = V.merker();
  for (const w of zuObjekt(akt)) if (w.art === 'reservierung' && ['neu', 'erledigt'].includes(w.status) && (w.id === e.wunschId || (e.contactId && person(w)?.id === e.contactId))) await M.save('wuensche', { ...w, status: 'abgelehnt', erledigtAm: new Date().toISOString() });
  await schreiben(M, akt, L); await M.log('system', 'Von der Warteliste genommen', { contactId: e.contactId, propertyId: p.id }); M.toast(`${nameVon(e)} von der Warteliste genommen`);
}
export function aufWartelisteDlg(p) {
  modal('Auf die Warteliste', html`<p class="full muted">${p.titel}</p>${kontaktFeld('contactId', 'Wer?', '', { cls: 'full', kategorie: istKauf(p) ? 'Interessent (Kauf)' : 'Interessent (Miete)' })}${inp('notiz', 'Notiz (optional)', '', { cls: 'full', ph: 'z. B. Finanzierung steht schon' })}`, {
    saveLabel: 'Hinzufügen', onSave: async v => {
      const akt = P(p.id); if (!v.contactId) { toast('Bitte Kontakt wählen oder neu anlegen', 'err'); return false; }
      if (akt.reserviertFuer === v.contactId) { toast('Für diese Person ist die Wohnung schon reserviert', 'err'); return false; }
      if (liste(akt).some(e => e.contactId === v.contactId)) { toast('Steht schon auf der Warteliste', 'err'); return false; }
      await aufnehmen(akt, v);
    } });
}

// ---------- Folgen einer Reservierung (aus vertrieb.js, gleicher Merker = ein „Rückgängig“) ----------
/** Feld „warteliste“ ohne die Person, für die jetzt reserviert ist */
export const ohne = (p, contactId) => contactId && (p.warteliste || []).length ? { warteliste: p.warteliste.filter(e => person(e)?.id !== contactId) } : {};
export async function reservierungDa(M, p, contactId) {
  if (contactId) for (const w of zuObjekt(p)) if (w.art === 'reservierung' && ['neu', 'erledigt'].includes(w.status) && person(w)?.id === contactId) await M.save('wuensche', { ...w, contactId, status: 'bestaetigt', bestaetigtAm: new Date().toISOString() });
}
export async function reservierungWeg(M, p, contactId, absage) {
  for (const w of zuObjekt(p)) if (w.art === 'reservierung' && w.status === 'bestaetigt' && person(w)?.id === contactId) await M.save('wuensche', { ...w, status: absage ? 'abgelehnt' : 'erledigt', erledigtAm: new Date().toISOString() });
}

// ---------- Merkliste ----------
export function merkliste(p) {
  const m = new Map(); for (const w of zuObjekt(p)) if (w.art === 'merken' && w.status !== 'zurueck') { const k = person(w)?.id || w.linkId || w.id; if (!m.has(k)) m.set(k, w); }
  return [...m.values()].sort((a, b) => (a.created || '').localeCompare(b.created || ''));
}

// ---------- Nächster an der Reihe ----------
export async function fuerPlatz(p, i = 0) {
  const akt = P(p.id), e = liste(akt)[i]; if (!e) return toast('Die Warteliste ist leer', 'err');
  const M = V.merker(), contactId = await kontaktFuer(M, e, akt), w = e.wunschId && db.get('wuensche', e.wunschId);
  if (w && w.contactId !== contactId) await M.save('wuensche', { ...w, contactId });
  await V.reservieren(akt, { contactId, bis: addDays(today(), FRIST), M });
}
/** direkt nach dem Auflösen: ein Tipp reserviert für Platz 1 */
export function naechsterDlg(pid) {
  if (!P(pid) || !liste(P(pid)).length) return;
  setTimeout(() => {
    const p = P(pid), L = p && p.status === 'Aktiv' ? liste(p) : [], e = L[0]; if (!e) return;
    const c = person(e), n = V.nummer(c || e), G = merkliste(p).filter(w => !L.some(x => x.contactId && x.contactId === person(w)?.id));
    const { el } = modal('Jetzt frei', html`<div class="full wu-frei"><p class="muted">${kurzTitel(p)}</p><p class="wu-t">Als Nächstes: <b>${nameVon(e)}</b></p><p class="muted">Platz 1 seit ${fmtDate(e.seit)}${e.notiz ? ' · ' + e.notiz : ''}</p>
      ${n ? html`<a class="btn" href="tel:${n}">📞 Erst anrufen</a>` : ''}
      ${L.length > 1 ? html`<p class="muted">Danach: ${L.slice(1, 4).map(nameVon).join(', ')}${L.length > 4 ? ` und ${L.length - 4} weitere` : ''}</p>` : ''}${G.length ? html`<p class="muted">Gemerkt von: ${G.map(nameVon).join(', ')}</p>` : ''}</div>`, {
      saveLabel: 'Reservieren', onSave: async () => { if (P(pid)?.status !== 'Aktiv') return void toast('Die Wohnung ist inzwischen nicht mehr frei', 'err'); const j = liste(P(pid)).findIndex(x => x.wunschId === e.wunschId && x.contactId === e.contactId); if (j < 0) return void toast('Steht nicht mehr auf der Warteliste', 'err'); await fuerPlatz(P(pid), j); } });
    el.querySelector('footer [data-close]').textContent = 'Später';
  }, 320);
}

// ---------- Suchkunden: einmalige Meldung je Aktivierung, Preissenkung oder Freigabe ----------
/** Kunden, deren Suchprofil passt oder deren Eigenkapital die Nebenkosten deckt */
export const suchkunden = p => V.passende(p).L.filter(x => x.score >= 60 && x.c.id !== p.eigentuemerId);
/** { L, grund } oder null, wenn nichts zu melden ist */
export function meldung(p) {
  if (!istKauf(p) || p.status !== 'Aktiv') return null;
  const w = p.suchWeg, gesenkt = !!w && Number(w.preis) > 0 && Number(p.preis) > 0 && Number(p.preis) < Number(w.preis);
  if (w && !gesenkt) return null;
  const L = suchkunden(p); return L.length ? { L, grund: gesenkt ? 'Preis gesenkt' : p.freiSeit ? 'Wieder frei' : '' } : null;
}
export const suchText = L => `${L.length} ${L.length === 1 ? 'Kunde' : 'Kunden'} ${L.every(x => /^Suchprofil/.test(x.gruende[0])) ? (L.length === 1 ? 'sucht so etwas' : 'suchen so etwas') : (L.length === 1 ? 'passt dazu' : 'passen dazu')}`;
export async function ausblenden(ids) {
  const M = V.merker(); for (const id of ids) { const p = P(id); if (p) await M.save('properties', ohneWeb(p, { suchWeg: { preis: p.preis || '', am: new Date().toISOString() } })); }
  M.toast('Ausgeblendet');
}
