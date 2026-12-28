// #/ablaeufe – alle laufenden Vorgänge auf einen Blick (wer ist dran?) · #/ablaeufe/<id> springt zu einem Vorgang
// #/ablaeufe/vorlagen[/kauf|miete|neu] – die drei Abläufe ansehen und anpassen
import { html, modal, toast, confirmDlg, fmtDate, inp, sel, chk } from '../util.js';
import { block, bindenIn, klappe } from '../ablauf/karten.js';
import * as L from '../ablauf/logik.js';
import * as VO from '../ablauf/vorlagen.js';

let filter = '', gezeigt = '';
const FILTER = [['', 'Alle'], ['kauf', 'Verkauf'], ['miete', 'Vermietung'], ['neu', 'Neue Wohnungen']];
export function render(el, arg) { arg === 'vorlagen' ? vorlagen(el, location.hash.split('/')[3]) : liste(el, arg ? decodeURIComponent(arg) : ''); }

function liste(el, ziel) {
  const ALLE = L.alle(), lauf = L.sortiert(ALLE.filter(v => v.laeuft)), zv = ziel && ALLE.find(v => v.id === ziel);
  if (zv && gezeigt !== ziel && filter && filter !== zv.art) filter = '';
  const A = lauf.filter(v => !filter || v.art === filter), S = k => A.filter(v => v.seite === k), ich = S('ich'), andere = S('andere'), ruht = S('ruht');
  const vorher = ALLE.filter(v => v.col === 'deals' && !v.frei && !v.ende && (!filter || v.art === filter)).length, weg = ALLE.filter(v => (v.ende || v.alt) && (!filter || v.art === filter)).slice(0, 40), n = k => lauf.filter(v => !k || v.art === k).length;
  const gruppe = (t, sub, G, cls) => G.length ? html`<section class="ab-gruppe ${cls}"><h2><span>${t} <i>${G.length}</i></span><small>${sub}</small></h2>${G.map(v => block(v))}</section>` : '';
  el.innerHTML = html`<div class="ab-seite"><div class="head"><div><h1>Abläufe</h1><p class="ab-satz">${!A.length ? 'Gerade läuft nichts, was dich braucht.' : ich.length ? `${ich.length === 1 ? 'Ein Vorgang wartet' : ich.length + ' Vorgänge warten'} auf dich${andere.length ? `, ${andere.length === 1 ? 'einer läuft' : andere.length + ' laufen'} bei anderen.` : '.'}` : 'Du musst gerade nichts tun. Andere sind am Zug.'}</p></div><div class="actions"><a class="btn" href="#/ablaeufe/vorlagen">Schritte anpassen</a></div></div>
    <div class="chips" role="group" aria-label="Filter">${FILTER.map(([k, l]) => html`<button type="button" class="chip ${filter === k ? 'on' : ''}" data-f="${k}" aria-pressed="${filter === k ? 'true' : 'false'}">${l}${n(k) ? html` <i>${n(k)}</i>` : ''}</button>`)}</div>
    ${gruppe('Du bist dran', '', ich, 'ich')}${gruppe('Andere sind dran', 'Hier musst du nur warten.', andere, 'andere')}
    ${!ich.length && !andere.length ? html`<div class="ab-leer"><b>Alles ruhig</b><p>Hier erscheint ein Vorgang, sobald jemand besichtigt hat. Neue Wohnungen siehst du, solange sie in Vorbereitung sind.</p></div>` : ''}
    ${ruht.length ? html`<details class="ab-ruht" data-ab-auf="ruht"><summary>Länger nichts passiert oder schon vergeben <i>${ruht.length}</i></summary>${ruht.map(v => block(v))}</details>` : ''}
    ${vorher ? html`<p class="ab-vor">${vorher === 1 ? 'Ein Interessent ist' : vorher + ' Interessenten sind'} noch vor der Besichtigung. Dafür gibt es keine Fristen. <a class="lnk" href="#/pipeline">Zur Pipeline</a></p>` : ''}
    ${weg.length ? html`<details class="ab-ruht" data-ab-auf="weg"><summary>Nicht verfolgt <i>${weg.length}</i></summary><ul class="ab-wegl">${weg.map(v => html`<li><span class="grow"><a href="${v.link || '#/pipeline'}">${v.name}</a><small>${v.ort}${v.f.beurk ? ' · abgeschlossen ' + fmtDate(v.f.beurk) : ''}</small></span><button type="button" class="btn" data-ab-an="${v.id}">Verfolgen</button></li>`)}</ul></details>` : ''}</div>`.s;
  const box = el.firstElementChild; for (const k of ['ruht', 'weg']) { const d = box.querySelector(`[data-ab-auf="${k}"]`); if (d) d.open = merk.has(k) || (k === 'ruht' && ruht.some(v => v.id === ziel)); }
  box.addEventListener('toggle', e => { const k = e.target.dataset?.abAuf; if (k === 'ruht' || k === 'weg') e.target.open ? merk.add(k) : merk.delete(k); }, true);
  bindenIn(box); box.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; liste(el, ziel); });
  if (ziel && gezeigt !== ziel) { klappe(ziel + ':alle'); const a = box.querySelector(`[data-ab-id="${CSS.escape(ziel)}"]`); if (a) { a.classList.add('ziel'); a.querySelector('.ab-mehr').open = true; requestAnimationFrame(() => setTimeout(() => a.isConnected && a.scrollIntoView({ block: 'start' }), 60)); } }
  gezeigt = ziel;
}
const merk = new Set();

function vorlagen(el, art) {
  if (!VO.ARTEN.includes(art)) art = 'kauf'; const V = VO.VORLAGEN[art], S = VO.schritte(art, true), miete = art === 'miete';
  el.innerHTML = html`<div class="ab-seite"><a href="#/ablaeufe" class="back">← Abläufe</a><div class="head"><div><h1>Schritte anpassen</h1><p class="ab-satz">Umbenennen, Frist ändern oder ausblenden. Gilt sofort für alle Vorgänge.</p></div><div class="actions">${VO.angepasst(art) ? html`<button type="button" class="btn" data-reset>Zurücksetzen</button>` : ''}<button type="button" class="btn primary" data-neu>＋ Eigener Schritt</button></div></div>
    <div class="chips" role="group" aria-label="Ablauf">${VO.ARTEN.map(a => html`<a class="chip ${a === art ? 'on' : ''}" href="#/ablaeufe/vorlagen/${a}">${VO.VORLAGEN[a].name}</a>`)}</div>
    ${V.stufen.map(st => { const T = S.filter(s => s.stufe === st); return T.length ? html`<section class="ab-vl"><h2>${V.kurz[st] || st}</h2><ul>${T.map(s => html`<li class="${s.aus ? 'aus' : ''}"><button type="button" data-s="${s.key}"><span class="grow"><b>${s.name}</b><small>${VO.werName(s.wer, art, miete)} · ${VO.fristText(s.frist)}</small></span>${s.eigen ? html`<em>eigener</em>` : s.aus ? html`<em>ausgeblendet</em>` : s.geaendert ? html`<em>angepasst</em>` : ''}<i aria-hidden="true">›</i></button></li>`)}</ul></section>` : ''; })}</div>`.s;
  const mitUndo = async (f, t) => { const alt = VO.stand(); await f(); toast(t, '', { label: 'Rückgängig', fn: () => VO.herstellen(alt) }); };
  const zahl = w => w === '' || w == null ? null : Math.round(Number(w));
  el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
    const s = S.find(x => x.key === b.dataset.s), std = V.schritte.find(x => x.key === s.key), f = s.frist, aenderbar = s.eigen || (f && !s.fest), vor = f && f.tage < 0;
    modal(s.eigen ? 'Eigener Schritt' : 'Schritt anpassen', html`${inp('name', 'Name', s.name, { cls: 'full', req: 1 })}
      ${s.eigen ? sel('wer', 'Wer ist am Zug?', VO.WER.slice(0, 6).map(w => [w, VO.werName(w, art) === 'Du' ? 'Ich' : VO.werName(w, art)]), s.wer) : ''}
      ${aenderbar ? inp('tage', `Frist: Tage ${VO.EREIGNIS[f?.ab || 'phase']}`, f ? Math.abs(f.tage) : '', { type: 'number', ph: 'leer = ohne Frist' }) : html`<p class="full ab-hin">${f ? `Frist: ${VO.fristText(f)}. Diese Frist ist fest.` : 'Dieser Schritt hat keine Frist.'}</p>`}
      ${chk('aus', 'Ausblenden', s.aus, { cls: 'full' })}${std?.hinweis ? html`<p class="full muted small">${std.hinweis}</p>` : ''}`, {
      onMount: m => { const t = m.querySelector('[name=tage]'); if (t) { t.min = 0; t.max = 730; t.inputMode = 'numeric'; } },
      onSave: v => { const t = zahl(v.tage); if (!v.name.trim()) return false; if (aenderbar && !s.eigen && t === null) { toast('Bitte eine Zahl eingeben', 'err'); return false; }
        return mitUndo(() => VO.aendern(art, s.key, { name: v.name.trim(), aus: !!v.aus, ...(aenderbar ? { tage: t === null ? null : vor ? -t : t } : {}), ...(s.eigen ? { wer: v.wer } : {}) }), '✓ Gespeichert'); },
      ...(s.eigen ? { danger: { label: 'Löschen', confirm: `Schritt „${s.name}“ löschen?`, fn: () => mitUndo(() => VO.weg(art, s.key), 'Schritt gelöscht') } } : {}) });
  });
  el.querySelector('[data-neu]').onclick = () => modal('Eigener Schritt', html`${inp('name', 'Was ist zu tun?', '', { cls: 'full', req: 1, ph: 'z. B. Hausgeld mit Verwalter klären' })}
      ${sel('stufe', 'In welcher Phase?', V.stufen.map(x => [x, V.kurz[x] || x]), V.stufen.at(-1))}${sel('wer', 'Wer ist am Zug?', VO.WER.slice(0, 6).map(w => [w, w === 'ich' ? 'Ich' : VO.werName(w, art)]), 'ich')}${inp('tage', 'Tage nach Beginn der Phase (leer = ohne Frist)', '', { type: 'number', cls: 'full' })}`, {
    onSave: v => { if (!v.name.trim()) return false; return mitUndo(() => VO.dazu(art, { name: v.name.trim(), stufe: v.stufe, wer: v.wer, tage: zahl(v.tage) }), '✓ Schritt ergänzt'); } });
  el.querySelector('[data-reset]')?.addEventListener('click', async () => { if (await confirmDlg(`Alle Anpassungen für „${V.name}“ zurücksetzen? Eigene Schritte werden gelöscht.`)) mitUndo(() => VO.zuruecksetzen(art), 'Zurückgesetzt'); });
}
