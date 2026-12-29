// Objekte beim Kontakt hinterlegen (contacts.objekte = [Objekt-IDs]) – dazu, was über Vorgänge ohnehin verknüpft ist.
// Der Termin-Dialog nimmt sie als Vorschlag, die Terminbestätigung nennt sie dem Kunden.
import * as db from '../db.js';
import { html, raw, modal, toast } from '../util.js';
import { istOffen } from '../boards.js';
import { istKauf } from '../objekte/felder.js';
import * as TB from '../termine/bestaetigung.js';

const da = id => { const p = id && db.get('properties', id); return p && p.status !== 'Archiv' ? p : null; };
const frei = p => !['Archiv', 'Verkauft / Vermietet'].includes(p.status);
const ausVorgang = c => db.all('deals').filter(d => d.contactId === c.id && d.propertyId && istOffen(d)).map(d => d.propertyId);
/** IDs aller hinterlegten Objekte */
export const objekteVon = c => c ? [...new Set([...(c.objekte || []), ...ausVorgang(c)])].filter(da) : [];
const mieter = c => !!c && (/Miet/.test(c.kategorie || '') || db.all('deals').some(d => d.contactId === c.id && d.board === 'miete' && istOffen(d)));
/** Vorschläge im Termin-Dialog */
export function auswahlFuer(contactId, gewaehlt = []) {
  const c = contactId && db.get('contacts', contactId), ids = new Set([...gewaehlt, ...objekteVon(c)]);
  if (mieter(c) || gewaehlt.some(id => da(id) && !istKauf(da(id)))) db.all('properties').filter(p => !istKauf(p) && frei(p)).slice(0, 8).forEach(p => ids.add(p.id));
  return [...ids].map(da).filter(Boolean).slice(0, 10).sort((a, b) => TB.kurzName(a).localeCompare(TB.kurzName(b), 'de', { numeric: true }));
}
/** Objekte beim Kontakt merken; liefert eine Funktion zum Zurücknehmen (oder null, wenn nichts neu war) */
export async function hinterlegen(contactId, ids) {
  const c = db.get('contacts', contactId), neu = c ? [...new Set(ids)].filter(id => da(id) && !objekteVon(c).includes(id)) : []; if (!neu.length) return null;
  await db.save('contacts', { ...c, objekte: [...(c.objekte || []), ...neu] });
  return async () => { const j = db.get('contacts', contactId); if (j) await db.save('contacts', { ...j, objekte: (j.objekte || []).filter(x => !neu.includes(x)) }); };
}
export async function entfernen(contactId, id) {
  const c = db.get('contacts', contactId); await db.save('contacts', { ...c, objekte: (c.objekte || []).filter(x => x !== id) });
  toast('Objekt entfernt', '', { label: 'Rückgängig', fn: () => hinterlegen(contactId, [id]) });
}
/** Fenster: Vermietung und Kapitalanlagen getrennt, zum Ankreuzen */
export function waehlen(contactId) {
  const c = db.get('contacts', contactId), an = objekteVon(c), fest = ausVorgang(c), L = db.all('properties').filter(p => p.status !== 'Archiv' && (frei(p) || an.includes(p.id)));
  const gruppe = (t, X) => X.length ? html`<fieldset class="full ko-grp"><legend>${t}</legend>${X.sort((a, b) => TB.kurzName(a).localeCompare(TB.kurzName(b), 'de', { numeric: true })).map(p => html`<label class="ko-w"><input type="checkbox" value="${p.id}" data-ko ${an.includes(p.id) ? raw('checked') : ''} ${fest.includes(p.id) ? raw('disabled') : ''}><span><b>${TB.kurzName(p)}</b><small>${[p.zimmer && `${String(p.zimmer).replace('.', ',')} Zimmer`, p.flaeche && `${String(p.flaeche).replace('.', ',')} m²`, p.ort, fest.includes(p.id) ? 'über den Vorgang verknüpft' : ''].filter(Boolean).join(' · ')}</small></span></label>`)}</fieldset>` : '';
  const M = gruppe('Vermietung', L.filter(p => !istKauf(p))), K = gruppe('Kapitalanlagen', L.filter(istKauf));
  modal('Objekte beim Kontakt', L.length ? html`${mieter(c) ? [M, K] : [K, M]}` : html`<p class="full muted">Es gibt noch keine Objekte.</p>`, {
    onSave: async (_v, _z, form) => { const j = db.get('contacts', contactId); await db.save('contacts', { ...j, objekte: [...form.querySelectorAll('[data-ko]:checked:not(:disabled)')].map(x => x.value) }); toast('Objekte gespeichert'); },
  });
}
/** Karte oben beim Kontakt: Objekte und der nächste Termin mit Bestätigung */
export function karte(c, termin) {
  const L = objekteVon(c).map(da), fest = ausVorgang(c);
  return html`<section class="ko">
    <div class="ko-l"><span class="ko-t">Objekte</span>${L.map(p => html`<span class="ko-c"><a href="#/objekte/${p.id}">${TB.kurzName(p)}</a>${fest.includes(p.id) ? '' : html`<button type="button" data-ko-weg="${p.id}" aria-label="${TB.kurzName(p)} entfernen">×</button>`}</span>`)}<button type="button" class="ko-neu" data-ko-wahl>${L.length ? '＋' : '＋ Objekt hinterlegen'}</button></div>
    ${termin ? html`<div class="tb-karte">${TB.zeile(termin)}${TB.bereich(termin)}</div>` : ''}</section>`;
}
