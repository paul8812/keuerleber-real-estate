// Kapitalanleger-Leads im Eingang „Anfragen“: eigene Sammlung 'leads' (Mietanfragen liegen in 'anfragen').
// Bewusst getrennt: Geräte, auf denen noch eine ältere CRM-Version offen ist, kennen 'leads' nicht und fassen sie nicht an.
// Jeder Lead ist mit Kontakt (contactId) und Karte im Board (dealId) verbunden. Der angezeigte Stand denkt mit:
// Wer anruft, schreibt oder die Karte weiterschiebt, muss hier nichts mehr abhaken.
import { aktive } from '../termine/zeit.js';
import * as db from '../db.js';
import { today, addDays, fullName, uid, idFor } from '../util.js';
import { PIPELINES } from '../consts.js';
import { istOffen } from '../boards.js';
import { schritt, telFelder } from './person.js';

export const STATUS = {
  neu: { name: 'Neu', farbe: '#c9a96e' },
  versucht: { name: 'Nicht erreicht', farbe: '#e0a84a' },
  kontaktiert: { name: 'In Kontakt', farbe: '#5fa8d3' },
  termin: { name: 'Termin', farbe: '#b48ce0' },
  absage: { name: 'Kein Interesse', farbe: '#8b877f' },
  archiv: { name: 'Abgelegt', farbe: '#6f6b64' },
};
export const OFFEN = ['neu', 'versucht', 'kontaktiert'];
export const ERGEBNIS = {
  nichtErreicht: { name: 'Nicht erreicht', icon: '📵', status: 'versucht' },
  erreicht: { name: 'Erreicht', icon: '✅', status: 'kontaktiert' },
  absage: { name: 'Kein Interesse', icon: '✕', status: 'absage' },
};
export const istLead = a => a?.typ === 'lead';
export const alle = () => db.all('leads') || [];
const zeit = l => l.eingang || l.importiert || l.created || '';
/** Karte im Board zu diesem Lead (nach Löschen: eine andere offene Karte des Kontakts) */
export const karte = l => (l.dealId && db.get('deals', l.dealId)) || (l.contactId && offeneKarte(l.contactId)) || null;
/** offene Kapitalanleger-Karte eines Kontakts – auch in einer eigenen Tabelle, aber nicht Miete/Einkauf */
export const offeneKarte = cid => db.all('deals').filter(d => d.contactId === cid && !['miete', 'akquise'].includes(d.board) && istOffen(d)).sort((a, b) => (b.board === 'vertrieb') - (a.board === 'vertrieb') || (b.updated || '').localeCompare(a.updated || ''))[0];

// Kontaktversuche je Person, einmal je Datenstand berechnet: [{ zeit, erreicht }]
const WEGE = ['anruf', 'email', 'whatsapp', 'meeting', 'besichtigung'];
let ver = 0, idx = null, idxVer = -1; db.onChange(() => { ver++; });
function versuche(cid) {
  if (idxVer !== ver) {
    idx = new Map(); idxVer = ver;
    for (const a of db.all('activities')) if (a.contactId && WEGE.includes(a.art) && !a.eingehend && !/^mail-act-/.test(a.id || '')) { if (!idx.has(a.contactId)) idx.set(a.contactId, []); idx.get(a.contactId).push({ zeit: a.datum || '', erreicht: !/nicht erreicht|mailbox/i.test(a.text || '') }); }
  }
  return idx.get(cid) || [];
}
const reaktionen = l => l.contactId ? versuche(l.contactId).filter(v => v.zeit > zeit(l)) : [];
/** Stand des Leads: gespeichertes Ergebnis, ergänzt um Anrufe/Nachrichten im Verlauf und die Stufe der Karte */
export function stand(l) {
  const s = l.status || 'neu'; if (!['neu', 'versucht'].includes(s)) return s;
  const d = karte(l), P = d && PIPELINES[d.board];
  if (d && P && d.id === l.dealId && (d.stageAt || '') > zeit(l)) { if (d.stage === P.lost) return 'absage'; if (d.stage === P.won) return 'archiv'; if (P.stages.indexOf(d.stage) > 0) return /beratung|termin|besichtigung/i.test(d.stage) ? 'termin' : 'kontaktiert'; }
  const R = reaktionen(l).filter(r => r.zeit > (l.statusAm || ''));
  return R.some(r => r.erreicht) ? 'kontaktiert' : R.length ? 'versucht' : s;
}
/** Eine Person = ein Eintrag: neueste Anfrage vorn, frühere darunter. [{ l, frueher, s }] – neueste zuerst */
export function gruppen() {
  const m = new Map();
  for (const l of alle()) { const k = l.contactId || l.id; if (!m.has(k)) m.set(k, []); m.get(k).push(l); }
  return [...m.values()].map(L => { L.sort((a, b) => zeit(b).localeCompare(zeit(a))); return { id: L[0].id, l: L[0], frueher: L.slice(1), s: stand(L[0]), eingang: zeit(L[0]) }; }).sort((a, b) => b.eingang.localeCompare(a.eingang));
}
export const offene = () => gruppen().filter(g => OFFEN.includes(g.s));
export const neuAnzahl = () => gruppen().filter(g => g.s === 'neu').length;

export function dauer(ms) {
  const m = Math.max(0, Math.round(ms / 60000)); if (m < 1) return 'unter 1 Min'; if (m < 60) return m + ' Min';
  const h = Math.floor(m / 60); if (h < 24) return h + ' Std'; const t = Math.round(h / 24); return t === 1 ? '1 Tag' : t + ' Tagen';
}
export const vorZeit = ts => { const ms = Date.now() - Date.parse(ts); return isNaN(ms) ? '' : ms < 6e4 ? 'gerade eben' : 'vor ' + dauer(ms); };
/** Zeit bis zur ersten Reaktion der letzten 30 Tage (Median in ms) – null ohne Daten */
export function reaktion() {
  const ab = new Date(Date.now() - 30 * 864e5).toISOString(), W = [];
  for (const l of alle()) if (zeit(l) > ab) { const r = [...reaktionen(l).map(v => v.zeit), ...(l.versuche || []).map(v => v.zeit)].sort()[0]; if (r) W.push(Date.parse(r) - Date.parse(zeit(l))); }
  W.sort((a, b) => a - b); return W.length ? W[Math.floor(W.length / 2)] : null;
}
/** Nächster Schritt mit der Person: anstehender Termin oder früheste offene Aufgabe */
export function naechster(l) {
  if (!l.contactId) return null;
  const e = aktive().filter(x => x.contactId === l.contactId && x.datum >= today()).sort((a, b) => (a.datum + (a.start || '')).localeCompare(b.datum + (b.start || '')))[0]; if (e) return { art: 'termin', r: e };
  const T = db.all('tasks').filter(t => !t.done && t.contactId === l.contactId && !/^sp:/.test(t.auto || '')).sort((a, b) => (/^lead-wv:/.test(b.auto || '') - /^lead-wv:/.test(a.auto || '')) || (a.faellig || '9').localeCompare(b.faellig || '9'))[0];
  return T ? { art: 'aufgabe', r: T } : null;
}
// Aufgaben, die mit einem Kontaktversuch erledigt sind (Rückruf, Erstkontakt, „Anfrage beantworten“, frühere Wiedervorlage)
const RUECKRUF = /^(ni|mail|wa|lead-wv):/;
export const rueckrufAufgaben = cid => db.all('tasks').filter(t => !t.done && t.contactId === cid && RUECKRUF.test(t.auto || ''));

/** Ergebnis festhalten. tage = Wiedervorlage bei „nicht erreicht“. Liefert { zurueck, wann } */
export async function ergebnis(g, art, { tage = 1 } = {}) {
  const E = ERGEBNIS[art], s = schritt(), jetzt = new Date().toISOString(), l = db.get('leads', g.l.id) || g.l, cid = l.contactId || '', wann = art === 'nichtErreicht' ? addDays(today(), tage) : '';
  const n = (cid && db.get('contacts', cid) && fullName(db.get('contacts', cid))) || l.name || l.email;
  if (cid) await s.save('activities', { id: idFor('lead-versuch', uid()), art: art === 'absage' ? 'notiz' : 'anruf', text: art === 'erreicht' ? '✅ Erreicht' : art === 'absage' ? '✕ Kein Interesse' : '📵 Nicht erreicht', datum: jetzt, contactId: cid, dealId: l.dealId || '' });
  for (const t of cid ? rueckrufAufgaben(cid) : []) await s.save('tasks', { ...t, done: true, doneAt: jetzt });
  if (wann) await s.save('tasks', { id: idFor('lead-wv', l.id + jetzt), titel: `📞 Erneut anrufen: ${n}${l.tel ? ' · ' + l.tel : ''}`, faellig: wann, prio: 'hoch', done: false, auto: 'lead-wv:' + l.id, contactId: cid, dealId: l.dealId || '' });
  for (const x of [l, ...g.frueher.filter(f => OFFEN.includes(f.status || 'neu')).map(f => db.get('leads', f.id) || f)]) {
    const st = art === 'nichtErreicht' && stand(x) === 'kontaktiert' ? 'kontaktiert' : E.status;
    await s.save('leads', { ...x, status: st, statusAm: jetzt, ...(x === l ? { versuche: [...(l.versuche || []), { zeit: jetzt, art }] } : {}) });
  }
  const d = karte(l), P = d && PIPELINES[d.board];
  if (art === 'absage' && d && P?.lost && P.stages.indexOf(d.stage) <= 1) await s.save('deals', { ...d, stage: P.lost, stageAt: jetzt, closedAt: today() });   // weiter fortgeschrittene Karten bleiben, die verschiebst du selbst
  return { zurueck: () => s.zurueck(), wann };
}
/** Status direkt setzen (Ablegen, wieder öffnen, Termin geplant) */
export async function setzen(g, status) {
  const s = schritt(), jetzt = new Date().toISOString();
  for (const x of [g.l, ...g.frueher.filter(f => OFFEN.includes(f.status || 'neu'))]) await s.save('leads', { ...(db.get('leads', x.id) || x), status, statusAm: jetzt });
  if (!OFFEN.includes(status) && g.l.contactId) for (const t of rueckrufAufgaben(g.l.contactId)) await s.save('tasks', { ...t, done: true, doneAt: jetzt });
  const d = karte(g.l); if (status === 'termin' && d?.board === 'vertrieb' && d.stage === 'Anfrage' && PIPELINES.vertrieb.stages.includes('Beratungsgespräch')) await s.save('deals', { ...d, stage: 'Beratungsgespräch', stageAt: jetzt });
  return () => s.zurueck();
}
/** Kontakt anlegen oder Kontakt eines anderen zuordnen, wenn der Lead keinen (mehr) hat */
export const kontaktVorlage = l => ({ ...(l.name ? { vorname: l.name.split(/\s+/).slice(0, -1).join(' '), nachname: l.name.split(/\s+/).pop() } : {}), email: l.email || '', ...telFelder(l.tel), kategorie: 'Interessent (Kauf)', quelle: l.kanal || 'Website' });
/** Rang wie beim Ziehen auf dem Board (board/logik.js): kleinster Wert = oben in der Spalte */
export const nachOben = d => ({ rang: -Date.now(), rangStufe: d.stage });
/** Karte sicherstellen: offene Karte bekommt die neue Anfrage und rückt nach oben, sonst entsteht eine neue */
export async function karteSichern(cid, neu, s = db) {
  const jetzt = new Date().toISOString(), da = offeneKarte(cid);
  if (da) return { d: await s.save('deals', { ...da, angefragtAm: neu.angefragtAm || jetzt, ...nachOben(da) }), neu: false };
  return { d: await s.save('deals', { board: 'vertrieb', stage: 'Anfrage', stageAt: jetzt, contactId: cid, ...neu }), neu: true };
}
