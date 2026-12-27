// Board-Logik ohne Oberfläche. Jedes Verschieben einer Karte läuft durch verschieben() – hier hängen Zeitstempel,
// Abschlussdatum, Abgleich mit den Mietanfragen, Protokoll, Objektstatus und „Rückgängig“ dran.
import * as db from '../db.js';
import { toast, today, fullName, idFor, contactIdFor, daysBetween, addDays } from '../util.js';
import { PIPELINES, DEFAULT_PROB, sl } from '../consts.js';
import * as boards from '../boards.js';
import { ausVorgang } from '../portal.js';
import { telKern, nameKern, sicher } from '../abgleich.js';
import { lastContact } from '../ui.js';

// ---------- am Gerät gemerkt: offene Tabelle, Ansicht, Reihenfolge ----------
const LS = 'kre-board';
export const gemerkt = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
export const merken = p => { try { localStorage.setItem(LS, JSON.stringify({ ...gemerkt(), ...p })); } catch { /* egal */ } };

// ---------- Tabellen ----------
const hatKarten = k => db.all('deals').some(d => d.board === k);
/** sichtbare Tabellen; der alte „Einkauf“ bleibt sichtbar, solange noch Karten darin liegen und er nicht von Hand ausgeblendet wurde */
export const sichtbar = k => { const P = PIPELINES[k]; return !!P && (!P.alt || (boards.istStandard(k) && !db.get('boards', 'board-' + k) && hatKarten(k))); };
export const tabellen = () => boards.liste().filter(sichtbar);
export const istZu = (b, stage) => { const P = PIPELINES[b]; return !!P && !!stage && (stage === P.won || stage === P.lost); };
export const artFuer = b => b === 'miete' ? 'Interessent (Miete)' : b === 'vertrieb' ? 'Interessent (Kauf)' : b === 'akquise' ? 'Eigentümer' : db.get('boards', 'board-' + b)?.kategorie || 'Sonstige';
export const wahrsch = d => {
  if (d.wahrscheinlichkeit !== '' && d.wahrscheinlichkeit != null) return Number(d.wahrscheinlichkeit);
  const P = PIPELINES[d.board], s = boards.stufeVon(d), p = P?.probs?.[s];
  return p !== undefined && p !== '' ? Number(p) : s === P?.won ? 100 : s === P?.lost ? 0 : DEFAULT_PROB[s] ?? null;
};
const GRUENDE = { miete: ['Anderer Mieter gewählt', 'Kein Interesse mehr', 'Unterlagen fehlen', 'Nicht erreichbar', 'Passt nicht zur Wohnung'], vertrieb: ['Kein Interesse mehr', 'Finanzierung klappt nicht', 'Preis zu hoch', 'Anderes Objekt gekauft', 'Nicht erreichbar'] };
export const gruende = b => GRUENDE[b] || ['Kein Interesse mehr', 'Preis passt nicht', 'Anderer Anbieter', 'Nicht erreichbar'];

// ---------- Aufgaben einer Karte ----------
let idx = null; db.onChange(() => { idx = null; });
function index() {
  if (idx) return idx; idx = { deal: new Map(), kontakt: new Map() };
  const dazu = (m, k, t) => { if (!k) return; const L = m.get(k); if (L) L.push(t); else m.set(k, [t]); };
  for (const t of db.all('tasks')) if (!t.done) { dazu(idx.deal, t.dealId, t); if (!t.dealId) dazu(idx.kontakt, t.contactId, t); }
  return idx;
}
/** offene Aufgaben: direkt an der Karte oder allgemein beim Kontakt (früheste zuerst) */
export const aufgabenVon = d => [...(index().deal.get(d.id) || []), ...(d.contactId && index().kontakt.get(d.contactId) || [])].sort((a, b) => (a.faellig || '9999').localeCompare(b.faellig || '9999'));
export const naechsteAufgabe = d => aufgabenVon(d)[0] || null;
/** nächster Schritt: früheste Aufgabe, sonst der früher im Vorgang notierte Text – { text, faellig, task } */
export function schrittVon(d) {
  const t = naechsteAufgabe(d); if (t) return { text: (t.titel || '').replace(/^⚡ /, ''), faellig: t.faellig || '', task: t };
  return d.naechsterSchritt ? { text: d.naechsterSchritt, faellig: d.faellig || '', task: null } : null;
}
export const ruhigTage = d => { const lc = (d.contactId && lastContact(d.contactId)) || d.updated || d.created || ''; return lc ? daysBetween(lc.slice(0, 10), today()) : 0; };
export const ohneSchritt = d => boards.istOffen(d) && !schrittVon(d);
export const schrittUeber = d => { const s = boards.istOffen(d) && schrittVon(d); return !!s && !!s.faellig && s.faellig < today(); };
export const istRuhig = d => boards.istOffen(d) && ruhigTage(d) >= 14;
export const aufgabeAnlegen = (d, titel, faellig) => db.save('tasks', { titel, faellig, prio: 'normal', done: false, contactId: d.contactId || '', propertyId: d.propertyId || '', dealId: d.id });

// ---------- Reihenfolge in der Spalte ----------
// Ohne eigene Position steht das zuletzt Bewegte oben. Beim Ablegen bekommt die Karte einen Wert zwischen ihren Nachbarn.
const rangVon = d => typeof d.rang === 'number' && d.rangStufe === d.stage ? d.rang : -(Date.parse(d.stageAt || d.created || '') || 0);
export const nachRang = (a, b) => rangVon(a) - rangVon(b) || a.id.localeCompare(b.id);
/** L = Karten der Spalte ohne die gezogene, i = Ablageposition */
export async function rangFuer(L, i) {
  const a = L[i - 1], b = L[i];
  if (!a && !b) return -Date.now(); if (!a) return rangVon(b) - 1000; if (!b) return rangVon(a) + 1000;
  if (rangVon(b) - rangVon(a) > .01) return (rangVon(a) + rangVon(b)) / 2;
  const basis = rangVon(L[0]);   // gleiche Werte nebeneinander → Spalte einmal neu durchzählen
  for (let j = 0; j < L.length; j++) { const d = db.get('deals', L[j].id); await db.save('deals', { ...d, rang: basis + j * 1000, rangStufe: d.stage }); }
  return basis + (i - .5) * 1000;
}

// ---------- Karte ändern ----------
export async function aendern(id, patch) { const d = db.get('deals', id); return d ? db.save('deals', { ...d, ...patch }) : null; }
const kurz = p => (p.strasse || p.titel || '').trim();
export function autoTitel({ contactId, propertyId }) { const c = contactId && db.get('contacts', contactId), p = propertyId && db.get('properties', propertyId); return [c && fullName(c), p && kurz(p)].filter(Boolean).join(' – '); }
/** Kontakt/Objekt wechseln; ein automatisch gebildeter Titel zieht mit (Mietanfragen benennt der Anfragen-Abgleich selbst) */
export function verknuepfen(id, patch) {
  const d = db.get('deals', id); if (!d) return null; const neu = { ...d, ...patch };
  if (!d.anfrageId && d.titelAuto && d.titelAuto === d.titel) { const t = autoTitel(neu); if (t) patch = { ...patch, titel: t, titelAuto: t }; }
  if (patch.propertyId && !d.wert && d.board !== 'miete') { const p = db.get('properties', patch.propertyId); if (p?.preis && p.vermarktung !== 'Miete') patch = { ...patch, wert: p.preis }; }
  return aendern(id, patch);
}

// Karte und Reservierung am Objekt zusammenhalten (nur Kapitalanleger): nachfragen, nie von selbst reservieren oder auflösen.
// Die Dialoge aus objekte/vertrieb.js setzen Status, Frist und Protokoll selbst und finden die Karte schon in der richtigen Stufe vor.
const RES = ['Reservierung', 'Notartermin'];
async function reservierungFragen(alt, neu) {
  if (alt.board !== 'vertrieb' || !alt.contactId || !alt.propertyId) return;
  const p = db.get('properties', alt.propertyId); if (!p) return; const V = await import('../objekte/vertrieb.js');
  // Die Automation „Pipeline → Objektstatus“ setzt „Reserviert“ evtl. schon ohne Namen – dann fehlen Kontakt und Frist noch
  const r = V.reservierung(p), offen = !r || (p.status === 'Reserviert' && !p.reserviertFuer && (!r.contactId || r.contactId === neu.contactId));
  if (neu.board === 'vertrieb' && neu.stage === 'Reservierung' && alt.stage !== 'Notartermin' && offen && p.status !== 'Archiv') return V.reservierenDlg(p, neu.contactId);
  const bleibt = neu.board === 'vertrieb' && (RES.includes(neu.stage) || neu.stage === PIPELINES.vertrieb.won);
  if (!RES.includes(alt.stage) || bleibt || !['Reserviert', 'Notartermin'].includes(p.status)) return;
  if (p.reserviertFuer === alt.contactId) V.aufloesenDlg(p);
  else if (!p.reserviertFuer && !r.contactId) toast(`Objekt steht noch auf „${p.status}“`, '', { label: 'Auf „Aktiv“ setzen', fn: () => V.aufloesen(db.get('properties', p.id)) });
}
/** DIE Stelle zum Verschieben. Gibt eine Rückgängig-Funktion zurück (null, wenn nichts zu tun war).
 *  opt: board = in andere Tabelle, rang = Position in der Spalte, still = kein Hinweis */
export async function verschieben(karte, stage, { board, rang, still = false } = {}) {
  const d = karte && db.get('deals', karte.id || karte); if (!d) return null;
  const b = board || d.board, P = PIPELINES[b];
  if (!P || !P.stages.includes(stage)) { toast('Diese Stufe gibt es in der Tabelle nicht mehr', 'err'); return null; }
  const platz = rang === undefined ? { rang: '', rangStufe: '' } : { rang, rangStufe: stage };
  if (d.stage === stage && d.board === b) { if (rang !== undefined) await db.save('deals', { ...d, ...platz }); return null; }
  const vorher = { ...d }, anf = d.anfrageId && { ...(db.get('anfragen', d.anfrageId) || {}) }, stTasks = db.all('tasks').filter(t => !t.done && (t.auto || '').startsWith(`st:${d.id}:`)).map(t => ({ ...t }));
  const upd = { ...d, ...platz, board: b, stage, stageAt: new Date().toISOString(), closedAt: istZu(b, stage) ? today() : '' };
  if (stage !== P.lost && d.verlustGrund) upd.verlustGrund = '';
  if (b === 'vertrieb' && RES.includes(stage)) { if (d.board === b && !RES.includes(d.stage) && !istZu(b, d.stage)) upd.vorStufe = d.stage; } else if (d.vorStufe) upd.vorStufe = '';   // „Reservierung auflösen“ findet darüber zurück
  await db.save('deals', upd); await ausVorgang(upd);
  const eintrag = await db.log('system', `Vorgang „${d.titel}“: ${sl(d.stage, d.board)} → ${sl(stage, b)}${b !== d.board ? ` (Tabelle ${P.name})` : ''}`, { contactId: d.contactId, propertyId: d.propertyId, dealId: d.id });
  let frist = null, text = `→ ${sl(stage, b)}${b !== d.board ? ' · ' + P.name : ''}`, objekt = null;
  if (stage === P.won && d.propertyId) {
    const p = db.get('properties', d.propertyId), neu = b === 'akquise' && p?.status === 'Akquise' ? 'Vorbereitung' : b === 'vertrieb' && p && p.status !== 'Verkauft / Vermietet' ? 'Verkauft / Vermietet' : '';
    if (neu) {
      const mehr = b === 'vertrieb' ? { reserviertFuer: d.contactId || p.reserviertFuer || '', verkauftAm: today() } : {}, f = { status: p.status }; for (const k of Object.keys(mehr)) f[k] = p[k] ?? '';
      objekt = { id: p.id, alt: f, neu }; await db.save('properties', { ...p, ...mehr, status: neu }); text = b === 'vertrieb' ? '🎉 Abschluss – Objekt als verkauft markiert' : `Objekt auf „${neu}“ gesetzt`;
      const t = b === 'vertrieb' && db.get('tasks', idFor('res', p.id)); if (t && !t.done) { frist = { ...t }; await db.save('tasks', { ...t, done: true, doneAt: new Date().toISOString() }); }   // Erinnerung zum Fristende ist erledigt
    }
  }
  const zurueck = async () => {
    const j = db.get('deals', d.id); if (!j) return;
    const f = {}; for (const k of ['board', 'stage', 'stageAt', 'closedAt', 'verlustGrund', 'vorStufe', 'rang', 'rangStufe']) f[k] = vorher[k] ?? '';
    await db.save('deals', { ...j, ...f });
    if (anf?.id) { const a = db.get('anfragen', anf.id); if (a && a.status !== anf.status) await db.save('anfragen', { ...a, status: anf.status, statusAm: anf.statusAm || '' }); }
    if (objekt) { const p = db.get('properties', objekt.id); if (p?.status === objekt.neu) await db.save('properties', { ...p, ...objekt.alt }); }
    if (frist) await db.save('tasks', frist);
    for (const t of stTasks) if (db.get('tasks', t.id)?.done) await db.save('tasks', t);
    await db.del('activities', eintrag.id); await reservierungFragen(upd, { ...upd, ...f });
  };
  if (!still) { toast(text, '', { label: 'Rückgängig', fn: zurueck }); await reservierungFragen(d, upd); }
  return zurueck;
}
/** in eine andere Tabelle: gleichnamige Stufe, sonst die erste */
export const inTabelle = (d, b, still = false) => { const L = boards.board(b).stages, n = sl(d.stage, d.board); return verschieben(d, (L.find(s => s.key === d.stage || s.name === n) || L[0]).key, { board: b, still }); };

// ---------- neue Karte ----------
/** v: { board, stage, contactId, propertyId, titel, wert, … } – ohne Titel wird er aus Kontakt/Objekt gebildet */
export async function karteAnlegen(v) {
  const b = PIPELINES[v.board] ? v.board : 'vertrieb', P = PIPELINES[b], stage = P.stages.includes(v.stage) ? v.stage : P.stages[0], auto = autoTitel(v), titel = (v.titel || '').trim() || auto;
  const p = v.propertyId && db.get('properties', v.propertyId), wert = v.wert || (p && p.vermarktung !== 'Miete' && b !== 'miete' ? p.preis : '') || '';
  const d = await db.save('deals', { wahrscheinlichkeit: '', ...v, board: b, stage, titel, ...(auto && titel === auto ? { titelAuto: auto } : {}), wert, contactId: v.contactId || '', propertyId: v.propertyId || '', stageAt: new Date().toISOString(), closedAt: istZu(b, stage) ? today() : '' });
  const a = await db.log('system', `Vorgang „${titel}“ angelegt (${sl(stage, b)})`, { contactId: d.contactId, propertyId: d.propertyId, dealId: d.id });
  return { d, zurueck: async () => { for (const t of db.all('tasks').filter(t => t.dealId === d.id)) await db.del('tasks', t.id); await db.del('deals', d.id); await db.del('activities', a.id); } };
}
/** „Max Müller 0171 234567 max@web.de“ → Bestandteile */
export function zerlegen(q) {
  const email = /[^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+/.exec(q)?.[0] || '', o = q.replace(email, ' '), tel = (/(\+|0)[\d\s/()-]{5,}\d/.exec(o) || [''])[0].trim();
  const w = o.replace(tel, ' ').replace(/[,;]/g, ' ').replace(/\b(Herrn?|Frau)\b\.?/g, ' ').trim().split(/\s+/).filter(Boolean);
  return { email, tel, anrede: /\bFrau\b/.test(q) ? 'Frau' : /\bHerrn?\b/.test(q) ? 'Herr' : '', vorname: w.slice(0, -1).join(' '), nachname: w[w.length - 1] || '' };
}
export function kontaktSuche(q, max = 5) {
  const z = zerlegen(q), treffer = (z.email || z.tel) && sicher({ email: z.email, tel: z.tel }); if (treffer) return [treffer];
  const w = nameKern(q).split(' ').filter(Boolean), tel = telKern(q); if (!w.length && !tel) return [];
  const out = [];
  for (const c of db.all('contacts')) {
    if (tel && [c.mobil, c.tel].some(x => telKern(x).includes(tel))) { out.push([0, c]); continue; }
    const t = ' ' + nameKern([fullName(c), c.firma].join(' ')); if (w.length && w.every(x => t.includes(x))) out.push([(w.every(x => t.includes(' ' + x)) ? 1 : 2) + (c.status === 'Archiv' ? 5 : 0), c]);
  }
  return out.sort((a, b) => a[0] - b[0] || fullName(a[1]).localeCompare(fullName(b[1]), 'de')).slice(0, max).map(x => x[1]);
}
/** neuer Kontakt aus der Schnellzeile; gibt { c, zurueck } */
export async function kontaktAnlegen(q, board) {
  const z = zerlegen(q), id = z.email ? contactIdFor(z.email) : '', da = id && db.get('contacts', id); if (da) return { c: da, zurueck: async () => {} };
  const handy = /^(\+49|0049|0)\s*\(?1/.test(z.tel.replace('(0)', ''));
  const c = await db.save('contacts', { ...(id ? { id, created: new Date().toISOString() } : {}), anrede: z.anrede, vorname: z.vorname, nachname: z.nachname || z.email || z.tel, email: z.email, tel: handy ? '' : z.tel, mobil: handy ? z.tel : '', kategorie: artFuer(board), status: 'Aktiv' });
  const a = await db.log('system', 'Kontakt angelegt', { contactId: c.id });
  return { c, zurueck: async () => { if (!db.all('deals').some(d => d.contactId === c.id)) { for (const t of db.all('tasks').filter(t => t.contactId === c.id && t.auto)) await db.del('tasks', t.id); await db.del('contacts', c.id); await db.del('activities', a.id); } } };
}

// ---------- Werte ----------
/** „185.000 €“, „1.250,50“, „185000“ → Zahl ('' bleibt leer, Unsinn → null) */
export function zahl(s) {
  let t = String(s ?? '').replace(/[€\s\u00a0%]/g, ''); if (!t) return '';
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.'); else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return t === '' || isNaN(t) ? null : Number(t);
}
export const FELDTYPEN = [['text', 'Text'], ['zahl', 'Zahl'], ['datum', 'Datum'], ['auswahl', 'Auswahl'], ['janein', 'Ja / Nein']];
/** Anzeigewert eines eigenen Feldes */
export function feldWert(f, d) {
  const v = d.felder?.[f.key]; if (v === undefined || v === '' || v === null) return '';
  return f.typ === 'janein' ? (v ? 'Ja' : 'Nein') : f.typ === 'zahl' ? new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(v) : f.typ === 'datum' ? String(v).split('-').reverse().join('.') : String(v);
}
export const inTagen = n => addDays(today(), n);
