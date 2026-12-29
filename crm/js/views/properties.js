import { stecker, steckerBinden } from '../stecker.js';
import * as db from '../db.js';
import { exposeForm } from '../modellrechnung.js';
import { html, raw, esc, fmtDate, fmtDT, eur, num, download, toCSV, today, daysBetween, toast, confirmDlg } from '../util.js';
import { OBJEKT_ARTEN, OBJEKT_STATUS, PIPELINES, sl } from '../consts.js';
import { propertyForm, taskForm, eventForm, activityForm } from '../forms.js';
import { empty, timeline, cLink, statusBadge, adresse } from '../ui.js';
import { stufeVon, istOffen } from '../boards.js';
import { whatsapp } from '../crmplus.js';
import { taskRow, bindTasks } from './tasks.js';
import * as W from '../website.js';
import * as U from '../unterlagen.js';
import * as KL from '../kundenlinks.js';
import { label, kennzahlen, miete, istKauf, vorbei, verguetung, fehlt, bildVon, haeuser, hausKey, hausLink, hausVorschlaege, einheiten, kurz, p1, e0, e2, WEB_AN } from '../objekte/felder.js';
import * as V from '../objekte/vertrieb.js';
import { ed } from '../objekte/inline.js';
import { titelbild } from '../objekte/bild.js';
import { ordnerDlg, ausDrop, energieHinweis } from '../objekte/ordner.js';
import { einheitenDlg, hausSeite, zusammenfassen, statusWahl, statusBinden, werZelle, balken, stand } from '../objekte/einheiten.js';

// Website: alle Objekte veröffentlichen, mit Fortschritt im Toast
export async function websiteVeroeffentlichen(btn) {
  if (!W.hasToken()) { toast('Zuerst den GitHub-Zugang unter Einstellungen → Website hinterlegen', 'err'); location.hash = '#/einstellungen'; return; }
  const alt = btn ? btn.textContent : '';
  try { if (btn) btn.disabled = true; const r = await W.publish(t => { if (btn) btn.textContent = t; }); toast(`Website aktualisiert: ${r.anzahl} Objekt(e) online – in ca. 1 Minute sichtbar`); }
  catch (e) { toast('Veröffentlichen fehlgeschlagen: ' + e.message, 'err'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = alt; } }
}

const merk = (k, v) => { try { if (v === undefined) return localStorage.getItem('kre-obj-' + k) || ''; localStorage.setItem('kre-obj-' + k, v); } catch { return ''; } };
let q = '', st = '', art = '', haus = '', luecken = false, bereich = merk('bereich'), ansicht = merk('ansicht') || 'karten', sort = 'status', ab = false;
const FREI = ['Aktiv'], RES = ['Reserviert', 'Notartermin'], WEG = ['Verkauft / Vermietet'], GRUPPEN = { '#frei': FREI, '#res': RES, '#weg': WEG };

const SPALTEN = [['titel', 'Objekt', p => (p.titel || '').toLowerCase()], ['status', 'Status', p => OBJEKT_STATUS.indexOf(p.status)], ['zimmer', 'Zimmer', p => p.zimmer], ['flaeche', 'm²', p => p.flaeche], ['preis', 'Preis', p => p.preis], ['m2', '€/m²', p => istKauf(p) ? kennzahlen(p).m2 : null], ['miete', 'Miete', miete], ['rendite', 'Rendite', p => kennzahlen(p).brutto], ['wer', 'Käufer / Interessent', p => V.offeneKarten(p).length], ['fehlt', 'Fehlt', p => fehlt(p).length]];
function rows() {
  const s = q.toLowerCase().trim().split(/\s+/).filter(Boolean), f = SPALTEN.find(x => x[0] === sort)[2];
  return db.all('properties').filter(p => (!st ? p.status !== 'Archiv' : GRUPPEN[st] ? GRUPPEN[st].includes(p.status) : p.status === st) && (!art || p.art === art) && (!bereich || (istKauf(p) ? 'kauf' : 'miete') === bereich) && (!haus || (p.haus && hausKey(p.haus) === haus)) && (!luecken || fehlt(p).length)
    && s.every(w => [p.titel, p.nr, p.ort, p.strasse, p.plz, p.haus, p.einheit, p.etage, V.nameVon(p.eigentuemerId), V.nameVon(p.reserviertFuer)].join(' ').toLowerCase().includes(w)))
    .sort((a, b) => { const x = f(a), y = f(b), lx = x == null || x === '', ly = y == null || y === ''; const r = lx || ly ? lx - ly : (typeof x === 'string' ? x.localeCompare(y, 'de', { numeric: true }) : x - y) * (ab ? -1 : 1); return r || (b.created || '').localeCompare(a.created || ''); });
}
const fehltKnopf = p => { const F = fehlt(p); return F.length ? html`<button type="button" class="ob-fehlt" data-fehlt="${p.id}:${F[0][0]}" title="Es fehlt: ${F.map(x => x[1]).join(', ')}">${F.length === 1 ? F[0][1] + ' fehlt' : F.length + ' Angaben fehlen'}</button>` : ''; };
const karte = p => { const img = bildVon(p), r = V.reservierung(p), k = kennzahlen(p), n = V.offeneKarten(p).length; return html`<article class="ob-karte"><a class="pcard" href="#/objekte/${p.id}"><div class="pimg" style="${img ? `background-image:url('${img.replace(/['")\\]/g, '')}')` : ''}">${img ? '' : '⌂'}${p.webLive && WEB_AN() ? html`<span class="pweb" title="Auf der Website">🌐 online</span>` : ''}</div>
    <div class="pbody"><div class="pnr">${p.nr} · ${istKauf(p) ? 'Kapitalanlage' : 'Vermietung'} · ${p.art}</div><h3>${p.titel}</h3><div class="sub">${adresse(p)}</div>
    <div class="pfacts"><b>${p.preis ? eur(p.preis) : 'Preis offen'}${p.preis && !istKauf(p) ? '/Monat' : ''}</b><span>${p.flaeche ? num(p.flaeche, 1) + ' m²' : ''}</span><span>${p.zimmer ? num(p.zimmer, 1) + ' Zi.' : ''}</span><span>${k.brutto ? p1(k.brutto) : ''}</span></div></div></a>
    <div class="ob-kfuss">${statusWahl(p)}<span class="ob-kwer">${r?.contactId ? html`${werZelle(p)}` : n ? html`<span class="muted">${n} Interessent${n === 1 ? '' : 'en'}</span>` : ''}</span>${fehltKnopf(p)}</div></article>`; };
const zeile = p => { const k = kennzahlen(p), F = fehlt(p); return html`<tr data-id="${p.id}"><td class="t"><a href="#/objekte/${p.id}"><b>${p.titel}</b><small>${[p.nr, p.strasse, p.ort].filter(Boolean).join(' · ')}</small></a></td><td class="s">${statusWahl(p)}</td><td class="z" data-l="Zimmer">${p.zimmer ? num(p.zimmer, 1) : '–'}</td><td class="z" data-l="m²">${p.flaeche ? num(p.flaeche, 1) : '–'}</td>
    <td class="z" data-l="${istKauf(p) ? 'Preis' : 'Kaltmiete'}">${ed(p, 'preis', { leer: '–' })}</td><td class="z" data-l="€/m²">${e0(istKauf(p) ? k.m2 : null)}</td><td class="z" data-l="Miete">${e0(k.miete)}</td><td class="z" data-l="Rendite">${p1(k.brutto)}</td><td class="w">${werZelle(p)}</td><td class="fe">${F.length ? fehltKnopf(p) : ''}</td></tr>`; };

function list(el) {
  const R = rows(), box = el.querySelector('#plist');
  box.innerHTML = !R.length ? html`<div class="pad">${db.all('properties').length ? empty('Keine Objekte gefunden', 'Suche oder Filter anpassen') : empty('Noch keine Objekte', 'Mit „+ Objekt“ das erste anlegen')}</div>`.s
    : ansicht === 'tabelle' ? html`<section class="card flush ob-liste"><table class="ob-tbl"><thead><tr>${SPALTEN.map(([k, l]) => html`<th class="${['titel', 'status', 'wer', 'fehlt'].includes(k) ? '' : 'z'}" aria-sort="${sort === k ? (ab ? 'descending' : 'ascending') : 'none'}"><button type="button" data-sort="${k}">${l}${sort === k ? (ab ? ' ↓' : ' ↑') : ''}</button></th>`)}</tr></thead><tbody>${R.map(zeile)}</tbody></table></section>`.s
    : html`<div class="pgrid">${R.map(karte)}</div>`.s;
  el.querySelector('#pcount').textContent = R.length + (R.length === 1 ? ' Objekt' : ' Objekte');
  statusBinden(box);
  box.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { const k = b.dataset.sort; if (sort === k) ab = !ab; else { sort = k; ab = !['titel', 'status'].includes(k); } list(el); });
  fehltBinden(box);
  box.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = e => { if (!e.target.closest('a,button,select,input')) location.hash = '#/objekte/' + tr.dataset.id; });
}
function fehltBinden(el) { el.querySelectorAll('[data-fehlt]').forEach(b => b.onclick = e => { e.stopPropagation(); const [id, k] = b.dataset.fehlt.split(':'); k === 'bild' ? titelbild(id) : propertyForm(db.get('properties', id), null, { feld: k }); }); }

export function render(el, id) { if (id === 'vermietung' || id === 'kapitalanlagen') { bereich = id === 'vermietung' ? 'miete' : 'kauf'; merk('bereich', bereich); return overview(el); } id?.startsWith('haus~') ? hausSeite(el, decodeURIComponent(id.slice(5))) : id ? detail(el, id) : overview(el); }

// Dateien oder ein Ordner auf die Objektliste gezogen → Objekt daraus anlegen
function ablage(el) {
  if (el.dataset.ordnerDrop) return; el.dataset.ordnerDrop = '1'; const hier = e => /^#\/objekte\/?$/.test(location.hash) && e.dataTransfer?.types?.includes('Files'), aus = () => el.classList.remove('or-ziehen');
  el.addEventListener('dragover', e => { if (hier(e)) { e.preventDefault(); el.classList.add('or-ziehen'); } });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) aus(); });
  el.addEventListener('drop', async e => { aus(); if (!hier(e)) return; e.preventDefault(); const files = await ausDrop(e.dataTransfer); if (files.length) ordnerDlg({ files }); else toast('In dem Ordner sind keine Dateien', 'err'); });
}
function overview(el) {
  const ohneArchiv = db.all('properties').filter(p => p.status !== 'Archiv'), nK = ohneArchiv.filter(istKauf).length, nM = ohneArchiv.length - nK, imB = p => !bereich || (istKauf(p) ? 'kauf' : 'miete') === bereich, alle = ohneArchiv.filter(imB), mieten = bereich === 'miete', kauf = alle.filter(p => istKauf(p) && !WEG.includes(p.status)), n = L => alle.filter(p => L.includes(p.status)).length, H = haeuser().filter(h => h.L.some(p => p.status !== 'Archiv' && imB(p))), VS = hausVorschlaege().filter(v => v.L.some(imB)), A = V.ablaufend(), vg = L => L.reduce((s, p) => s + verguetung(p), 0), lk = alle.filter(p => fehlt(p).length).length;
  if (haus && !H.some(h => h.key === haus)) haus = '';
  el.innerHTML = html`<div class="head ob-uhead"><h1>Objekte <small id="pcount" class="muted"></small></h1><div class="actions"><button class="btn" data-exp>Export</button>${WEB_AN() ? html`<button class="btn ${W.websiteAusstehend() ? 'primary' : ''}" data-pub>🌐 Website aktualisieren${W.websiteAusstehend() ? ' •' : ''}</button>` : ''}<span class="or-neu"><button class="btn" data-ordner-neu>Aus Unterlagen anlegen</button></span><button class="btn" data-mehrere>+ Haus mit Wohnungen</button><button class="btn primary" data-new>+ Objekt</button></div></div>
    <nav class="ob-bereich" role="tablist" aria-label="Bereich">${[['', 'Alle', nK + nM], ['kauf', 'Kapitalanlagen', nK], ['miete', 'Vermietung', nM]].map(([k, l, n]) => html`<button type="button" role="tab" data-bereich="${k}" aria-selected="${bereich === k ? 'true' : 'false'}">${l} <i>${n}</i></button>`)}</nav>
    ${A.length ? html`<section class="ob-ablauf">${A.map(({ p, r }) => html`<div class="${r.tage < 0 ? 'ueber' : ''}"><span><a href="#/objekte/${p.id}"><b>${p.titel}</b></a> · ${V.nameVon(r.contactId) || 'ohne Kontakt'} · ${V.fristText(r)}</span><span class="k"><button type="button" class="btn" data-lang="${p.id}">+7 Tage</button><button type="button" class="btn" data-los="${p.id}">Auflösen</button></span></div>`)}</section>` : ''}
    <div class="ob-zahlen ueb">${[['#frei', n(FREI), mieten ? 'frei' : 'verfügbar'], ['#res', n(RES), 'reserviert'], ['#weg', n(WEG), mieten ? 'vermietet' : bereich ? 'verkauft' : 'verkauft / vermietet']].map(([k, z, l]) => html`<button type="button" class="${st === k ? 'on' : ''}" data-gr="${k}"><b>${z}</b><span>${l}</span></button>`)}
      ${mieten ? html`<div title="Kaltmieten aller Mietobjekte"><b>${eur(alle.reduce((s, p) => s + (Number(p.preis) || 0), 0))}</b><span>Kaltmiete im Monat</span></div>` : html`<div title="Kaufpreise aller noch nicht verkauften Objekte"><b>${eur(kauf.reduce((s, p) => s + (Number(p.preis) || 0), 0))}</b><span>Volumen offen</span></div><div title="Vergütung aller noch nicht verkauften Kaufobjekte"><b>${eur(vg(kauf))}</b><span>Vergütung offen · ${eur(vg(kauf.filter(p => RES.includes(p.status))))} reserviert</span></div>`}</div>
    ${H.length || VS.length ? html`<div class="ob-haeuser">${H.map(h => { const L = h.L.filter(p => p.status !== 'Archiv'), s = stand(L); return html`<a href="${hausLink(h.L[0])}"><b>${h.name}</b><small>${L.length} ${L.length === 1 ? 'Einheit' : 'Einheiten'} · ${s.frei} frei${s.res ? ` · ${s.res} reserviert` : ''}</small>${balken(L)}</a>`; })}${VS.map((v, i) => html`<button type="button" class="vor" data-vs="${i}"><b>${v.name}</b><small>${v.L.length} Objekte an dieser Adresse – als Haus zusammenfassen</small></button>`)}</div>` : ''}
    <div class="filters ob-filter"><input type="search" id="pq" aria-label="Objekte durchsuchen" placeholder="Titel, Adresse, Käufer, Verkäufer …" value="${q}">
    <select id="ps" aria-label="Status"><option value="">Alle (ohne Archiv)</option>${[['#frei', 'Verfügbar'], ['#res', 'Reserviert + Notar'], ...OBJEKT_STATUS.map(s => [s, s])].map(([v, l]) => html`<option value="${v}" ${v === st ? raw('selected') : ''}>${l}</option>`)}</select>
    ${H.length ? html`<select id="ph" aria-label="Haus"><option value="">Alle Häuser</option>${H.map(h => html`<option value="${h.key}" ${h.key === haus ? raw('selected') : ''}>${h.name}</option>`)}</select>` : html`<select id="pa" aria-label="Objektart"><option value="">Alle Arten</option>${OBJEKT_ARTEN.map(s => html`<option ${s === art ? raw('selected') : ''}>${s}</option>`)}</select>`}</div>
    <div class="ob-leiste"><div class="ob-schalter" role="group" aria-label="Ansicht"><button type="button" data-an="karten" class="${ansicht === 'karten' ? 'on' : ''}">Karten</button><button type="button" data-an="tabelle" class="${ansicht === 'tabelle' ? 'on' : ''}">Tabelle</button></div>
      <button type="button" class="chip ${luecken ? 'on' : ''}" data-luecken>Unvollständig${lk ? html` <i>${lk}</i>` : ''}</button>
      <select id="po" class="chipsel" aria-label="Sortieren">${SPALTEN.filter(s => s[0] !== 'wer').map(([k, l]) => html`<option value="${k}" ${k === sort ? raw('selected') : ''}>Sortieren: ${l}</option>`)}</select></div>
    <div id="plist"></div>`.s;
  if (H.length) art = ''; list(el);
  const $ = s => el.querySelector(s), neu = () => overview(el);
  $('#pq').oninput = e => { q = e.target.value; list(el); };
  $('#ps').onchange = e => { st = e.target.value; neu(); };
  if ($('#pa')) $('#pa').onchange = e => { art = e.target.value; list(el); };
  if ($('#ph')) $('#ph').onchange = e => { haus = e.target.value; list(el); };
  el.querySelectorAll('[data-bereich]').forEach(b => b.onclick = () => { bereich = b.dataset.bereich; merk('bereich', bereich); st = ''; haus = ''; neu(); });
  $('#po').onchange = e => { sort = e.target.value; ab = !['titel', 'status'].includes(sort); list(el); };
  $('[data-luecken]').onclick = () => { luecken = !luecken; neu(); };
  el.querySelectorAll('[data-gr]').forEach(b => b.onclick = () => { st = st === b.dataset.gr ? '' : b.dataset.gr; neu(); });
  el.querySelectorAll('[data-an]').forEach(b => b.onclick = () => { ansicht = b.dataset.an; merk('ansicht', ansicht); neu(); });
  el.querySelectorAll('[data-vs]').forEach(b => b.onclick = () => zusammenfassen(VS[b.dataset.vs].name, VS[b.dataset.vs].L));
  el.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => V.verlaengern(db.get('properties', b.dataset.lang)));
  el.querySelectorAll('[data-los]').forEach(b => b.onclick = () => V.aufloesenDlg(db.get('properties', b.dataset.los)));
  $('[data-new]').onclick = () => propertyForm(mieten ? { vermarktung: 'Miete' } : {}, p => location.hash = '#/objekte/' + p.id);
  $('[data-mehrere]').onclick = () => einheitenDlg(); $('[data-ordner-neu]').onclick = () => ordnerDlg(); ablage(el);
  $('[data-pub]')?.addEventListener('click', e => websiteVeroeffentlichen(e.currentTarget));
  $('[data-exp]').onclick = () => download('objekte.csv', toCSV(db.all('properties'), [['nr', 'Nr'], ['titel', 'Titel'], ['vermarktung', 'Vermarktung'], ['art', 'Art'], ['status', 'Status'], ['haus', 'Haus'], ['einheit', 'Einheit'], ['etage', 'Lage'], ['strasse', 'Strasse'], ['plz', 'PLZ'], ['ort', 'Ort'], ['preis', 'Preis'], ['flaeche', 'Wohnflaeche'], ['zimmer', 'Zimmer'], ['baujahr', 'Baujahr'], ['kalkMiete', 'Kaltmiete mtl.']]), 'text/csv');
}

export function exposee(p) {
  const s = db.settings(), o = db.get('contacts', p.eigentuemerId);
  const imgs = (p.bilder || '').split('\n').map(x => x.trim()).filter(Boolean);
  const abs = u => { try { return new URL(u, location.href.replace(/crm\/.*$/, '')).href; } catch { return u; } };
  const rows = [['Objektart', p.art], ['Vermarktung', p.vermarktung], [p.vermarktung === 'Miete' ? 'Kaltmiete' : 'Kaufpreis', p.preis && eur(p.preis)], ['Wohnfläche', p.flaeche && num(p.flaeche, 1) + ' m²'], ['Grundstück', p.grundstueck && num(p.grundstueck) + ' m²'], ['Zimmer', p.zimmer], ['Baujahr', p.baujahr], ['Etage', p.etage], ['Bäder', p.bad], ['Stellplätze', p.stellplaetze], ['Heizung', p.heizung], ['Hausgeld', p.hausgeld && eur(p.hausgeld)], ['Energieklasse', p.eKlasse], ['Energiekennwert', p.eWert && p.eWert + ' kWh/(m²·a)']].filter(r => r[1]);
  const prov = p.provisionGesamt != null && p.provisionGesamt !== '' ? p.provisionGesamt : null;
  const w = window.open('', '_blank'); if (!w) { toast('Pop-up blockiert', 'err'); return; }
  w.document.write(`<!doctype html><html lang="de"><meta charset="utf-8"><title>Exposé ${esc(p.titel)}</title><style>
  @font-face{font-family:Jost;src:url(${abs('fonts/jost-var.woff2')}) format('woff2');font-weight:100 900}@font-face{font-family:'Cormorant Garamond';src:url(${abs('fonts/cormorant-600.woff2')}) format('woff2');font-weight:500 700}\n  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}.top{background:#080808;padding:16px 22px;margin:-32px -32px 26px;display:flex;align-items:center;justify-content:space-between}.lk{display:flex;align-items:center;gap:14px}.lk img{height:58px;width:auto}.lc{display:flex;flex-direction:column;gap:6px}.ln{font-family:'Cormorant Garamond',Georgia,serif;font-weight:600;font-size:23px;letter-spacing:.2em;padding-left:.2em;text-transform:uppercase;color:#d9c08a;line-height:1;text-align:center}.ls{display:flex;align-items:center;gap:9px;font-weight:500;font-size:11.5px;letter-spacing:.5em;text-transform:uppercase;color:#ede8e0;line-height:1}.ls i{flex:1;height:1px;background:rgba(201,169,110,.65);min-width:6px}.ls span{margin-right:-.5em}.top small{color:#c9a96e;letter-spacing:.2em;text-transform:uppercase;font-size:10px}\n  body{font-family:Jost,Helvetica,Arial,sans-serif;color:#222;max-width:820px;margin:0 auto;padding:32px}h1{font-family:'Cormorant Garamond',Georgia,serif;font-size:34px;font-weight:600;font-variant-numeric:lining-nums;margin:0 0 4px}.sub{color:#777;margin-bottom:20px}
  .hero{width:100%;height:380px;object-fit:cover;border-radius:6px}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:8px 0 20px}.g img{width:100%;height:150px;object-fit:cover;border-radius:4px}
  table{width:100%;border-collapse:collapse;margin:16px 0}td{padding:7px 4px;border-bottom:1px solid #e5e5e5}td:first-child{color:#777;width:40%}h2{font-family:Jost,sans-serif;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.16em;color:#a98a4f;margin:28px 0 6px}
  p{line-height:1.6;white-space:pre-wrap}.ft{margin-top:36px;padding-top:14px;border-top:2px solid #c9a96e;font-size:13px;color:#555}.pr{font-family:'Cormorant Garamond',Georgia,serif;font-size:32px;font-weight:600;font-variant-numeric:lining-nums;color:#a98a4f;margin:8px 0}
  @media print{body{padding:0}button{display:none}}</style><body><div class="top"><div class="lk"><img src="${esc(abs('logo/Wappen_gold.svg'))}"><span class="lc"><span class="ln">Keuerleber</span><span class="ls"><i></i><span>Immobilien</span><i></i></span></span></div><small>Exposé · ${esc(p.nr || '')}</small></div><button onclick="print()" style="float:right">Drucken / PDF</button>
  <h1>${esc(p.titel)}</h1><div class="sub">${esc(adresse({ ...p, strasse: '' }))}</div>
  ${imgs[0] ? `<img class="hero" src="${esc(abs(imgs[0]))}">` : ''}${imgs.length > 1 ? `<div class="g">${imgs.slice(1, 7).map(i => `<img src="${esc(abs(i))}">`).join('')}</div>` : ''}
  <div class="pr">${p.preis ? eur(p.preis) + (p.vermarktung === 'Miete' ? ' mtl. kalt' : '') : 'Preis auf Anfrage'}</div>
  <table>${rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>
  ${p.beschreibung ? `<h2>Objektbeschreibung</h2><p>${esc(p.beschreibung)}</p>` : ''}${p.ausstattung ? `<h2>Ausstattung & Lage</h2><p>${esc(p.ausstattung)}</p>` : ''}
  ${p.vermarktung !== 'Miete' ? `<h2>Provision</h2><p>Für den Käufer provisionsfrei.</p>` : ''}
  <div class="ft"><b>${esc(s.firma)}</b> · ${esc(s.inhaber)}<br>${esc([s.strasse, s.plz + ' ' + s.ort].filter(Boolean).join(', '))}<br>${esc([s.tel, s.email, s.web].filter(Boolean).join(' · '))}</div></body></html>`);
  w.document.close();
}

// Die Website hat derzeit keinen Objektbereich – ohne ihn wird hier nichts veröffentlicht und nichts als „online“ angezeigt.
// Einschalten: Einstellungen → websiteObjekte = true (wenn die Website wieder Objekte zeigen soll).
function webCard(p) {
  const soll = W.sollOnline(p), offen = W.ausstehend(p), tok = W.hasToken();
  const status = p.webLive ? (offen ? (soll ? '🟡 Online – Änderungen noch nicht veröffentlicht' : '🟡 Online – wird beim Veröffentlichen entfernt') : '🟢 Online auf keuerleber-immobilien.de')
    : soll ? '🟡 Noch nicht veröffentlicht' : '⚪ Nicht auf der Website';
  return html`<section class="card webcard"><div class="webrow"><div><h2>Website</h2><p>${status}${p.webPublished ? html` <span class="muted small">· zuletzt ${fmtDT(p.webPublished)}</span>` : ''}</p>
      ${p.webTeaser ? html`<p class="muted small">Teaser-Modus: Preis, Adresse und Zahlen nur auf Anfrage · ${Math.min(W.bilderListe(p).length, Number(p.webTeaserBilder) || 4)} Fotos öffentlich${W.toImmo(p).bilderMehr ? `, „+${W.toImmo(p).bilderMehr} weitere auf Anfrage“` : ''}</p>` : ''}
      <p class="muted small">Hochgeladene Fotos liegen im öffentlichen Website-Repository – nur Fotos hochladen, die gezeigt werden dürfen.</p>
      ${W.NICHT_ONLINE.includes(p.status) && p.webOnline ? html`<p class="muted small">Status „${p.status}“ – erscheint nicht auf der Website.</p>` : ''}
      ${tok ? '' : html`<p class="bad small">Zum Veröffentlichen einmal den GitHub-Zugang unter <a class="lnk" href="#/einstellungen">Einstellungen → Website</a> hinterlegen.</p>`}</div>
    <div class="actions wrap">${!p.webOnline ? html`<button class="btn primary" data-web="on">🌐 Auf Website veröffentlichen</button>` : html`${offen ? html`<button class="btn primary" data-web="pub">Änderungen veröffentlichen</button>` : ''}<button class="btn" data-web="off">Von Website entfernen</button>`}
      ${p.webLive ? html`<a class="btn ghost" target="_blank" rel="noopener" href="${W.SITE}#immobilien">Ansehen ↗</a>` : ''}
      <label class="btn fotolbl">+ Fotos hochladen<input type="file" accept="image/*" multiple data-web="fotos" hidden></label></div></div></section>`;
}

/** Verknüpftes Keuerleber-Exposé: Kaufpreis und Provision auf einen Blick, mit Sprung zum Anpassen */
function exposeZeile(p) {
  const L = (db.all('exposes') || []).filter(e => e.propertyId === p.id); if (!L.length) return '';
  return html`<section class="card obj-ex"><h2>Exposé <a class="mini" href="#/exposes/${(L.find(e => e.id === p.exposeId) || L[0]).id}">✎ Preis / Provision anpassen</a></h2>
    ${L.map(e => { const o = e.objekt || {}, vk = +o.kaufpreis_partner || 0, kp = e.preis_override ? Math.round(+e.preis_override) : Math.round(vk * (1 + (+e.aufschlag || 0) / 100) / 100) * 100;
      return html`<a class="obj-exz" href="#/exposes/${e.id}"><span><b>${eur(kp)}</b><small>dein Kaufpreis</small></span><span><b>${eur(vk)}</b><small>Preis vom Verkäufer</small></span><span><b>+ ${eur(kp - vk)}</b><small>${vk ? num((kp - vk) / vk * 100, 1) : 0} % Provision</small></span></a>`; })}
    ${p.preis && L.length === 1 && (() => { const e = L[0], o = e.objekt || {}, kp = e.preis_override ? Math.round(+e.preis_override) : Math.round((+o.kaufpreis_partner || 0) * (1 + (+e.aufschlag || 0) / 100) / 100) * 100; return kp && kp !== Number(p.preis); })() ? html`<p class="muted small">Hinweis: Der Preis am Objekt (${eur(p.preis)}) weicht vom Exposé ab.</p>` : ''}</section>`;
}

// ---------- Objektseite ----------
const reihe = (p, k, o = {}) => html`<div class="kv"><span>${o.l || label(k, p)}</span>${ed(p, k, o)}</div>`;
const wert = (l, v, tip = '') => html`<div class="kv" ${tip ? raw(`title="${esc(tip)}"`) : ''}><span>${l}</span><b class="fest">${v}</b></div>`;
/** Name mit Anruf/WhatsApp/Mail – überall, wo ein Kontakt am Objekt hängt */
const wege = c => { const n = V.nummer(c); return html`${n ? html`<a class="ob-weg" href="tel:${n}" aria-label="${V.nameVon(c.id)} anrufen">📞</a><button type="button" class="ob-weg" data-wa="${c.id}" aria-label="WhatsApp an ${V.nameVon(c.id)}">💬</button>` : c.email ? html`<a class="ob-weg" href="mailto:${c.email}" aria-label="E-Mail an ${V.nameVon(c.id)}">✉</a>` : ''}`; };
function person(p, k) {
  const c = p[k] && db.get('contacts', p[k]);
  return html`<div class="ob-person"><div class="grow"><small>${label(k, p)}</small>${c ? html`<div>${cLink(c.id)}${c.firma && c.nachname ? html` <span class="muted">${c.firma}</span>` : ''}</div>` : ''}</div>${c ? html`${wege(c)}<button type="button" class="ob-weg" data-ed="${p.id}:${k}" aria-label="${label(k, p)} ändern">✎</button>` : ed(p, k, { text: '', leer: '+ zuordnen' })}</div>`;
}
function verkaufKarte(p) {
  const r = V.reservierung(p), K = V.kette(p), c = r?.contactId && db.get('contacts', r.contactId), kauf = istKauf(p), dran = K.find(s => s.dran), ueb = V.uebrige(p);
  if (!r) return '';
  return html`<section class="card ob-verkauf ${r.tage !== null && r.tage < 0 ? 'ueber' : ''}"><div class="ob-vkopf"><div class="grow"><h2>${p.status === 'Verkauft / Vermietet' ? (kauf ? 'Verkauft an' : 'Vermietet an') : p.status === 'Notartermin' ? 'Käufer' : kauf ? 'Reserviert für' : 'Zugesagt an'}</h2>
      <div class="ob-kaeufer">${c ? html`${cLink(c.id)}${wege(c)}` : html`<button type="button" class="ed leer" data-v="res">+ Kontakt zuordnen</button>`}</div>${r.tage !== null ? html`<p class="${r.tage <= 3 ? 'bad' : 'muted'}">${V.fristText(r)}</p>` : p.status === 'Reserviert' ? html`<p class="muted">ohne Frist</p>` : ''}</div></div>
    <ol class="ob-kette">${K.map(s => html`<li class="${s.da ? 'da' : s.dran ? 'dran' : ''}"><i>${s.da ? '✓' : ''}</i><b>${s.l}</b><small>${s.datum ? fmtDate(s.datum) : s.dran ? 'als Nächstes' : ''}${s.k === 'notar' && s.da && p.notarZeit ? ', ' + p.notarZeit : ''}</small></li>`)}</ol>
    <div class="ob-vakt">${dran?.k === 'fin' ? html`<button class="btn primary" data-v="fin">Finanzierung steht</button><button class="btn" data-v="notar">Notartermin eintragen</button>` : dran?.k === 'notar' ? html`<button class="btn primary" data-v="notar">Notartermin eintragen</button>` : dran?.k === 'zu' ? html`<button class="btn primary" data-v="zu">${kauf ? 'Beurkundet – verkauft' : 'Mietvertrag unterschrieben'}</button>` : ''}
      ${p.status === 'Notartermin' ? html`<button class="btn" data-v="notar">Termin ändern</button>` : ''}${p.status === 'Reserviert' ? html`<button class="btn" data-v="lang">+7 Tage</button><button class="btn" data-v="res">Ändern</button>` : ''}<button class="btn ghost" data-v="los">${p.status === 'Verkauft / Vermietet' ? 'Zurücknehmen' : 'Auflösen'}</button></div>
    ${ueb.length ? html`<p class="ob-hinweis">${ueb.length === 1 ? 'Eine weitere Karte ist' : ueb.length + ' weitere Karten sind'} noch offen. <button type="button" class="ob-link" data-v="absagen">Auf Absage setzen</button></p>` : ''}</section>`;
}
function interessentenKarte(p) {
  const K = V.karten(p), offen = K.filter(istOffen), zu = K.filter(d => !istOffen(d)), r = V.reservierung(p);
  const li = d => { const c = d.contactId && db.get('contacts', d.contactId), B = PIPELINES[d.board], s = stufeVon(d), auf = istOffen(d);
    return html`<li class="ob-int ${auf ? '' : 'zu'}"><div class="grow"><div class="ttl">${c ? cLink(c.id) : html`<button type="button" class="ob-link" data-deal-id="${d.id}">${d.titel}</button>`}${r && c && r.contactId === c.id && p.status !== 'Verkauft / Vermietet' ? html` <span class="ob-tag">reserviert</span>` : ''}</div><div class="sub">${d.board !== V.boardVon(p) ? B.name + ' · ' : ''}${d.naechsterSchritt ? '→ ' + d.naechsterSchritt : c ? [c.mobil || c.tel || c.email, c.ort].filter(Boolean).join(' · ') || 'keine Kontaktdaten' : 'ohne Kontakt'}</div></div>
      <span class="ob-ik">${c ? wege(c) : ''}<button type="button" class="ob-weg" data-akt="deal:${d.id}" aria-label="Weitere Aktionen">⋯</button></span>
      <select data-st data-karte="${d.id}" aria-label="Stufe">${B.stages.map(x => html`<option value="${x}" ${x === s ? raw('selected') : ''}>${sl(x, d.board)}</option>`)}</select>${auf && c && !r && !vorbei(p) ? html`<button type="button" class="btn ob-res" data-res="${c.id}">${istKauf(p) ? 'Reservieren' : 'Zusagen'}</button>` : ''}</li>`; };
  return html`<section class="card" id="ob-int"><h2>Interessenten ${offen.length ? html`<span class="ob-n">${offen.length}</span>` : ''}<button type="button" class="mini" data-int>+ Interessent</button></h2>
    ${offen.length ? html`<ul class="list ob-ints">${offen.map(li)}</ul>` : html`<p class="muted">Noch niemand vorgemerkt.</p>`}${zu.length ? html`<details><summary class="muted">${zu.length} abgeschlossen oder abgesagt</summary><ul class="list ob-ints">${zu.map(li)}</ul></details>` : ''}${V.sonstige(p).map(d => html`<p class="muted small">${PIPELINES[d.board].name}: <button type="button" class="ob-link" data-deal-id="${d.id}">${d.titel}</button> · ${sl(stufeVon(d), d.board)}</p>`)}</section>`;
}
const mehrPassende = new Set();
function passendeKarte(p) {
  if (vorbei(p)) return '';
  const { L, nk } = V.passende(p), n = mehrPassende.has(p.id) ? 60 : 5;
  return html`<section class="card"><h2>${istKauf(p) ? 'Passende Anleger' : 'Passende Interessenten'} ${L.length ? html`<span class="ob-n">${L.length}</span>` : ''}</h2>${L.length ? html`<ul class="list ob-pass">${L.slice(0, n).map(x => html`<li><div class="grow"><div class="ttl">${cLink(x.c.id)}</div><div class="sub">${x.profil}</div><div class="sub">${x.gruende.join(' · ')}</div></div>${wege(x.c)}<button type="button" class="btn" data-vor="${x.c.id}">Vormerken</button></li>`)}</ul>${L.length > n ? html`<button type="button" class="mini mehrlist" data-mehrp>${L.length > 60 ? 'Die ersten 60' : 'Alle ' + L.length} anzeigen</button>` : ''}`
    : html`<p class="muted">Keine Treffer aus Suchprofilen${istKauf(p) ? ' oder Eigenkapital-Angaben' : ''}.</p>`}${istKauf(p) ? html`<p class="muted small">${nk ? `Kaufnebenkosten ca. ${eur(nk)} (Grunderwerbsteuer ${db.settings().bundesland || 'Bayern'}, rund 2 % Notar und Grundbuch).` : 'Ohne Kaufpreis wird das Eigenkapital nicht verglichen.'}</p>` : ''}</section>`;
}

function detail(el, id) {
  const p = db.get('properties', id);
  if (!p) { el.innerHTML = html`<a href="#/objekte" class="back">← Objekte</a>${empty('Objekt nicht gefunden')}`.s; return; }
  const acts = db.all('activities').filter(a => a.propertyId === id), kauf = istKauf(p), k = kennzahlen(p), F = fehlt(p), r = V.reservierung(p);
  const tasks = db.all('tasks').filter(t => t.propertyId === id).sort((a, b) => (a.done - b.done) || (a.faellig || '').localeCompare(b.faellig || ''));
  const evs = db.all('events').filter(e => e.propertyId === id).sort((a, b) => b.datum.localeCompare(a.datum));
  const imgs = W.bilderListe(p); if (p.bildIntern) imgs.unshift(p.bildIntern);
  const tage = p.eingestelltAm && !vorbei(p) ? daysBetween(p.eingestelltAm, today()) : null, nachbarn = p.haus ? einheiten(hausKey(p.haus)).filter(x => x.status !== 'Archiv' || x.id === id) : [], i = nachbarn.findIndex(x => x.id === id);
  const text = (f, l) => html`<div class="ob-text"><h3>${l}</h3>${p[f] ? html`<p class="note">${p[f]}</p>` : ''}<button type="button" class="ed ${p[f] ? '' : 'leer'}" data-ed="${id}:${f}">${p[f] ? 'Ändern' : '+ schreiben'}</button></div>`;
  el.innerHTML = html`<div class="ob-pfad"><a href="#/objekte" class="back">← Objekte</a>${p.haus ? html`<a href="${hausLink(p)}" class="back">${p.haus}</a>${nachbarn.length > 1 ? html`<span class="ob-vz">${i > 0 ? html`<a href="#/objekte/${nachbarn[i - 1].id}" title="${kurz(nachbarn[i - 1])}">‹ vorige</a>` : ''}${i < nachbarn.length - 1 ? html`<a href="#/objekte/${nachbarn[i + 1].id}" title="${kurz(nachbarn[i + 1])}">nächste ›</a>` : ''}</span>` : ''}` : ''}</div>
    <div class="head ob-kopf"><div class="grow"><p class="muted">${[p.nr, p.art, p.vermarktung, p.einheit].filter(Boolean).join(' · ')}</p><h1>${p.titel}</h1><p class="muted">${adresse(p) || 'Adresse fehlt'}${p.etage ? ' · ' + p.etage : ''}</p></div>${statusWahl(p)}</div>
    <div class="ob-akt">${!r && !vorbei(p) ? html`<button class="btn primary" data-v="res">${kauf ? 'Reservieren' : 'Zusagen'}</button>` : ''}<button class="btn" data-int>+ Interessent</button><button class="btn" data-expose>Exposé & Rechnung</button><button class="btn" data-edit>Bearbeiten</button><button class="btn" data-dup>Duplizieren</button><button class="btn" data-akt="property:${id}" aria-label="Weitere Aktionen">⋯</button></div>
    ${F.length ? html`<div class="ob-luecken"><span>Fehlt noch:</span>${F.map(([f, l]) => html`<button type="button" class="ob-fehlt" data-fehlt="${id}:${f}">${l}</button>`)}</div>` : ''}
    <div class="ob-zahlen fest"><div><b>${ed(p, 'preis')}</b><span>${kauf ? 'Kaufpreis' : 'Kaltmiete / Monat'}</span></div><div><b>${kauf ? e0(k.m2) : k.mieteM2 ? e2(Math.round(k.mieteM2 * 100) / 100) : '–'}</b><span>je m²</span></div>${kauf ? html`<div><b>${e2(k.miete)}</b><span>Kaltmiete / Monat</span></div><div><b>${k.brutto ? num(k.brutto, 2) + ' %' : '–'}</b><span>Bruttorendite</span></div>` : ''}<div><b>${V.offeneKarten(p).length}</b><span>Interessenten</span></div>${tage != null ? html`<div><b>${tage}</b><span>Tage online</span></div>` : ''}</div>
    ${verkaufKarte(p)}
    ${imgs.length ? html`<div class="gallery">${imgs.map((b, n) => html`<div class="gimg"><img src="${b.startsWith('objektbilder/') ? '../' + b : b}" loading="lazy" alt="">${WEB_AN() && p.webTeaser && n < (Number(p.webTeaserBilder) || 4) ? html`<span>öffentlich</span>` : n === 0 ? html`<span>Titelbild</span>` : ''}</div>`)}</div>` : ''}
    ${WEB_AN() ? webCard(p) : ''}
    <div class="split"><div>
      ${interessentenKarte(p)}
      ${passendeKarte(p)}
      <section class="card ob-daten"><h2>Objektdaten <button type="button" class="mini" data-tab="basis">Alle bearbeiten</button></h2><p class="muted small ob-tipp">Wert antippen, ändern, Enter.</p>${['zimmer', 'flaeche', 'etage', 'einheit', 'haus', 'baujahr', 'bad', 'stellplaetze', ...(p.grundstueck || !/wohnung/i.test(p.art || '') ? ['grundstueck'] : []), 'strasse', 'plz', 'ort'].map(f => reihe(p, f))}</section>
      <section class="card ob-daten"><h2>Zahlen & Rendite <button type="button" class="mini" data-tab="zahlen">Alle bearbeiten</button></h2>
        ${kauf ? html`${reihe(p, 'kalkMiete')}${reihe(p, 'mieteJahr')}${reihe(p, 'hausgeld')}${reihe(p, 'kalkHg')}${wert('Bruttorendite', k.brutto ? num(k.brutto, 2) + ' %' : '–', 'Jahreskaltmiete geteilt durch Kaufpreis')}${wert('Rendite nach nicht umlagefähigem Hausgeld', k.nachHg !== null ? num(k.nachHg, 2) + ' %' : '–', '(Kaltmiete − nicht umlagefähiges Hausgeld) × 12 geteilt durch Kaufpreis')}${wert('Kaufpreisfaktor', k.faktor ? num(k.faktor, 1) + '-fache Jahresmiete' : '–')}${wert('Miete je m²', k.mieteM2 ? e2(Math.round(k.mieteM2 * 100) / 100) : '–')}` : html`${reihe(p, 'hausgeld')}${wert('Miete je m²', k.mieteM2 ? e2(Math.round(k.mieteM2 * 100) / 100) : '–')}`}
        ${kauf && p.kalkMiete && p.mieteJahr && Math.abs(p.kalkMiete * 12 - p.mieteJahr) > 12 ? html`<p class="ob-hinweis">Kaltmiete × 12 (${eur(p.kalkMiete * 12)}) und Ist-Jahresmiete (${eur(p.mieteJahr)}) weichen ab. Gerechnet wird mit der Kaltmiete.</p>` : ''}</section>
      <section class="card ob-daten"><h2>Energie <button type="button" class="mini" data-tab="energie">Alle bearbeiten</button></h2>${['heizung', 'eKlasse', 'eWert', 'energiePrimaer', 'energieAusgestellt', 'eGueltig'].map(f => reihe(p, f))}${energieHinweis(p) ? html`<p class="or-energie">${energieHinweis(p)}</p>` : ''}</section>
      <section class="card"><h2>Beschreibung</h2>${text('beschreibung', 'Objekt')}${text('ausstattung', 'Ausstattung')}${text('lage', 'Lage')}</section>
    </div><div>
      <section class="card"><h2>Kontakte zum Objekt</h2>${['eigentuemerId', 'verwalterId', 'mieterId', ...(kauf ? ['notarId'] : [])].map(f => person(p, f))}</section>
      ${U.karte(p)}
      ${raw(stecker('objekt', p))}${KL.objektKarte(p)}
      ${exposeZeile(p)}
      <section class="card"><h2>Aufgaben <button class="mini" data-task>+</button></h2>${tasks.length ? html`<ul class="tasks">${tasks.map(taskRow)}</ul>` : html`<p class="muted">Keine Aufgaben</p>`}</section>
      <section class="card"><h2>Termine <button class="mini" data-event>+</button></h2>${evs.length ? html`<ul class="list">${evs.map(e => html`<li data-ev="${e.id}"><b class="when">${fmtDate(e.datum)}</b><div class="grow"><div class="ttl">${e.titel}</div><div class="sub">${[e.start, e.art].filter(Boolean).join(' · ')}${e.contactId ? html` · ${cLink(e.contactId)}` : ''}</div></div></li>`)}</ul>` : html`<p class="muted">Keine Termine</p>`}</section>
      <section class="card ob-daten"><h2>Vertrieb & Vergütung <small class="muted">nur intern</small></h2>${reihe(p, 'verguetung', { text: p.verguetung ? eur(p.verguetung) : kauf ? eur(verguetung(p)) + ' (Standard)' : '' })}${reihe(p, 'alleinauftrag')}${reihe(p, 'auftragVon')}${reihe(p, 'auftragBis')}${reihe(p, 'eingestelltAm')}${text('notiz', 'Interne Notiz')}</section>
      <section class="card"><h2>Verlauf <button class="mini" data-act>+ Eintrag</button></h2>${timeline(acts, { showRefs: true })}</section>
    </div></div>`.s;
  bindTasks(el); U.binden(el, p); KL.objektBinden(el, p); steckerBinden('objekt', el, p); statusBinden(el); fehltBinden(el);
  const akt = () => db.get('properties', id), $ = (s, f) => el.querySelectorAll(s).forEach(b => b.addEventListener('click', e => f(b, e)));
  $('[data-edit]', () => propertyForm(akt())); $('[data-tab]', b => propertyForm(akt(), null, { reiter: b.dataset.tab }));
  $('[data-dup]', () => einheitenDlg({}, { vorlage: akt() })); $('[data-int]', () => V.interessentDlg(akt())); $('[data-res]', b => V.reservierenDlg(akt(), b.dataset.res));
  $('[data-vor]', b => V.vormerken(akt(), b.dataset.vor)); $('[data-mehrp]', () => { mehrPassende.add(id); const y = scrollY; detail(el, id); scrollTo(0, y); });
  $('[data-wa]', b => whatsapp(db.get('contacts', b.dataset.wa), akt()));
  $('[data-v]', b => ({ res: V.reservierenDlg, fin: V.finanzierung, notar: V.notarDlg, zu: V.abschlussDlg, lang: V.verlaengern, los: V.aufloesenDlg, absagen: V.uebrigeAbsagen })[b.dataset.v](akt()));
  el.querySelectorAll('[data-karte]').forEach(s => { s.onchange = () => { const d = db.get('deals', s.dataset.karte), neu = s.value; s.value = stufeVon(d); s.blur(); V.stufeSetzen(akt(), d, neu); }; });
  const wc = el.querySelector('.webcard') || document.createElement('div');
  wc.querySelector('[data-web=pub]')?.addEventListener('click', e => websiteVeroeffentlichen(e.currentTarget));
  wc.querySelector('[data-web=on]')?.addEventListener('click', async e => { await db.save('properties', { ...p, webOnline: true }); websiteVeroeffentlichen(e.currentTarget); });
  wc.querySelector('[data-web=off]')?.addEventListener('click', async e => { if (await confirmDlg('Objekt von der Website entfernen?')) { await db.save('properties', { ...db.get('properties', p.id), webOnline: false }); websiteVeroeffentlichen(e.currentTarget); } });
  wc.querySelector('[data-web=fotos]')?.addEventListener('change', async e => {
    const files = [...e.target.files]; if (!files.length) return;
    if (!W.hasToken()) { toast('Zuerst den GitHub-Zugang unter Einstellungen → Website hinterlegen', 'err'); return; }
    const lbl = wc.querySelector('.fotolbl'); try {
      const neu = await W.uploadPhotos(p, files, (i, n) => { lbl.firstChild.textContent = `Lade Foto ${i}/${n} …`; });
      const cur = db.get('properties', p.id); await db.save('properties', { ...cur, bilder: [...W.bilderListe(cur), ...neu].join('\n') });
      toast(`${neu.length} Foto(s) hochgeladen`);
    } catch (x) { toast('Upload fehlgeschlagen: ' + x.message, 'err'); lbl.firstChild.textContent = '+ Fotos hochladen'; }
  });
  el.querySelector('[data-expose]').onclick = () => exposeForm(p);
  el.querySelector('[data-task]').onclick = () => taskForm({ propertyId: id });
  el.querySelector('[data-event]').onclick = () => eventForm({ propertyId: id, titel: 'Besichtigung ' + p.titel });
  el.querySelector('[data-act]').onclick = () => activityForm({ propertyId: id });
  $('[data-deal-id]', async b => { const { dealForm } = await import('../forms.js'); dealForm(db.get('deals', b.dataset.dealId)); });
  el.querySelectorAll('[data-ev]').forEach(li => li.onclick = e => { if (!e.target.closest('a')) eventForm(db.get('events', li.dataset.ev)); });
}
