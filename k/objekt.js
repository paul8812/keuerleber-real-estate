// Kundenseite: Unterlagen, Beispielrechnung und Reservierungsanfrage zu einem Objekt
import { h, api, seite, setze, meldung, groesse, kopf, kontaktKarte } from './basis.js';
import * as R from './rechner.js';

// ---------------------------------------------------------------- Alles auf einmal: ZIP im Browser bauen (unkomprimiert – PDFs und Fotos sind es schon)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export function zip(dateien) {   // [{ name, bytes: Uint8Array }]
  const enc = new TextEncoder(), teile = [], verz = []; let pos = 0;
  const kopf = (sig, n, crc, len, extra) => { const b = new DataView(new ArrayBuffer(extra)); b.setUint32(0, sig, true); return b; };
  for (const d of dateien) {
    const n = enc.encode(d.name), crc = crc32(d.bytes), len = d.bytes.length;
    const l = new DataView(new ArrayBuffer(30)); l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); l.setUint32(14, crc, true); l.setUint32(18, len, true); l.setUint32(22, len, true); l.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true); c.setUint32(20, len, true); c.setUint32(24, len, true); c.setUint16(28, n.length, true); c.setUint32(42, pos, true);
    teile.push(l.buffer, n, d.bytes); verz.push(c.buffer, n); pos += 30 + n.length + len;
  }
  const vl = verz.reduce((s, x) => s + (x.byteLength ?? x.length), 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, dateien.length, true); e.setUint16(10, dateien.length, true); e.setUint32(12, vl, true); e.setUint32(16, pos, true);
  void kopf; return new Blob([...teile, ...verz, e.buffer], { type: 'application/zip' });
}
async function allesLaden(D, knopf) {
  const U = D.unterlagen || [], alt = knopf.textContent; knopf.disabled = true; knopf.parentNode.querySelectorAll('.meldung').forEach(x => x.remove());
  try {
    const dateien = [], namen = new Set();
    for (let i = 0; i < U.length; i++) {
      knopf.textContent = `Lädt ${i + 1} von ${U.length} …`;
      const r = await api('datei', { id: U[i].id }), antw = await fetch(r.url); if (!antw.ok) throw new Error(`„${U[i].name}“ konnte nicht geladen werden.`);
      let name = String(U[i].name || 'Datei').replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Datei'; for (let k = 2; namen.has(name.toLowerCase()); k++) name = name.replace(/(\.[a-z0-9]+)?$/i, ` (${k})$1`);
      namen.add(name.toLowerCase()); dateien.push({ name, bytes: new Uint8Array(await antw.arrayBuffer()) });
    }
    knopf.textContent = 'Wird zusammengestellt …';
    const a = h('a', { href: URL.createObjectURL(zip(dateien)), download: `Unterlagen ${String(D.titel || 'Objekt').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 60)}.zip` }); document.body.append(a); a.click(); a.remove();
  } catch (e) { knopf.after(meldung(e.message + ' Sie können die Dateien auch einzeln öffnen.')); }
  knopf.disabled = false; knopf.textContent = alt;
}

// ---------------------------------------------------------------- Unterlagen zum Objekt
function unterlagenKarte(D, neu) {
  const gruppen = new Map(), U = D.unterlagen || [];
  for (const u of U) { const k = u.kategorie || 'Unterlagen'; if (!gruppen.has(k)) gruppen.set(k, []); gruppen.get(k).push(u); }
  const oeffnen = async (u, knopf) => {
    const w = window.open('', '_blank');   // sofort öffnen, sonst blockt der Browser das neue Fenster
    knopf.disabled = true;
    try { const r = await api('datei', { id: u.id }); if (w) w.location = r.url; else location.href = r.url; }
    catch (e) { if (w) w.close(); knopf.after(meldung(e.message)); }
    knopf.disabled = false;
  };
  if (neu && !U.length) return null;
  return h(neu ? 'section.karte' : 'div.karte', { id: 'unterlagen' }, neu ? h('h2', {}, 'Unterlagen') : null,
    neu ? h('p.muted', {}, 'Ein Tipp auf eine Datei öffnet sie.') : h('p.text', {}, D.text || 'hier finden Sie die Unterlagen zu diesem Objekt. Ein Tipp auf eine Datei öffnet sie.'),
    U.length > 1 ? (() => { const gr = U.reduce((s, u) => s + (u.groesse || 0), 0), b = h('button.btn.breit' + (neu ? '' : '.haupt'), { type: 'button' }, `⬇ Alle ${U.length} Dateien herunterladen${gr ? ' (' + groesse(gr).replace(' ', '\u00A0') + ')' : ''}`); b.onclick = () => allesLaden(D, b); return h('div.reihe', {}, b); })() : null,
    [...gruppen].map(([k, L]) => h('div.gruppe', {}, h('h3', {}, k),
      L.map(u => { const b = h('button.datei', { type: 'button' }, h('i', {}, (u.name.split('.').pop() || 'PDF').slice(0, 4).toUpperCase()), h('span', {}, u.name.replace(/\.[a-z0-9]{2,5}$/i, ''), h('small', {}, groesse(u.groesse))), h('b', {}, 'Öffnen')); b.onclick = () => oeffnen(u, b); return b; }))),
    !U.length ? h('p.muted', {}, 'Zu diesem Link sind derzeit keine Unterlagen freigegeben.') : null);
}

// ---------------------------------------------------------------- Beispielrechnung
function rechnungTeil(o) {
  const A = R.annahmenVon(o), mitMiete = o.miete > 0;
  let r = R.rechne(o, A);
  const gross = h('p.zahl'), was = h('p.was'), kl = h('dl.neben'), wegBox = h('div'), warn = mitMiete ? null : h('p.muted', {}, 'Für diese Wohnung ist noch keine Miete angegeben. Deshalb zeigen wir nur Rate und Eigenkapital.');
  const D = R.vermoegensteil(() => r);
  const zeichne = () => {
    r = R.rechne(o, A); G.zeig(r);
    if (mitMiete) { gross.textContent = R.eurV(r.nach); gross.dataset.v = r.nach < -.5 ? 'minus' : 'plus'; was.textContent = r.nach < -.5 ? 'In diesem Beispiel zahlen Sie im ersten Jahr jeden Monat so viel dazu.' : 'In diesem Beispiel bleibt im ersten Jahr jeden Monat so viel übrig.'; }
    else { gross.textContent = R.eur(r.rate); was.textContent = 'Rate im Monat, ohne Miete und Hausgeld.'; }
    const paar = (l, w, z) => h('div', {}, h('dt', {}, h('span', { 'data-zeile': '' }, l), z ? h('small', {}, z) : null), h('dd', {}, w));
    kl.replaceChildren(...[paar(R.wort('eigenkapital', 'Benötigtes Eigenkapital'), R.eur(r.ek), `davon ${R.eur(r.nk)} Kaufnebenkosten`), mitMiete ? paar(R.wort('cashflow', 'Monatlich vor Steuern'), R.eurV(r.vor), 'Miete minus Rate und Hausgeld') : null, mitMiete ? paar('Steuerwirkung im Beispiel', R.eurV(r.tax), 'im ersten Jahr') : null, paar(R.wort('annuitaet', 'Rate im Monat'), R.eur(r.rate), 'Beispielannahme')].filter(Boolean));
    wegBox.replaceChildren(R.rechenweg(r, A, o));
    D.zeichne();
  };
  const G = R.regler(A, () => zeichne(), mitMiete ? [] : ['st']);
  zeichne();
  return [h('section.karte.rechnung', { id: 'rechnung' }, h('h2', {}, 'Beispielrechnung'), h('p.muted', {}, 'Stellen Sie die Regler auf Ihre Situation ein.'),
    h('div.re-g', {}, h('div.ergebnis', {}, h('p.ueber', {}, mitMiete ? 'Monatlich nach Steuern' : 'Rate im Monat'), gross, was, warn), G.el, kl),
    h('details.auf', {}, h('summary', {}, 'So wird gerechnet'), wegBox), R.hinweis()),
  h('section.karte', {}, h('h2', {}, 'Wie sich Vermögen aufbauen kann'), h('p', {}, 'Mit jeder Rate wird das Darlehen kleiner. Wie sich der Wert der Wohnung entwickelt, weiß niemand. Darum drei Annahmen zum Vergleichen.'), D.el, h('p.recht', {}, 'Annahmen, keine Prognose. Gerechnet vom Kaufpreis, bei gleicher Miete und gleichem Zins, ohne Verkaufskosten.'))];
}

// ---------------------------------------------------------------- Seite
export function objekt(D) {
  if (!D.rechnung && !D.anfragbar) return setze(kopf(D, 'Ihre Unterlagen'), unterlagenKarte(D, false), kontaktKarte(D));   // reiner Unterlagen-Link wie bisher
  const o = D.rechnung || {}, p = D.p, M = R.wunschModell(D), name = D.titel || 'Wohnung', mi = R.istMiete(D);
  document.title = `${name} – ${D.absender?.firma || 'Keuerleber Immobilien'}`; seite.classList.add('weit');
  const bild = /^data:image\//.test(D.bild || '') ? h('img', { src: D.bild, alt: `Foto: ${name}` }) : null;
  const fakten = [o.kp ? [mi ? 'Kaltmiete' : 'Kaufpreis', R.eur(o.kp), 'preis'] : null, o.qm ? ['Wohnfläche', R.qm(o.qm)] : null, o.zi ? ['Zimmer', String(o.zi).replace('.', ',')] : null, o.miete ? [o.verm === false ? 'Kaltmiete, angesetzt' : 'Kaltmiete', R.eur(o.miete)] : null, o.e ? ['Etage', o.e] : null, o.bj ? ['Baujahr', o.bj] : null, o.en ? ['Energieklasse', o.en] : null].filter(Boolean);
  const frage = () => R.frageBlatt(M, [{ propertyId: p, titel: name }]), nU = (D.unterlagen || []).length;
  const zuUnt = nU ? h('button.leise', { type: 'button', onclick: () => document.getElementById('unterlagen').scrollIntoView({ behavior: 'smooth' }) }, nU === 1 ? 'Zur Unterlage ↓' : `Zu den ${nU} Unterlagen ↓`) : null;
  const sicher = h('p.klein.muted.nurweit', {}, 'Unverbindlich und kostenlos.');
  const leiste = D.anfragbar ? h('div.leiste', {}, R.reservierKnopf(M, p, name, '.breit')) : null;
  if (leiste) { const z = () => { const aus = !!M.hat('reservierung', p) || ['vergeben', 'mein', 'gekauft'].includes(M.stand(p)); leiste.hidden = aus; document.body.classList.toggle('mit-leiste', !aus); }; z(); M.horch(z); }
  setze(R.vorschauLeiste(),
    h('section.held' + (bild ? '' : '.ohne'), {}, bild ? h('div.held-b', {}, bild, R.schild(M, p)) : null,
      h('div.held-t', {}, bild ? null : R.schild(M, p), h('div.held-n', {}, h('div', {}, h('h1', {}, name), D.adresse ? h('p.muted', {}, D.adresse) : null), R.herz(M, p, name)),
        fakten.length ? h('dl.fakten', {}, fakten.map(([l, w, k]) => h('div' + (k ? '.' + k : ''), {}, h('dt', {}, l), h('dd', {}, w)))) : null,
        D.anfragbar ? h('div.held-a.nurweit', {}, R.reservierKnopf(M, p, name, '.breit'), sicher) : null, zuUnt)),
    D.anfragbar ? R.anfrageStand(M, p, name) : null,
    h('section.gruss', {}, D.name ? h('p', {}, `Guten Tag ${D.name},`) : null, h('p.text', {}, D.text || (o.kp && !mi && o.zeigen !== false ? 'hier finden Sie die Wohnung mit einer Beispielrechnung' + (nU ? nU === 1 ? ' und der Unterlage' : ' und den Unterlagen' : '') + '.' : 'hier finden Sie alles zu dieser Wohnung.')), o.d ? h('p.text.muted', {}, o.d) : null),
    o.kp > 0 && !mi && o.zeigen !== false ? rechnungTeil(o) : null,
    unterlagenKarte(D, true),
    h('section.karte.fragen', {}, h('div', {}, h('h2', {}, 'Noch eine Frage?'), h('p.muted', {}, `${D.absender?.name || 'Wir'} ${D.absender?.name ? 'antwortet' : 'antworten'} Ihnen persönlich.`)), h('div.reihe', {}, h('button.btn', { type: 'button', onclick: frage }, 'Frage stellen'), D.absender?.tel ? h('a.btn', { href: 'tel:' + String(D.absender.tel).replace(/[^\d+]/g, '') }, D.absender.tel) : null)));
  if (leiste) document.body.append(leiste);
}
