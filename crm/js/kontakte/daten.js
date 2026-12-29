// Kontakte: alle Datenschritte an einer Stelle (anlegen, ergänzen, ändern, Karten, Beziehungen, zusammenführen, löschen).
// Jede Funktion, die etwas ändert, gibt ein „zurueck()“ für „Rückgängig“ mit.
import * as db from '../db.js';
import { today, addDays, fullName, contactIdFor, idFor } from '../util.js';
import { istOffen } from '../boards.js';
import { karteAnlegen as karteNeu } from '../board/logik.js';
import { finde, telKern, mailKern, nameKern, VERWEISE } from '../abgleich.js';
import { istMobil } from './zerlegen.js';

const kopie = x => JSON.parse(JSON.stringify(x));
const gleich = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

// ---------------------------------------------------------------- Nummern & Adressen
export const nummern = c => { const s = new Set(); return [c.mobil, c.tel, ...(c.telefone || [])].filter(t => { const k = telKern(t); if (!t || (k && s.has(k))) return false; s.add(k); return true; }); };
export const emailsVon = c => { const s = new Set(); return [c.email, ...(c.emails || [])].filter(m => { const k = mailKern(m); if (!k || s.has(k)) return false; s.add(k); return true; }); };
export const wahl = t => String(t || '').replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
/**
 * Zusatz-Adressen für den Server-Mailabgleich spiegeln: Er kennt je Kontakt „email“ und „email2“ und legt unbekannte
 * Absender unter contactIdFor(adresse) an. Die Adresse, aus der die eigene id entstanden ist, muss deshalb immer in einem
 * der beiden Felder stehen – sonst würde der Abgleich diesen Kontakt als „neu“ überschreiben.
 */
export function mitMails(neu, alt = {}) {
  const alle = [neu.email, ...(neu.emails || []), alt.email, alt.email2, neu.email2, ...(alt.emails || [])].map(mailKern).filter(Boolean);
  const haupt = mailKern(neu.email), stamm = neu.id && alle.find(m => contactIdFor(m) === neu.id), extra = (neu.emails || []).map(mailKern).filter(m => m && m !== haupt);
  const zweite = stamm && stamm !== haupt ? stamm : extra[0] || '';
  const r = { ...neu, emails: [...new Set(extra)] };
  if (zweite || r.email2) r.email2 = zweite;
  if (!r.emails.length && !neu.emails && !alt.emails) delete r.emails;
  return r;
}

// ---------------------------------------------------------------- Ändern
/** einzelne Felder ändern; immer auf dem aktuellen Stand, damit nichts anderes überschrieben wird */
export async function aendern(id, patch) {
  const alt = db.get('contacts', id); if (!alt) return null;
  const p = { ...patch }, vor = {};
  if (Object.keys(p).some(k => k.startsWith('inv_') && k !== 'inv_datum')) p.inv_datum = today();
  let neu = { ...alt, ...p }; if ('email' in p || 'emails' in p) neu = mitMails(neu, alt);
  for (const k of new Set([...Object.keys(alt), ...Object.keys(neu)])) if (k !== 'updated' && !gleich(alt[k], neu[k])) vor[k] = alt[k];
  if (!Object.keys(vor).length) return null;
  await db.save('contacts', neu);
  return { rec: neu, zurueck: async () => { const j = db.get('contacts', id); if (j) await db.save('contacts', { ...j, ...vor }); } };
}
/** Was käme beim Ergänzen neu dazu? Nur Leeres füllen, Abweichendes als Zusatz – vorhandene Angaben bleiben. */
export function ergaenzung(c, n) {
  const p = {}, neu = [];
  for (const [k, l] of [['anrede', 'Anrede'], ['vorname', 'Vorname'], ['nachname', 'Nachname'], ['firma', 'Firma'], ['strasse', 'Straße'], ['plz', 'PLZ'], ['ort', 'Ort'], ['quelle', 'Quelle'], ['geburtstag', 'Geburtstag'], ['followup', 'Wiedervorlage']]) if (n[k] && !c[k] && !(k === 'vorname' && c.nachname && nameKern(c.nachname) !== nameKern(n.nachname)) && !(k === 'anrede' && c.nachname && n.nachname && nameKern(c.nachname) !== nameKern(n.nachname))) { p[k] = n[k]; neu.push(l); }
  const T = nummern(c).map(telKern), M = emailsVon(c).map(mailKern), zus = [...(c.telefone || [])], zm = [...(c.emails || [])];
  for (const t of nummern(n)) { const k = telKern(t); if (!k || T.includes(k)) continue; T.push(k); const f = istMobil(t) ? 'mobil' : 'tel'; if (!c[f] && !p[f]) p[f] = t; else { zus.push(t); p.telefone = zus; } neu.push(t); }
  for (const m of emailsVon(n)) { const k = mailKern(m); if (M.includes(k)) continue; M.push(k); if (!c.email && !p.email) p.email = k; else { zm.push(k); p.emails = zm; } neu.push(k); }
  const tg = tags(n).filter(t => !tags(c).some(x => x.toLowerCase() === t.toLowerCase())); if (tg.length) { p.tags = [...tags(c), ...tg].join(', '); neu.push('Tags'); }
  if (n.notiz && !(c.notiz || '').includes(n.notiz)) { p.notiz = [c.notiz, n.notiz].filter(Boolean).join('\n\n'); neu.push('Notiz'); }
  if (n.dsgvo && !c.dsgvo) p.dsgvo = true;
  if (c.status === 'Archiv') { p.status = 'Aktiv'; neu.push('aus dem Archiv geholt'); }
  return { patch: p, neu };
}
export const tags = c => String(c.tags || '').split(/[,;]/).map(s => s.trim()).filter(Boolean);
export const alleTags = () => { const m = new Map(); for (const c of db.all('contacts')) for (const t of tags(c)) { const k = t.toLowerCase(); m.set(k, [t, (m.get(k)?.[1] || 0) + 1]); } return [...m.values()].sort((a, b) => b[1] - a[1]).map(x => x[0]); };

// ---------------------------------------------------------------- Karten (Vorgänge) in Tabellen
// Verschieben und Anlegen laufen über die Pipeline-Logik (board/logik.js), damit überall dasselbe passiert
export async function karteAnlegen(c, board, stage) { const r = await karteNeu({ board, stage, contactId: c.id }); return { deal: r.d, zurueck: r.zurueck }; }

// ---------------------------------------------------------------- Anlegen
export const SCHRITTE = [['', 'Keiner', null], ['heute', 'Heute anrufen', 0], ['1', 'Morgen anrufen', 1], ['3', 'In 3 Tagen', 3], ['7', 'In 1 Woche', 7]];
export async function schrittAnlegen(c, tage, titel) {
  // Schlüssel „ni:“ = die Erstkontakt-Aufgabe der Automation: so entsteht sie nicht zusätzlich ein zweites Mal
  const neuK = (c.kategorie || '').startsWith('Interessent') && !db.all('tasks').some(t => t.auto === 'ni:' + c.id);
  const t = { titel: `${titel || (tage <= 1 ? 'Anrufen' : 'Nachfassen')}: ${fullName(c)}`, faellig: addDays(today(), tage), prio: tage <= 1 ? 'hoch' : 'normal', contactId: c.id, done: false };
  return db.save('tasks', neuK ? { ...t, id: idFor('auto', 'ni:' + c.id), auto: 'ni:' + c.id } : t);
}
/** neuen Kontakt speichern. Mit E-Mail bekommt er dieselbe feste id wie beim Mail-Abgleich – schreibt die Person später, entsteht kein Doppel. */
export async function anlegen(daten, { board = '', schritt = '', text = 'Kontakt angelegt' } = {}) {
  const mailId = daten.email ? contactIdFor(daten.email) : '', r = { status: 'Aktiv', ...daten, email: String(daten.email || '').trim() };
  for (const k of ['telefone', 'emails']) if (!(r[k] || []).length) delete r[k];
  if (!r.id && mailId && !db.get('contacts', mailId)) r.id = mailId; else if (!r.id) delete r.id;
  const c = await db.save('contacts', mitMails(r)); const zur = [];
  const l = await db.log('system', text, { contactId: c.id }); zur.push(() => db.del('activities', l.id));
  const s = SCHRITTE.find(x => x[0] === schritt); if (s && s[2] !== null) { const t = await schrittAnlegen(c, s[2]); zur.push(() => db.del('tasks', t.id)); }
  if (board) { const k = await karteAnlegen(c, board); if (k) zur.push(k.zurueck); }
  return { rec: c, zurueck: async () => { for (const f of zur) await f(); await db.del('contacts', c.id); } };
}

// ---------------------------------------------------------------- Beziehungen (einmal gespeichert, auf beiden Seiten sichtbar)
export const BEZIEHUNGEN = [['Ehepartner/in', 'Ehepartner/in'], ['Partner/in', 'Partner/in'], ['Elternteil', 'Kind'], ['Kind', 'Elternteil'], ['Geschwister', 'Geschwister'], ['Geschäftspartner/in', 'Geschäftspartner/in'], ['Steuerberater/in', 'Mandant/in (Steuer)'], ['Bank / Finanzierer', 'Finanzierungskunde'], ['Notar/in', 'Mandant/in (Notar)'], ['Tippgeber/in', 'Empfohlen'], ['Ansprechpartner/in', 'Gehört zu'], ['Sonstige Verbindung', 'Sonstige Verbindung']];
const umkehr = a => BEZIEHUNGEN.find(b => b[0] === a)?.[1] || BEZIEHUNGEN.find(b => b[1] === a)?.[0] || a;
/** [{ c, art, von }] – art = was c für diese Person ist; von = Kontakt, bei dem der Eintrag gespeichert ist */
export function beziehungen(id) {
  const out = [], da = new Set(), dazu = (oid, art, von) => { const c = db.get('contacts', oid); if (!c || oid === id || da.has(oid + art)) return; da.add(oid + art); out.push({ c, art, von }); };
  for (const b of db.get('contacts', id)?.beziehungen || []) dazu(b.id, b.art, id);
  for (const c of db.all('contacts')) if (c.id !== id) for (const b of c.beziehungen || []) if (b.id === id) dazu(c.id, umkehr(b.art), c.id);
  return out;
}
export async function beziehungLoesen(id, andere) {
  for (const [a, b] of [[id, andere], [andere, id]]) { const c = db.get('contacts', a); if (c?.beziehungen?.some(x => x.id === b)) await db.save('contacts', { ...c, beziehungen: c.beziehungen.filter(x => x.id !== b) }); }
}

// ---------------------------------------------------------------- Verknüpfungen (auch verschachtelte)
const TIEF = [['rechnungen', r => r.eingabe ? ['contactId', 'kaeuferId'].filter(k => r.eingabe[k]).map(k => ['eingabe', k]) : []], ['links', r => Object.keys(r.gaeste || {}).map(k => ['gaeste', k, 'contactId'])], ['contacts', r => (r.beziehungen || []).map((_, i) => ['beziehungen', i, 'id'])]];
const lies = (r, p) => p.reduce((o, k) => o?.[k], r);
const setze = (r, p, v) => { const n = kopie(r); let o = n; for (const k of p.slice(0, -1)) o = o[k]; o[p[p.length - 1]] = v; return n; };
/** alle Stellen, die auf einen Kontakt zeigen: [{ col, id, pfad }] */
export function alleVerweise(cid) {
  const out = [];
  for (const [col, f] of VERWEISE) for (const r of db.all(col) || []) if (r[f] === cid) out.push({ col, id: r.id, pfad: [f] });
  for (const [col, g] of TIEF) for (const r of db.all(col) || []) for (const p of g(r)) if (lies(r, p) === cid) out.push({ col, id: r.id, pfad: p });
  return out;
}
const NAMEN = { deals: ['Karte', 'Karten'], tasks: ['Aufgabe', 'Aufgaben'], events: ['Termin', 'Termine'], activities: ['Verlaufseintrag', 'Verlaufseinträge'], mails: ['E-Mail', 'E-Mails'], anfragen: ['Anfrage', 'Anfragen'], leads: ['Anfrage', 'Anfragen'], properties: ['Objekt', 'Objekte'], rechnungen: ['Rechnung', 'Rechnungen'], links: ['Kundenlink', 'Kundenlinks'], angebote: ['Angebot', 'Angebote'], fahrten: ['Fahrt', 'Fahrten'], exposes: ['Exposé', 'Exposés'], buchungen: ['Buchung', 'Buchungen'], contacts: ['Beziehung', 'Beziehungen'] };
export function zaehle(vw) {
  const m = new Map(); for (const v of vw) { if (!m.has(v.col)) m.set(v.col, new Set()); m.get(v.col).add(v.id); }
  return [...m].map(([k, s]) => `${s.size} ${(NAMEN[k] || [k, k])[s.size === 1 ? 0 : 1]}`);
}
/** Verknüpfungen, die beim Löschen verloren gingen (der reine „angelegt“-Eintrag zählt nicht) */
export const wichtigeVerweise = cid => alleVerweise(cid).filter(v => v.col !== 'activities' || db.get('activities', v.id)?.art !== 'system');

// ---------------------------------------------------------------- Dubletten
const paar = (a, b) => [a.id, b.id].sort().join('|');
export const keinDoppel = (a, b) => (a.keinDoppel || []).includes(b.id) || (b.keinDoppel || []).includes(a.id);
/** alle möglichen Doppel als Paare, sichere (gleiche Nummer/E-Mail) zuerst */
export function doppel() {
  const g = new Map(), add = (k, c, grund) => { if (!k) return; const x = g.get(k); if (x) x.L.push(c); else g.set(k, { grund, L: [c] }); };
  for (const c of db.all('contacts')) {
    for (const m of emailsVon(c)) add('m' + mailKern(m), c, 'gleiche E-Mail'); for (const t of nummern(c)) if (telKern(t)) add('t' + telKern(t), c, 'gleiche Nummer');
    const n = nameKern(fullName(c)); if (n.includes(' ')) add('n' + n, c, 'gleicher Name');
  }
  const P = new Map();
  for (const { grund, L } of g.values()) for (let i = 1; i < L.length; i++) { const [a, b] = [L[0], L[i]]; if (a.id === b.id || keinDoppel(a, b)) continue; const k = paar(a, b), x = P.get(k); if (x) { if (!x.gruende.includes(grund)) x.gruende.push(grund); } else P.set(k, { a, b, gruende: [grund] }); }
  return [...P.values()].map(p => ({ ...p, sicher: p.gruende.some(x => x !== 'gleicher Name') })).sort((x, y) => y.sicher - x.sicher || y.gruende.length - x.gruende.length);
}
export function doppelZu(c) {
  const T = new Map(); const dazu = L => { for (const t of L) if (!T.has(t.c.id) && !keinDoppel(c, t.c)) T.set(t.c.id, t); };
  dazu(finde({ email: c.email, tel: c.tel, mobil: c.mobil, name: fullName(c), ausser: c.id }));
  for (const m of c.emails || []) dazu(finde({ email: m, ausser: c.id })); for (const t of c.telefone || []) dazu(finde({ tel: t, ausser: c.id }));
  return [...T.values()];
}
export async function alsVerschiedenMerken(a, b) { await db.save('contacts', { ...db.get('contacts', a.id), keinDoppel: [...new Set([...(a.keinDoppel || []), b.id])] });
  for (const t of db.all('tasks').filter(t => !t.done && /^du:/.test(t.auto || '') && t.auto.includes(a.id) && t.auto.includes(b.id))) await db.save('tasks', { ...t, done: true, doneAt: new Date().toISOString() });
}

// ---------------------------------------------------------------- Zusammenführen
export const ausMail = c => !!c.id && emailsVon(c).concat(c.email2 || []).some(m => contactIdFor(m) === c.id);
/** Welcher Datensatz bleibt? Der mit der id aus der E-Mail-Adresse (sonst legt der Mail-Abgleich ihn neu an), sonst der mit mehr Verknüpfungen */
export function bleibt(a, b) { const x = ausMail(a), y = ausMail(b); if (x !== y) return x ? a : b; return alleVerweise(b.id).length > alleVerweise(a.id).length ? b : a; }
/** b in a zusammenführen (Datensätze oder ids). a bleibt und geht vor; felder = abweichend gewählte Werte; alles andere Neue kommt automatisch dazu.
 *  → { rec, log, zurueck() } */
export async function zusammenfuehren(a, b, felder = {}) {
  a = db.get('contacts', a?.id || a); b = db.get('contacts', b?.id || b); if (!a || !b || a.id === b.id) throw new Error('Kontakt nicht mehr vorhanden');
  // Automatisch angelegte Website-Karte von b, noch unberührt am Anfang, und a hat schon eine offene in derselben Tabelle → entfällt
  const karten = [], umzug = [];
  for (const d of db.all('deals').filter(d => d.contactId === b.id && d.stage === 'Anfrage' && /^wa-deal-/.test(d.id))) {
    const da = db.all('deals').find(x => x.contactId === a.id && x.board === d.board && istOffen(x)); if (!da) continue;
    for (const col of ['anfragen', 'leads', 'tasks', 'activities']) for (const r of db.all(col).filter(x => x.dealId === d.id)) { umzug.push({ col, id: r.id, alt: d.id, neu: da.id }); await db.save(col, { ...r, dealId: da.id }); }
    karten.push(kopie(d)); await db.del('deals', d.id);
  }
  const refs = alleVerweise(b.id), alteB = kopie(b), alteA = kopie(a);
  let neu = { ...kopie(b), ...Object.fromEntries(Object.entries(kopie(a)).filter(([, v]) => v !== '' && v != null && v !== false)), ...felder, id: a.id };
  const T = nummern(neu).slice(0, 0), haupt = [neu.mobil, neu.tel].map(telKern).filter(Boolean);
  for (const t of [...nummern(a), ...nummern(b)]) { const k = telKern(t); if (!haupt.includes(k) && !T.some(x => telKern(x) === k)) T.push(t); }
  const M = [...new Set([...emailsVon(a), ...emailsVon(b)].map(mailKern))].filter(m => m !== mailKern(neu.email));
  neu.telefone = T; neu.emails = M; if (!T.length) delete neu.telefone;
  neu.tags = [...new Map([...tags(a), ...tags(b)].map(t => [t.toLowerCase(), t])).values()].join(', '); if (!neu.tags && a.tags === undefined) delete neu.tags;
  neu.beziehungen = [...(a.beziehungen || []), ...(b.beziehungen || [])].filter((x, i, L) => x.id !== a.id && x.id !== b.id && L.findIndex(y => y.id === x.id) === i); if (!neu.beziehungen.length) delete neu.beziehungen;
  neu.objekte = [...new Set([...(a.objekte || []), ...(b.objekte || [])])]; if (!neu.objekte.length) delete neu.objekte;
  neu.keinDoppel = [...new Set([...(a.keinDoppel || []), ...(b.keinDoppel || [])])].filter(x => x !== a.id && x !== b.id); if (!neu.keinDoppel.length) delete neu.keinDoppel;
  neu.created = [a.created, b.created].filter(Boolean).sort()[0] || a.created; neu.status = 'status' in felder ? felder.status : [a.status, b.status].includes('Aktiv') ? 'Aktiv' : a.status || b.status;
  neu.dsgvo = 'dsgvo' in felder ? felder.dsgvo : !!(a.dsgvo || b.dsgvo); neu.sp_aktiv = !!(a.sp_aktiv || b.sp_aktiv);
  neu = mitMails(neu, { email: a.email, email2: a.email2 });
  await db.save('contacts', neu);
  // Kunden-Nr. auf bereits geschriebenen Rechnungen bleibt, wie sie gedruckt wurde
  for (const r of db.all('rechnungen').filter(x => x.contactId === b.id && !x.kundenNr)) await db.save('rechnungen', { ...r, kundenNr: b.id.slice(0, 8).toUpperCase() });
  for (const v of refs) { if (v.id === b.id || v.id === a.id) continue; const r = db.get(v.col, v.id); if (r) await db.save(v.col, setze(r, v.pfad, a.id)); }
  const pruef = db.all('tasks').filter(t => !t.done && /^du:/.test(t.auto || '') && t.auto.includes(a.id) && t.auto.includes(b.id));
  for (const t of pruef) await db.save('tasks', { ...t, done: true, doneAt: new Date().toISOString() });
  const wo = id => db.get('leads', id) ? 'leads' : 'anfragen', frage = [...db.all('leads'), ...db.all('anfragen')].filter(x => x.doppelt && [a.id, b.id].includes(x.contactId === b.id ? a.id : x.contactId) && [a.id, b.id].includes(x.doppelt)).map(x => [x.id, x.doppelt]);   // „Gleiche Person?“ ist damit beantwortet
  for (const [id] of frage) await db.save(wo(id), { ...db.get(wo(id), id), doppelt: '' });
  const diff = {}; for (const k of new Set([...Object.keys(alteA), ...Object.keys(neu)])) if (k !== 'updated' && !gleich(alteA[k], neu[k])) diff[k] = [alteA[k] ?? null, neu[k] ?? null];
  const weg = Object.entries(alteB).filter(([k, v]) => v && ['string', 'number'].includes(typeof v) && !['id', 'created', 'updated', 'status', 'tags', 'kategorie', 'notiz', 'email2'].includes(k) && v !== neu[k] && ![...(neu.telefone || []), ...(neu.emails || [])].includes(v)).map(([, v]) => v);
  const log = await db.log('system', `Zusammengeführt mit „${fullName(alteB)}“ (${zaehle(refs).join(', ') || 'keine Verknüpfungen'} übernommen)${weg.length ? ' · nicht übernommen: ' + weg.join(' · ') : ''}`, { contactId: a.id, zusammen: { alt: alteB, felder: diff, refs, erledigt: pruef.map(t => t.id), karten, umzug, frage } });
  await db.del('contacts', b.id);
  return { rec: neu, log, zurueck: () => trennen(log.id) };
}
/** Zusammenführung zurücknehmen – auch später aus dem Verlauf. Danach geänderte Felder bleiben, wie sie sind. */
export async function trennen(logId) {
  const l = db.get('activities', logId), z = l?.zusammen; if (!z) throw new Error('Protokoll fehlt');
  const c = db.get('contacts', l.contactId); await db.save('contacts', kopie(z.alt));
  if (c) { const r = { ...c }; for (const [k, [vor, neu]] of Object.entries(z.felder)) if (gleich(r[k], neu)) { if (vor === null) delete r[k]; else r[k] = vor; } await db.save('contacts', r); }
  for (const v of z.refs) { const r = db.get(v.col, v.id); if (r && v.id !== z.alt.id && lies(r, v.pfad) === l.contactId) await db.save(v.col, setze(r, v.pfad, z.alt.id)); }
  for (const d of z.karten || []) await db.save('deals', kopie(d));
  for (const u of z.umzug || []) { const r = db.get(u.col, u.id); if (r?.dealId === u.neu) await db.save(u.col, { ...r, dealId: u.alt }); }
  for (const [id, x] of z.frage || []) { const k = db.get('leads', id) ? 'leads' : 'anfragen', r = db.get(k, id); if (r) await db.save(k, { ...r, doppelt: x }); }
  for (const id of z.erledigt || []) { const t = db.get('tasks', id); if (t) await db.save('tasks', { ...t, done: false, doneAt: '' }); }
  await db.del('activities', logId);
}
