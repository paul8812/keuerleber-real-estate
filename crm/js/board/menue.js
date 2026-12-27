// Kleines Menü: am Mac direkt am Knopf, am Handy als Aktionsblatt von unten.
import { esc } from '../util.js';
import { sheet } from '../mobil.js';

let offen = null;
export const schmal = () => matchMedia('(max-width:700px)').matches;
const zu = () => { offen?.remove(); offen = null; };
/** items: [Beschriftung, Funktion, rot?] oder null als Trennlinie */
export function menue(anker, items, titel = '') {
  zu(); const L = items.filter(Boolean);
  if (schmal() || !anker?.isConnected) return sheet(L.map(([l, f, rot]) => [l, f, rot]), titel);
  const m = offen = document.createElement('div'); m.className = 'bmenu'; m.setAttribute('role', 'menu');
  let i = 0; m.innerHTML = (titel ? `<p>${esc(titel)}</p>` : '') + items.map(x => x ? `<button type="button" role="menuitem" class="${x[2] ? 'danger' : ''}" data-i="${i++}">${esc(x[0])}</button>` : '<hr>').join('');
  document.body.appendChild(m);
  const r = anker.getBoundingClientRect(), b = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - b.width - 8)) + 'px';
  m.style.top = (r.bottom + 6 + b.height > innerHeight - 8 ? Math.max(8, r.top - b.height - 6) : r.bottom + 6) + 'px';
  m.onclick = e => { const k = e.target.closest('[data-i]'); if (!k) return; const f = L[+k.dataset.i][1]; zu(); f(); };
  m.querySelector('button')?.focus({ preventScroll: true });
}
document.addEventListener('pointerdown', e => { if (offen && !offen.contains(e.target)) zu(); }, true);
addEventListener('hashchange', zu); addEventListener('resize', zu);
window.addEventListener('keydown', e => {
  if (!offen) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); return zu(); }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault(); const L = [...offen.querySelectorAll('button')], i = L.indexOf(document.activeElement); L[(i + (e.key === 'ArrowDown' ? 1 : -1) + L.length) % L.length].focus();
}, true);
