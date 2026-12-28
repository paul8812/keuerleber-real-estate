// Steckplätze: Bausteine hängen ihre Karten in Kontaktseite, Übersicht und Objektseite ein, ohne dass diese sie kennen müssen.
// Jeder Baustein exportiert { kontakt?(c), uebersicht?(), objekt?(p) } → html`` oder '' und binden(ort, el, datensatz).
import * as ablauf from './ablauf/karten.js';
import * as mappe from './mappe/karten.js';
import * as wuensche from './wuensche.js';
import * as vergleich from './vergleich.js';

const TEILE = [wuensche, ablauf, mappe, vergleich];
const sicher = f => { try { return f(); } catch (e) { console.error(e); return ''; } };
export const stecker = (ort, ...d) => TEILE.map(t => sicher(() => String(t[ort]?.(...d) || ''))).join('');
export const steckerBinden = (ort, el, ...d) => TEILE.forEach(t => sicher(() => t.binden?.(ort, el, ...d)));
