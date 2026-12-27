// Ziehen mit der Maus: Karten (mit Platzhalter an der Ablageposition) und ganze Stufen. Am Handy übernimmt das die Stufen-Auswahl auf der Karte.
import * as db from '../db.js';
import { verschieben, rangFuer } from './logik.js';
import { stufeVerschieben } from './verwalten.js';

let zieh = null, nachholen = null;
/** während des Ziehens nicht neu zeichnen (sonst verschwindet die Karte unter der Maus) – danach nachholen */
export function gesperrt(fn) { if (!zieh) return false; nachholen = fn; return true; }

export function ziehenAn(kanban, { board, karten, neu }) {
  const platz = document.createElement('div'); platz.className = 'dplatz';
  let raf = 0, mx = 0, my = 0;
  const rollen = () => {   // am Rand weiterscrollen
    if (!zieh) return; const r = kanban.getBoundingClientRect(), dx = mx < r.left + 70 ? -14 : mx > r.right - 70 ? 14 : 0; if (dx) kanban.scrollLeft += dx;
    const box = document.elementFromPoint(mx, my)?.closest?.('.cards'); if (box) { const b = box.getBoundingClientRect(); if (my < b.top + 40) box.scrollTop -= 9; else if (my > b.bottom - 40) box.scrollTop += 9; }
    raf = requestAnimationFrame(rollen);
  };
  const putz = () => { platz.remove(); kanban.querySelectorAll('.over,.vor,.nach').forEach(x => x.classList.remove('over', 'vor', 'nach')); };
  const ende = () => { cancelAnimationFrame(raf); putz(); kanban.querySelectorAll('.drag').forEach(x => x.classList.remove('drag')); zieh = null; const f = nachholen; nachholen = null; f && f(); };
  kanban.addEventListener('dragstart', e => {
    const k = e.target.closest?.('.deal'), h = !k && e.target.closest?.('.colh'); if (!k && !h) return;
    zieh = k ? { karte: k.dataset.id } : { stufe: h.closest('.col').dataset.stage };
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k ? k.dataset.id : ''); mx = e.clientX; my = e.clientY;
    if (k) platz.style.height = k.offsetHeight + 'px';
    setTimeout(() => zieh && (k || h.closest('.col')).classList.add('drag')); raf = requestAnimationFrame(rollen);
  });
  kanban.addEventListener('dragover', e => {
    if (!zieh) return; mx = e.clientX; my = e.clientY; const col = e.target.closest?.('.col'); if (!col) return;
    if (!col.dataset.stage) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    if (zieh.stufe) { putz(); if (col.dataset.stage !== zieh.stufe) { const r = col.getBoundingClientRect(); col.classList.add(e.clientX < r.left + r.width / 2 ? 'vor' : 'nach'); } return; }
    kanban.querySelectorAll('.over').forEach(x => x !== col && x.classList.remove('over')); col.classList.add('over');
    const box = col.querySelector('.cards'), K = [...box.querySelectorAll('.deal:not(.drag)')].filter(x => x.dataset.id !== zieh.karte), n = K.find(x => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    const vor = n || box.querySelector('.bmehr'); if (platz.parentElement !== box || platz.nextElementSibling !== (vor || null)) box.insertBefore(platz, vor || null);
  });
  kanban.addEventListener('dragleave', e => { if (!kanban.contains(e.relatedTarget)) putz(); });
  kanban.addEventListener('drop', async e => {
    if (!zieh) return; e.preventDefault(); const z = zieh, col = e.target.closest('.col'), ziel = col?.dataset.stage;
    let i = 0; for (let x = platz.previousElementSibling; x; x = x.previousElementSibling) if (x.matches('.deal') && x.dataset.id !== z.karte) i++;
    const vorne = col?.classList.contains('vor'), traf = platz.isConnected; nachholen = null; ende(); if (!ziel) return;
    if (z.stufe) {
      if (ziel === z.stufe) return; const S = [...kanban.querySelectorAll('.col[data-stage]')].map(c => c.dataset.stage), ohne = S.filter(s => s !== z.stufe);
      await stufeVerschieben(board, z.stufe, ohne.indexOf(ziel) + (vorne ? 0 : 1)); return neu();
    }
    const d = db.get('deals', z.karte); if (!d) return neu();
    const { liste, eigene } = karten(ziel), L = liste.filter(x => x.id !== d.id);
    if (eigene && traf) await verschieben(d, ziel, { rang: await rangFuer(L, Math.min(i, L.length)) }); else if (d.stage !== ziel) await verschieben(d, ziel);
    neu();
  });
  kanban.addEventListener('dragend', ende);
}
