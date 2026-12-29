// Gemeinsames Rechnen mit Terminen: Uhrzeiten, Dauer, Überschneidungen, Arten, Erinnerungen.
// Datum und Uhrzeit sind immer Ortszeit („2026-03-29“, „14:30“) – so gibt es bei der Zeitumstellung nichts zu verschieben.
import * as db from '../db.js';
import { today, addDays, iso, fmtDate, fullName } from '../util.js';
import { adresse } from '../ui.js';

export const FARBE = { 'Besichtigung': '#c9a96e', 'Beratungsgespräch': '#5fa8d3', 'Notartermin': '#e06a5a', 'Übergabe': '#5bbf8a', 'Bewertungstermin': '#8a7bd8', 'Fotoshooting': '#e0a84a', 'Energieausweis / Gutachter': '#9aa36b', 'Sonstiges': '#7d7a74' };
export const farbe = e => FARBE[e.art] || FARBE.Sonstiges;
// Auswahl im Dialog: [Schlüssel, Anzeige, Zeichen, übliche Dauer]. „Telefonat“ ist keine eigene gespeicherte Art (art „Sonstiges“, Ort „Telefon“).
export const ARTEN = [['Besichtigung', 'Besichtigung', '🏠', 30], ['Beratungsgespräch', 'Beratung', '🤝', 60], ['Telefonat', 'Telefonat', '📞', 15], ['Notartermin', 'Notar', '✍️', 60], ['Übergabe', 'Übergabe', '🔑', 60], ['Bewertungstermin', 'Bewertung', '📐', 60], ['Fotoshooting', 'Fotos', '📷', 90], ['Energieausweis / Gutachter', 'Gutachter', '📋', 60], ['Sonstiges', 'Sonstiges', '•', 60]];
export const dauerFuer = art => (ARTEN.find(a => a[0] === art) || [, , , 60])[3];
export const DAUERN = [15, 30, 45, 60, 90, 120];

export const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], WTL = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const wtag = d => new Date(d + 'T12:00:00').getDay();
export const minuten = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
export const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const uhr = () => { const d = new Date(); return hhmm(d.getHours() * 60 + d.getMinutes()); };
export const tagName = d => { const t0 = today(); if (d === t0) return 'Heute'; if (d === addDays(t0, 1)) return 'Morgen'; if (d === addDays(t0, -1)) return 'Gestern'; return WTL[wtag(d)]; };
/** „Heute“, „Morgen“, „Mi 30.12.“ */
export const tagKurz = d => { const t0 = today(); return d === t0 ? 'Heute' : d === addDays(t0, 1) ? 'Morgen' : `${WT[wtag(d)]} ${+d.slice(8)}.${+d.slice(5, 7)}.`; };
export const dauerText = m => m < 60 ? `${m} Min.` : m % 60 === 0 ? `${m / 60} Std.` : m % 30 === 0 ? `${String(m / 60).replace('.', ',')} Std.` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} Std.`;
export const montag = d => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return iso(x); };

/** Beginn und Ende in Minuten seit Mitternacht. Endet ein Termin nach Mitternacht (z. B. aus Google), zählt er am Tag selbst bis 24 Uhr. */
export function spanne(e) {
  const s = minuten(e.start); if (!e.ende || e.ende === e.start) return [s, Math.min(1440, s + 30)];
  const en = minuten(e.ende); return [s, en < s ? 1440 : en];
}
export const ueberNacht = e => !!e.start && !!e.ende && e.ende < e.start;
export const istVorbei = e => { const t0 = today(); return e.datum < t0 || (e.datum === t0 && !!e.start && !ueberNacht(e) && (e.ende || e.start) <= uhr()); };

// ---------- Abgesagt ----------
/** Wofür eine Bestätigung oder Absage gilt – ändert sich Tag, Uhrzeit oder Ort, zählt sie nicht mehr (gleiche Formel im Server) */
export const gilt = e => [e.datum || '', e.start || '', e.ort || ''].join('|');
/** Der Kunde hat über den Bestätigungslink abgesagt: Der Termin bleibt grau sichtbar, zählt aber nirgends mehr mit */
export function abgesagt(e) { const id = e?.bestaetigung?.linkId, t = id && (db.get('linkstatus', id + ':s') || {}).termin; return !!t && !t.ja && t.fuer === gilt(e); }
/** alle Termine, die wirklich stattfinden sollen */
export const aktive = () => db.all('events').filter(e => !abgesagt(e));

/** Termine (mit Uhrzeit), die sich mit datum/start/dauer überschneiden – ohne den Termin selbst */
export function kollisionen({ datum, start, dauer = 30, id }) {
  if (!datum || !start) return [];
  const s = minuten(start), en = s + Math.max(5, dauer);
  return aktive().filter(e => e.id !== id && e.datum === datum && e.start).filter(e => { const [a, b] = spanne(e); return a < en && s < b; }).sort((a, b) => a.start.localeCompare(b.start));
}
/** Menge der IDs, die sich innerhalb einer Liste überschneiden */
export function konflikte(list) {
  const k = new Set(), t = list.filter(e => e.start && !abgesagt(e));
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) { const [a, b] = spanne(t[i]), [c, d] = spanne(t[j]); if (a < d && c < b) { k.add(t[i].id); k.add(t[j].id); } }
  return k;
}
/** nächste freie Zeit an einem Tag (im 30-Minuten-Raster, 8–20 Uhr) oder '' */
export function naechsteFreie(datum, dauer, ab = 8 * 60, id) {
  let m = Math.ceil(Math.max(ab, datum === today() ? minuten(uhr()) + 15 : 0) / 30) * 30;
  for (; m + dauer <= 20 * 60; m += 30) if (!kollisionen({ datum, start: hhmm(m), dauer, id }).length) return hhmm(m);
  return '';
}

// ---------- Erinnerungen ----------
// event.erinnerungen = [Minuten vor Beginn, …] (leer = keine), event.erinnerung = die kürzeste davon (-1 = keine).
// Fehlen beide Felder, gilt der Standard aus den Einstellungen (erinnerungStandard, sonst 30).
export const ERINNERUNG_WAHL = [[10, '10 Min.'], [30, '30 Min.'], [60, '1 Std.'], [120, '2 Std.'], [1440, '1 Tag']];
export const erinnerungStandard = () => { const s = db.settings().erinnerungStandard ?? 30; return (Array.isArray(s) ? s : [s]).map(Number).filter(x => x > 0); };
export function erinnerungen(e) {
  if (Array.isArray(e.erinnerungen)) return e.erinnerungen.map(Number).filter(x => x > 0).sort((a, b) => a - b);
  if (e.erinnerung != null && e.erinnerung !== '') return Number(e.erinnerung) > 0 ? [Number(e.erinnerung)] : [];
  return erinnerungStandard();
}
export const erinnerungFelder = L => { const x = [...new Set(L.map(Number))].sort((a, b) => a - b); return { erinnerungen: x, erinnerung: x.length ? x[0] : -1 }; };
export const minText = m => m >= 1440 ? (m === 1440 ? '1 Tag' : `${Math.round(m / 1440)} Tage`) : m >= 60 && m % 60 === 0 ? `${m / 60} Std.` : `${m} Min.`;
export const erinnerungText = e => { const L = erinnerungen(e); return L.length ? L.map(minText).join(' und ') + ' vorher' : 'keine'; };

// ---------- Titel und Ort ----------
export const FERN = ['Telefon', 'Video'];
export const telVon = c => (c && (c.mobil || c.tel)) || '';
export const telLink = n => 'tel:' + String(n || '').replace(/[^0-9+]/g, '');
/** Titel aus Art + Objekt + Kontakt, z. B. „Besichtigung Bahnhofstr. 4 – Julia Neumann“ */
export function autoTitel({ art, ort, contactId, propertyId }) {
  const c = contactId && db.get('contacts', contactId), p = propertyId && db.get('properties', propertyId);
  const name = !art || art === 'Sonstiges' ? (ort === 'Telefon' ? 'Telefonat' : ort === 'Video' ? 'Videogespräch' : 'Termin') : art === 'Telefonat' ? 'Telefonat' : art;
  return [name, p && name !== 'Telefonat' && name !== 'Videogespräch' ? p.strasse || p.titel : ''].filter(Boolean).join(' ') + (c ? ' – ' + fullName(c) : '');
}
/** Ort „Vor Ort“: Adresse vom Objekt, sonst vom Kontakt */
export function vorOrt({ contactId, propertyId }) {
  const p = propertyId && db.get('properties', propertyId), c = contactId && db.get('contacts', contactId);
  return (p && adresse(p)) || (c && c.strasse ? adresse(c) : '') || '';
}
export const istAdresse = ort => !!ort && !FERN.includes(ort) && !/^https?:/.test(ort);
export const routeLink = ort => 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(ort);
export const zeitText = e => `${tagKurz(e.datum)}${e.start ? ', ' + e.start + (e.ende && e.ende !== e.start ? '–' + e.ende : '') : ', ganztägig'}`;
export const datumLang = d => `${WTL[wtag(d)]}, ${fmtDate(d)}`;
