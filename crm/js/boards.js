// Eigene Tabellen (Boards) und Stufen der Pipeline.
// Die Standard-Tabellen stehen in consts.js. Änderungen (Umbenennen, neue Stufen, Reihenfolge, Farben, eigene Tabellen)
// liegen als Datensatz in der Sammlung „boards“ (id 'board-<key>') und werden hier in PIPELINES eingespielt – dadurch
// kennen Übersicht, Automationen, Statistik usw. sie automatisch.
// Ein Vorgang speichert den festen Schlüssel der Stufe (deal.stage). Umbenennen ändert nur den Anzeigenamen (sl(stage, board)).
import * as db from './db.js';
import { PIPELINES, STAGE_LABEL } from './consts.js';

const STD = JSON.parse(JSON.stringify(PIPELINES));
export const istStandard = k => !!STD[k];
export const FARBEN = ['#8b877f', '#5fa8d3', '#8a7bd8', '#c9a96e', '#e0a84a', '#e07a4a', '#5bbf8a', '#e06a5a'];
// Stufen, auf die Website-Import, Mietanfragen-Abgleich und Automationen fest zugreifen: umbenennen ja, löschen nein
const FEST = { vertrieb: ['Anfrage'], miete: ['Anfrage', 'Kontakt aufgenommen', 'Besichtigung', 'Zusage'], akquise: ['Neuer Lead'] };
export const istFest = (b, stage) => { const P = PIPELINES[b]; return !!P && (stage === P.won || stage === P.lost || (FEST[b] || []).includes(stage)); };

/** Vollständige Beschreibung einer Tabelle (für Anzeige und Bearbeiten) */
export function board(k) {
  const P = PIPELINES[k]; if (!P) return null;
  return { key: k, name: P.name, stages: P.stages.map(s => ({ key: s, name: (P.labels || {})[s] || STAGE_LABEL[s] || s, farbe: (P.farben || {})[s] || '', prob: (P.probs || {})[s] ?? '', fest: istFest(k, s) })), won: P.won, lost: P.lost, felder: P.felder || [], pos: P.pos ?? 99, versteckt: !!P.alt, standard: istStandard(k) };
}
export const liste = () => Object.keys(PIPELINES).sort((a, b) => (PIPELINES[a].pos ?? 99) - (PIPELINES[b].pos ?? 99));

let sig = null;
/** gespeicherte Tabellen in PIPELINES einspielen (nach jedem Datenwechsel; ohne Änderung kostet es nichts) */
export function anwenden() {
  const recs = db.all('boards') || [], neu = JSON.stringify(recs.map(r => [r.id, r.updated])); if (neu === sig) return; sig = neu;
  for (const k of Object.keys(PIPELINES)) if (!STD[k]) delete PIPELINES[k];
  Object.keys(STD).forEach((k, i) => { PIPELINES[k] = { ...JSON.parse(JSON.stringify(STD[k])), pos: i }; });
  for (const r of recs) {
    if (!r.key || !Array.isArray(r.stages) || !r.stages.length) continue;
    const keys = r.stages.map(s => s.key), alt = STD[r.key];
    // Schutz: feste Stufen der Standard-Tabellen gehen nie verloren, auch wenn ein Datensatz unvollständig ist
    if (alt) for (const s of [...(FEST[r.key] || []), alt.won, alt.lost]) if (!keys.includes(s)) keys.push(s);
    const map = f => Object.fromEntries(r.stages.filter(s => s[f] !== undefined && s[f] !== '').map(s => [s.key, s[f]]));
    PIPELINES[r.key] = { name: r.name || r.key, stages: keys, won: alt ? alt.won : r.won || '', lost: alt ? alt.lost : r.lost || '', alt: !!r.versteckt, labels: map('name'), farben: map('farbe'), probs: map('prob'), felder: r.felder || [], pos: r.pos ?? 99 };
  }
}
/** Tabelle speichern (neu oder geändert): { key?, name, stages:[{key?,name,farbe,prob}], won, lost, felder, pos, versteckt } */
export async function speichern(b) {
  const key = b.key || 'b' + Date.now().toString(36), belegt = new Set(b.stages.map(s => s.key).filter(Boolean));
  const stages = b.stages.map(s => { if (s.key) return s; let k = s.name.trim() || 'Stufe', n = 2; const basis = k; while (belegt.has(k)) k = `${basis} (${n++})`; belegt.add(k); return { ...s, key: k }; });
  const rolle = v => (v && (stages.find(s => s.key === v) || stages.find(s => s.name === v))?.key) || '';
  const rec = await db.save('boards', { ...(db.get('boards', 'board-' + key) || {}), id: 'board-' + key, key, name: (b.name || '').trim() || 'Neue Tabelle', stages: stages.map(({ key, name, farbe = '', prob = '' }) => ({ key, name: name.trim() || key, farbe, prob })), won: rolle(b.won), lost: rolle(b.lost), felder: b.felder || [], pos: b.pos ?? liste().length, versteckt: !!b.versteckt });
  sig = null; anwenden(); return rec;
}
export const vorgaenge = (k, stage) => db.all('deals').filter(d => d.board === k && (stage === undefined || d.stage === stage));
/** Stufe löschen; Karten darin wandern vorher in die angegebene Stufe */
export async function stufeLoeschen(k, stage, ziel) {
  if (istFest(k, stage)) throw new Error('Diese Stufe wird vom CRM gebraucht. Du kannst sie umbenennen.');
  const rest = board(k).stages.filter(s => s.key !== stage), z = rest.find(s => s.key === ziel) || rest[0];
  if (!z) throw new Error('Die letzte Stufe kann nicht gelöscht werden.');
  for (const d of vorgaenge(k, stage)) await db.save('deals', { ...d, stage: z.key, stageAt: new Date().toISOString() });
  return speichern({ ...board(k), stages: rest });
}
/** eigene Tabelle löschen (nur wenn leer; Standard-Tabellen nur ausblenden) */
export async function loeschen(k) {
  if (istStandard(k)) throw new Error('Standard-Tabellen lassen sich nur ausblenden.');
  if (vorgaenge(k).length) throw new Error('In der Tabelle liegen noch Karten.');
  await db.del('boards', 'board-' + k); sig = null; anwenden();
}
/** Karte ohne gültige Stufe (z. B. Stufe auf anderem Gerät gelöscht) → in die erste Stufe einsortiert anzeigen */
export const stufeVon = d => { const P = PIPELINES[d.board]; return !P ? d.stage : P.stages.includes(d.stage) ? d.stage : P.stages[0]; };
export const istOffen = d => { const P = PIPELINES[d.board]; return !!P && d.stage !== P.won && d.stage !== P.lost; };
db.onChange(anwenden);
