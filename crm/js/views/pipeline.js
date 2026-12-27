// Board (Trello-artig) und Liste. Tabellen/Stufen: boards.js, Verschieben & Co.: board/logik.js, Karten-Detail: board/karte.js
import * as db from '../db.js';
import * as boards from '../boards.js';
import { html, raw, eur, fmtDate, fmtDateShort, today, toast, fullName, debounce, num, initials, toCSV, download } from '../util.js';
import { PIPELINES, sl } from '../consts.js';
import { dealForm, eventForm, taskForm } from '../forms.js';
import { cLink, pLink, empty, dealProvision } from '../ui.js';
import { whatsapp } from '../crmplus.js';
import { verschieben as aufgabeSchieben } from './tasks.js';
import { nameKern, telKern } from '../abgleich.js';
import * as L from '../board/logik.js';
import * as V from '../board/verwalten.js';
import { menue, schmal } from '../board/menue.js';
import { ziehenAn, gesperrt } from '../board/ziehen.js';

export const naechsteAufgabe = L.naechsteAufgabe;
export { verschieben } from '../board/logik.js';

const FILTER = [['ohne', '⚠ Ohne nächsten Schritt', L.ohneSchritt], ['ueber', '⏰ Schritt überfällig', L.schrittUeber], ['ruhig', '💤 Ruhig seit 14 Tagen', L.istRuhig]];
const ORDNUNG = { eigene: 'Eigene Reihenfolge', schritt: 'Nächster Schritt zuerst', wert: 'Höchster Wert zuerst', name: 'Name A–Z' };
const PRO_SPALTE = 25, maus = () => matchMedia('(hover:hover)').matches;
let wurzel = null, board = '', ansicht = 'board', ordnung = 'eigene', filter = '', suche = '', sucheAuf = false, schnell = '', vor = [], vorAn = 0, sort = ['stufe', 1], letzterArg, mehr = {}, listeMehr = 100;
const links = {};   // seitliche Scrollposition je Tabelle

// ---------- Daten ----------
const schrittAm = d => L.schrittVon(d)?.faellig || (L.schrittVon(d) ? '9998' : '9999');
const vergleich = { eigene: L.nachRang, schritt: (a, b) => schrittAm(a).localeCompare(schrittAm(b)), wert: (a, b) => (b.wert || 0) - (a.wert || 0), name: (a, b) => (a.titel || '').localeCompare(b.titel || '', 'de') };
const alle = () => db.all('deals').filter(d => d.board === board);
function passt(d) {
  if (filter && !FILTER.find(f => f[0] === filter)[2](d)) return false;
  const w = nameKern(suche).split(' ').filter(Boolean), tel = telKern(suche); if (!w.length && !tel) return true;
  const c = d.contactId && db.get('contacts', d.contactId), p = d.propertyId && db.get('properties', d.propertyId);
  if (tel && c && [c.mobil, c.tel].some(x => telKern(x).includes(tel))) return true;
  const t = nameKern([d.titel, c && fullName(c), c?.firma, c?.email, c?.ort, p?.titel, p?.strasse, p?.ort, d.notiz, ...Object.values(d.felder || {})].join(' ')); return !!w.length && w.every(x => t.includes(x));
}
let gruppen = null;   // gilt für einen Zeichenvorgang, damit nicht jede Spalte alle Karten durchsucht
function gruppieren() { gruppen = new Map(); for (const d of alle()) if (passt(d)) { const s = boards.stufeVon(d), G = gruppen.get(s); if (G) G.push(d); else gruppen.set(s, [d]); } for (const G of gruppen.values()) G.sort(vergleich[ordnung]); }
const inStufe = s => gruppen.get(s) || [];
const neu = () => { if (wurzel?.isConnected && (location.hash.split('/')[1] === 'pipeline') && wurzel.querySelector('.bd')) render(wurzel, letzterArg); };

// ---------- Karte ----------
const nummer = c => (c?.mobil || c?.tel || '').replace(/[^\d+]/g, '');
function karte(d, stage) {
  const P = PIPELINES[board], c = d.contactId && db.get('contacts', d.contactId), p = d.propertyId && db.get('properties', d.propertyId), offen = boards.istOffen(d), s = L.schrittVon(d), n = nummer(c), spaet = offen && s?.faellig && s.faellig < today();
  const name = c && fullName(c), drin = c && (d.titel || '').includes(name), i = P.stages.indexOf(stage), F = (P.felder || []).filter(f => f.karte).map(f => [f.name, L.feldWert(f, d)]).filter(x => x[1]), C = d.checkliste || [], ruhig = offen ? L.ruhigTage(d) : 0, w = offen && d.wert ? L.wahrsch(d) : null;
  const wer = c && (drin ? c.mobil || c.tel || c.email || c.kategorie || 'Kontakt' : name);
  return html`<div class="deal" ${maus() ? raw('draggable="true"') : ''} data-id="${d.id}" tabindex="0" aria-label="${d.titel}">
    <div class="ttl">${d.titel}</div><button type="button" class="dakt" data-akt="deal:${d.id}" aria-label="Aktionen">⋯</button>
    ${c ? html`<div class="dwer"><a href="#/kontakte/${c.id}" title="${name} öffnen"><i>${initials(c).toUpperCase() || '?'}</i><span>${wer}</span></a><span class="dkon">${n ? html`<a href="tel:${n}" aria-label="${name} anrufen" title="Anrufen">📞</a><button type="button" data-wa aria-label="WhatsApp an ${name}" title="WhatsApp">💬</button>` : ''}${c.email ? html`<a href="mailto:${c.email}" aria-label="E-Mail an ${name}" title="E-Mail">✉</a>` : ''}</span></div>` : ''}
    ${p ? html`<div class="sub dobj">⌂ ${pLink(p.id)}</div>` : ''}${F.length ? html`<div class="dfelder">${F.map(([k, v]) => html`<span><i>${k}</i> ${v}</span>`)}</div>` : ''}
    ${d.wert || C.length ? html`<div class="dzeile">${d.wert ? html`<b>${eur(d.wert)}</b>${w !== null ? html`<small>${w} %</small>` : ''}` : ''}${C.length ? html`<small class="dcheck">☑ ${C.filter(x => x.ok).length}/${C.length}</small>` : ''}</div>` : ''}
    ${offen ? s ? html`<div class="dnext ${spaet ? 'late' : ''}" title="${s.text}">→ <b>${s.text}</b>${s.faellig ? html`<span>${spaet ? 'überfällig ' : ''}${s.faellig === today() ? 'heute' : fmtDateShort(s.faellig)}</span>` : ''}</div>` : html`<button type="button" class="dplan" data-plan>＋ Nächsten Schritt planen</button>` : stage === P.lost ? html`<button type="button" class="dgrund" data-grund>${d.verlustGrund || '＋ Grund notieren'}</button>` : ''}
    ${ruhig >= 7 ? html`<div class="druhig">💤 seit ${ruhig} Tagen kein Kontakt</div>` : ''}
    <div class="dmove"><select data-st aria-label="Stufe wählen">${P.stages.map(x => html`<option value="${x}" ${x === stage ? raw('selected') : ''}>${sl(x, board)}</option>`)}</select>${P.stages[i + 1] && offen ? html`<button type="button" data-mv aria-label="Weiter zu ${sl(P.stages[i + 1], board)}">›</button>` : ''}</div></div>`;
}

// ---------- Board ----------
function schnellzeile(s) {
  if (schnell !== s) return html`<button type="button" class="addc" data-add="${s}">＋ Karte</button>`;
  return html`<div class="bschnell"><div class="bvor" role="listbox" hidden></div><input type="text" data-schnell placeholder="Name eintippen, dann Enter" aria-label="Name für neue Karte" autocomplete="off" autocapitalize="words" enterkeyhint="done"><button type="button" data-schnellzu aria-label="Schließen">×</button></div>`;
}
function spalten() {
  const P = PIPELINES[board];
  return html`<div class="kanban" data-board="${board}">${P.stages.map(s => {
    const K = inStufe(s), max = mehr[board + s] || PRO_SPALTE, tot = K.reduce((x, d) => x + (Number(d.wert) || 0), 0), f = P.farben?.[s] || '';
    return html`<section class="col ${s === P.won ? 'won' : s === P.lost ? 'lost' : ''}" data-stage="${s}" aria-label="${sl(s, board)}" style="${f ? '--c:' + f : ''}"><header class="colh ${f ? 'farbig' : ''}" ${maus() ? raw('draggable="true"') : ''}><button type="button" class="cname" data-umb title="Zum Umbenennen klicken">${sl(s, board)}</button><span>${K.length}${tot ? ' · ' + eur(tot) : ''}</span><button type="button" class="cmenu" data-smenu aria-label="Stufe ${sl(s, board)} bearbeiten">⋯</button></header>
      <div class="cards">${K.slice(0, max).map(d => karte(d, s))}${K.length > max ? html`<button type="button" class="mini bmehr" data-mehr>${K.length - max} weitere anzeigen</button>` : ''}</div>${schnellzeile(s)}</section>`; })}
    <div class="colneu"><button type="button" data-stufeneu>＋ Stufe</button></div></div>`;
}
// ---------- Liste ----------
const SPALTEN = [['titel', 'Karte'], ['stufe', 'Stufe'], ['wert', 'Wert'], ['schritt', 'Nächster Schritt'], ['kontakt', 'Kontakt'], ['objekt', 'Objekt']];
function zeilen() {
  const P = PIPELINES[board], k = d => ({ titel: (d.titel || '').toLowerCase(), stufe: P.stages.indexOf(boards.stufeVon(d)), wert: Number(d.wert) || 0, schritt: schrittAm(d), kontakt: (d.contactId && fullName(db.get('contacts', d.contactId)) || 'zzz').toLowerCase(), objekt: (d.propertyId && db.get('properties', d.propertyId)?.titel || 'zzz').toLowerCase() })[sort[0]];
  return alle().filter(passt).map(d => [k(d), d]).sort((a, b) => sort[1] * (typeof a[0] === 'number' ? a[0] - b[0] : a[0].localeCompare(b[0], 'de')) || L.nachRang(a[1], b[1])).map(x => x[1]);
}
function listeHtml() {
  const P = PIPELINES[board], Z = zeilen(), t0 = today();
  if (!Z.length) return html`<div class="card">${empty(suche || filter ? 'Keine Karte passt dazu' : 'Noch keine Karten in dieser Tabelle')}</div>`;
  return html`<div class="card flush"><table class="tbl bliste"><thead><tr>${SPALTEN.map(([k, l]) => html`<th aria-sort="${sort[0] === k ? (sort[1] > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${k}">${l}${sort[0] === k ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button></th>`)}<th></th></tr></thead><tbody>${Z.slice(0, listeMehr).map(d => {
    const s = L.schrittVon(d), st = boards.stufeVon(d), offen = boards.istOffen(d), c = d.contactId && db.get('contacts', d.contactId), n = nummer(c);
    return html`<tr data-id="${d.id}"><td class="l-titel"><button type="button" data-auf>${d.titel}</button></td>
      <td class="l-stufe"><select data-st aria-label="Stufe" style="--c:${P.farben?.[st] || 'var(--line2)'}">${P.stages.map(x => html`<option value="${x}" ${x === st ? raw('selected') : ''}>${sl(x, board)}</option>`)}</select></td>
      <td class="l-wert"><input type="text" inputmode="decimal" data-wert value="${d.wert ? num(d.wert) : ''}" placeholder="€" aria-label="Wert"></td>
      <td class="l-schritt">${offen ? html`<input type="text" data-schritt value="${s?.text || ''}" placeholder="＋ planen" aria-label="Nächster Schritt"><input type="date" class="${s?.faellig && s.faellig < t0 ? 'late' : ''}" data-am value="${s?.faellig || ''}" aria-label="Fällig am">` : html`<span class="muted">${st === P.lost ? d.verlustGrund || '–' : d.closedAt ? fmtDate(d.closedAt) : '–'}</span>`}</td>
      <td class="l-kon">${c ? html`${cLink(c.id)}${n ? html`<a class="l-tel" href="tel:${n}" aria-label="${fullName(c)} anrufen">📞</a>` : ''}` : ''}</td><td class="l-obj">${d.propertyId ? pLink(d.propertyId) : ''}</td>
      <td class="l-akt"><button type="button" class="mini" data-akt="deal:${d.id}" aria-label="Aktionen">⋯</button></td></tr>`; })}</tbody></table></div>${Z.length > listeMehr ? html`<button type="button" class="btn" data-lmehr>${Z.length - listeMehr} weitere anzeigen</button>` : ''}`;
}

// ---------- Rahmen ----------
export function render(el, arg) {
  if (gesperrt(neu)) return;
  wurzel = el; const T = L.tabellen(), m = L.gemerkt();
  if (!board) { ansicht = m.ansicht === 'liste' ? 'liste' : 'board'; ordnung = ORDNUNG[m.ordnung] ? m.ordnung : 'eigene'; }
  if (arg !== letzterArg) { letzterArg = arg; const d = arg && db.get('deals', arg); if (PIPELINES[arg]) board = arg; else if (d && PIPELINES[d.board]) { board = d.board; setTimeout(() => dealForm(d)); } }
  if (!PIPELINES[board]) board = T.includes(m.board) ? m.board : T[0];
  if (!T.includes(board)) { if (board === arg) T.push(board); else board = T[0]; }
  if (board !== m.board) L.merken({ board });
  const D = alle(), offen = D.filter(boards.istOffen), sum = offen.reduce((s, d) => s + (Number(d.wert) || 0), 0), fc = board === 'vertrieb' ? offen.reduce((s, d) => s + dealProvision(d) * (L.wahrsch(d) || 0) / 100, 0) : 0;
  const Z = FILTER.map(([k, l, f]) => [k, l, D.filter(f).length]); if (filter && !Z.find(x => x[0] === filter)[2]) filter = '';
  const waise = db.all('deals').filter(d => !PIPELINES[d.board]).length, alt = el.querySelector('.kanban'), hoch = {};
  if (alt) { links[alt.dataset.board] = alt.scrollLeft; alt.querySelectorAll('.col').forEach(c => { hoch[c.dataset.stage] = c.querySelector('.cards')?.scrollTop || 0; }); }
  const eingabe = el.querySelector('[data-schnell]')?.value || '';
  el.innerHTML = html`<div class="bd ${sucheAuf || suche || filter ? 'suchauf' : ''}">
    <div class="head"><h1>Pipeline</h1><div class="actions"><span class="bsum">${offen.length} offen${sum ? ' · ' + eur(sum) : ''}${fc ? html` · Prognose Vergütung ${eur(fc)}` : ''}</span>
      <button type="button" class="bico bnurhandy ${suche || filter ? 'an' : ''}" data-sauf aria-label="Suchen und filtern" aria-expanded="${sucheAuf}">⌕</button>
      <div class="bans" role="group" aria-label="Ansicht">${[['board', 'Board', '▥'], ['liste', 'Liste', '☰']].map(([k, l, i]) => html`<button type="button" data-ans="${k}" class="${ansicht === k ? 'on' : ''}" aria-pressed="${ansicht === k}" aria-label="${l}"><i>${i}</i><span>${l}</span></button>`)}</div><button type="button" class="btn primary" data-new>＋ Karte</button></div></div>
    <div class="btabl"><div class="chips" role="tablist" aria-label="Tabellen">${T.map(k => html`<button type="button" role="tab" aria-selected="${k === board}" class="chip ${k === board ? 'on' : ''}" data-b="${k}">${PIPELINES[k].name} <i>${db.all('deals').filter(d => d.board === k && boards.istOffen(d)).length}</i></button>`)}<button type="button" class="chip ghostchip" data-tneu>＋ Tabelle</button></div><button type="button" class="bico" data-tmenu aria-label="Tabelle bearbeiten" title="Tabelle bearbeiten">⋯</button></div>
    <div class="bfilter"><input type="search" data-suche value="${suche}" placeholder="In ${PIPELINES[board].name} suchen" aria-label="Karten suchen">${Z.filter(x => x[2]).map(([k, l, n]) => html`<button type="button" class="chip ${filter === k ? 'on' : ''}" data-pf="${k}" aria-pressed="${filter === k}">${l} <i>${n}</i></button>`)}</div>
    ${waise ? html`<div class="ufbanner"><span>${waise} Karte(n) gehören zu einer gelöschten Tabelle.</span><button type="button" class="btn" data-waise>In „${PIPELINES[board].name}“ holen</button></div>` : ''}
    <div class="binhalt"></div></div>`.s;
  inhalt(el, hoch); binden(el);
  if (eingabe && schnell) { const i = el.querySelector('[data-schnell]'); if (i) { i.value = eingabe; } }
  const an = el.querySelector('.chips .on'); if (an && an.offsetLeft + an.offsetWidth > an.parentElement.clientWidth) an.parentElement.scrollLeft = an.offsetLeft - 60;
}
function inhalt(el = wurzel, hoch = {}) {
  const box = el.querySelector('.binhalt'), P = PIPELINES[board];
  if (ansicht === 'liste') { box.innerHTML = listeHtml().s; return; }
  gruppieren(); box.innerHTML = html`<div class="bsprung" aria-label="Zu Stufe springen">${P.stages.map(s => html`<button type="button" data-sprung="${s}" style="--c:${P.farben?.[s] || 'var(--mut)'}">${sl(s, board)} <b>${inStufe(s).length}</b></button>`)}</div>${spalten()}`.s;
  const k = box.querySelector('.kanban'); hoehe(); k.scrollLeft = links[board] || 0;
  k.querySelectorAll('.col').forEach(c => { if (hoch[c.dataset.stage]) c.querySelector('.cards').scrollTop = hoch[c.dataset.stage]; });
  const sprung = () => { links[board] = k.scrollLeft; if (!schmal()) return; const C = [...k.querySelectorAll('.col[data-stage]')], x = k.getBoundingClientRect().left, i = C.reduce((b, c, j) => Math.abs(c.getBoundingClientRect().left - x) < Math.abs(C[b].getBoundingClientRect().left - x) ? j : b, 0); box.querySelectorAll('[data-sprung]').forEach((b, j) => { if (b.classList.toggle('on', j === i)) b.parentElement.scrollLeft = b.offsetLeft - 40; }); };
  k.addEventListener('scroll', debounce(sprung, 60), { passive: true }); sprung();
  if (maus()) ziehenAn(k, { board, karten: s => (gruppieren(), { liste: inStufe(s), eigene: ordnung === 'eigene' }), neu });
}
/** Board füllt den Bildschirm bis unten; jede Spalte scrollt für sich, „＋ Karte“ bleibt sichtbar */
function hoehe() { const k = wurzel?.querySelector('.kanban'); if (!k) return; const oben = k.getBoundingClientRect().top + scrollY, unten = schmal() ? (document.getElementById('tabbar')?.offsetHeight || 0) + 10 : 14; k.style.setProperty('--bh', Math.max(schmal() ? 380 : 320, innerHeight - oben - unten) + 'px'); }
addEventListener('resize', debounce(hoehe, 80));

// ---------- Bedienung ----------
const karteVon = t => db.get('deals', t.closest('[data-id]')?.dataset.id);
const stellen = p => { L.merken(p); neu(); };
const wechsel = k => { board = k; filter = ''; suche = ''; schnell = ''; listeMehr = 100; stellen({ board: k }); };
function planen(d) {
  const c = db.get('contacts', d.contactId), n = c ? fullName(c) : d.titel, leg = async (t, tage) => { const a = await L.aufgabeAnlegen(d, t, L.inTagen(tage)); toast(`✓ ${t} – ${fmtDate(L.inTagen(tage))}`, '', { label: 'Rückgängig', fn: () => db.del('tasks', a.id) }); };
  return [['📞 Morgen anrufen', () => leg('Anrufen: ' + n, 1)], ['📞 In 3 Tagen anrufen', () => leg('Anrufen: ' + n, 3)], ['⏰ In 1 Woche nachfassen', () => leg('Nachfassen: ' + n, 7)],
    ['▦ Termin …', () => eventForm({ titel: 'Termin ' + n, contactId: d.contactId, propertyId: d.propertyId, dealId: d.id })], ['✓ Eigene Aufgabe …', () => taskForm({ titel: '', faellig: L.inTagen(1), contactId: d.contactId, propertyId: d.propertyId, dealId: d.id })]];
}
function csv() {
  const F = PIPELINES[board].felder || [], K = d => db.get('contacts', d.contactId);
  download(`${PIPELINES[board].name} ${today()}.csv`, toCSV(zeilen(), [['titel', 'Karte'], [d => sl(boards.stufeVon(d), board), 'Stufe'], ['wert', 'Wert'], [d => K(d) ? fullName(K(d)) : '', 'Kontakt'], [d => K(d)?.mobil || K(d)?.tel || '', 'Telefon'], [d => K(d)?.email || '', 'E-Mail'], [d => db.get('properties', d.propertyId)?.titel || '', 'Objekt'], [d => L.schrittVon(d)?.text || '', 'Nächster Schritt'], [d => fmtDate(L.schrittVon(d)?.faellig), 'Fällig'], ...F.map(f => [d => L.feldWert(f, d), f.name]), ['verlustGrund', 'Verlustgrund'], ['notiz', 'Notiz']]), 'text/csv');
}
function tabellenMenue(b) {
  const k = board, eigen = !boards.istStandard(k), zuletzt = L.tabellen().length < 2;
  menue(b, [['✎ Tabelle umbenennen', () => V.tabelleForm(k)], ['☑ Eigene Felder', () => V.felderForm(k)], ['↕ Reihenfolge der Karten', () => setTimeout(() => menue(b.isConnected ? b : wurzel.querySelector('[data-tmenu]'), Object.entries(ORDNUNG).map(([o, l]) => [(o === ordnung ? '✓ ' : '') + l, () => { ordnung = o; stellen({ ordnung: o }); }]), 'Reihenfolge der Karten'))], null,
    ['⇄ Tabellen ordnen & einblenden', () => V.tabellenVerwalten(k2 => wechsel(k2 || ''))], ['⬇ Als CSV-Datei speichern', csv], null,
    ...(zuletzt ? [] : [['Tabelle ausblenden', () => V.ausblenden(k)]]), ...(eigen && !zuletzt ? [['Tabelle löschen', () => V.tabelleLoeschenDlg(k, () => wechsel('')), true]] : [])], PIPELINES[k].name);
}
function stufenMenue(b, s) {
  const P = PIPELINES[board], i = P.stages.indexOf(s), fest = boards.istStandard(board) && boards.istFest(board, s);
  menue(b, [['✎ Umbenennen', () => umbenennen(s)], ['🎨 Farbe & Einstellungen', () => V.stufeForm(board, s)], ...(i > 0 ? [['← Nach links', () => V.stufeVerschieben(board, s, i - 1)]] : []), ...(i < P.stages.length - 1 ? [['→ Nach rechts', () => V.stufeVerschieben(board, s, i + 1)]] : []), null,
    [fest ? '🔒 Warum nicht löschbar?' : 'Stufe löschen', () => V.stufeLoeschenDlg(board, s), !fest]], sl(s, board));
}
function umbenennen(s) {
  const b = wurzel.querySelector(`.col[data-stage="${CSS.escape(s)}"] .cname`); if (!b) return;
  const h = b.closest('.colh'), i = document.createElement('input'); i.className = 'cname'; i.value = sl(s, board); i.setAttribute('aria-label', 'Name der Stufe'); h.draggable = false; b.replaceWith(i); i.focus(); i.select();
  let fertig = false; const ende = async ok => { if (fertig) return; fertig = true; if (ok) await V.stufeUmbenennen(board, s, i.value); neu(); };
  i.onblur = () => ende(true); i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ende(true); } if (e.key === 'Escape') ende(false); };
}
function stufeNeu(b) {
  const f = document.createElement('input'); f.placeholder = 'Name, dann Enter'; f.setAttribute('aria-label', 'Name der neuen Stufe'); b.replaceWith(f); f.focus();
  let fertig = false; const ende = async ok => { if (fertig) return; fertig = true; const s = ok && await V.stufeNeu(board, f.value); neu(); if (s) wurzel.querySelector(`.col[data-stage="${CSS.escape(s)}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' }); };
  f.onblur = () => ende(true); f.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ende(true); } if (e.key === 'Escape') ende(false); };
}
// Schnellanlage: vorhandene Kontakte zuerst, dann „neu“, dann Karte ohne Kontakt
function vorschlaege(i) {
  const q = i.value.trim(), box = i.parentElement.querySelector('.bvor'); vor = []; vorAn = 0;
  if (q.length >= 2) { for (const c of L.kontaktSuche(q)) { const da = alle().find(d => d.contactId === c.id && boards.istOffen(d)); vor.push({ c, t: fullName(c), s: da ? `hat schon eine Karte in „${sl(boards.stufeVon(da), board)}“` : [c.kategorie, c.mobil || c.tel || c.email, c.ort].filter(Boolean).join(' · ') }); } vor.push({ q, neu: true, t: `＋ „${q}“`, s: 'neuer Kontakt mit Karte' }, { q, t: `▤ „${q}“`, s: 'nur eine Karte, ohne Kontakt' }); }
  box.innerHTML = vor.map((v, n) => html`<button type="button" role="option" aria-selected="${!n}" class="${n ? '' : 'an'}" data-vor="${n}"><b>${v.t}</b><small>${v.s}</small></button>`.s).join(''); box.hidden = !vor.length;
}
async function schnellAnlegen(n) {
  const v = vor[n], stage = schnell; if (!v) return; vor = [];
  const k = v.neu ? await L.kontaktAnlegen(v.q, board) : null, c = v.c || k?.c, i = wurzel.querySelector('[data-schnell]'); if (i) i.value = '';
  const { d, zurueck } = await L.karteAnlegen({ board, stage, contactId: c?.id || '', titel: c ? '' : v.q });
  toast(`✓ ${d.titel}${v.neu ? ' – Kontakt und Karte angelegt' : ''}`, '', { label: 'Rückgängig', fn: async () => { await zurueck(); if (k) await k.zurueck(); neu(); } });
  neu(); wurzel.querySelector('[data-schnell]')?.focus();
}
function binden(el) {
  const w = el.querySelector('.bd'); let klickWeg = 0;
  w.addEventListener('click', async e => {
    const b = e.target.closest('button'), D = b?.dataset;
    if (!b) { const k = e.target.closest('.deal'); if (k && !e.target.closest('a,select,input') && Date.now() - klickWeg > 200) dealForm(karteVon(k)); return; }
    if (D.b) return D.b === board ? null : wechsel(D.b);
    if ('new' in D) return dealForm({ board, stage: PIPELINES[board].stages[0] });
    if (D.ans) { ansicht = D.ans; return stellen({ ansicht }); }
    if ('sauf' in D) { sucheAuf = !w.classList.contains('suchauf'); if (!sucheAuf) { suche = ''; filter = ''; } neu(); if (sucheAuf) wurzel.querySelector('[data-suche]').focus(); return; }
    if ('tneu' in D) return V.neueTabelle(wechsel);
    if ('tmenu' in D) return tabellenMenue(b);
    if (D.pf) { filter = filter === D.pf ? '' : D.pf; return neu(); }
    if ('waise' in D) { for (const d of db.all('deals').filter(d => !PIPELINES[d.board])) await L.inTabelle(d, board, true); return neu(); }
    if (D.sprung) { const k = w.querySelector('.kanban'), c = k.querySelector(`.col[data-stage="${CSS.escape(D.sprung)}"]`); return k.scrollTo({ left: c.offsetLeft - k.offsetLeft, behavior: 'smooth' }); }
    if (D.add) { schnell = D.add; neu(); return wurzel.querySelector('[data-schnell]')?.focus(); }
    if ('schnellzu' in D) { schnell = ''; return neu(); }
    if (D.vor) return schnellAnlegen(+D.vor);
    if ('umb' in D) return umbenennen(b.closest('.col').dataset.stage);
    if ('smenu' in D) return stufenMenue(b, b.closest('.col').dataset.stage);
    if ('stufeneu' in D) return stufeNeu(b);
    if ('mehr' in D) { const s = b.closest('.col').dataset.stage; mehr[board + s] = (mehr[board + s] || PRO_SPALTE) + 60; return neu(); }
    if ('lmehr' in D) { listeMehr += 200; return neu(); }
    if (D.sort) { sort = [D.sort, sort[0] === D.sort ? -sort[1] : D.sort === 'wert' ? -1 : 1]; return neu(); }
    const d = karteVon(b); if (!d) return;
    if ('auf' in D) return dealForm(d);
    if ('wa' in D) return whatsapp(db.get('contacts', d.contactId), db.get('properties', d.propertyId));
    if ('plan' in D) return menue(b, planen(d), 'Nächster Schritt');
    if ('grund' in D) return menue(b, [...L.gruende(board).map(g => [g, () => L.aendern(d.id, { verlustGrund: g })]), ['✎ Anderer Grund …', () => dealForm(d)]], 'Warum verloren?');
    if ('mv' in D) { const S = PIPELINES[board].stages; await L.verschieben(d, S[S.indexOf(boards.stufeVon(d)) + 1]); return neu(); }
  });
  w.addEventListener('dragend', () => { klickWeg = Date.now(); });
  w.addEventListener('change', async e => {
    const t = e.target, d = t.closest('[data-id]') && karteVon(t); if (!d) return;
    if (t.matches('[data-st]')) { t.blur(); await L.verschieben(d, t.value); return neu(); }
    if (t.matches('[data-wert]')) { const v = L.zahl(t.value); if (v === null) { t.value = d.wert ? num(d.wert) : ''; return toast('Bitte eine Zahl eingeben', 'err'); } await L.aendern(d.id, { wert: v }); t.value = v === '' ? '' : num(v); toast('Wert gespeichert'); }
    if (t.matches('[data-schritt],[data-am]')) {
      const z = t.closest('tr'), f = z.querySelector('[data-schritt]'), am = z.querySelector('[data-am]'), text = f.value.trim(), s = L.schrittVon(d);
      if (!text) { if (s) f.value = s.text; return t === f && s ? toast('Zum Abhaken die Karte öffnen') : null; }
      if (!am.value && t === f && !s) am.value = L.inTagen(1);
      if (t === am && s?.task && am.value) { await aufgabeSchieben([s.task], am.value); return am.classList.toggle('late', am.value < today()); }
      if (s?.task) await db.save('tasks', { ...s.task, titel: text === s.text ? s.task.titel : text, faellig: am.value }); else { await L.aufgabeAnlegen(d, text, am.value); if (d.naechsterSchritt) await L.aendern(d.id, { naechsterSchritt: '', faellig: '' }); }
      am.classList.toggle('late', !!am.value && am.value < today()); toast('Nächster Schritt gespeichert');
    }
  });
  const suchen = debounce(() => { if (wurzel.contains(w)) inhalt(); }, 120);
  w.addEventListener('input', e => { if (e.target.matches('[data-suche]')) { suche = e.target.value; suchen(); } if (e.target.matches('[data-schnell]')) vorschlaege(e.target); });
  w.addEventListener('mousedown', e => { if (e.target.closest('.bvor')) e.preventDefault(); });
  w.addEventListener('focusout', e => { if (e.target.matches('[data-schnell]')) setTimeout(() => { const i = wurzel?.querySelector('[data-schnell]'); if (i && i !== document.activeElement && !i.value && schnell) { schnell = ''; neu(); } }, 200); });
  w.addEventListener('keydown', e => {
    const t = e.target;
    if (t.matches('.deal') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return dealForm(karteVon(t)); }
    if (t.matches('.bliste input') && e.key === 'Enter') return t.blur();
    if (!t.matches('[data-schnell]')) return;
    if (e.key === 'Escape') { schnell = ''; return neu(); }
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!vor.length) vorschlaege(t); return schnellAnlegen(vorAn); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!vor.length) return; vorAn = (vorAn + (e.key === 'ArrowDown' ? 1 : -1) + vor.length) % vor.length; t.parentElement.querySelectorAll('[data-vor]').forEach((x, n) => { x.classList.toggle('an', n === vorAn); x.setAttribute('aria-selected', n === vorAn); }); }
  });
}
