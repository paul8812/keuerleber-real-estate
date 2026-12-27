// Normale Sprache verstehen: „Mo 14 Uhr Besichtigung Leopoldstraße mit Max Anleger“ → Termin,
// „morgen 9 Uhr Neumann anrufen wegen Finanzierung“ → Aufgabe. Läuft ohne KI und ohne Netz.
import * as db from '../db.js';
import { today, addDays, iso, fullName } from '../util.js';
import { adresse } from '../ui.js';
import { hhmm, minuten, uhr, wtag, montag, dauerFuer } from './zeit.js';

const TAG = { so: 0, sonntag: 0, mo: 1, montag: 1, di: 2, dienstag: 2, mi: 3, mittwoch: 3, do: 4, donnerstag: 4, fr: 5, freitag: 5, sa: 6, samstag: 6 };
const MONAT = { jan: 1, feb: 2, mär: 3, mar: 3, apr: 4, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, nov: 11, dez: 12 };
const ZAHL = { ein: 1, eine: 1, einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6 };
const zahl = s => ZAHL[s] ?? +s;
const flucht = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const gueltig = (y, m, d) => { const x = new Date(y, m - 1, d, 12); return x.getMonth() === m - 1 && x.getDate() === d ? iso(x) : ''; };

/** Datum, Uhrzeit und Dauer aus einem Text lösen. rest = Text ohne diese Angaben. */
export function datumZeit(text, basis = today()) {
  let t = ' ' + String(text || '').replace(/[,;](?=\s|$)/g, ' ').trim().replace(/\s+/g, ' ') + ' ', datum = '', start = '', ende = '', dauer = 0, m;
  const nimm = re => { const x = t.match(re); if (x) t = t.slice(0, x.index) + ' ' + t.slice(x.index + x[0].length); return x; };
  // --- in 2 Stunden / in 30 Minuten / in 3 Tagen / in zwei Wochen
  if ((m = nimm(/\sin\s+(\d+|einer|zwei|drei)\s*(minuten|min|stunden?|std)\.?\s/i))) {
    const d = new Date(Date.now() + zahl(m[1].toLowerCase()) * (/^min/i.test(m[2]) ? 1 : 60) * 60000); d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    datum = iso(d); start = hhmm(d.getHours() * 60 + d.getMinutes());
  } else if ((m = nimm(/\sin\s+(\d+|einem|einer|zwei|drei|vier|fünf|sechs)\s+(tag(?:en)?|wochen?|monat(?:en)?)\s/i))) {
    const n = zahl(m[1].toLowerCase());
    if (/^tag/i.test(m[2])) datum = addDays(basis, n); else if (/^woche/i.test(m[2])) datum = addDays(basis, n * 7);
    else { const [y, mo, d] = basis.split('-').map(Number), l = new Date(y, mo - 1 + n + 1, 0, 12); datum = iso(new Date(y, mo - 1 + n, Math.min(d, l.getDate()), 12)); }
  }
  // --- heute / morgen / übermorgen (nicht „am Morgen“)
  if (!datum && (m = nimm(/\s(übermorgen|morgen|heute)(?:\s+früh)?\s/i))) datum = addDays(basis, { heute: 0, morgen: 1, übermorgen: 2 }[m[1].toLowerCase()]);
  // --- 30.12. / 30.12.26 / 3. Januar (aber nicht „14.30 Uhr“ oder „um 10.10“)
  if (!datum) for (const x of t.matchAll(/(\s(?:am|bis|bis zum)?\s?)(\d{1,2})\.(\d{1,2})\.?(\d{4}|\d{2})?(?=\s)/gi)) {
    if (/\s(um|ab|von|gegen|bis)$/i.test(t.slice(0, x.index)) || /^\s*(uhr|-|–|bis)/i.test(t.slice(x.index + x[0].length))) continue;
    const y = x[4] ? (x[4].length === 2 ? 2000 + +x[4] : +x[4]) : +basis.slice(0, 4); let d = gueltig(y, +x[3], +x[2]); if (!d) continue;
    if (!x[4] && d < basis) d = gueltig(y + 1, +x[3], +x[2]);
    datum = d; t = t.slice(0, x.index) + ' ' + t.slice(x.index + x[0].length); break;
  }
  if (!datum && (m = t.match(/\s(?:am\s+)?(\d{1,2})\.\s*(jan|feb|mär|mar|apr|mai|jun|jul|aug|sep|okt|nov|dez)[a-zä]*\.?(?:\s+(20\d{2}))?(?=\s)/i))) {
    const y = m[3] ? +m[3] : +basis.slice(0, 4), mo = MONAT[m[2].toLowerCase()]; let d = gueltig(y, mo, +m[1]); if (d && !m[3] && d < basis) d = gueltig(y + 1, mo, +m[1]);
    if (d) { datum = d; t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length); }
  }
  // --- Wochentage; „Fr. Müller“ ist keine Freitags-Angabe, „so“ nur als eindeutiger Sonntag
  const wre = /\s(?:(?:am|bis|bis zum)\s+)?(nächste[nrs]?\s+|kommende[nrs]?\s+|diese[nrs]?\s+)?(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag|so|mo|di|mi|do|fr|sa)(\.?)(?=\s)/gi;
  for (const x of t.matchAll(wre)) {
    const w = x[2].toLowerCase(), nach = t.slice(x.index + x[0].length);
    if (w === 'fr' && x[3] && /^\s+(dr\.?\s+)?[A-ZÄÖÜ]/.test(nach)) continue;
    if (w.length === 2 && x[2][0] === x[2][0].toLowerCase() && !/^\s+(um\s+|ab\s+)?\d/.test(nach) && x.index > 0) continue;   // „mi“, „do“ klein geschrieben mitten im Satz
    if (w === 'so' && !/^\s+((um|ab|von)\s+)?\d/.test(nach) && !/am\s*so$/i.test(x[0])) continue;
    if (!datum) datum = addDays(basis, (TAG[w] - wtag(basis) + 7) % 7 || 7);
    t = t.slice(0, x.index) + ' ' + t.slice(x.index + x[0].length); break;
  }
  if (!datum && nimm(/\s(?:am\s+|bis\s+)?(?:ende der woche|wochenende)\s/i)) datum = addDays(montag(basis), wtag(basis) === 0 || wtag(basis) === 6 ? 11 : 4);
  if (!datum && nimm(/\s(?:nächste|kommende)\s+woche\s/i)) datum = addDays(montag(basis), 7);
  // --- Uhrzeit. Einstellige Stunden 1–6 ohne Zusatz meinen den Nachmittag (nachts gibt es keine Besichtigungen).
  const tz = nimm(/\s(?:am\s+)?(morgens|vormittags?|nachmittags?|abends?|nachts)\s/i)?.[1].toLowerCase() || '';
  const std = (h, roh = '') => { h = +h; if (/^0/.test(roh) || h > 12 || h === 0) return h; if (/^(nach|abend)/.test(tz) && h < 12) return h + 12; return h <= 6 && !/^(morgens|vormittag|nachts)/.test(tz) ? h + 12 : h; };
  const ok = (h, mi) => +h <= 24 && +(mi || 0) < 60;
  const V = '(?:(?:um|ab|von|gegen)\\s+)?';
  if ((m = t.match(new RegExp(`\\s${V}(\\d{1,2})(?:[:.](\\d{2}))?\\s*(?:uhr)?\\s*(?:-|–|bis)\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*(uhr)?(?=\\s)`, 'i'))) && ok(m[1], m[2]) && ok(m[3], m[4]) && (m[5] || m[2] || m[4] || /uhr|von/i.test(m[0]))) {
    start = hhmm(std(m[1], m[1]) * 60 + +(m[2] || 0)); ende = hhmm(std(m[3], m[3]) * 60 + +(m[4] || 0)); t = t.replace(m[0], ' ');
  } else if ((m = t.match(/\s(?:um\s+)?halb\s+(\d{1,2})(?:\s*uhr)?(?=\s)/i)) && ok(m[1])) { start = hhmm(std(m[1], m[1]) * 60 - 30); t = t.replace(m[0], ' '); }
  else if (((m = t.match(new RegExp(`\\s${V}(\\d{1,2})(?:[:.](\\d{2}))?\\s*uhr(?=\\s)`, 'i'))) || (m = t.match(new RegExp(`\\s${V}(\\d{1,2})[:.](\\d{2})(?=\\s)`, 'i'))) || (m = t.match(/\s(?:um|gegen|ab)\s+(\d{1,2})()(?=\s)/i)) || (m = t.match(/\s(\d{1,2})()\s?h(?=\s)/i)) && +m[1] >= 7) && ok(m[1], m[2])) {
    start = hhmm(std(m[1], m[1]) * 60 + +(m[2] || 0)); t = t.replace(m[0], ' ');
  }
  // --- Dauer
  if ((m = nimm(/\s(?:für\s+)?(\d+(?:[.,]\d+)?)\s*(?:h|std|stunden?)\.?\s/i))) dauer = Math.round(parseFloat(m[1].replace(',', '.')) * 60);
  else if ((m = nimm(/\s(?:für\s+)?(\d+)\s*(?:min|minuten)\.?\s/i))) dauer = +m[1];
  else if (nimm(/\s(?:für\s+)?(?:eine\s+)?halbe\s+stunde\s/i)) dauer = 30; else if (nimm(/\s(?:für\s+)?eine\s+stunde\s/i)) dauer = 60;
  if (start && ende && ende > start) dauer = minuten(ende) - minuten(start);
  return { datum, start, ende, dauer, rest: t.replace(/\s{2,}/g, ' ').trim() };
}

// ---------- Kontakt und Objekt im Text ----------
const norm = s => ' ' + String(s || '').toLowerCase().replace(/[^a-zäöüßéèáàóçğışñ0-9]+/g, ' ').trim() + ' ';
const WORTNAMEN = new Set(['kurz', 'lang', 'klein', 'gross', 'groß', 'neu', 'jung', 'alt', 'stark', 'kalt', 'bald', 'fest', 'gut', 'frei', 'roth', 'koch', 'bauer', 'vogel', 'sommer', 'winter', 'frühling', 'herbst', 'mai', 'bank', 'notar', 'haus', 'stein', 'berg', 'wolf', 'fuchs', 'schön', 'reich', 'weiß', 'braun', 'schwarz', 'grün', 'freitag', 'sonntag', 'kaiser', 'könig', 'richter', 'wegen', 'ende']);
/** { kontakt, moeglich } – kontakt nur, wenn eindeutig; sonst Vorschläge zum Antippen */
export function findeKontakt(text) {
  const n = norm(text), roh = ' ' + String(text || '').replace(/[^\p{L}0-9]+/gu, ' ') + ' ', L = db.all('contacts');
  const hat = name => { const x = norm(name); if (x.trim().length < 2 || !n.includes(x)) return false; const w = x.trim(); return !WORTNAMEN.has(w) || roh.includes(' ' + w[0].toUpperCase() + w.slice(1) + ' '); };
  let K = L.filter(c => c.nachname && hat(c.nachname)); if (!K.length) K = L.filter(c => c.firma && norm(c.firma).trim().length > 3 && hat(c.firma));
  const aktiv = K.filter(c => c.status !== 'Archiv'); if (aktiv.length) K = aktiv;
  const mitVor = K.filter(c => c.vorname && hat(c.vorname)); if (mitVor.length) K = mitVor;
  else if (K.length > 1) { const an = /\b(herrn?|hr\.?)\s/i.test(text) ? 'Herr' : /(\bfrau|\bfr\.)\s/i.test(text) ? 'Frau' : '', A = an ? K.filter(c => c.anrede === an) : []; if (A.length) K = A; }
  if (K.length === 1) return { kontakt: K[0], moeglich: [] };
  const neueste = X => X.slice().sort((a, b) => (b.updated || '').localeCompare(a.updated || '')).slice(0, 4);
  if (K.length) return { kontakt: null, moeglich: neueste(K) };
  return { kontakt: null, moeglich: neueste(L.filter(c => c.status !== 'Archiv' && c.vorname && c.vorname.length > 2 && roh.includes(' ' + c.vorname + ' '))) };
}
const strasse = s => norm(String(s || '').replace(/stra(ß|ss)e/gi, 'str').replace(/str\./gi, 'str ')).replace(/ str /g, 'str ');
export function findeObjekte(text, kontakt) {
  const n = strasse(text), P = db.all('properties').filter(p => p.status !== 'Archiv');
  const nr = P.filter(p => p.nr && norm(text).includes(norm(p.nr))); if (nr.length) return nr;
  const L = P.filter(p => { const s = strasse((p.strasse || '').replace(/\s*\d+\s*\w?$/, '')).trim(), kurz = s.replace(/str$/, '').trim(); return s.length > 3 && (n.includes(' ' + s) || (kurz.length > 4 && kurz !== s && n.includes(' ' + kurz))); });
  if (L.length < 2) return L;
  const genau = L.filter(p => n.includes(strasse(p.strasse))); let R = genau.length ? genau : L;
  if (R.length > 1 && kontakt) { const v = new Set(db.all('deals').filter(d => d.contactId === kontakt.id).map(d => d.propertyId)), x = R.filter(p => v.has(p.id)); if (x.length === 1) R = x; }
  return R;
}

const ART = [['Besichtigung', /besichtig\w*/i], ['Notartermin', /notar\w*/i], ['Beratungsgespräch', /beratung\w*|erstgespräch|kennenlern\w*/i], ['Übergabe', /übergabe|abnahme/i], ['Fotoshooting', /foto\w*|shooting|drohne\w*/i], ['Bewertungstermin', /bewertung\w*/i], ['Energieausweis / Gutachter', /gutacht\w*|energieausweis/i]];
const TEL = /(^|\s)(telefonat|telefontermin|telefonisch|telefonieren|telefon|anruf|anrufen|rückruf)(\s|$)/i, VIDEO = /(^|\s)(video|videocall|videogespräch|videokonferenz|zoom|teams|online-?termin)(\s|$)/i;

/** Termin aus einem Satz. Felder wie im Kalender gespeichert; `mehr` enthält, was wirklich im Text stand. */
export function parseTermin(text, basis = today()) {
  const z = datumZeit(text, basis); let t = ' ' + z.rest + ' ';
  const art = (ART.find(([, re]) => re.test(t)) || ['Sonstiges'])[0], fern = TEL.test(t) ? 'Telefon' : VIDEO.test(t) ? 'Video' : '';
  const { kontakt, moeglich } = findeKontakt(z.rest), objekte = findeObjekte(z.rest, kontakt), objekt = objekte.length === 1 ? objekte[0] : null;
  let datum = z.datum || basis; if (!z.datum && z.start && basis === today() && z.start < uhr()) datum = addDays(basis, 1);   // „9 Uhr …“ am Nachmittag meint morgen
  const dauer = z.dauer || dauerFuer(art === 'Sonstiges' && fern === 'Telefon' ? 'Telefonat' : art);
  if (kontakt) { const teil = n => `(?:\\s(?:mit|bei|für|von))?(?:\\s(?:herrn?|hr\\.?|frau|fr\\.))?(?:\\sdr\\.?)?\\s${n}(?=\\s)`; const v = kontakt.vorname && flucht(kontakt.vorname), nn = kontakt.nachname && flucht(kontakt.nachname);
    for (const x of [v && nn && `${v}\\s+${nn}`, nn && v && `${nn}\\s+${v}`, nn, !nn && kontakt.firma && flucht(kontakt.firma)]) if (x) t = t.replace(new RegExp(teil(x), 'i'), ' '); }
  let titel = t.replace(/\s{2,}/g, ' ').trim().replace(/\s+(mit|bei|für|in der|in|am|im|um)$/i, '').replace(/^(mit|bei|am|um)\s+/i, '').replace(/^(termin|neuer termin)\s*:\s*/i, '');
  // steht im Text mehr als Art und Straße? (sonst bildet der Dialog den Titel selbst)
  let kern = titel; for (const [, re] of ART) kern = kern.replace(re, ' '); kern = kern.replace(TEL, ' ').replace(VIDEO, ' ').replace(/(^|\s)(termin|in der|in|am|im|mit|zur|zum)(?=\s|$)/gi, ' ');
  if (objekt || objekte.length) kern = kern.replace(/[A-ZÄÖÜ][\wäöüß-]*(\s?stra(ß|ss)e|\s?str\.?)?(\s*\d+\s?\w?)?(?=\s|$)/gi, ' ');
  for (const c of moeglich) for (const n of [c.vorname, c.nachname]) if (n) kern = kern.replace(new RegExp('(^|\\s)(herrn?|frau)?\\s*' + flucht(n) + '(?=\\s|$)', 'i'), ' ');
  kern = kern.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!titel) titel = [art !== 'Sonstiges' ? art : 'Termin', objekt ? objekt.strasse : ''].filter(Boolean).join(' '); else titel = titel[0].toUpperCase() + titel.slice(1);
  if (kontakt) titel += ' – ' + fullName(kontakt);
  const adr = [...new Set(objekte.map(adresse))];
  return { titel, datum, start: z.start, ende: z.start ? hhmm(Math.min(1439, minuten(z.start) + dauer)) : '', art, contactId: kontakt?.id || '', propertyId: objekt?.id || '', ort: fern || (adr.length === 1 ? adr[0] : ''), erkannt: !!(z.datum || z.start),
    mehr: { datum: z.datum || (z.start ? datum : ''), dauer: z.dauer, kern, fern, kontakte: moeglich, objekte: objekte.length > 1 ? objekte : [] } };
}

/** Aufgabe aus einem Satz – der Wortlaut bleibt stehen, nur Datum, Uhrzeit und „dringend“ fallen heraus. */
export function parseAufgabe(text, basis = today()) {
  let s = ' ' + String(text || '').trim() + ' ', prio = 'normal', wiederholung = '';
  const nimm = re => { const y = re.test(s); if (y) s = s.replace(re, ' '); return y; };
  if (nimm(/\s(sehr\s+)?(dringend|wichtig|asap|sofort|prio\s*(hoch|1))[!:,]?(?=\s)/i) | nimm(/!+(?=\s*$)/)) prio = 'hoch'; else if (nimm(/\s(unwichtig|niedrige prio|bei gelegenheit)(?=\s)/i)) prio = 'niedrig';
  const ohne = nimm(/\s(irgendwann|ohne datum|ohne termin)(?=\s)/i) || (prio === 'niedrig' && /gelegenheit/i.test(text));
  for (const [re, w] of [[/\s(jeden tag|täglich)(?=\s)/i, 'daily'], [/\s(jede woche|wöchentlich)(?=\s)/i, 'weekly'], [/\s(jeden monat|monatlich)(?=\s)/i, 'monthly'], [/\s(jedes jahr|jährlich)(?=\s)/i, 'yearly']]) if (nimm(re)) wiederholung = w;
  if (/\sjeden\s+(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)/i.test(s)) { wiederholung = 'weekly'; s = s.replace(/\sjeden(?=\s)/i, ' '); }
  s = s.replace(/^\s*(aufgabe|todo|to-do|erinnerung)\s*:?\s+/i, ' ').replace(/^\s*erinnere?\s+mich\s+(bitte\s+)?(daran\s+)?/i, ' ');
  const z = datumZeit(s, basis), { kontakt, moeglich } = findeKontakt(z.rest), objekte = findeObjekte(z.rest, kontakt);
  let faellig = z.datum || (ohne ? '' : basis); if (!z.datum && z.start && basis === today() && z.start < uhr()) faellig = addDays(basis, 1);
  const titel = z.rest.replace(/^(an|dass ich)\s+/i, '').replace(/^[\s:,–-]+|[\s:,–-]+$/g, '');
  return { titel: titel ? titel[0].toUpperCase() + titel.slice(1) : '', faellig, zeit: z.start, prio, wiederholung, contactId: kontakt?.id || '', propertyId: objekte.length === 1 ? objekte[0].id : '', mehr: { datum: !!z.datum, kontakte: moeglich } };
}
