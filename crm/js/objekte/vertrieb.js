// Vom Interessenten bis zum Verkauf: Karten zum Objekt, Reservierung mit Frist, Verkaufskette, Statuswechsel, passende Anleger.
// Objektstatus und Karte in der Pipeline laufen hier immer zusammen; jede Aktion lässt sich mit einem Tipp zurücknehmen.
// Es wird nichts verschickt.
import * as db from '../db.js';
import { html, inp, sel, modal, toast, today, addDays, daysBetween, fmtDate, fullName, idFor, eur, confirmDlg } from '../util.js';
import { PIPELINES, sl } from '../consts.js';
import { stufeVon, istOffen } from '../boards.js';
import { kontaktFeld } from '../auswahl.js';
import { matchesForProperty, adresse } from '../ui.js';
import { kaufnebenkosten } from '../anlage.js';
import { ausVorgang } from '../portal.js';
import { istKauf } from './felder.js';
import * as WL from './warteliste.js';

const P = id => db.get('properties', id);
export const nameVon = id => { const c = id && db.get('contacts', id); return c ? fullName(c) : ''; };
export const nummer = c => (c?.mobil || c?.tel || '').replace(/[^\d+]/g, '');
export const boardVon = p => istKauf(p) ? 'vertrieb' : 'miete';
const ROLLE = { vertrieb: { res: 'Reservierung', notar: 'Notartermin' }, miete: { res: 'Zusage', notar: 'Zusage' } };
// Stufen sind frei anpassbar: Gibt es die passende nicht mehr, bleibt die Karte, wo sie ist
const stufe = (b, wunsch, sonst) => PIPELINES[b].stages.includes(wunsch) ? wunsch : sonst || PIPELINES[b].stages[0];
const rang = d => PIPELINES[d.board]?.stages.indexOf(stufeVon(d)) ?? -1;

// ---------- Rückgängig: Stand vorher merken, danach genau diesen wiederherstellen ----------
export function merker() {
  const alt = new Map(), neu = [], mehr = [];
  return {
    async save(col, rec) { const v = rec.id && db.get(col, rec.id), k = col + '|' + rec.id; if (v) { if (!alt.has(k) && !neu.some(n => n[0] === col && n[1] === rec.id)) alt.set(k, [col, JSON.parse(JSON.stringify(v))]); } const r = await db.save(col, rec); if (!v) neu.push([col, r.id]); return r; },
    async log(art, text, ref) { const r = await db.log(art, text, ref); neu.push(['activities', r.id]); },
    async zurueck() { for (const [col, r] of alt.values()) { await db.save(col, r); if (col === 'deals') await ausVorgang(r); } for (const [col, id] of neu) await db.del(col, id); for (const f of mehr) await f(); toast('Rückgängig gemacht'); },
    /** weitere Rückgängig-Schritte, z. B. ein dafür angelegter Kontakt */
    dazu(f) { mehr.push(f); },
    toast(t) { toast(t, '', { label: 'Rückgängig', fn: () => this.zurueck() }); },
  };
}
async function schiebe(M, d, stage, extra = {}) {
  const B = PIPELINES[d.board], alt = stufeVon(d), ende = stage === B.won || stage === B.lost;
  if (alt === stage && !Object.keys(extra).length) return d;
  const r = await M.save('deals', { ...d, ...(alt !== stage ? { stage, stageAt: new Date().toISOString() } : {}), closedAt: ende ? extra.closedAt || d.closedAt || today() : '', ...extra });
  if (alt !== stage) { await ausVorgang(r); await M.log('system', `Vorgang „${d.titel}“: ${sl(alt, d.board)} → ${sl(stage, d.board)}`, { contactId: d.contactId || '', propertyId: r.propertyId || '', dealId: d.id }); }
  return r;
}

// ---------- Interessenten = alle Karten zum Objekt ----------
// (Einkauf und Karten des Verkäufers selbst zählen nicht dazu)
const fremd = (p, d) => d.board === 'akquise' || (!!d.contactId && d.contactId === p.eigentuemerId);
export const sonstige = p => db.all('deals').filter(d => d.propertyId === p.id && PIPELINES[d.board] && fremd(p, d));
export const karten = p => db.all('deals').filter(d => d.propertyId === p.id && PIPELINES[d.board] && !fremd(p, d)).sort((a, b) => istOffen(b) - istOffen(a) || rang(b) - rang(a) || (b.updated || '').localeCompare(a.updated || ''));
export const offeneKarten = p => karten(p).filter(istOffen);
/** Karte dieser Person zum Objekt holen – vorhandene nutzen (auch eine ohne Objekt), sonst anlegen */
async function karteFuer(M, p, contactId, stage) {
  const b = boardVon(p), L = db.all('deals').filter(d => d.contactId === contactId && d.board === b), ohne = L.filter(x => istOffen(x) && !x.propertyId);
  const d = L.find(x => x.propertyId === p.id && istOffen(x)) || (ohne.length === 1 ? ohne[0] : null);
  if (d) return { d: d.propertyId ? d : await M.save('deals', { ...d, propertyId: p.id, wert: d.wert || p.preis || '' }), neu: false };
  const alt = L.find(x => x.propertyId === p.id && x.stage === PIPELINES[b].lost); if (alt) return { d: await schiebe(M, alt, stage), neu: false };
  const r = await M.save('deals', { board: b, stage, stageAt: new Date().toISOString(), titel: `${nameVon(contactId)} – ${p.titel}`, contactId, propertyId: p.id, wert: p.preis || '', wahrscheinlichkeit: '' });
  await M.log('system', `Als Interessent vorgemerkt (${sl(stage, b)})`, { contactId, propertyId: p.id, dealId: r.id }); return { d: r, neu: true };
}
export async function vormerken(p, contactId, stage) {
  const da = offeneKarten(p).find(d => d.contactId === contactId); if (da) return toast(`${nameVon(contactId)} ist schon Interessent (${sl(stufeVon(da), da.board)})`);
  const M = merker(), k = await karteFuer(M, p, contactId, stage || PIPELINES[boardVon(p)].stages[0]);
  M.toast(k.neu ? `${nameVon(contactId)} vorgemerkt` : `${nameVon(contactId)}: vorhandene Karte verknüpft`);
}
export function interessentDlg(p) {
  const b = boardVon(p), B = PIPELINES[b];
  modal('Interessent hinzufügen', html`<p class="full muted">${p.titel}</p>${kontaktFeld('contactId', 'Wer?', '', { cls: 'full', kategorie: istKauf(p) ? 'Interessent (Kauf)' : 'Interessent (Miete)' })}
    ${sel('stage', 'Stufe in „' + B.name + '“', B.stages.filter(s => s !== B.won && s !== B.lost).map(s => [s, sl(s, b)]), B.stages[0], { cls: 'full' })}`, {
    saveLabel: 'Hinzufügen', onSave: async v => { if (!v.contactId) { toast('Bitte Kontakt wählen oder neu anlegen', 'err'); return false; } const akt = P(p.id); setTimeout(() => v.stage === ROLLE[b].res ? reservierenDlg(akt, v.contactId) : vormerken(akt, v.contactId, v.stage), 0); } });
}

// ---------- Reservierung ----------
/** Stand der Reservierung – auch wenn nur die Karte in der Pipeline verschoben wurde */
export function reservierung(p) {
  if (!['Reserviert', 'Notartermin', 'Verkauft / Vermietet'].includes(p.status)) return null;
  const b = boardVon(p), zu = p.status === 'Verkauft / Vermietet', d = karten(p).find(x => x.board === b && (p.reserviertFuer ? x.contactId === p.reserviertFuer : zu ? x.stage === PIPELINES[b].won : [ROLLE[b].res, ROLLE[b].notar].includes(x.stage)));
  const bis = p.status === 'Reserviert' ? p.reserviertBis || '' : '';
  return { contactId: p.reserviertFuer || d?.contactId || '', d, bis, tage: bis ? daysBetween(today(), bis) : null, am: p.reserviertAm || (d?.stage === ROLLE[b].res && d.stageAt ? d.stageAt.slice(0, 10) : '') };
}
export const fristText = r => !r || r.tage === null ? '' : r.tage < 0 ? `Frist seit ${-r.tage} ${r.tage === -1 ? 'Tag' : 'Tagen'} abgelaufen` : r.tage === 0 ? 'Frist endet heute' : `noch ${r.tage} ${r.tage === 1 ? 'Tag' : 'Tage'} (bis ${fmtDate(r.bis)})`;
export const ablaufend = () => db.all('properties').map(p => ({ p, r: p.status === 'Reserviert' ? reservierung(p) : null })).filter(x => x.r && x.r.tage !== null && x.r.tage <= 3).sort((a, b) => a.r.tage - b.r.tage);
// Erinnerung zum Fristende: genau eine Aufgabe je Objekt
async function frist(M, p, bis, contactId) {
  const id = idFor('res', p.id), t = db.get('tasks', id);
  if (!bis) { if (t && !t.done) await M.save('tasks', { ...t, done: true, doneAt: new Date().toISOString() }); return; }
  await M.save('tasks', { ...(t || {}), id, titel: `Reservierung endet: ${[nameVon(contactId), p.titel].filter(Boolean).join(' – ')}`, faellig: bis, prio: 'hoch', done: false, doneAt: '', contactId: contactId || '', propertyId: p.id });
}
async function zurueckstufen(M, p, contactId, absage) {
  const b = boardVon(p); for (const d of offeneKarten(p).filter(x => x.board === b && (contactId ? x.contactId === contactId : [ROLLE[b].res, ROLLE[b].notar].includes(x.stage))))
    if (absage) await schiebe(M, d, PIPELINES[b].lost); else if ([ROLLE[b].res, ROLLE[b].notar].includes(d.stage)) await schiebe(M, d, stufe(b, d.vorStufe || 'Finanzierung / Prüfung'), { vorStufe: '' });
}
// Anfragen von der Kundenseite und Warteliste laufen mit (siehe warteliste.js). M = eigener Merker, wenn vorher schon etwas gespeichert wurde.
export async function reservieren(p, { contactId = '', bis = '', notiz = '', M = merker() } = {}) {
  const b = boardVon(p), vor = reservierung(p), wechsel = vor && vor.contactId && vor.contactId !== contactId;
  if (wechsel) await zurueckstufen(M, p, vor.contactId, false);
  if (contactId) {
    const ziel = ROLLE[b].res, { d } = await karteFuer(M, p, contactId, stufe(b, ziel)), s = stufeVon(d);
    if (PIPELINES[b].stages.includes(ziel) && rang(d) < PIPELINES[b].stages.indexOf(ziel)) await schiebe(M, d, ziel, { vorStufe: s });
  }
  const alt = P(p.id), neuBeginn = wechsel || !vor;
  await M.save('properties', { ...alt, status: alt.status === 'Notartermin' && !wechsel ? alt.status : 'Reserviert', reserviertFuer: contactId, reserviertBis: bis, reserviertAm: neuBeginn ? today() : alt.reserviertAm || vor.am || today(), ...(wechsel ? { finanzierungAm: '', notarAm: '', notarZeit: '' } : {}), ...WL.ohne(alt, contactId), freiSeit: '', freiWeg: '' });
  if (wechsel) await WL.reservierungWeg(M, p, vor.contactId, false);
  await WL.reservierungDa(M, p, contactId);
  await frist(M, p, bis, contactId);
  if (contactId) for (const t of db.all('tasks').filter(t => !t.done && t.contactId === contactId && (!t.propertyId || t.propertyId === p.id) && /^(bf|ds|ln|ae):/.test(t.auto || ''))) await M.save('tasks', { ...t, done: true, doneAt: new Date().toISOString() });   // Nachfassen hat sich erledigt
  await M.log('system', `${istKauf(p) ? 'Reserviert' : 'Zugesagt'}${contactId ? ' für ' + nameVon(contactId) : ''}${bis ? ' bis ' + fmtDate(bis) : ''}${notiz ? ' – ' + notiz : ''}`, { propertyId: p.id, contactId });
  M.toast(`${istKauf(p) ? 'Reserviert' : 'Zugesagt'}${contactId ? ' für ' + nameVon(contactId) : ''}`);
}
export function reservierenDlg(p, contactId) {
  const r = reservierung(p), t0 = today(), wer = contactId || r?.contactId || '', L = [...new Set(offeneKarten(p).map(d => d.contactId).filter(id => id && db.get('contacts', id)))];
  modal(r ? 'Reservierung ändern' : istKauf(p) ? 'Reservieren' : 'Wohnung zusagen', html`<p class="full muted">${p.titel}</p>
    ${L.length ? html`<div class="full ob-chips">${L.map(id => html`<button type="button" class="chip" data-wer="${id}">${nameVon(id)}</button>`)}</div>` : ''}
    ${kontaktFeld('contactId', 'Für wen?', wer, { cls: 'full', kategorie: istKauf(p) ? 'Interessent (Kauf)' : 'Interessent (Miete)' })}
    ${inp('bis', 'Frist bis (leer = ohne Frist)', r ? r.bis : addDays(t0, 14), { type: 'date', cls: 'full' })}
    <div class="full ob-chips">${[7, 14, 30].map(n => html`<button type="button" class="chip" data-tage="${n}">${n} Tage</button>`)}</div>
    ${inp('notiz', 'Notiz (optional)', '', { cls: 'full', ph: 'z. B. Finanzierungsbestätigung folgt' })}
    <p class="full muted small">Status, Karte in der Pipeline und eine Erinnerung zum Fristende werden automatisch gesetzt.</p>`, {
    saveLabel: r ? 'Speichern' : istKauf(p) ? 'Reservieren' : 'Zusagen',
    onMount: async el => { const { setzen } = await import('../auswahl.js'); el.querySelectorAll('[data-wer]').forEach(b => b.onclick = () => setzen(el.querySelector('.aw'), b.dataset.wer)); el.querySelectorAll('[data-tage]').forEach(b => b.onclick = () => { el.querySelector('[name=bis]').value = addDays(t0, Number(b.dataset.tage)); }); },
    onSave: (v, _, form) => { if (!v.contactId && form.querySelector('.aw-q').value.trim()) { toast('Bitte den Kontakt aus der Liste wählen oder neu anlegen', 'err'); return false; } return reservieren(P(p.id), v); },
  });
}
export async function verlaengern(p, tage = 7) {
  const M = merker(), r = reservierung(p), von = r.bis && r.bis > today() ? r.bis : today(), bis = addDays(von, tage);
  await M.save('properties', { ...P(p.id), reserviertBis: bis, reserviertFuer: r.contactId }); await frist(M, p, bis, r.contactId);
  await M.log('system', `Reservierung verlängert bis ${fmtDate(bis)}`, { propertyId: p.id, contactId: r.contactId }); M.toast(`Verlängert bis ${fmtDate(bis)}`);
}
export async function aufloesen(p, { absage = false, status = 'Aktiv' } = {}) {
  const M = merker(), r = reservierung(p); await zurueckstufen(M, p, r?.contactId, absage);
  await M.save('properties', { ...P(p.id), status, reserviertFuer: '', reserviertBis: '', reserviertAm: '', finanzierungAm: '', notarAm: '', notarZeit: '', verkauftAm: '', freiSeit: status === 'Aktiv' ? new Date().toISOString() : '', freiWeg: '', suchWeg: null });
  if (r?.contactId) await WL.reservierungWeg(M, p, r.contactId, absage);
  await frist(M, p, ''); await M.log('system', `Reservierung aufgelöst${r?.contactId ? ' (' + nameVon(r.contactId) + ')' : ''} – Status ${status}`, { propertyId: p.id, contactId: r?.contactId || '' });
  M.toast(`Wieder ${status === 'Aktiv' ? 'verfügbar' : status}`);
  if (status === 'Aktiv') WL.naechsterDlg(p.id);   // wartet jemand? → gleich anbieten
}
export function aufloesenDlg(p, status = 'Aktiv') {
  const n = nameVon(reservierung(p)?.contactId); if (!n) return aufloesen(p, { status });
  modal(p.status === 'Verkauft / Vermietet' ? 'Abschluss zurücknehmen' : 'Reservierung auflösen', html`<p class="full">${p.titel} wird wieder auf „${status}“ gesetzt.</p>
    ${sel('was', `Was ist mit ${n}?`, [['bleibt', 'Bleibt Interessent (Karte zurück in die Stufe davor)'], ['absage', 'Springt ab (Karte auf „Absage“)']], 'bleibt', { cls: 'full' })}`, { saveLabel: 'Auflösen', onSave: v => aufloesen(P(p.id), { absage: v.was === 'absage', status }) });
}

// ---------- Verkaufskette ----------
export function kette(p) {
  const r = reservierung(p), zu = p.status === 'Verkauft / Vermietet', won = zu && karten(p).find(d => d.stage === PIPELINES[d.board].won), ev = notarTermin(p);
  const S = istKauf(p) ? [['res', 'Reserviert', r?.am], ['fin', 'Finanzierung', p.finanzierungAm], ['notar', 'Notartermin', p.notarAm || ev?.datum], ['zu', 'Verkauft', p.verkauftAm || won?.closedAt]] : [['res', 'Zugesagt', r?.am], ['zu', 'Vermietet', p.verkauftAm || won?.closedAt]];
  const da = { res: !!r, fin: !!p.finanzierungAm || zu, notar: p.status === 'Notartermin' || zu, zu };
  const offen = S.find(s => !da[s[0]]);
  return S.map(([k, l, datum]) => ({ k, l, datum: da[k] ? datum || '' : '', da: da[k], dran: !!r && offen?.[0] === k }));
}
const notarTermin = p => db.all('events').filter(e => e.propertyId === p.id && e.art === 'Notartermin' && p.status === 'Notartermin').sort((a, b) => b.datum.localeCompare(a.datum))[0];
export async function finanzierung(p) {
  const M = merker(), c = reservierung(p)?.contactId || ''; await M.save('properties', { ...P(p.id), finanzierungAm: today() });
  await M.log('system', 'Finanzierung bestätigt', { propertyId: p.id, contactId: c }); M.toast('Finanzierung bestätigt');
}
export function notarDlg(p) {
  const r = reservierung(p), ev = notarTermin(p);
  modal('Notartermin', html`<p class="full muted">${p.titel}</p>${kontaktFeld('contactId', 'Käufer', r?.contactId || '', { cls: 'full', kategorie: 'Käufer' })}
    ${inp('datum', 'Datum', p.notarAm || ev?.datum || '', { type: 'date' })}${inp('start', 'Uhrzeit', p.notarZeit || ev?.start || '10:00', { type: 'time' })}
    ${kontaktFeld('notarId', 'Notar', p.notarId, { cls: 'full', kategorie: 'Notar' })}<p class="full muted small">Der Termin kommt automatisch in deinen Kalender, die Karte wandert auf „Notartermin“.</p>`, {
    onSave: async v => {
      if (!v.datum) { toast('Bitte Datum angeben', 'err'); return false; }
      const M = merker(), b = 'vertrieb', n = v.notarId && db.get('contacts', v.notarId), akt = P(p.id);
      if (r?.contactId && r.contactId !== v.contactId) await zurueckstufen(M, akt, r.contactId, false);
      if (v.contactId) { const { d } = await karteFuer(M, akt, v.contactId, stufe(b, 'Notartermin')); if (PIPELINES[b].stages.includes('Notartermin')) await schiebe(M, d, 'Notartermin', d.vorStufe || rang(d) >= PIPELINES[b].stages.indexOf('Reservierung') ? {} : { vorStufe: stufeVon(d) }); }
      const ende = (() => { const [h, m] = (v.start || '10:00').split(':').map(Number), x = Math.min(h * 60 + m + 90, 1439); return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; })();
      await M.save('events', { ...(ev || {}), titel: `Notartermin ${nameVon(v.contactId) || p.titel}`, art: 'Notartermin', datum: v.datum, start: v.start, ende, ort: (n && (adresse(n) || n.firma)) || ev?.ort || '', contactId: v.contactId, propertyId: p.id });
      await M.save('properties', { ...P(p.id), status: 'Notartermin', reserviertFuer: v.contactId, reserviertAm: r?.am || akt.reserviertAm || today(), notarAm: v.datum, notarZeit: v.start, notarId: v.notarId });
      await frist(M, akt, ''); await M.log('system', `Notartermin am ${fmtDate(v.datum)}${v.start ? ' um ' + v.start : ''}`, { propertyId: p.id, contactId: v.contactId }); M.toast('Notartermin eingetragen');
    } });
}
async function abschluss(p, contactId, datum) {
  const M = merker(), b = boardVon(p), wort = istKauf(p) ? 'Verkauft' : 'Vermietet';
  if (contactId) { const { d } = await karteFuer(M, p, contactId, PIPELINES[b].stages[0]); await schiebe(M, d, PIPELINES[b].won, { closedAt: datum }); }
  const a = P(p.id); await M.save('properties', { ...a, status: 'Verkauft / Vermietet', reserviertFuer: contactId, reserviertAm: a.reserviertAm || reservierung(a)?.am || '', verkauftAm: datum, ...(!istKauf(p) && contactId ? { mieterId: contactId } : {}) });
  await frist(M, p, ''); await M.log('system', `${wort}${contactId ? ' an ' + nameVon(contactId) : ''} am ${fmtDate(datum)}`, { propertyId: p.id, contactId }); M.toast(`🎉 ${wort}${contactId ? ' an ' + nameVon(contactId) : ''}`);
}
export function abschlussDlg(p, contactId) {
  const c = contactId || reservierung(p)?.contactId || '', kauf = istKauf(p);
  modal(kauf ? 'Verkauft' : 'Vermietet', html`<p class="full muted">${p.titel}</p>${kontaktFeld('contactId', kauf ? 'Käufer' : 'Mieter', c, { cls: 'full', kategorie: kauf ? 'Käufer' : 'Mieter' })}
    ${inp('datum', kauf ? 'Beurkundet am' : 'Mietvertrag vom', p.notarAm && p.notarAm <= today() ? p.notarAm : today(), { type: 'date', cls: 'full' })}`, { saveLabel: kauf ? 'Als verkauft speichern' : 'Als vermietet speichern', onSave: v => abschluss(P(p.id), v.contactId, v.datum || today()) });
}
/** übrige offene Karten nach dem Abschluss gesammelt auf Absage */
export const uebrige = p => p.status !== 'Verkauft / Vermietet' ? [] : offeneKarten(p).filter(d => d.contactId !== reservierung(p)?.contactId);
export async function uebrigeAbsagen(p) {
  const L = uebrige(p); if (!L.length || !await confirmDlg(`${L.length} weitere Karte${L.length === 1 ? '' : 'n'} zu diesem Objekt auf „Absage“ setzen? Es wird keine Nachricht verschickt.`)) return;
  const M = merker(); for (const d of L) await schiebe(M, d, PIPELINES[d.board].lost); M.toast(`${L.length} auf Absage gesetzt`);
}

// ---------- Status direkt umschalten (Liste, Haus, Objektseite) ----------
export async function statusSetzen(p, neu) {
  if (!p || p.status === neu) return;
  if (neu === 'Reserviert' && p.status !== 'Notartermin') return reservierenDlg(p);
  if (neu === 'Notartermin' && istKauf(p)) return notarDlg(p);
  if (neu === 'Verkauft / Vermietet') return abschlussDlg(p);
  if (reservierung(p) && neu !== 'Archiv' && neu !== 'Reserviert') return aufloesenDlg(p, neu);
  const M = merker();
  if (neu === 'Reserviert') { const r = reservierung(p), d = r?.d; if (d && d.stage === 'Notartermin' && PIPELINES.vertrieb.stages.includes('Reservierung')) await schiebe(M, d, 'Reservierung'); await M.save('properties', { ...P(p.id), status: neu, notarAm: '', notarZeit: '' }); }
  else await M.save('properties', { ...P(p.id), status: neu, ...(neu === 'Aktiv' ? { suchWeg: null } : {}) });
  await M.log('system', `Status: ${p.status || '–'} → ${neu}`, { propertyId: p.id }); M.toast(`Status: ${neu}`);
}
/** Stufe einer Karte von der Objektseite aus ändern */
export async function stufeSetzen(p, d, stage) {
  const B = PIPELINES[d.board], eigene = d.board === boardVon(p) && !!d.contactId, r = reservierung(p);
  if (eigene && stage === ROLLE[d.board].res) return reservierenDlg(p, d.contactId);
  if (eigene && d.board === 'vertrieb' && stage === 'Notartermin' && (!r?.contactId || r.contactId === d.contactId)) return notarDlg(r ? p : { ...p, reserviertFuer: d.contactId, status: 'Reserviert' });
  if (eigene && stage === B.won) return abschlussDlg(p, d.contactId);
  if (eigene && r && r.contactId === d.contactId && [ROLLE[d.board].res, ROLLE[d.board].notar].includes(d.stage)) return aufloesenDlg(p);
  const M = merker(); await schiebe(M, d, stage); M.toast(`${nameVon(d.contactId) || d.titel} → ${sl(stage, d.board)}`);
}

// ---------- Passende Anleger: Suchprofil + Investor-Profil ----------
/** „10.000 – 30.000 €“, „unter 10.000 €“, „über 50.000 €“ → [von, bis] oder null */
export function spanne(t) {
  const s = String(t ?? '').toLowerCase(), z = (s.match(/\d[\d.]*(?:,\d+)?/g) || []).map(x => Number(x.replace(/\.(?=\d{3})/g, '').replace(',', '.')) * (/tsd|tausend|\d\s*k\b/.test(s) ? 1000 : 1)).filter(n => !isNaN(n));
  if (!z.length) return null;
  return z.length > 1 ? [Math.min(...z), Math.max(...z)] : /unter|bis|weniger|<|max/.test(s) ? [0, z[0]] : /über|ueber|mehr|ab |>|\+|min/.test(s) ? [z[0], Infinity] : [z[0], z[0]];
}
export function passende(p) {
  const da = new Set(karten(p).map(d => d.contactId)), m = new Map();
  for (const x of matchesForProperty(p)) if (!da.has(x.c.id)) m.set(x.c.id, { c: x.c, score: x.m.score, gruende: [`Suchprofil ${x.m.score} %: ${x.m.hits.join(', ')}`] });
  const nk = istKauf(p) && Number(p.preis) ? kaufnebenkosten(Number(p.preis), db.settings().bundesland || 'Bayern').summe : null;
  if (istKauf(p)) for (const c of db.all('contacts')) {
    if (c.status === 'Archiv' || da.has(c.id) || !(c.inv_ek || c.inv_brutto)) continue;
    const ek = spanne(c.inv_ek), passt = ek && nk !== null ? (ek[0] >= nk ? 2 : ek[1] >= nk ? 1 : 0) : null, x = m.get(c.id);
    if (passt === null || (passt === 0 && !x)) continue;
    const g = passt === 2 ? 'Eigenkapital deckt die Nebenkosten' : passt === 1 ? 'Eigenkapital könnte für die Nebenkosten reichen' : 'Eigenkapital unter den Nebenkosten', e = x || { c, score: 0, gruende: [] };
    e.gruende.push(g); e.score += passt === 2 ? 60 : passt === 1 ? 40 : -20; m.set(c.id, e);
  }
  return { nk, L: [...m.values()].map(x => ({ ...x, profil: [x.c.sp_budgetMax ? 'Budget ' + eur(x.c.sp_budgetMax) : '', x.c.inv_ek ? 'EK ' + x.c.inv_ek : '', x.c.inv_brutto ? 'Brutto ' + x.c.inv_brutto : ''].filter(Boolean).join(' · ') })).sort((a, b) => b.score - a.score || fullName(a.c).localeCompare(fullName(b.c), 'de')) };
}
