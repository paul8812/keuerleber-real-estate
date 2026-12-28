// Kundenseite: zwei bis drei Wohnungen nebeneinander, mit gemeinsamen Reglern
import { h, seite, setze, kontaktKarte } from './basis.js';
import * as R from './rechner.js';

const S = v => v || '–';
export function vergleich(D) {
  const O = (D.objekte || []).filter(o => o && o.propertyId).slice(0, 3), M = R.wunschModell(D), A = R.annahmenVon(D.annahmen || {}, O[0]);
  if (!O.length) return setze(h('h1', {}, D.titel || 'Ihr Vergleich'), h('div.karte', {}, h('p', {}, 'In diesem Vergleich ist gerade keine Wohnung.')), kontaktKarte(D));
  seite.classList.add('weit');
  const name = o => o.titel || 'Wohnung', bild = (o, k = '') => /^data:image\//.test(o.bild || '') ? h('img' + k, { src: o.bild, alt: '' }) : h('span.leerbild' + k, { 'aria-hidden': 'true' }, h('img', { src: '/logo/Wappen_gold.svg', alt: '' }));
  const kurz = o => o.adresse ? String(o.adresse).split(',')[0] : name(o);
  let E = O.map(o => R.rechne(o, A));
  // Zeilen: [Bezeichnung, Begriff, (o, r) → Text, Klasse]
  const mm = (o, t) => o.miete > 0 ? t : 'Miete fehlt';
  const GR = [
    ['Der Kauf', [['Kaufpreis', '', o => o.kp ? R.eur(o.kp) : '–'], ['Preis je m²', '', o => o.kp && o.qm ? R.eur(o.kp / o.qm) : '–'], ['Benötigtes Eigenkapital', 'eigenkapital', (o, r) => o.kp ? R.eur(r.ek) : '–'], ['davon Kaufnebenkosten', 'nebenkosten', (o, r) => o.kp ? R.eur(r.nk) : '–', 'leiser']]],
    ['Jeden Monat', [['Kaltmiete', 'kaltmiete', o => o.miete ? R.eur(o.miete) : 'nicht angegeben'], ['Rate, Beispielannahme', 'annuitaet', (o, r) => o.kp ? R.eur(-r.rate) : '–'], ['Hausgeld, nicht umlagefähig', 'hausgeldNu', o => o.nu ? R.eur(-o.nu) : 'nicht angegeben'], ['Vor Steuern', 'cashflow', (o, r) => mm(o, R.eurV(r.vor))], ['Steuer im Monat', '', (o, r) => mm(o, R.eurV(r.tax / 12)), 'leiser'], ['Nach Steuern', '', (o, r) => mm(o, R.eurV(r.nach)), 'stark']]],
    ['Auf einen Blick', [['Mietrendite brutto', 'mietrendite', (o, r) => o.miete && o.kp ? R.pz(r.rendite) : '–'], ['Abschreibung im Jahr', 'afa', o => o.kp ? R.pz(+o.afa || 2) : '–'], ['Darlehen getilgt nach 10 Jahren', 'tilgung', (o, r) => o.kp ? R.eur(r.jahr[9].tilg) : '–']]],
    ['Die Wohnung', [['Wohnfläche', '', o => o.qm ? R.qm(o.qm) : '–'], ['Zimmer', '', o => S(o.zi && String(o.zi).replace('.', ','))], ['Etage', '', o => S(o.e)], ['Baujahr', '', o => S(o.bj)], ['Vermietung', '', o => S(o.stat || (o.verm == null ? '' : o.verm ? 'Vermietet' : 'Unvermietet'))], ['Energieklasse', 'energieausweis', o => S(o.en)], ['Ausstattung', '', o => S((o.pl || []).join(', ')), 'leiser']]],
  ];
  const zellen = [], zeile = ([l, b, f, kl]) => h('div.vg-z' + (kl ? '.' + kl : ''), { role: 'row', 'data-zeile': '' }, h('span.vg-l', { role: 'rowheader' }, b ? R.wort(b, l) : l), O.map((o, i) => { const c = h('span.vg-w', { role: 'cell' }); zellen.push([c, () => f(o, E[i])]); return c; }));
  const tafel = (label, ...k) => { const e = h('div.vg', { role: 'table', 'aria-label': label }, k); e.style.setProperty('--n', O.length); return e; };
  const kurzTafel = tafel('Das Wichtigste', h('div.vg-kopf.gross', { role: 'row' }, h('span.vg-l', { role: 'columnheader' }), O.map(o => h('div.vg-o', { role: 'columnheader' }, bild(o), h('b', {}, kurz(o)), R.schild(M, o.propertyId)))), zeile(GR[0][1][0]), zeile(['Monatlich nach Steuern', 'cashflow', GR[1][1][5][2], 'stark']));
  const lang = tafel('Alle Angaben im Vergleich', h('div.vg-kopf', { role: 'row' }, h('span.vg-l', { role: 'columnheader' }), O.map(o => h('div.vg-o', { role: 'columnheader' }, h('b', {}, kurz(o))))));
  for (const [g, Z] of GR) { const sicht = Z.filter(([, , f]) => O.some((o, i) => f(o, E[i]) !== '–')); if (sicht.length) lang.append(h('div.vg-g', { role: 'row' }, h('h2', { role: 'rowheader' }, g)), ...sicht.map(zeile)); }
  const zeichne = () => { E = O.map(o => R.rechne(o, A)); for (const [c, f] of zellen) { const t = f(); if (c.textContent !== t) c.textContent = t; c.classList.toggle('wenig', /angegeben|fehlt/.test(t)); } };
  const G = R.regler(A, zeichne); zeichne(); G.zeig(null);
  const gut = O.filter(o => +o.afa > R.regelAfa(o) + .01), frei = O.filter(o => o.verm === false && o.miete);
  setze(R.vorschauLeiste(),
    h('header.vg-t', {}, h('h1', {}, O.length === 1 ? name(O[0]) : `${O.length === 2 ? 'Zwei' : 'Drei'} Wohnungen im Vergleich`), h('p.muted', {}, `${D.name ? `Guten Tag ${D.name}, hier` : 'Hier'} stehen Ihre Wohnungen nebeneinander. Verschieben Sie einen Regler, rechnen alle mit.`)),
    h('section.karte.vg-karte', {}, kurzTafel, h('div.vg-regler', {}, h('h2', {}, 'Ihre Annahmen'), G.el)), h('section.karte.vg-karte', {}, lang),
    R.hinweis([gut.length ? `Eine höhere Abschreibung als üblich setzt ein Gutachten zur Restnutzungsdauer voraus${gut.some(o => !o.gut) ? `, noch nicht vorhanden für ${gut.filter(o => !o.gut).map(kurz).join(' und ')}` : ''}. Ob das Finanzamt es anerkennt, klärt Ihr Steuerberater.` : '', frei.length ? `Unvermietet, mit angesetzter Miete gerechnet: ${frei.map(kurz).join(' und ')}.` : '', O.some(o => o.miete && !o.nu) ? 'Fehlendes Hausgeld ist nicht abgezogen.' : ''].filter(Boolean).join(' ')),
    h('section', {}, h('h2.vg-wahl', {}, 'Welche passt zu Ihnen?'), D.anfragbar ? h('p.muted', {}, 'Merken Sie sich eine Wohnung oder fragen Sie eine Reservierung an. Das ist unverbindlich und kostenlos.') : h('p.muted', {}, 'Merken Sie sich, was Ihnen gefällt.'),
      h('div.vg-liste', {}, O.map(o => h('article.vg-k', {}, h('div.vg-kb', {}, bild(o), R.schild(M, o.propertyId)), h('div.vg-ki', {}, h('div.held-n', {}, h('div', {}, h('h3', {}, name(o)), h('p.muted.klein', {}, [o.adresse, o.kp ? R.eur(o.kp) : ''].filter(Boolean).join(' · '))), R.herz(M, o.propertyId, name(o))), D.anfragbar ? R.reservierKnopf(M, o.propertyId, name(o), '.breit') : null))))),
    D.anfragbar ? O.map(o => R.anfrageStand(M, o.propertyId, name(o))) : null,
    h('section.karte.fragen', {}, h('div', {}, h('h2', {}, 'Noch eine Frage?'), h('p.muted', {}, `${D.absender?.name || 'Wir'} ${D.absender?.name ? 'antwortet' : 'antworten'} Ihnen persönlich.`)), h('div.reihe', {}, h('button.btn', { type: 'button', onclick: () => R.frageBlatt(M, O.map(o => ({ propertyId: o.propertyId, titel: name(o) }))) }, 'Frage stellen'), D.absender?.tel ? h('a.btn', { href: 'tel:' + String(D.absender.tel).replace(/[^\d+]/g, '') }, D.absender.tel) : null)));
}
