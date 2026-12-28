// Abläufe: Karten für Kontaktseite, Übersicht und Objektseite. Dieselben Bausteine zeigt auch #/ablaeufe.
import * as db from '../db.js';
import { html, raw, fmtDate, fmtDateShort, daysBetween, today, fullName } from '../util.js';
import { avatar } from '../ui.js';
import * as L from './logik.js';
import { haupt, neben, lage, tippe, fragenDlg, verfolgen } from './aktionen.js';
import { werName } from './vorlagen.js';

const offen = new Set();   // aufgeklappte Teile (überstehen das Neuzeichnen)
export const klappe = (k, auf = true) => auf ? offen.add(k) : offen.delete(k);
const auf = k => offen.has(k) ? raw('open') : '';
const AUF = { Bank: 'die Bank', Notar: 'den Notar', Verkäufer: 'den Verkäufer', Vermieter: 'den Vermieter', Kunde: 'den Kunden', Bewerber: 'den Bewerber', Verwalter: 'den Verwalter', Mieter: 'den Mieter' };
const tage = n => n === 1 ? '1 Tag' : n + ' Tagen';
const zug = (v, s) => werName(s.zug, v.art, v.miete);
const chip = (v, s) => html`<span class="ab-wer w-${{ ich: 'ich', Kunde: 'kunde', Bank: 'bank', Notar: 'notar', 'Verkäufer': 'verk', Verwalter: 'verw', Mieter: 'mieter' }[s.zug]}">${s.zug === 'ich' ? 'Du bist dran' : zug(v, s)}</span>`;
/** bis wann bzw. seit wann – immer als ganzer, ruhiger Satzteil */
export function wann(v, s) {
  if (s.st !== 'offen') return s.am ? fmtDate(s.am) : ''; const n = s.seit ? daysBetween(s.seit, today()) : 0;
  if (s.ruhig) return 'schon länger offen';
  if (s.gefragt && !s.ueber && s.ueberUrspr) return `nachgefragt am ${fmtDateShort(s.gefragt)}`;
  if (s.ueber) return s.zug === 'ich' ? `seit ${tage(s.ueber)} fällig` : n ? `wartet seit ${tage(n)}` : `seit ${tage(s.ueber)} überfällig`;
  if (s.bis) return s.tage === 0 ? 'heute' : s.tage === 1 ? 'bis morgen' : `bis ${fmtDateShort(s.bis)}, noch ${s.tage} Tage`;
  return s.zug !== 'ich' && n > 1 ? `seit ${tage(n)}` : '';
}
const schiene = v => html`<ol class="ab-weg" aria-label="${v.da} von ${v.n} Schritten geschafft">${v.phasen.map(p => html`<li class="${p.da ? 'da' : ''} ${p.dran ? 'dran' : ''}" style="--f:${Math.round(p.teil * 100)}%"><i aria-hidden="true">${p.da && !p.dran ? '✓' : ''}</i><b>${p.l}</b><small>${p.am ? fmtDateShort(p.am) : ''}</small></li>`)}</ol>`;
const tu = (v, s, was, t, cls = 'ab-tl') => html`<button type="button" class="${cls}" data-ab="${v.id}" data-ab-k="${s.key}" data-ab-w="${was}">${t}</button>`;
const aktionen = (v, s, kompakt) => { const h = haupt(v, s); return html`<div class="ab-tun">${h ? tu(v, s, 'haupt', h[0], `btn ${kompakt ? 'primary' : ''}`) : ''}${neben(v, s, kompakt).map(([w, t]) => tu(v, s, w, t))}${L.erinnerung(v.id, s.key) ? html`<span class="ab-er">⏰ ${fmtDateShort(L.erinnerung(v.id, s.key).faellig)}</span>` : ''}</div>`; };
const recht = s => s.recht ? html`<details class="ab-warum"><summary>Rechtlicher Hinweis</summary><p>${s.recht[0]} <a class="lnk" href="${s.recht[1]}" target="_blank" rel="noopener">${s.recht[2]} ↗</a><br><small>Keine Rechtsberatung.</small></p></details>` : '';

function zeile(v, s) {
  const k = v.id + ':' + s.key, w = wann(v, s);
  if (s.st === 'da' || s.st === 'aus') {
    const kern = html`<span class="ab-n">${s.name}</span><span class="ab-d">${[w, s.wie].filter(Boolean).join(' · ')}</span>`;
    return s.hand || s.st === 'aus' ? html`<li class="${s.st}"><details class="ab-s" data-ab-auf="${k}" ${auf(k)}><summary>${kern}</summary><div class="ab-in">${s.st === 'da' ? html`<label class="ab-dat">Datum <input type="date" value="${s.am}" max="${today()}" data-ab-datum="${v.id}" data-ab-k="${s.key}"></label>` : ''}${tu(v, s, 'offen', 'Wieder öffnen')}</div></details></li>`
      : html`<li class="da"><div class="ab-s">${kern}</div></li>`;
  }
  const lg = lage(v, s);
  return html`<li class="offen ${s === v.main ? 'jetzt' : s.aktiv ? 'aktiv' : ''}"><details class="ab-s" data-ab-auf="${k}" ${auf(k)}><summary><span class="ab-n">${s.name}</span><span class="ab-d ${s.ueber && !s.ruhig ? 'spaet' : ''}">${[zug(v, s), w].filter(Boolean).join(' · ')}</span></summary>
    <div class="ab-in">${lg ? html`<p class="ab-lage">${lg}</p>` : ''}${s.hinweis ? html`<p>${s.hinweis}</p>` : ''}${recht(s)}${aktionen(v, s, false)}</div></details></li>`;
}
const phase = v => p => html`<section class="${p.da ? 'da' : ''}"><h4>${p.l}</h4><ol>${v.schritte.filter(s => s.rang === p.i).map(s => zeile(v, s))}</ol></section>`;
// Geschaffte Phasen bleiben zugeklappt, damit das Offene oben steht
const zeitleiste = v => { const da = v.phasen.filter(p => p.da), rest = v.phasen.filter(p => !p.da), k = v.id + ':da', n = v.schritte.filter(s => da.some(p => p.i === s.rang)).length;
  return html`<div class="ab-alle">${da.length ? html`<details class="ab-fertig" data-ab-auf="${k}" ${auf(k)}><summary>Schon geschafft <small>${n} ${n === 1 ? 'Schritt' : 'Schritte'}</small></summary>${da.map(phase(v))}</details>` : ''}${rest.map(phase(v))}
  <div class="ab-fuss"><button type="button" class="ab-tl" data-ab-ende="${v.id}">Nicht mehr verfolgen</button><a class="ab-tl" href="#/ablaeufe/vorlagen/${v.art}">Schritte anpassen</a></div></div>`; };

/** Ein Vorgang: Weg, nächster Schritt, eine Haupt-Aktion; alles Weitere aufklappbar */
export function block(v, { kopf = true } = {}) {
  const s = v.main, offenK = v.id + ':alle', lg = s && lage(v, s), an = v.vergebenAn && db.get('contacts', v.vergebenAn), w = s && wann(v, s);
  return html`<article class="ab ab-v s-${v.seite}" data-ab-id="${v.id}"><div class="ab-oben">
    ${kopf ? html`<header class="ab-kopf">${v.art === 'neu' ? html`<span class="avatar" aria-hidden="true">⌂</span>` : v.c ? avatar(v.c) : html`<span class="avatar">?</span>`}<div class="grow">${v.link ? html`<a class="ab-name" href="${v.link}">${v.name}</a>` : html`<span class="ab-name">${v.name}</span>`}<small>${v.p && v.art !== 'neu' ? html`<a href="#/objekte/${v.p.id}">${v.ort}</a>` : v.ort}</small></div></header>` : ''}
    ${schiene(v)}</div>
    ${s ? html`<div class="ab-dran"><div class="ab-was">${v.vergebenAn ? '' : html`<p class="ab-zug">${chip(v, s)}${w ? html`<span class="${s.ueber && !s.ruhig ? 'spaet' : ''}">${w}</span>` : ''}</p>`}
        <h3>${v.vergebenAn ? `Wohnung ist an ${an ? fullName(an) : 'jemand anderen'} vergeben` : s.name}</h3>${v.vergebenAn ? '' : html`<p class="ab-hinw">${lg || s.hinweis}</p>`}</div>${aktionen(v, s, true)}</div>` : ''}
    ${!v.vergebenAn && v.auch.length ? html`<ul class="ab-auch">${v.auch.slice(0, v.auch.length > 3 ? 2 : 3).map(x => html`<li><button type="button" data-ab-zeig="${v.id}" data-ab-k="${x.key}"><i class="ab-p w-${x.zug === 'ich' ? 'ich' : 'and'}" aria-hidden="true"></i><span>${x.name}</span><small class="${x.ueber && !x.ruhig ? 'spaet' : ''}">${[zug(v, x), wann(v, x)].filter(Boolean).join(' · ')}</small></button></li>`)}${v.auch.length > 3 ? html`<li class="rest">und ${v.auch.length - 2} weitere</li>` : ''}</ul>` : ''}
    ${v.fragen && !v.vergebenAn ? html`<button type="button" class="ab-frag" data-ab-fragen="${v.p.id}">Drei kurze Fragen zur Wohnung sind noch offen <b>Beantworten</b></button>` : ''}
    <details class="ab-mehr" data-ab-auf="${offenK}" ${auf(offenK)}><summary>Alle Schritte <small>${v.da} von ${v.n}</small></summary>${zeitleiste(v)}</details>
  </article>`;
}

// ---------- Steckplätze ----------
const vonKontakt = c => L.sortiert(db.all('deals').filter(d => d.contactId === c.id).map(L.vorgang).filter(v => v?.laeuft));
/** Zeigt diese Karte beim Kontakt schon, wie es weitergeht? (für detail.js: dann braucht es „Noch nichts geplant“ nicht) */
export const zeigtKontakt = c => vonKontakt(c).some(v => v.main);
export function kontakt(c) {
  const A = vonKontakt(c); if (!A.length) return '';   // vor der Besichtigung genügt der vorhandene „Nächste Schritt“
  const [v, ...rest] = A;
  return html`<section class="card ab-karte"><h2>So geht es weiter${v.p ? html`<a class="ab-obj" href="#/objekte/${v.p.id}">${v.ort}</a>` : ''}</h2>${block(v, { kopf: false })}
    ${rest.map(x => html`<details class="ab-weitere" data-ab-auf="${x.id}" ${auf(x.id)}><summary><span>${x.ort || x.name}</span><small>${x.main ? x.main.name : ''}</small></summary>${block(x, { kopf: false })}</details>`)}</section>`;
}
export function uebersicht() {
  const H = L.haengt(); if (!H.length) return '';
  const satz = ({ v, s, art, tage: t }) => art === 'wartet' ? `Wartet seit ${tage(s.seit ? daysBetween(s.seit, today()) : s.ueber)} auf ${s.zug === 'ich' ? 'dich' : AUF[zug(v, s)]}: ${s.name}` : `Notartermin ${t === 0 ? 'heute' : t === 1 ? 'morgen' : `in ${t} Tagen`}, ${{ k_entwurf: 'Entwurf noch nicht beim Käufer', k_ausweis: 'Ausweise noch nicht geprüft', k_zusage_bank: 'Finanzierung noch nicht bestätigt' }[s.key]}`;
  return html`<section class="card ab ab-ueb"><h2>Hier hängt etwas<a class="lnk small" href="#/ablaeufe">Abläufe →</a></h2><ul>${H.slice(0, 3).map(x => { const h = haupt(x.v, x.s); return html`<li><a class="grow" href="#/ablaeufe/${x.v.id}"><b>${x.v.name}</b><small>${satz(x)}</small></a>${h ? tu(x.v, x.s, 'haupt', h[0], 'btn') : ''}</li>`; })}</ul>${H.length > 3 ? html`<a class="ab-tl" href="#/ablaeufe">${H.length - 3} weitere</a>` : ''}</section>`;
}
export function objekt(p) {
  const v = L.aufbau(p); if (v?.laeuft) return html`<section class="card ab-karte"><h2>So geht es weiter</h2>${block(v, { kopf: false })}</section>`;
  if (!L.fragenOffen(p) || p.art !== 'Eigentumswohnung' || ['Archiv', 'Akquise', 'Vorbereitung'].includes(p.status)) return '';
  return html`<div class="ab ab-einzeln"><button type="button" class="ab-frag" data-ab-fragen="${p.id}">Drei kurze Fragen zur Wohnung sind noch offen <b>Beantworten</b></button></div>`;
}

export function bindenIn(wurzel) {
  wurzel.addEventListener('toggle', e => { const k = e.target.dataset?.abAuf; if (k) klappe(k, e.target.open); }, true);
  wurzel.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.ab) { b.disabled = true; try { await tippe(L.vonId(d.ab), d.abK, d.abW); } finally { b.disabled = false; } return; }
    if (d.abFragen) return fragenDlg(db.get('properties', d.abFragen)); if (d.abEnde) return verfolgen(L.vonId(d.abEnde), false); if (d.abAn) return verfolgen(L.vonId(d.abAn), true);
    if (d.abZeig) { const a = b.closest('.ab-v'), m = a.querySelector('.ab-mehr'), z = m.querySelector(`[data-ab-auf="${CSS.escape(d.abZeig + ':' + d.abK)}"]`); m.open = true; if (z) { z.open = true; z.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }
  });
  wurzel.addEventListener('change', e => { const d = e.target.dataset; if (!d?.abDatum) return; const w = e.target.value; if (!w || w > today()) return; e.target.blur(); tippe(L.vonId(d.abDatum), d.abK, 'datum', w); });
}
export function binden(ort, el) { el.querySelectorAll('.ab-karte, .ab-ueb, .ab-einzeln').forEach(bindenIn); }
