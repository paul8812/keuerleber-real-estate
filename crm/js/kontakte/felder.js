// Direktes Bearbeiten auf der Kontaktseite: Wert antippen → ändern → Enter (oder woanders hintippen). Esc bricht ab.
import * as db from '../db.js';
import { html, raw, toast, fullName, fmtDate, eur, num } from '../util.js';
import { KONTAKT_ARTEN, QUELLEN, OBJEKT_ARTEN } from '../consts.js';
import { adresse } from '../ui.js';
import { aendern, wahl } from './daten.js';

// Beträge dürfen auch Text sein – die Website-Checks liefern Spannen wie „10.000 – 30.000 €“
const e2 = v => v || v === 0 ? (isNaN(v) ? String(v) : eur(v)) : '', zahl = v => { const s = String(v).replace(/[\s€]/g, ''); return /^\d{1,3}(\.\d{3})+(,\d+)?$|^\d+(,\d+)?$/.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : /^\d+\.\d{1,2}$/.test(s) ? Number(s) : v; };
// teile: [Feld, Beschriftung, Typ, Auswahl]
export const F = {
  name: { l: 'Name', teile: [['anrede', 'Anrede', 'select', ['', 'Frau', 'Herr', 'Divers', 'Firma']], ['vorname', 'Vorname'], ['nachname', 'Nachname']], zeig: c => fullName(c) },
  firma: { l: 'Firma' }, mobil: { l: 'Mobil', typ: 'tel' }, tel: { l: 'Telefon', typ: 'tel' }, email: { l: 'E-Mail', typ: 'email' },
  adresse: { l: 'Adresse', teile: [['strasse', 'Straße / Nr.'], ['plz', 'PLZ'], ['ort', 'Ort']], zeig: c => adresse(c) },
  geburtstag: { l: 'Geburtstag', typ: 'date', zeig: c => fmtDate(c.geburtstag) }, followup: { l: 'Wiedervorlage', typ: 'date', zeig: c => fmtDate(c.followup) },
  quelle: { l: 'Quelle', typ: 'select', opt: ['', ...QUELLEN] }, kategorie: { l: 'Art', typ: 'select', opt: KONTAKT_ARTEN }, status: { l: 'Status', typ: 'select', opt: ['Aktiv', 'Ruhend', 'Archiv'], zeig: c => c.status || 'Aktiv' },
  notiz: { l: 'Notiz', typ: 'area' },
  inv_netto: { l: 'Nettoeinkommen im Monat', typ: 'betrag', zeig: c => e2(c.inv_netto) }, inv_brutto: { l: 'Bruttoeinkommen im Monat', typ: 'betrag', zeig: c => e2(c.inv_brutto) }, inv_ek: { l: 'Eigenkapital', typ: 'betrag', zeig: c => e2(c.inv_ek) },
  inv_ziel: { l: 'Ziel / Wunschrate', ph: 'z. B. max. 150 € Zuzahlung im Monat' }, inv_horizont: { l: 'Zeithorizont', typ: 'select', opt: ['', 'sofort', 'in 3 Monaten', 'in 6 Monaten', 'in 12 Monaten', 'später'] },
  inv_finanzierung: { l: 'Finanzierung geprüft', typ: 'select', opt: ['', 'noch nicht', 'in Prüfung', 'Zusage liegt vor', 'abgelehnt'] },
  sp_art: { l: 'Objektart', typ: 'select', opt: ['', ...OBJEKT_ARTEN] }, sp_vermarktung: { l: 'Kauf / Miete', typ: 'select', opt: ['', 'Kauf', 'Miete'] }, sp_budgetMax: { l: 'Budget bis', typ: 'number', zeig: c => e2(c.sp_budgetMax) },
  sp_flaecheMin: { l: 'Fläche ab', typ: 'number', zeig: c => c.sp_flaecheMin ? num(c.sp_flaecheMin) + ' m²' : '' }, sp_zimmerMin: { l: 'Zimmer ab', typ: 'number', zeig: c => c.sp_zimmerMin ? num(c.sp_zimmerMin, 1) : '' }, sp_orte: { l: 'Orte / PLZ', ph: 'Hof, Oberkotzau' },
};
const liste = k => /^(telefone|emails)\.(\d+|neu)$/.exec(k);
export const feld = k => { const m = liste(k); return m ? { l: m[1] === 'telefone' ? 'Weitere Nummer' : 'Weitere E-Mail', typ: m[1] === 'telefone' ? 'tel' : 'email', reihe: m[1], i: m[2] === 'neu' ? -1 : +m[2] } : F[k]; };
const wert = (c, k) => { const f = feld(k); return f.reihe ? (f.i < 0 ? '' : (c[f.reihe] || [])[f.i] || '') : f.zeig ? f.zeig(c) || '' : c[k] || ''; };
/** Zeile „Beschriftung – Wert“, der Wert ist antippbar; leere Felder nur mit leer:true */
export function zeile(c, k, { leer = false } = {}) {
  const v = String(wert(c, k)), f = feld(k); if (!v && !leer) return '';
  const zu = v && f.typ === 'tel' ? html`<a class="kx-go" href="tel:${wahl(v)}" aria-label="${v} anrufen" title="Anrufen">📞</a>` : v && f.typ === 'email' ? html`<a class="kx-go" href="mailto:${v}" data-contact="${c.id}" aria-label="Mail an ${v}" title="E-Mail schreiben">✉️</a>` : k === 'adresse' && v ? html`<a class="kx-go" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(v)}" target="_blank" rel="noopener" aria-label="Route" title="Route">🧭</a>` : '';
  return html`<div class="kx-f" data-kx-zeile="${k}"><span class="kx-l">${f.l}</span><button type="button" class="kx-v ${v ? '' : 'leer'}" data-kx-f="${k}" title="Zum Ändern antippen">${v || '–'}</button>${zu}</div>`;
}
/** kleine „＋ Feld“-Knöpfe für alles, was noch fehlt */
export const fehlende = (c, keys) => { const L = keys.filter(k => !wert(c, k)); return L.length ? html`<div class="kx-plus">${L.map(k => html`<button type="button" data-kx-f="${k}">＋ ${feld(k).l}</button>`)}</div>` : ''; };

let offen = null;   // { box, k, id, vorher }
export const editorOffen = () => !!offen && offen.box.isConnected;
const eingabe = (k, l, typ, opt, v, ph) => typ === 'select' ? html`<select data-kx-e="${k}" aria-label="${l}">${(v && !opt.includes(v) ? [v, ...opt] : opt).map(o => html`<option value="${o}" ${o === (v || '') ? raw('selected') : ''}>${o || '– ' + l + ' –'}</option>`)}</select>`
  : typ === 'area' ? html`<textarea data-kx-e="${k}" rows="4" aria-label="${l}">${v ?? ''}</textarea>` : html`<input data-kx-e="${k}" type="${typ === 'betrag' ? 'text' : typ || 'text'}" ${typ === 'number' ? raw('step="any" inputmode="decimal"') : ''} aria-label="${l}" placeholder="${ph || l}" value="${v ?? ''}" autocomplete="off" enterkeyhint="done">`;
export function oeffnen(knopf, id, fertig) {
  const k = knopf.dataset.kxF, f = feld(k), c = db.get('contacts', id); if (!f || !c) return;
  const box = document.createElement('div'); box.className = 'kx-edit' + (f.teile ? ' mehr' : '') + (f.typ === 'area' ? ' lang' : '');
  box.innerHTML = html`<span class="kx-l">${f.l}</span><div class="kx-ein">${f.teile ? f.teile.map(([a, l, t, o]) => eingabe(a, l, t, o, c[a])) : eingabe(k, f.l, f.typ, f.opt, f.reihe ? wert(c, k) : c[k], f.ph)}</div><button type="button" class="kx-ok" data-kx-ok aria-label="Speichern">✓</button>`.s;
  const z = knopf.closest('[data-kx-zeile]') || knopf; z.hidden = true; z.after(box); offen = { box, k, id, z, fertig };
  const e0 = box.querySelector(f.teile && k === 'name' ? 'input' : '[data-kx-e]'); e0.focus(); if (e0.select && f.typ !== 'date' && f.typ !== 'area') e0.select();
  if (f.typ === 'date' || f.typ === 'select') { try { e0.showPicker?.(); } catch { /* nur mit Tipp erlaubt */ } }
  box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); abbrechen(); } else if (e.key === 'Enter' && (f.typ !== 'area' || e.metaKey || e.ctrlKey)) { e.preventDefault(); sichern(); } });
  if (f.typ === 'select') e0.addEventListener('change', () => sichern());
  box.querySelector('[data-kx-ok]').onclick = () => sichern();
  box.addEventListener('focusout', () => setTimeout(() => { if (offen?.box === box && !box.contains(document.activeElement) && document.hasFocus()) sichern(); }, 0));
}
export function abbrechen() { const o = offen; offen = null; if (o) { o.box.remove(); o.z.hidden = false; o.fertig?.(false); } }
/** offenes Feld speichern; false = Eingabe ungültig (Feld bleibt offen). still = Aufrufer zeichnet selbst neu */
export async function sichern({ still = false } = {}) {
  const o = offen; if (!o) return true; const f = feld(o.k), c = db.get('contacts', o.id); if (!c) { offen = null; return true; }
  const p = {}; for (const x of o.box.querySelectorAll('[data-kx-e]')) { let v = x.value.trim(); if (x.type === 'number') v = v === '' ? '' : Number(v); p[x.dataset.kxE] = v; }
  // unverändert verlassen = nichts anfassen (auch keine Umwandlung von „4.500 – 6.000 €“)
  if (!f.reihe) for (const k of Object.keys(p)) if (String(p[k]) === String(c[k] ?? '').trim()) delete p[k];
  if (f.typ === 'betrag' && p[o.k]) p[o.k] = zahl(p[o.k]);
  let patch = p;
  if (f.typ === 'email' && p[o.k] && !/^\S+@\S+\.\S{2,}$/.test(p[o.k])) { toast('Das ist keine vollständige E-Mail-Adresse', 'err'); o.box.querySelector('input').focus(); return false; }
  if (f.reihe) { const L = [...(c[f.reihe] || [])]; if (f.i < 0) { if (p[o.k]) L.push(p[o.k]); } else if (p[o.k]) L[f.i] = p[o.k]; else L.splice(f.i, 1); patch = { [f.reihe]: L }; }
  if (o.k === 'name' && !(p.vorname ?? c.vorname) && !(p.nachname ?? c.nachname) && !c.firma) { toast('Ein Name muss stehen bleiben', 'err'); return false; }
  offen = null; const r = await aendern(o.id, patch); o.box.remove(); o.z.hidden = false;
  if (r) toast(`✓ ${f.l} gespeichert`, '', { label: 'Rückgängig', fn: r.zurueck });
  if (!still) o.fertig?.(!!r); return true;
}
