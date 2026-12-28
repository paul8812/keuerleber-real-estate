// Mappen: Karten für Kontaktseite und Übersicht. Kontaktseite = Objektunterlagen geben + Stand der Finanzierung.
import * as db from '../db.js';
import { html, modal, inp, toast, today, fmtDate } from '../util.js';
import { aendern } from '../kontakte/daten.js';
import { finanzierung } from '../objekte/vertrieb.js';
import { oeffnungen } from '../kundenlinks.js';
import * as O from './objekt.js';
import * as K from './kunde.js';

const WERTE = [['noch nicht', 'offen'], ['in Prüfung', 'in Prüfung'], ['Zusage liegt vor', 'zugesagt']];
/** Stand aus dem Kontaktfeld inv_finanzierung; eine Bestätigung am reservierten Objekt zählt auch */
function finStand(c) { const p = db.all('properties').find(x => x.reserviertFuer === c.id && x.finanzierungAm); return { s: p ? 'Zusage liegt vor' : c.inv_finanzierung || (db.all('deals').some(d => d.contactId === c.id && d.board === 'vertrieb' && d.ablauf?.k_finanzierer) ? 'in Prüfung' : 'noch nicht'), am: c.inv_zusageAm || p?.finanzierungAm || '', wer: c.inv_finanzierer || '' }; }
async function setzeFin(c, patch, text) {
  const r = await aendern(c.id, patch); if (!r) return; toast(text, '', { label: 'Rückgängig', fn: r.zurueck });
  if (patch.inv_finanzierung === 'Zusage liegt vor') { const p = db.all('properties').find(x => x.reserviertFuer === c.id && ['Reserviert', 'Notartermin'].includes(x.status) && !x.finanzierungAm); if (p) await finanzierung(p); }
}
export function kontakt(c) {
  const P = O.kaufobjekte(c), kd = K.kontaktHtml(c, P.length > 0); if (!P.length && !kd) return '';
  const f = finStand(c);
  return html`<section class="card mp-karte"><h2>Objektmappe und Finanzierung</h2>
    ${P.map(p => { const S = O.stand(p), l = O.kundenLinks(p, c.id)[0]; return html`<div class="mp-obj"><div class="mp-obk"><a href="#/mappen/${p.id}"><b>${p.titel}</b></a><span>${S.da} von ${S.von}</span></div>${O.balken(S.da, S.von)}
      <small>${l ? `Gegeben am ${fmtDate((l.gesendet || '').slice(0, 10))} · ${oeffnungen(l)}` : S.fehlt.length ? `Es ${S.fehlt.length === 1 ? 'fehlt' : 'fehlen'} noch ${S.fehlt.length} Unterlage${S.fehlt.length === 1 ? '' : 'n'}` : 'Alles da'}</small>
      <div class="mp-kn">${S.da ? html`<button type="button" class="btn" data-mp-gib="${p.id}">${l ? 'Noch einmal geben' : 'Mappe geben'}</button>` : ''}<a class="btn" href="#/mappen/${p.id}">${S.fehlt.length ? 'Fehlendes ergänzen' : 'Öffnen'}</a></div></div>`; })}
    ${P.length ? html`<div class="mp-fin"><span id="mp-finl">Finanzierung</span><div class="mp-seg" role="group" aria-labelledby="mp-finl">${WERTE.map(([w, t]) => html`<button type="button" data-mp-fin="${w}" aria-pressed="${w === f.s}">${t}</button>`)}</div>
      <button type="button" class="mp-klein" data-mp-wer>${[f.s === 'abgelehnt' ? 'abgelehnt' : '', f.wer, f.s === 'Zusage liegt vor' && f.am ? 'Zusage ' + fmtDate(f.am) : ''].filter(Boolean).join(' · ') || 'Finanzierer eintragen'}</button></div>` : ''}${kd}</section>`;
}
export const uebersicht = () => K.uebersichtHtml();
export function binden(ort, el, c) {
  K.binden(el); if (ort !== 'kontakt') return;
  el.querySelectorAll('[data-mp-gib]').forEach(b => b.onclick = () => O.geben(db.get('properties', b.dataset.mpGib), c.id));
  el.querySelectorAll('[data-mp-fin]').forEach(b => b.onclick = () => { const w = b.dataset.mpFin, j = db.get('contacts', c.id); setzeFin(j, { inv_finanzierung: w, inv_zusageAm: w === 'Zusage liegt vor' ? j.inv_zusageAm || today() : '' }, 'Finanzierung: ' + WERTE.find(x => x[0] === w)[1]); });
  el.querySelector('[data-mp-wer]')?.addEventListener('click', () => { const j = db.get('contacts', c.id), f = finStand(j); modal('Finanzierung', html`${inp('wer', 'Bank oder Finanzierer', f.wer, { cls: 'full', ph: 'Name, den der Kunde nennt' })}${inp('am', 'Zusage vom', f.am, { type: 'date', cls: 'full' })}`, { onSave: v => setzeFin(j, { inv_finanzierer: v.wer, inv_zusageAm: v.am, ...(v.am ? { inv_finanzierung: 'Zusage liegt vor' } : {}) }, 'Gespeichert') }); });
}
/** Kundenmappe anfordern; ist der Schalter aus, führt der Aufruf zur Objektmappe */
export const mappeDlg = K.mappeDlg;
