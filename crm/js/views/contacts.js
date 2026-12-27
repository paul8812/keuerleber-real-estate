// Kontakte: Liste und Kontaktseite. Die Bausteine liegen unter js/kontakte/ (liste, detail, schnell, verlauf, felder, dialoge, import, daten).
import { overview, vorfiltern } from '../kontakte/liste.js';
import { detail } from '../kontakte/detail.js';

/** #/kontakte · #/kontakte/<id> · #/kontakte/~nachfassen (vorgefiltert, z. B. von der Übersicht) */
export function render(el, id) {
  if (id && id[0] === '~') { vorfiltern(id.slice(1)); history.replaceState(null, '', '#/kontakte'); window._lastHash = '#/kontakte'; return overview(el); }
  id ? detail(el, id) : overview(el);
}
