// Objektfelder an einer Stelle: Beschriftung, Einheit, Reiter, Anzeige und Einlesen – genutzt vom Formular,
// vom direkten Bearbeiten auf der Objektseite und von den Listen. Dazu Kennzahlen, fehlende Angaben, Häuser und Titel-Vorschlag.
import * as db from '../db.js';
import { eur, eur2, num, pct, fmtDate, today, fullName } from '../util.js';
import { OBJEKT_ARTEN, OBJEKT_STATUS, ENERGIE_KLASSEN, HEIZUNG } from '../consts.js';

export const WEB_AN = () => !!db.settings().websiteObjekte;
const leer = v => v === '' || v == null;
const zahl = v => leer(v) || isNaN(v) ? null : Number(v);

// t: text · zahl · datum · wahl · janein · lang · kontakt;  e = Einheit, dez = Punkt ist immer Dezimalpunkt, roh = ohne Tausenderpunkt
export const FELDER = {
  titel: { l: 'Titel / Bezeichnung', t: 'text' }, vermarktung: { l: 'Kauf oder Miete', t: 'wahl', o: ['Kauf', 'Miete'], pflicht: 1 }, art: { l: 'Objektart', t: 'wahl', o: OBJEKT_ARTEN, pflicht: 1 }, status: { l: 'Status', t: 'wahl', o: OBJEKT_STATUS, pflicht: 1 },
  strasse: { l: 'Straße / Nr.', t: 'text' }, plz: { l: 'PLZ', t: 'text', im: 'numeric' }, ort: { l: 'Ort', t: 'text' },
  haus: { l: 'Haus / Projekt', t: 'text', ph: 'z. B. Bahnhofstr. 4' }, einheit: { l: 'Wohnungs-Nr.', t: 'text', ph: 'z. B. WE 3' }, etage: { l: 'Lage im Haus', t: 'text', ph: 'z. B. 2. OG links' },
  flaeche: { l: 'Wohnfläche', t: 'zahl', e: 'm²' }, zimmer: { l: 'Zimmer', t: 'zahl', dez: 1 }, bad: { l: 'Bäder', t: 'zahl', dez: 1 }, stellplaetze: { l: 'Stellplätze', t: 'zahl' }, grundstueck: { l: 'Grundstück', t: 'zahl', e: 'm²' }, baujahr: { l: 'Baujahr', t: 'zahl', roh: 1 },
  preis: { l: 'Kaufpreis', lm: 'Kaltmiete / Monat', t: 'zahl', e: '€' }, kalkMiete: { l: 'Kaltmiete / Monat', t: 'zahl', e: '€' }, mieteJahr: { l: 'Ist-Jahresmiete', t: 'zahl', e: '€' }, hausgeld: { l: 'Hausgeld gesamt / Monat', t: 'zahl', e: '€' }, kalkHg: { l: 'davon nicht umlagefähig', t: 'zahl', e: '€' },
  kalkAfa: { l: 'AfA-Satz', t: 'zahl', e: '%', dez: 1 }, kalkGeb: { l: 'Gebäudeanteil', t: 'zahl', e: '%', dez: 1 }, kalkGutachten: { l: 'Restnutzungsdauer-Gutachten liegt vor', t: 'janein' },
  heizung: { l: 'Heizung', t: 'wahl', o: HEIZUNG }, eArt: { l: 'Art des Ausweises', t: 'wahl', o: ['Energiebedarfsausweis', 'Energieverbrauchsausweis'] }, eKlasse: { l: 'Energieklasse', t: 'wahl', o: ENERGIE_KLASSEN }, eWert: { l: 'Kennwert', t: 'zahl', e: 'kWh/m²a', dez: 1 },
  energieAusgestellt: { l: 'Ausweis ausgestellt am', t: 'datum' }, energiePrimaer: { l: 'Primärenergiebedarf', t: 'zahl', e: 'kWh/m²a', dez: 1 },
  eGueltig: { l: 'Ausweis gültig bis', t: 'datum' }, eTraeger: { l: 'Energieträger', t: 'text', ph: 'z. B. Erdgas, Heizöl EL' }, eBaujahr: { l: 'Baujahr laut Ausweis', t: 'text' },
  beschreibung: { l: 'Objektbeschreibung', t: 'lang', z: 5 }, ausstattung: { l: 'Ausstattung (ein Punkt pro Zeile)', t: 'lang', z: 4 }, lage: { l: 'Lagebeschreibung', t: 'lang', z: 3 }, bilder: { l: 'Fotos (eine Adresse pro Zeile, erstes = Titelbild)', t: 'lang', z: 3 },
  eigentuemerId: { l: 'Verkäufer / Bauträger', lm: 'Vermieter / Eigentümer', t: 'kontakt', kat: 'Bauträger / Verkäufer' }, verwalterId: { l: 'Hausverwaltung', t: 'kontakt', kat: 'Partner / Dienstleister' }, mieterId: { l: 'Mieter', t: 'kontakt', kat: 'Mieter' }, notarId: { l: 'Notar', t: 'kontakt', kat: 'Notar' },
  verguetung: { l: 'Deine Vergütung (netto)', t: 'zahl', e: '€' }, alleinauftrag: { l: 'Exklusiver Vertrieb', t: 'janein' }, auftragVon: { l: 'Vertriebsvereinbarung ab', t: 'datum' }, auftragBis: { l: 'Vertriebsvereinbarung bis', t: 'datum' }, eingestelltAm: { l: 'Online seit', t: 'datum' }, notiz: { l: 'Interne Notiz', t: 'lang', z: 4 },
  finanzierungAm: { l: 'Finanzierung bestätigt am', t: 'datum' }, reserviertAm: { l: 'Reserviert am', t: 'datum' }, reserviertBis: { l: 'Reserviert bis', t: 'datum' }, verkauftAm: { l: 'Abgeschlossen am', t: 'datum' },
};
export const REITER = [
  ['basis', 'Basis', ['titel', 'vermarktung', 'status', 'art', 'zimmer', 'flaeche', 'strasse', 'plz', 'ort', 'etage', 'haus', 'einheit', 'baujahr', 'bad', 'stellplaetze', 'grundstueck']],
  ['zahlen', 'Zahlen & Rendite', ['preis', 'kalkMiete', 'mieteJahr', 'hausgeld', 'kalkHg', 'kalkAfa', 'kalkGeb', 'kalkGutachten']],
  ['energie', 'Energie', ['heizung', 'eTraeger', 'eKlasse', 'eWert', 'eArt', 'energieAusgestellt', 'eGueltig', 'energiePrimaer', 'eBaujahr']],
  ['texte', 'Beschreibung & Bilder', ['beschreibung', 'ausstattung', 'lage', 'bilder']],
  ['vertrieb', 'Vertrieb', ['eigentuemerId', 'verwalterId', 'mieterId', 'notarId', 'verguetung', 'auftragVon', 'auftragBis', 'alleinauftrag', 'eingestelltAm', 'notiz']],
];
export const reiterVon = k => REITER.find(r => r[2].includes(k))?.[0] || (k.startsWith('web') || k === 'mailId' ? 'website' : 'basis');
export const label = (k, p) => (p?.vermarktung === 'Miete' && FELDER[k].lm) || FELDER[k].l;

/** „185.000“, „70,6“, „1.234,50 €“ → Zahl; '' bei leer; null, wenn es keine Zahl ist */
export function lies(text, f = {}) {
  let s = String(text ?? '').replace(/[€%\s\u00a0]|m²|kWh\/m²a/g, ''); if (!s) return '';
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (!f.dez && /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}
/** Wert zum Hineinschreiben in ein Eingabefeld */
export const eingabe = (k, v) => { const f = FELDER[k]; return leer(v) ? '' : f?.t === 'zahl' && !isNaN(v) ? (f.roh ? String(v) : num(v, 2)) : String(v); };
/** Eingabe eines Feldes prüfen: { ok, v } */
export function pruefe(k, roh) { const f = FELDER[k]; if (f.t !== 'zahl') return { ok: true, v: typeof roh === 'string' ? roh.trim() : roh }; const v = lies(roh, f); return { ok: v !== null, v }; }
/** Wert zum Anzeigen; leer = '' */
export function zeige(p, k) {
  const f = FELDER[k], v = p[k];
  if (f.t === 'janein') return v ? 'ja' : 'nein';
  if (leer(v)) return '';
  if (f.t === 'zahl') return f.e === '€' ? (Number.isInteger(Number(v)) ? eur(v) : eur2(v)) : f.roh ? String(v) : num(v, 2) + (f.e ? (f.e === '%' ? ' %' : ' ' + f.e) : '');
  if (f.t === 'datum') return fmtDate(v);
  if (f.t === 'kontakt') { const c = db.get('contacts', v); return c ? fullName(c) : ''; }
  return String(v);
}

// ---------- Kennzahlen (fehlt etwas, bleibt die Zahl null → „–“) ----------
export const istKauf = p => p.vermarktung !== 'Miete';
export const vorbei = p => ['Verkauft / Vermietet', 'Archiv'].includes(p.status);
/** Kaltmiete im Monat: Monatsfeld, sonst Ist-Jahresmiete / 12; bei Mietobjekten der Preis */
export const miete = p => !istKauf(p) ? zahl(p.preis) || null : zahl(p.kalkMiete) || (zahl(p.mieteJahr) ? Number(p.mieteJahr) / 12 : null);
export function kennzahlen(p) {
  const preis = zahl(p.preis) || null, fl = zahl(p.flaeche) || null, m = miete(p), hg = zahl(p.kalkHg), kauf = istKauf(p);
  return { preis, miete: m, hg, m2: preis && fl ? preis / fl : null, mieteM2: m && fl ? m / fl : null, brutto: kauf && preis && m ? m * 12 / preis * 100 : null, faktor: kauf && preis && m ? preis / (m * 12) : null, nachHg: kauf && preis && m && hg !== null ? (m - hg) * 12 / preis * 100 : null };
}
export const verguetung = p => Number(p.verguetung) || (istKauf(p) ? Number(db.settings().verguetung) || 8000 : 0);

// ---------- Fehlende Angaben ----------
export const mehrfach = p => ['Mehrfamilienhaus', 'Wohn- & Geschäftshaus'].includes(p.art);
export function fehlt(p) {
  if (vorbei(p)) return [];
  const L = [], f = (k, t) => { if (leer(p[k]) || p[k] === 0) L.push([k, t]); }, wohnen = !['Grundstück', 'Garage / Stellplatz'].includes(p.art);
  f('preis', istKauf(p) ? 'Kaufpreis' : 'Kaltmiete'); f('strasse', 'Straße'); f('ort', 'Ort');
  if (wohnen) { f('flaeche', 'Wohnfläche'); if (!mehrfach(p)) f('zimmer', 'Zimmer'); f('baujahr', 'Baujahr'); }
  if (istKauf(p) && wohnen && p.art !== 'Einfamilienhaus') { if (!miete(p)) L.push([mehrfach(p) ? 'mieteJahr' : 'kalkMiete', 'Miete']); if (p.art === 'Eigentumswohnung' && leer(p.kalkHg)) L.push(['kalkHg', 'Hausgeld (nicht umlagefähig)']); }
  if (wohnen) { if (leer(p.eWert) && !p.eKlasse) L.push(['eWert', 'Energieausweis']); else if (p.eGueltig && p.eGueltig < today()) L.push(['eGueltig', 'Energieausweis abgelaufen']); }
  if (!p.bildIntern && !String(p.bilder || '').trim()) L.push(['bild', 'Bild']);
  if (!p.eigentuemerId || !db.get('contacts', p.eigentuemerId)) L.push(['eigentuemerId', istKauf(p) ? 'Verkäufer' : 'Vermieter']);
  return L;
}

// ---------- Titel-Vorschlag (steht im Exposé und ggf. auf der Website → bewusst ohne Straße) ----------
export function titelVorschlag(v) {
  const zi = zahl(v.zimmer), was = v.art === 'Eigentumswohnung' || !v.art ? (zi ? `${num(zi, 1)}-Zimmer-Wohnung` : 'Wohnung') : v.art;
  return [was + (v.ort ? ` in ${v.ort}` : ''), v.einheit, v.etage].filter(Boolean).join(', ');
}

// ---------- Häuser ----------
const norm = s => String(s || '').toLowerCase().replace(/straße|strasse/g, 'str').replace(/str\./g, 'str').replace(/[^a-z0-9äöüß]+/g, ' ').trim();
export const hausKey = s => norm(s);
const etageRang = p => { const e = String(p.etage || '').toLowerCase(); return /ug|kg|souterrain/.test(e) ? -1 : /eg|erdg|parterre/.test(e) ? 0 : /dg|dach/.test(e) ? 90 : Number((e.match(/(\d+)\s*\.?\s*(og|stock|etage|ober)?/) || [])[1]) || 50; };
export const hausSort = (a, b) => (a.einheit && b.einheit ? a.einheit.localeCompare(b.einheit, 'de', { numeric: true }) : 0) || etageRang(a) - etageRang(b) || (a.etage || '').localeCompare(b.etage || '', 'de', { numeric: true }) || (a.nr || '').localeCompare(b.nr || '');
export const einheiten = key => db.all('properties').filter(p => p.haus && hausKey(p.haus) === key).sort(hausSort);
export function haeuser() {
  const m = new Map();
  for (const p of db.all('properties')) { const k = p.haus && hausKey(p.haus); if (!k) continue; if (!m.has(k)) m.set(k, { key: k, name: p.haus.trim(), L: [] }); m.get(k).L.push(p); }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
}
export const hausLink = p => '#/objekte/haus~' + encodeURIComponent(hausKey(p.haus));
/** andere Objekte an derselben Adresse */
export const gleicheAdresse = (p, ausser = p.id) => !norm(p.strasse) || !/\d/.test(p.strasse) ? [] : db.all('properties').filter(x => x.id !== ausser && norm(x.strasse) === norm(p.strasse) && (!p.ort || !x.ort || norm(x.ort) === norm(p.ort)) && x.status !== 'Archiv');
/** mehrere Objekte an einer Adresse, die noch nicht als Haus zusammengefasst sind */
export function hausVorschlaege() {
  const weg = new Set(), out = [];
  for (const p of db.all('properties')) { if (weg.has(p.id) || p.haus || p.status === 'Archiv') continue; const L = gleicheAdresse(p).filter(x => !x.haus); if (!L.length) continue; [p, ...L].forEach(x => weg.add(x.id)); out.push({ name: p.strasse.trim(), L: [p, ...L] }); }
  return out;
}
// Was alle Wohnungen eines Hauses gemeinsam haben (wird beim Duplizieren und „für alle ändern“ genutzt)
export const HAUS_FELDER = ['strasse', 'plz', 'ort', 'baujahr', 'heizung', 'eTraeger', 'eKlasse', 'eWert', 'eArt', 'energieAusgestellt', 'eGueltig', 'energiePrimaer', 'eBaujahr', 'eigentuemerId', 'verwalterId', 'notarId', 'verguetung', 'alleinauftrag', 'auftragVon', 'auftragBis', 'kalkAfa', 'kalkGeb', 'kalkGutachten', 'lage'];
export const gemeinsames = p => Object.fromEntries([...HAUS_FELDER, 'vermarktung', 'art'].filter(k => !leer(p[k])).map(k => [k, p[k]]));
// Website bleibt für neue Objekte aus, Teaser (ohne Preis/Adresse) an – auch wenn der Website-Reiter ausgeblendet ist
export const NEU = () => ({ vermarktung: 'Kauf', art: 'Eigentumswohnung', status: 'Vorbereitung', webOnline: false, webTeaser: true, webTeaserBilder: 4 });

export const bildVon = p => { const b = p.bildIntern || String(p.bilder || '').split('\n')[0].trim(); return b.startsWith('objektbilder/') ? '../' + b : b; };
export const kurz = p => [p.einheit, p.etage].filter(Boolean).join(' · ') || p.titel || p.nr;
export const p1 = v => v == null ? '–' : pct(v, 1), e0 = v => v == null ? '–' : eur(v), e2 = v => v == null ? '–' : Number.isInteger(v) ? eur(v) : eur2(v);
