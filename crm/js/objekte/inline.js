// Einzelne Werte direkt ändern: antippen → schreiben → Enter. Esc bricht ab, Tab springt zum nächsten Wert.
import * as db from '../db.js';
import { html, raw, toast, modal } from '../util.js';
import { kontaktFeld } from '../auswahl.js';
import { FELDER, label, zeige, eingabe, pruefe, istKauf } from './felder.js';

/** Schaltfläche mit dem Wert; leer = Hinweis zum Eintragen */
export const ed = (p, k, { text, leer = '+ eintragen', cls = '' } = {}) => { const w = text ?? zeige(p, k); return html`<button type="button" class="ed ${w ? '' : 'leer'} ${cls}" data-ed="${p.id}:${k}" aria-label="${label(k, p)} ändern">${w || leer}</button>`; };

export async function speichern(id, k, v) {
  const p = db.get('properties', id), alt = p[k] ?? ''; if (String(alt) === String(v ?? '')) return;
  const vorher = zeige(p, k); await db.save('properties', { ...p, [k]: v }); const neu = zeige(db.get('properties', id), k);
  let a; if (k === 'preis') a = await db.log('system', `${istKauf(p) ? 'Kaufpreis' : 'Kaltmiete'}: ${vorher || '–'} → ${neu || '–'}`, { propertyId: id });
  toast(`${label(k, p)}: ${neu || 'leer'}`, '', { label: 'Rückgängig', fn: async () => { await db.save('properties', { ...db.get('properties', id), [k]: alt }); if (a) await db.del('activities', a.id); } });
}
export function oeffnen(b) {
  const x = b.dataset.ed, id = x.slice(0, x.lastIndexOf(':')), k = x.slice(id.length + 1), p = db.get('properties', id), f = FELDER[k]; if (!p || !f) return;
  if (f.t === 'janein') return speichern(id, k, !p[k]);
  if (f.t === 'kontakt') return modal(label(k, p), html`${kontaktFeld(k, label(k, p), p[k], { cls: 'full', kategorie: f.kat })}`, { onSave: v => speichern(id, k, v[k]) });
  if (f.t === 'lang') return import('../forms/objekt.js').then(m => m.propertyForm(p, null, { feld: k }));
  const e = document.createElement(f.t === 'wahl' ? 'select' : 'input'); e.className = 'ed-ein'; e.setAttribute('aria-label', label(k, p));
  if (f.t === 'wahl') e.innerHTML = html`${f.pflicht ? '' : raw('<option value=""></option>')}${f.o.map(o => html`<option ${o === p[k] ? raw('selected') : ''}>${o}</option>`)}`.s;
  else { e.type = f.t === 'datum' ? 'date' : 'text'; if (f.t === 'zahl') e.inputMode = 'decimal'; e.value = f.t === 'datum' ? p[k] || '' : eingabe(k, p[k]); e.placeholder = f.e || f.ph || ''; e.autocomplete = 'off'; }
  let fertig = false;
  const zurueck = () => { if (e.isConnected) e.replaceWith(b); };
  const ab = () => { if (fertig) return; fertig = true; zurueck(); };
  const ok = (weiter = 0, still = false) => {
    if (fertig) return; const r = pruefe(k, e.value);
    if (!r.ok) { if (still) return ab(); toast('Bitte eine Zahl eingeben, z. B. 185.000 oder 70,6', 'err'); e.select?.(); return; }
    fertig = true; const alle = [...document.querySelectorAll('#main [data-ed], #main .ed-ein')], n = weiter ? alle[alle.indexOf(e) + weiter] : null;
    const t = zeige({ ...p, [k]: r.v }, k); b.textContent = t || '+ eintragen'; b.classList.toggle('leer', !t); zurueck(); speichern(id, k, r.v); if (n?.dataset.ed) oeffnen(n);
  };
  e.onkeydown = x => { if (x.key === 'Enter') { x.preventDefault(); ok(); } else if (x.key === 'Escape') { x.stopPropagation(); ab(); } else if (x.key === 'Tab') { x.preventDefault(); ok(x.shiftKey ? -1 : 1); } };
  if (f.t === 'wahl') e.onchange = () => ok();
  e.onblur = () => setTimeout(() => f.t === 'wahl' ? ab() : ok(0, true), 60);
  b.replaceWith(e); e.focus(); e.select?.();
}
document.addEventListener('click', e => { const b = e.target.closest?.('[data-ed]'); if (b) { e.preventDefault(); e.stopPropagation(); oeffnen(b); } });
