// Suchfeld für Kontakte und Objekte in Formularen – ersetzt die langen Auswahllisten.
// Tippen sucht (Name, Firma, Nummer, E-Mail, Ort), „＋ neu anlegen“ legt direkt an, das gewählte Ziel lässt sich mit einem Klick öffnen.
// Der Wert steckt in einem versteckten Feld mit dem Formularnamen; bei Änderung feuert es „change“ (bubbles).
import * as db from './db.js';
import { html, raw, esc, fullName } from './util.js';
import { telKern, nameKern } from './abgleich.js';

const titelK = c => fullName(c), subK = c => [c.firma && c.nachname ? c.firma : '', c.kategorie, c.mobil || c.tel || c.email, c.ort].filter(Boolean).join(' · ');
const titelO = p => p.titel || '(ohne Titel)', subO = p => [p.vermarktung === 'Miete' ? 'Vermietung' : 'Verkauf', p.nr, p.strasse, p.ort, p.status].filter(Boolean).join(' · ');
const T = {
  contacts: { titel: titelK, sub: subK, pfad: 'kontakte', ph: 'Name, Nummer oder E-Mail …', neu: 'als neuen Kontakt anlegen' },
  properties: { titel: titelO, sub: subO, pfad: 'objekte', ph: 'Titel, Straße oder Nummer …', neu: 'als neues Objekt anlegen' },
};
function feld(col, name, label, val, o = {}) {
  const r = val && db.get(col, val), t = T[col];
  return html`<div class="f aw ${o.cls || ''} ${r ? 'hat' : ''}" data-aw="${col}" data-kategorie="${o.kategorie || ''}"><span id="aw-${name}">${label}</span>
    <input type="hidden" name="${name}" value="${r ? r.id : ''}">
    <div class="aw-feld"><input type="text" class="aw-q" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-labelledby="aw-${name}" autocomplete="off" placeholder="${o.ph || t.ph}" value="${r ? t.titel(r) : ''}">
      <button type="button" class="aw-x" data-aw-weg aria-label="Auswahl entfernen" ${r ? '' : raw('hidden')}>×</button><a class="aw-go" href="${r ? `#/${t.pfad}/${r.id}` : '#'}" title="Öffnen" aria-label="Öffnen" ${r ? '' : raw('hidden')}>↗</a></div>
    <small class="aw-sub">${r ? t.sub(r) : ''}</small><div class="aw-liste" role="listbox" hidden></div></div>`;
}
/** kontaktFeld('contactId', 'Kontakt', id, { kategorie: 'Notar' })  – kategorie gilt nur für neu angelegte */
export const kontaktFeld = (name, label, val, o) => feld('contacts', name, label, val, o);
export const objektFeld = (name, label, val, o) => feld('properties', name, label, val, o);

function suche(col, q) {
  const w = nameKern(q).split(' ').filter(Boolean), tel = telKern(q), L = db.all(col).filter(r => r.status !== 'Archiv' || q);
  if (!w.length && !tel) return L.slice().sort((a, b) => (b.updated || '').localeCompare(a.updated || '')).slice(0, col === 'properties' ? 14 : 7);
  const text = col === 'contacts' ? c => nameKern([fullName(c), c.firma, c.email, c.ort, c.tags].join(' ')) : p => nameKern([p.titel, p.nr, p.strasse, p.plz, p.ort].join(' '));
  const out = [];
  for (const r of L) { const t = text(r); if (tel && col === 'contacts' && [r.mobil, r.tel, ...(r.telefone || [])].some(x => telKern(x).includes(tel))) out.push([0, r]); else if (w.length && w.every(x => t.includes(x))) out.push([w.every(x => (' ' + t).includes(' ' + x)) ? 1 : 2, r]); }
  return out.sort((a, b) => a[0] - b[0] || T[col].titel(a[1]).localeCompare(T[col].titel(b[1]), 'de')).slice(0, 8).map(x => x[1]);
}
const wurzel = e => e.target.closest?.('.aw');
function zeige(w) {
  const col = w.dataset.aw, q = w.querySelector('.aw-q').value.trim(), L = suche(col, w.classList.contains('hat') ? '' : q), box = w.querySelector('.aw-liste');
  box.innerHTML = L.map((r, i) => `<button type="button" role="option" class="aw-o ${i ? '' : 'an'}" data-id="${esc(r.id)}"><b>${esc(T[col].titel(r))}</b><small>${esc(T[col].sub(r))}</small></button>`).join('')
    + (q && !w.classList.contains('hat') ? `<button type="button" class="aw-o neu ${L.length ? '' : 'an'}" data-neu>＋ „${esc(q)}“ ${T[col].neu}</button>` : L.length ? '' : '<div class="aw-leer">Tippen zum Suchen oder Anlegen</div>');
  box.hidden = false; w.querySelector('.aw-q').setAttribute('aria-expanded', 'true');
}
function zu(w) { w.querySelector('.aw-liste').hidden = true; w.querySelector('.aw-q').setAttribute('aria-expanded', 'false'); }
/** Auswahl setzen (auch aus Formularen heraus nutzbar): setzen(el.querySelector('.aw'), id) */
export function setzen(w, id, { still = false } = {}) {
  const col = w.dataset.aw, r = id && db.get(col, id), h = w.querySelector('input[type=hidden]'), go = w.querySelector('.aw-go');
  h.value = r ? r.id : ''; w.classList.toggle('hat', !!r); w.querySelector('.aw-q').value = r ? T[col].titel(r) : ''; w.querySelector('.aw-sub').textContent = r ? T[col].sub(r) : '';
  w.querySelector('.aw-x').hidden = go.hidden = !r; if (r) go.href = `#/${T[col].pfad}/${r.id}`;
  zu(w); if (!still) h.dispatchEvent(new Event('change', { bubbles: true }));
}
async function neu(w) {
  const col = w.dataset.aw, q = w.querySelector('.aw-q').value.trim(); if (!q) return;
  zu(w);
  if (col === 'contacts') {
    const mail = /\S+@\S+\.\S+/.exec(q)?.[0] || '', tel = (/(\+|0)[\d\s/()-]{6,}/.exec(q) || [''])[0].trim(), rest = q.replace(mail, '').replace(tel, '').replace(/[,;]/g, ' ').trim().split(/\s+/).filter(Boolean);
    const { contactForm } = await import('./forms.js');
    contactForm({ vorname: rest.length > 1 ? rest.slice(0, -1).join(' ') : '', nachname: rest[rest.length - 1] || '', email: mail, mobil: tel, ...(w.dataset.kategorie ? { kategorie: w.dataset.kategorie } : {}) }, c => c && setzen(w, c.id));
  } else { const { propertyForm } = await import('./forms.js'); propertyForm({ titel: q }, p => p && setzen(w, p.id)); }
}
document.addEventListener('focusin', e => { if (e.target.matches?.('.aw-q')) { const w = wurzel(e); if (w.classList.contains('hat')) e.target.select(); zeige(w); } });
document.addEventListener('focusout', e => { const w = wurzel(e); if (w && !w.contains(e.relatedTarget)) setTimeout(() => { if (w.isConnected && !w.contains(document.activeElement)) { zu(w); const h = w.querySelector('input[type=hidden]'); if (h.value && !w.classList.contains('hat')) setzen(w, h.value, { still: true }); else if (!h.value) w.querySelector('.aw-q').value ||= ''; } }, 180); });
document.addEventListener('input', e => { if (!e.target.matches?.('.aw-q')) return; e.stopPropagation(); const w = wurzel(e); w.classList.remove('hat'); if (!e.target.value.trim()) setzen(w, ''); zeige(w); }, true);
document.addEventListener('mousedown', e => { if (e.target.closest?.('.aw-liste')) e.preventDefault(); });
document.addEventListener('click', e => {
  const w = wurzel(e); if (!w) return;
  const o = e.target.closest('.aw-o'); if (o) { e.preventDefault(); return o.dataset.id ? setzen(w, o.dataset.id) : neu(w); }
  if (e.target.closest('[data-aw-weg]')) { setzen(w, ''); w.querySelector('.aw-q').focus(); return; }
  if (e.target.closest('.aw-go')) { document.querySelectorAll('.modal-bg [data-close]').forEach(b => b.click()); return; }
  if (e.target.matches('.aw-q') && w.querySelector('.aw-liste').hidden) zeige(w);
});
document.addEventListener('keydown', e => {
  if (!e.target.matches?.('.aw-q')) return; const w = wurzel(e), box = w.querySelector('.aw-liste');
  if (e.key === 'Escape' && !box.hidden) { e.stopPropagation(); e.preventDefault(); zu(w); return; }
  if (e.key === 'Enter') { e.preventDefault(); if (!box.hidden) box.querySelector('.an')?.click(); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault(); if (box.hidden) return zeige(w);
  const L = [...box.querySelectorAll('.aw-o')], i = L.findIndex(x => x.classList.contains('an')), n = L[(i + (e.key === 'ArrowDown' ? 1 : -1) + L.length) % L.length];
  L[i]?.classList.remove('an'); n?.classList.add('an'); n?.scrollIntoView({ block: 'nearest' });
}, true);
