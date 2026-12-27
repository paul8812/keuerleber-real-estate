// Woche am Rechner: Termin mit der Maus auf andere Zeit/anderen Tag ziehen, am unteren Rand verlängern. Handy: Tag wischen.
import * as db from '../db.js';
import { hhmm, spanne, ueberNacht } from './zeit.js';
import { aendern } from './vorschau.js';

const R = 15;
export function bindeZiehen(root, { px, h0, h1 }) {
  const raster = [...root.querySelectorAll('.wraster')];
  root.querySelectorAll('.wraster .wev').forEach(b => b.addEventListener('pointerdown', ev => {
    if (ev.button !== 0 || ev.pointerType === 'touch') return;
    const e = db.get('events', b.dataset.ev); if (!e || ueberNacht(e)) return;
    const [s, en] = spanne(e), dauer = en - s, lang = !!ev.target.closest('.wgriff'), x0 = ev.clientX, y0 = ev.clientY, heim = b.closest('.wraster'), kopf = b.querySelector('b'), txt = kopf.textContent, alt = b.getAttribute('style');
    let aktiv = false, ziel = null;
    const bewegt = m => {
      if (!aktiv) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return; aktiv = true; b.classList.add('zieht'); b.setPointerCapture(ev.pointerId); document.body.classList.add('tz-aktiv'); }
      const dm = (m.clientY - y0) / px * 60;
      if (lang) { const n = Math.max(s + R, Math.min(h1 * 60, Math.round((en + dm) / R) * R)); ziel = { datum: e.datum, s, en: n }; b.style.height = (n - s) / 60 * px - 2 + 'px'; }
      else {
        const r = raster.find(x => { const q = x.getBoundingClientRect(); return m.clientX >= q.left && m.clientX < q.right; }) || heim, ns = Math.max(h0 * 60, Math.min(h1 * 60 - dauer, Math.round((s + dm) / R) * R));
        ziel = { datum: r.dataset.d, s: ns, en: ns + dauer }; b.style.top = (ns - h0 * 60) / 60 * px + 'px'; b.style.transform = `translateX(${r.getBoundingClientRect().left - heim.getBoundingClientRect().left}px)`;
      }
      kopf.textContent = `${hhmm(ziel.s)}–${hhmm(ziel.en)}`;
    };
    const zurueck = () => { b.setAttribute('style', alt); kopf.textContent = txt; b.classList.remove('zieht'); };
    const ende = abbruch => {
      window.removeEventListener('pointermove', bewegt); window.removeEventListener('pointerup', los); window.removeEventListener('pointercancel', weg); window.removeEventListener('keydown', esc, true); document.body.classList.remove('tz-aktiv');
      if (!aktiv) return;
      const schluck = c => { c.stopPropagation(); c.preventDefault(); }; window.addEventListener('click', schluck, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', schluck, true), 60);
      if (abbruch || !ziel || (ziel.datum === e.datum && ziel.s === s && ziel.en === en)) return zurueck();
      aendern(e.id, { datum: ziel.datum, start: hhmm(ziel.s), ende: ziel.en >= 1440 ? '23:59' : hhmm(ziel.en) }, lang ? 'Dauer geändert' : 'Termin verschoben');
    };
    const los = () => ende(false), weg = () => ende(true), esc = k => { if (k.key === 'Escape') { k.stopPropagation(); ende(true); } };
    window.addEventListener('pointermove', bewegt); window.addEventListener('pointerup', los); window.addEventListener('pointercancel', weg); window.addEventListener('keydown', esc, true);
  }));
}
/** Handy: auf dem Tag nach links/rechts wischen = nächster/voriger Tag */
export function bindeWischen(box, blaettern) {
  if (!box) return; let x = 0, y = 0, t = 0;
  box.addEventListener('touchstart', e => { x = e.touches[0].clientX; y = e.touches[0].clientY; t = Date.now(); }, { passive: true });
  box.addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2 && Date.now() - t < 700) blaettern(dx < 0 ? 1 : -1); }, { passive: true });
}
