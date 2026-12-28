// Kundenseite für Käufer: gemeinsame Rechnung, Regler, Diagramm, Fachbegriffe und Anfragen (Objektseite + Vergleich)
// Die Rechnung ist dieselbe wie im Angebot (crm/angebot/angebot.js, rechne()). Gleiche Eingaben → gleiche Zahlen.
import { h, api, vorschau, meldung } from './basis.js';
import * as B from '/crm/js/begriffe.js';

const fin = n => Number.isFinite(n) ? n : 0;
const zf = (n, d = 0) => Math.abs(fin(n)).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const minus = (n, d) => Number(Math.abs(fin(n)).toFixed(d || 0)) > 0 && n < 0;   // „− 0 €“ vermeiden
export const eur = (n, d = 0) => (minus(n, d) ? '−\u00A0' : '') + zf(n, d) + '\u00A0€';
export const eurV = (n, d = 0) => (minus(n, d) ? '−\u00A0' : '+\u00A0') + zf(n, d) + '\u00A0€';
export const pz = (n, d = 2) => (minus(n, d) ? '−\u00A0' : '') + zf(n, d) + '\u00A0%';
export const pzK = n => fin(n).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + '\u00A0%';
export const qm = n => fin(n).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + '\u00A0m²';

// ---------------------------------------------------------------- Rechnung
export const STANDARD = { st: 42, ek: 20, tilg: 1, nk: 5.5, zins: 4.5 };
/** fehlende oder unsinnige Annahmen durch Standardwerte ersetzen */
export function annahmenVon(a = {}, o = {}) {
  const n = (v, ers, von, bis) => { const x = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(x) ? Math.min(bis, Math.max(von, x)) : ers; };
  return { ek: n(a.ek, STANDARD.ek, 0, 100), zins: n(a.zins ?? o.zins, STANDARD.zins, 0, 15), tilg: n(a.tilg, STANDARD.tilg, 0, 10), st: n(a.st, STANDARD.st, 0, 50), nk: n(a.nk, STANDARD.nk, 0, 20) };
}
/** o: { kp, miete, nu, afa, geb }, A: { ek, zins, tilg, st, nk } */
export function rechne(o, A) {
  const kp = fin(+o.kp), miete = fin(+o.miete), nu = fin(+o.nu), afa = fin(+o.afa) || 2, geb = fin(+o.geb) || 80, r = { kp, miete, nu, afa, geb };
  r.nk = kp * A.nk / 100; r.ges = kp + r.nk; r.darl = kp * (1 - A.ek / 100); r.ek = r.ges - r.darl;
  r.rate = r.darl * (A.zins + A.tilg) / 100 / 12; r.vor = miete - r.rate - nu;
  r.gebE = kp * geb / 100; r.afaE = Math.round(r.gebE * afa / 100);
  r.mietJ = Math.round(miete * 12); r.zinsJ = Math.round(r.darl * A.zins / 100); r.nuJ = Math.round(nu * 12);
  r.erg = r.mietJ - r.afaE - r.zinsJ - r.nuJ; r.tax = Math.round(-r.erg * A.st / 100); r.nach = r.vor + r.tax / 12;
  r.rendite = kp ? r.mietJ / kp * 100 : 0;
  // Jahr für Jahr: Zinsen auf die Restschuld, Abschreibung nur bis das Gebäude abgeschrieben ist
  const ann = r.rate * 12; let rest = r.darl, ab = 0, tilg = 0, tax = 0, konto = 0; r.jahr = [];
  for (let j = 1; j <= 30; j++) {
    const zi = rest * A.zins / 100, tg = Math.max(0, Math.min(rest, ann - zi)), a = Math.min(r.afaE, Math.max(0, Math.round(r.gebE - ab)));
    rest -= tg; ab += a; const tx = Math.round(-(r.mietJ - a - Math.round(zi) - r.nuJ) * A.st / 100);
    tilg += tg; tax += tx; konto += miete * 12 - nu * 12 - Math.min(ann, zi + tg) + tx;
    r.jahr.push({ tx, tilg, tax, rest, konto });
  }
  return r;
}
/** Wert minus Restschuld, Jahr 0 bis n, bei p % Wertentwicklung im Jahr */
export const vermoegen = (r, p, n) => Array.from({ length: n + 1 }, (_, j) => r.kp * (1 + p / 100) ** j - (j ? r.jahr[j - 1].rest : r.darl));

// ---------------------------------------------------------------- Fachbegriffe zum Antippen
/** Wort mit Erklärung; ohne Eintrag bleibt es normaler Text */
export function wort(schluessel, text) {
  const b = B.BEGRIFFE?.[schluessel]; if (!b?.s) return text;
  const k = h('button.wort', { type: 'button', 'aria-expanded': 'false', title: 'Erklärung anzeigen' }, text);
  k.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    const zeile = k.closest('[data-zeile]') || k.parentNode, da = zeile.nextElementSibling?.classList.contains('erkl') && zeile.nextElementSibling.dataset.k === schluessel;
    if (zeile.nextElementSibling?.classList.contains('erkl')) zeile.nextElementSibling.remove();
    zeile.querySelectorAll('.wort').forEach(x => x.setAttribute('aria-expanded', 'false'));
    if (!da) { zeile.after(h(zeile.tagName === 'LI' ? 'li.erkl' : 'p.erkl', { 'data-k': schluessel, role: 'note' }, h('b', {}, b.t || text), ' ', b.s)); k.setAttribute('aria-expanded', 'true'); }
  };
  return k;
}

// ---------------------------------------------------------------- Regler
const REGLER = [
  { k: 'ek', l: 'Eigenkapital', b: 'eigenkapital', min: 0, max: 60, step: 1, f: v => pz(v, 0), neben: r => r ? eur(r.ek) + ' mit Kaufnebenkosten' : 'vom Kaufpreis, dazu die Kaufnebenkosten' },
  { k: 'zins', l: 'Zins', b: 'zinsbindung', min: 1, max: 7, step: 0.05, f: v => pz(v), neben: () => 'Beispielannahme, kein Kreditangebot' },
  { k: 'tilg', l: 'Tilgung', b: 'tilgung', min: 1, max: 5, step: 0.25, f: pzK, neben: () => 'im ersten Jahr' },
  { k: 'st', l: 'Steuersatz', b: 'steuersatz', min: 0, max: 45, step: 1, f: v => pz(v, 0), neben: () => 'Ihr persönlicher Grenzsteuersatz' },
];
export function schieber({ l, b, min, max, step, f, neben, wert, setzen }) {
  const aus = h('b', { 'aria-hidden': 'true' }), n = h('small', {});
  const i = h('input.regler', { type: 'range', 'aria-label': l }); i.min = Math.min(min, wert); i.max = Math.max(max, wert); i.step = 'any'; i.value = wert; let stand = null;
  const zeig = r => { if (r !== undefined) stand = r; aus.textContent = f(wert); n.textContent = neben ? neben(stand) : ''; i.setAttribute('aria-valuetext', f(wert)); i.style.setProperty('--p', (i.max - i.min ? (wert - i.min) / (i.max - i.min) * 100 : 0) + '%'); };
  const nimm = w => { wert = Math.round(Math.min(+i.max, Math.max(+i.min, Math.round(w / step) * step)) * 100) / 100; zeig(); setzen(wert); };   // krumme Startwerte bleiben erhalten, erst beim Schieben wird gerastet
  i.oninput = () => nimm(+i.value); i.onchange = () => { i.value = wert; };
  i.onkeydown = e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key]; if (d) { e.preventDefault(); nimm(wert + d * step); i.value = wert; } };
  zeig();
  return { el: h('div.rg', {}, h('div.rg-k', { 'data-zeile': '' }, h('span', {}, b ? wort(b, l) : l), aus), i, n), zeig, setze: w => { wert = w; i.value = w; zeig(); } };
}
/** vier Regler; A wird direkt geändert, danach geändert() */
export function regler(A, geaendert, ohne = []) {
  const start = { ...A }, zurueck = h('button.leise', { type: 'button', hidden: true }, 'Zurück auf Anfang');
  const L = REGLER.filter(x => !ohne.includes(x.k)).map(x => ({ k: x.k, ...schieber({ ...x, wert: A[x.k], setzen: v => { A[x.k] = v; melde(); } }) }));
  const melde = () => { zurueck.hidden = L.every(x => A[x.k] === start[x.k]); geaendert(); };
  zurueck.onclick = () => { Object.assign(A, start); L.forEach(x => x.setze(A[x.k])); melde(); L[0].el.querySelector('input').focus({ preventScroll: true }); };
  return { el: h('div.regler-feld', {}, L.map(x => x.el), zurueck), zeig: r => L.forEach(x => x.zeig(r)) };
}

// ---------------------------------------------------------------- Diagramm: Vermögensaufbau
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attr = {}, ...kinder) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attr)) e.setAttribute(k, v); e.append(...kinder); return e; };
const kurzEur = v => (v < 0 ? '−' : '') + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' T€' : Math.abs(v) + '\u00A0€');
const FARBE = ['#5b8def', '#c4923a', '#35a07a'];
export function vermoegensteil(holeR, { eigen = 2.5 } = {}) {
  const Z = { jahre: 20, eigen, aktiv: 1, punkt: null };
  const saetze = () => [0, 1.5, Z.eigen], NAME = ['Gleichbleibend', 'Leichter Anstieg', 'Eigene Annahme'];
  const flaeche = h('div.dia'), karten = h('div.sz', { role: 'group', 'aria-label': 'Annahme zur Wertentwicklung' }), satz = h('div.bilanz'), tab = h('div.tab-rahmen'), tip = h('div.tip', { hidden: true });
  const svg = s('svg', { tabindex: '0', role: 'img' }); flaeche.append(svg, tip);
  const zeit = h('div.seg', { role: 'group', 'aria-label': 'Zeitraum' }, [10, 20, 30].map(n => { const b = h('button', { type: 'button', 'data-j': n }, n + ' Jahre'); b.onclick = () => { Z.jahre = n; Z.punkt = null; zeichne(); }; return b; }));
  const eigenR = schieber({ l: 'Ihre eigene Annahme im Jahr', min: -3, max: 4, step: 0.5, f: v => pz(v, 1), neben: () => 'Preise können auch fallen. Das können Sie hier ebenfalls einstellen.', wert: Z.eigen, setzen: v => { Z.eigen = v; zeichne(); } });
  const chips = NAME.map((n, i) => { const c = h('i.fb'); c.style.setProperty('--f', FARBE[i]); const w = h('b'), p = h('small'), b = h('button', { type: 'button' }, h('span', {}, c, n), p, w); b.onclick = () => { Z.aktiv = i; zeichne(); }; karten.append(b); return { b, w, p }; });
  let geo = null;
  function zeichne() {
    const r = holeR(), N = Z.jahre, S = saetze(), V = S.map(p => vermoegen(r, p, N)), b = Math.max(240, flaeche.clientWidth || 320), ho = b < 480 ? 230 : 290;
    zeit.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.j === N)));
    chips.forEach((c, i) => { c.b.setAttribute('aria-pressed', String(i === Z.aktiv)); c.p.textContent = pz(S[i], 1) + ' im Jahr'; c.w.textContent = eur(V[i][N]); });
    eigenR.el.hidden = Z.aktiv !== 2;
    // Achse mit runden Schritten
    const alle = V.flat(), hoch = Math.max(...alle, 1), tief = Math.min(0, ...alle), roh = (hoch - tief) / 4, zp = 10 ** Math.floor(Math.log10(roh)), schritt = [1, 2, 2.5, 5, 10].map(x => x * zp).find(x => x >= roh), oben = Math.ceil(hoch / schritt) * schritt, unten = Math.floor(tief / schritt) * schritt;
    const L = 52, R = 10, T = 24, U = 28, x = j => L + (b - L - R) * j / N, y = v => T + (ho - T - U) * (oben - v) / (oben - unten);
    svg.replaceChildren(); svg.setAttribute('viewBox', `0 0 ${b} ${ho}`); svg.setAttribute('width', b); svg.setAttribute('height', ho);
    svg.setAttribute('aria-label', `Ihr Anteil an der Wohnung nach ${N} Jahren: ` + S.map((p, i) => `${NAME[i]} ${pz(p, 1)}: ${eur(V[i][N])}`).join(', ') + '. Mit den Pfeiltasten Jahr für Jahr.');
    for (let v = unten; v <= oben + 1; v += schritt) svg.append(s('line', { x1: L, x2: b - R, y1: y(v), y2: y(v), class: Math.abs(v) < 1 ? 'null' : 'gitter' }), s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'achse' }, kurzEur(Math.round(v))));
    for (let j = 0; j <= N; j += { 10: 2, 20: 5, 30: 10 }[N]) svg.append(s('text', { x: x(j), y: ho - 8, 'text-anchor': j === 0 ? 'start' : j === N ? 'end' : 'middle', class: 'achse' }, j === 0 ? 'heute' : j === N ? j + ' Jahre' : String(j)));
    const weg = W => W.map((v, j) => (j ? 'L' : 'M') + x(j).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
    const a = Z.aktiv; svg.append(s('path', { d: weg(V[a]) + `L${x(N)} ${y(0)}L${x(0)} ${y(0)}Z`, fill: FARBE[a], 'fill-opacity': '.12' }));
    for (const i of [0, 1, 2].sort((p, q) => (p === a) - (q === a))) svg.append(s('path', { d: weg(V[i]), fill: 'none', stroke: FARBE[i], 'stroke-width': i === a ? 3 : 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), s('circle', { cx: x(N), cy: y(V[i][N]), r: i === a ? 5 : 4, fill: FARBE[i], stroke: '#121212', 'stroke-width': 2 }));
    const faden = s('line', { y1: T, y2: ho - U, class: 'faden', visibility: 'hidden' }); svg.append(faden);
    geo = { x, y, N, V, S, r, b, L, R, faden };
    if (Z.punkt != null) punkt(Math.min(Z.punkt, N)); else tip.hidden = true;
    const wert = r.kp * (1 + S[a] / 100) ** N, rest = r.jahr[N - 1].rest, konto = r.jahr[N - 1].konto;
    satz.replaceChildren(h('p.bz-titel', {}, `Nach ${N} Jahren, Annahme ${pz(S[a], 1)} im Jahr`),
      h('dl', {}, h('dt', {}, 'Angenommener Wert der Wohnung'), h('dd', {}, eur(wert)), h('dt', {}, 'Noch offenes Darlehen'), h('dd', {}, eur(-rest)), h('dt.su', {}, 'Ihr Anteil an der Wohnung'), h('dd.su', {}, eur(wert - rest))),
      h('p.klein.muted', {}, r.miete ? `Dafür eingesetzt: ${eur(r.ek)} am Anfang` + (konto < 0 ? ` und zusammen ${eur(-konto)} Zuzahlung nach Steuern, bei gleicher Miete und gleichem Zins.` : `. Aus Miete und Steuer kommen in dieser Zeit zusammen ${eur(konto)} dazu, bei gleicher Miete und gleichem Zins.`) : `Dafür eingesetzt: ${eur(r.ek)} am Anfang. Die monatlichen Zahlungen fehlen hier, weil keine Miete angegeben ist.`));
    tab.replaceChildren(h('table.tab', {}, h('thead', {}, h('tr', {}, ['Jahr', 'Rest\u00ADschuld', ...S.map(p => pz(p, 1))].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, V[0].map((_, j) => h('tr', {}, h('th', { scope: 'row' }, j || 'heute'), [j ? r.jahr[j - 1].rest : r.darl, ...V.map(W => W[j])].map(v => h('td', {}, (minus(v) ? '−\u00A0' : '') + zf(v))))))));
  }
  function punkt(j) {
    if (!geo || j == null) { Z.punkt = null; tip.hidden = true; geo?.faden.setAttribute('visibility', 'hidden'); return; }
    Z.punkt = j; const px = geo.x(j); geo.faden.setAttribute('x1', px); geo.faden.setAttribute('x2', px); geo.faden.setAttribute('visibility', 'visible');
    tip.replaceChildren(h('p', {}, j ? `Nach ${j} Jahr${j === 1 ? '' : 'en'}` : 'Heute'), ...[2, 1, 0].sort((p, q) => geo.V[q][j] - geo.V[p][j]).map(i => { const f = h('i.fb'); f.style.setProperty('--f', FARBE[i]); return h('div', {}, f, h('b', {}, eur(geo.V[i][j])), h('span', {}, pz(geo.S[i], 1))); }));
    tip.hidden = false; const w = tip.offsetWidth; tip.style.setProperty('left', Math.max(geo.L, Math.min(geo.b - geo.R - w, px > geo.b / 2 ? px - w - 12 : px + 12)) + 'px');
  }
  const zeiger = e => { if (!geo) return; const q = svg.getBoundingClientRect(); punkt(Math.max(0, Math.min(geo.N, Math.round((e.clientX - q.left - geo.L) / (geo.b - geo.L - geo.R) * geo.N)))); };
  svg.addEventListener('pointermove', zeiger); svg.addEventListener('pointerdown', zeiger); svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') punkt(null); }); svg.addEventListener('blur', () => punkt(null));
  svg.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d && geo) { e.preventDefault(); punkt(Math.max(0, Math.min(geo.N, (Z.punkt ?? (d > 0 ? -1 : geo.N + 1)) + d))); } else if (e.key === 'Escape') punkt(null); });
  let breit = 0; new ResizeObserver(() => { const w = flaeche.clientWidth; if (w && w !== breit) { breit = w; zeichne(); } }).observe(flaeche);
  return { zeichne, el: [h('div.dia-kopf', {}, h('p.muted', {}, 'Wert der Wohnung minus offenes Darlehen'), zeit), karten, eigenR.el, flaeche, satz, h('details.auf', {}, h('summary', {}, 'Als Tabelle ansehen'), h('p.klein.muted', {}, 'Ihr Anteil an der Wohnung in Euro, je nach Wertentwicklung.'), tab)] };
}

// ---------------------------------------------------------------- Rechenweg
export function hausgeldText(o) {
  const hg = +o.hg || 0, nu = +o.nu || 0;
  if (hg > nu && nu) return `Hausgeld gesamt ${eur(hg, 2)}. Davon sind ${eur(hg - nu, 2)} umlagefähig. Das zahlt der Mieter über die Nebenkosten.`;
  if (!nu) return (hg ? `Hausgeld gesamt ${eur(hg, 2)}. ` : '') + 'Der nicht umlagefähige Teil ist noch nicht angegeben und deshalb nicht abgezogen.';
  return '';
}
/** Üblicher Satz ohne Gutachten: vor 1925 gebaut 2,5 %, ab 2023 3 %, sonst 2 % (§ 7 Abs. 4 EStG) */
export const regelAfa = o => { const bj = parseInt(o.bj) || 0; return bj && bj < 1925 ? 2.5 : bj >= 2023 ? 3 : 2; };
export function rechenweg(r, A, o) {
  const z = (l, w, kl = '') => h('li' + kl, { 'data-zeile': '' }, h('span', {}, l), h('b', {}, w));
  const J = r.afa > 0 ? Math.round(100 / r.afa) : 50, hgt = hausgeldText(o);
  return h('div.weg', {},
    h('div', {}, h('h3', {}, 'Am Anfang'), h('ul', {}, z('Kaufpreis', eur(r.kp)), z([wort('nebenkosten', 'Kaufnebenkosten'), ` ${pzK(A.nk)}`], eurV(r.nk)), z('Darlehen', eur(-r.darl)), z('Ihr Eigenkapital', eur(r.ek), '.su'))),
    r.miete ? h('div', {}, h('h3', {}, 'Auf Ihrem Konto, pro Monat'), h('ul', {}, z([wort('kaltmiete', 'Kaltmiete'), o.verm === false ? ' (angesetzt)' : null], eurV(r.miete, 2)), z([wort('annuitaet', 'Rate'), ', Beispielannahme'], eur(-r.rate, 2)), z(wort('hausgeldNu', 'Hausgeld, nicht umlagefähig'), r.nu ? eur(-r.nu, 2) : 'nicht angegeben'), z(wort('cashflow', 'Vor Steuern'), eurV(r.vor, 2), '.zw'), z('Steuerwirkung im Beispiel', eurV(r.tax / 12, 2)), z('Nach Steuern', eurV(r.nach, 2), '.su')), hgt ? h('p.klein.muted', {}, hgt) : null) : null,
    r.miete ? h('div', {}, h('h3', {}, 'Für das Finanzamt, erstes Jahr'), h('ul', {}, z('Mieteinnahmen', eurV(r.mietJ)), z('Zinsen', eur(-r.zinsJ)), z('Hausgeld, nicht umlagefähig', r.nuJ ? eur(-r.nuJ) : 'nicht angegeben'), z([wort('afa', 'Abschreibung'), ` ${pz(r.afa)} auf ${pz(r.geb, 0)} `, wort('gebaeudeanteil', 'Gebäudeanteil')], eur(-r.afaE)), z('Ergebnis fürs Finanzamt', eurV(r.erg), '.zw'), z(`Steuerwirkung im Beispiel bei ${pz(A.st, 0)}`, eurV(r.tax), '.su')),
      r.afa > regelAfa(o) + .01 ? h('p.klein.muted', {}, `Gerechnet mit ${J} Jahren Restnutzungsdauer. Dafür braucht es ein Gutachten${o.gut ? ', das vorliegt' : ', das noch nicht vorliegt'}. Ob das Finanzamt es anerkennt, klärt Ihr Steuerberater.`) : null) : null);
}
export const hinweis = (mehr = '') => h('p.recht', {}, 'Beispielrechnung, keine Zusage und keine Prognose. Sie ersetzt keine Steuer-, Anlage- oder Finanzierungsberatung. Zins und Rate sind angenommen und kein Kreditangebot. Die Miete ist nicht garantiert. Hausgeld ist vereinfacht ganz abgezogen, die enthaltene Rücklage wirkt steuerlich meist erst später. Kosten, Steuern und Preise können sich ändern. ' + mehr);

// ---------------------------------------------------------------- Anfragen: Merken, Reservieren, Frage
export const STAND = { frei: 'Verfügbar', reserviert: 'Gerade reserviert', vergeben: 'Nicht mehr verfügbar', mein: 'Für Sie reserviert', gekauft: 'Abgeschlossen' };
/** Für diesen Kunden reserviert (bestätigte Anfrage oder am Telefon reserviert) */
export const istMein = (M, p) => M.stand(p) === 'mein' || (M.stand(p) !== 'vergeben' && M.stand(p) !== 'gekauft' && M.hat('reservierung', p)?.status === 'bestaetigt');
export function toast(t) {
  let k = document.querySelector('.hinw'); if (!k) { k = h('div.hinw', { role: 'status' }); document.body.append(k); }
  k.textContent = t; k.classList.add('da'); clearTimeout(k._t); k._t = setTimeout(() => k.classList.remove('da'), 3200);
}
/** Zustand der Kundenwünsche zu diesem Link; horch(fn) wird nach jeder Änderung gerufen */
export function wunschModell(D) {
  const W = { liste: [...(D.wuensche || [])], fn: [] };
  const M = {
    D, horch: f => { W.fn.push(f); }, stand: p => typeof D.stand === 'object' && D.stand ? D.stand[p] || '' : D.stand || '', hat: (art, p) => W.liste.find(w => w.art === art && w.p === p) || null, melde: () => W.fn.forEach(f => f()),
    vergeben(p) { if (typeof D.stand === 'object' && D.stand) D.stand[p] = 'vergeben'; else D.stand = 'vergeben'; M.melde(); },
    async sende(art, p, mehr = {}) {
      const r = await api('wunsch', { art, p, ...mehr });
      if (r.vorschau) { W.liste = W.liste.filter(w => !(w.art === art && w.p === p)); if (!mehr.weg) W.liste.push({ art, p, zeit: new Date().toISOString(), status: 'neu' }); } else W.liste = r.wuensche || W.liste;
      M.melde();
    },
    async merken(p) {
      if (M.laeuft) return; M.laeuft = true;
      const alt = W.liste, an = !!M.hat('merken', p); W.liste = an ? alt.filter(w => !(w.art === 'merken' && w.p === p)) : [...alt, { art: 'merken', p }]; M.melde();   // sofort zeigen, danach speichern
      try { await M.sende('merken', p, an ? { weg: true } : {}); toast(an ? 'Nicht mehr gemerkt' : 'Gemerkt'); } catch (e) { W.liste = alt; M.melde(); toast(e.message); }
      M.laeuft = false;
    },
  };
  return M;
}
export function herz(M, p, name) {
  const b = h('button.herz', { type: 'button' }, s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: 'M12 20.3S3.8 15.4 3.8 9.4A4.5 4.5 0 0 1 12 6.9a4.5 4.5 0 0 1 8.2 2.5c0 6-8.2 10.9-8.2 10.9Z' }))); b.onclick = () => M.merken(p);
  b.setAttribute('aria-label', `${name} merken`); const z = () => b.setAttribute('aria-pressed', String(!!M.hat('merken', p))); z(); M.horch(z); return b;
}
export function schild(M, p) {
  const e = h('span.schild'), z = () => { const st = M.stand(p), best = istMein(M, p); e.hidden = !st; e.dataset.s = best ? 'mein' : st; e.textContent = best ? 'Für Sie reserviert' : STAND[st] || ''; }; z(); M.horch(z); return e;
}
function blatt(titel) {
  const zu = h('button.zu', { type: 'button', 'aria-label': 'Schließen' }, '×'), kopf = h('h2', {}, titel), innen = h('div.blatt-i'), d = h('dialog.blatt', { 'aria-label': titel }, h('div.blatt-k', {}, kopf, zu), innen);
  zu.onclick = () => d.close(); d.addEventListener('click', e => { if (e.target === d) d.close(); }); d.addEventListener('close', () => { document.documentElement.classList.remove('fest'); d.remove(); });
  document.body.append(d); document.documentElement.classList.add('fest'); d.showModal(); return { d, kopf, innen };
}
const kontaktVon = D => D.bekannt || {};   // nur angedeutet („•••• 176“): leer lassen heißt, wir nehmen die bekannten Daten
const werVon = D => D.absender?.name || 'Ihr Ansprechpartner';
export const istMiete = D => D.rechnung?.art === 'Miete';
const feld = (name, label, typ, wert, breit, attr = {}) => h('label.f' + (breit ? '.breit' : ''), {}, h('span', {}, label), typ === 'lang' ? h('textarea', { name, rows: 3, maxLength: 1000, ...attr }) : h('input', { name, type: typ, value: wert || '', ...attr }));
function formular(M, { textLabel, platz, frage, erreichbar, knopf, oben, unten, zu, art, fertig }) {
  const D = M.D, k = kontaktVon(D), f = h('form', { novalidate: true }), los = h('button.btn.haupt.breit', { type: 'submit' }, knopf), txt = feld('text', textLabel, 'lang', '', true, { placeholder: platz || '' });
  f.append(...[oben, h('div.raster', {}, frage ? txt : null, D.name ? null : feld('name', 'Ihr Name', 'text', '', true, { autocomplete: 'name' }), feld('tel', 'Telefon', 'tel', '', false, { autocomplete: 'tel', inputMode: 'tel', placeholder: k.tel || '' }), feld('email', 'E-Mail', 'email', '', false, { autocomplete: 'email', placeholder: k.email || '' }), frage ? null : txt), k.tel || k.email ? h('p.klein.muted', {}, 'Ihre Kontaktdaten haben wir schon. Nur ausfüllen, wenn sich etwas geändert hat.') : null, unten, h('div.reihe', {}, los)].filter(Boolean));
  f.onsubmit = async e => {
    e.preventDefault(); f.querySelectorAll('.meldung').forEach(x => x.remove()); const v = Object.fromEntries([...new FormData(f)].map(([a, w]) => [a, String(w).trim()])), p = zu(v);
    const fehl = !D.name && v.name.length < 2 ? 'Bitte Ihren Namen angeben.' : frage && v.text.length < 3 ? 'Bitte schreiben Sie kurz Ihre Frage.' : erreichbar && !v.tel && !v.email && !k.tel && !k.email ? 'Bitte Telefon oder E-Mail angeben, damit wir Sie erreichen.' : v.email && !/^\S+@\S+\.\S+$/.test(v.email) ? 'Bitte die E-Mail-Adresse prüfen.' : '';
    if (fehl) { los.parentNode.after(meldung(fehl)); return; }
    los.disabled = true; los.textContent = 'Wird gesendet …';
    try { await M.sende(art, p, { text: v.text, tel: v.tel, email: v.email, ...(v.name ? { name: v.name } : {}) }); fertig(); }
    catch (x) { los.textContent = knopf; los.disabled = x.status === 409; los.parentNode.after(meldung(x.message)); if (x.status === 409) M.vergeben(p); }
  };
  return f;
}
function geschafft(B2, t, ...x) {
  const zu = h('button.btn.haupt.breit', { type: 'button' }, 'Fertig'); zu.onclick = () => { B2.d.close(); if (t.startsWith('Ihre Frage')) return; [...document.querySelectorAll('.anfrage')].find(e => !e.hidden && e.dataset.neu)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }; B2.kopf.textContent = 'Vielen Dank';
  B2.innen.replaceChildren(...[h('div.ok-kopf', {}, h('span.haken', { 'aria-hidden': 'true' }, '✓'), h('p.erfolg', { role: 'status' }, t)), vorschau ? h('p.klein.muted', {}, 'Vorschau: Es wurde nichts gesendet.') : null, ...x, h('div.reihe', {}, zu)].filter(Boolean)); zu.focus();
}
export function reservierenBlatt(M, p, name) {
  const warte = M.stand(p) === 'reserviert', mi = istMiete(M.D), wer = werVon(M.D), X = blatt(warte ? 'Auf die Warteliste' : mi ? 'Interesse anmelden' : 'Reservierung anfragen');
  X.innen.append(formular(M, { art: 'reservierung', zu: () => p, erreichbar: true, knopf: warte ? 'Auf die Warteliste setzen' : mi ? 'Unverbindlich anmelden' : 'Unverbindlich anfragen', textLabel: 'Nachricht (optional)', platz: 'z. B. wann wir Sie gut erreichen',
    oben: h('p', {}, h('b', {}, name), h('br'), h('span.muted', {}, warte ? 'Die Wohnung ist gerade reserviert. Wird sie wieder frei, melden wir uns bei Ihnen.' : `${wer} meldet sich danach persönlich bei Ihnen.`)),
    unten: h('div.sicher', {}, h('p', {}, h('b', {}, mi ? 'Unverbindlich und kostenlos. Verbindlich wird es erst mit dem Mietvertrag.' : 'Unverbindlich und kostenlos. Verbindlich wird ein Kauf erst beim Notar.')), mi || warte ? null : h('p.klein.muted', {}, `Die Reservierung gilt erst, wenn ${wer} sie bestätigt, und nur für eine begrenzte Zeit. Sie bindet keine Seite.`)),
    fertig: () => geschafft(X, warte ? 'Sie stehen auf der Warteliste.' : 'Ihre Anfrage ist angekommen.', h('p', {}, h('b', {}, 'So geht es weiter: '), warte ? 'Sie müssen nichts tun. Wir melden uns, sobald die Wohnung wieder frei ist.' : `${wer} prüft die Anfrage und meldet sich bei Ihnen.${mi ? '' : ' Reserviert ist die Wohnung erst mit der Bestätigung.'}`), h('p.muted.klein', {}, 'Sie können die Anfrage auf dieser Seite jederzeit zurückziehen.')) }));
}
/** objekte: [{ propertyId, titel }] – bei mehreren mit Auswahl */
export function frageBlatt(M, objekte) {
  const X = blatt('Frage stellen'), k = kontaktVon(M.D), wahl = objekte.length > 1 ? h('label.f', {}, h('span', {}, 'Zu welcher Wohnung?'), h('select', { name: 'obj' }, h('option', { value: '' }, 'Allgemein'), objekte.map(o => h('option', { value: o.propertyId }, o.titel)))) : null;
  X.innen.append(formular(M, { art: 'frage', zu: v => wahl ? v.obj : objekte[0]?.propertyId || '', erreichbar: !k.tel && !k.email && !M.D.name, frage: true, textLabel: 'Ihre Frage', knopf: 'Frage senden', oben: wahl, fertig: () => geschafft(X, 'Ihre Frage ist angekommen.', h('p', {}, `${werVon(M.D)} antwortet Ihnen persönlich.`)) }));
}
export function reservierKnopf(M, p, name, kl = '') {
  const b = h('button.btn' + kl, { type: 'button' });
  const z = () => { const st = M.stand(p), w = M.hat('reservierung', p), zu = ['vergeben', 'mein', 'gekauft'].includes(st); b.disabled = !!w || zu; b.classList.toggle('haupt', !w && !zu);
    b.textContent = zu ? (st === 'mein' ? '✓ Für Sie reserviert' : STAND[st]) : w ? (w.status === 'bestaetigt' ? '✓ Reserviert' : w.status === 'abgelehnt' ? 'Anfrage beantwortet' : (w.warteliste ?? st === 'reserviert') ? '✓ Auf der Warteliste' : '✓ Angefragt') : st === 'vergeben' ? 'Nicht mehr verfügbar' : st === 'reserviert' ? 'Auf die Warteliste' : istMiete(M.D) ? 'Interesse anmelden' : 'Reservierung anfragen'; };
  b.onclick = () => reservierenBlatt(M, p, name); z(); M.horch(z); return b;
}
/** Stand der eigenen Anfrage mit nächsten Schritten und Rückzug; unsichtbar, solange nichts angefragt ist */
export function anfrageStand(M, p, name) {
  const e = h('section.karte.anfrage', { hidden: true, 'aria-live': 'polite' }); let zurueck = false;
  const z = () => {
    const w = M.hat('reservierung', p), st = M.stand(p), mi = istMiete(M.D), wer = werVon(M.D);
    if (st === 'gekauft' || (st === 'vergeben' && w && w.status !== 'abgelehnt')) {
      e.hidden = false; e.replaceChildren(h('h2', {}, st === 'gekauft' ? 'Abgeschlossen' : 'Die Wohnung ist inzwischen vergeben'), h('p.muted', {}, st === 'gekauft' ? `${name}. Bei Fragen melden Sie sich gern.` : `${name}. Ihre Anfrage ist damit erledigt. Gern zeigen wir Ihnen andere Wohnungen.`)); return;
    }
    if (!w) {
      e.hidden = !zurueck; if (!zurueck) return;
      const b = h('button.btn', { type: 'button' }, 'Doch wieder anfragen'); b.onclick = () => reservierenBlatt(M, p, name);
      e.replaceChildren(h('h2', {}, 'Anfrage zurückgezogen'), h('p.muted', {}, `${name}. Es entstehen Ihnen keine Kosten.`), ...(st === 'vergeben' ? [] : [h('div.reihe', {}, b)])); return;
    }
    e.hidden = false;
    if (w.status === 'abgelehnt') { e.replaceChildren(h('h2', {}, 'Dieses Mal hat es nicht geklappt'), h('p.muted', {}, `${name} können wir leider nicht für Sie reservieren. Bei Fragen melden Sie sich gern.`)); return; }
    const best = w.status === 'bestaetigt', warte = !best && (w.warteliste ?? st === 'reserviert');
    const S = warte ? [['Sie stehen auf der Warteliste', 1], ['Wir melden uns, sobald die Wohnung wieder frei ist', 0]] : mi ? [['Anfrage angekommen', 1], [`${wer} meldet sich bei Ihnen`, best], ['Mietvertrag. Erst hier wird es verbindlich', 0]]
      : [['Anfrage angekommen', 1], [best ? 'Reservierung bestätigt, für eine begrenzte Zeit' : `${wer} meldet sich und bestätigt die Reservierung`, best], ['Offene Fragen und Finanzierung klären', 0], ['Notartermin. Erst hier wird der Kauf verbindlich', 0]];
    const jetzt = S.findIndex(x => !x[1]), weg = h('button.btn', { type: 'button' }, warte ? 'Von der Warteliste nehmen' : best ? (mi ? 'Zusage zurückgeben' : 'Reservierung zurückgeben') : 'Anfrage zurückziehen');
    weg.onclick = async () => { weg.disabled = true; e.querySelectorAll('.meldung').forEach(x => x.remove()); zurueck = true; try { await M.sende('reservierung', p, { weg: true }); } catch (x) { zurueck = false; weg.disabled = false; weg.after(meldung(x.message)); } };
    e.replaceChildren(h('h2', {}, best ? 'Für Sie reserviert' : warte ? 'Auf der Warteliste' : 'Ihre Anfrage läuft'), h('p.muted', {}, name), h('ol.schritte', {}, S.map(([t, ok], i) => h('li' + (ok ? '.ok' : i === jetzt ? '.jetzt' : ''), {}, t))), h('div.reihe', {}, weg));
  };
  z(); M.horch(() => { const vorher = !!e.dataset.an; z(); const jetzt = !!M.hat('reservierung', p); e.dataset.an = jetzt ? '1' : ''; if (jetzt && !vorher) { document.querySelectorAll('.anfrage').forEach(x => delete x.dataset.neu); e.dataset.neu = '1'; } }); e.dataset.an = M.hat('reservierung', p) ? '1' : ''; return e;
}
export const vorschauLeiste = () => vorschau ? h('p.vorschau', {}, 'Vorschau. Hier wird nichts gespeichert oder gesendet.') : null;
