// Kontaktliste: Suche, Filter-Chips (feste + selbst gemerkte), Sammelaktionen, Import/Export.
import { schlange, durchgehen } from '../pflege.js';
import * as db from '../db.js';
import { html, raw, fullName, fmtDate, download, toCSV, toast, today, modal, inp, debounce } from '../util.js';
import { KONTAKT_ARTEN } from '../consts.js';
import { avatar, empty } from '../ui.js';
import { sheet } from '../mobil.js';
import { tempBadge, temperatur } from '../crmplus.js';
import { frische, frischeTag, FRISCHE, kontaktErfassen, kontaktIndex } from '../kontakt.js';
import { nameKern, telKern, mailKern } from '../abgleich.js';
import { kontaktSchnell, artName } from './schnell.js';
import { importDialog } from './import.js';
import { doppelDialog, zusammenDialog, archivieren, loeschenDialog, inTabelle } from './dialoge.js';
import { nummern, emailsVon, tags, alleTags, wahl as nr } from './daten.js';

const LEER = { q: '', art: '', status: 'Aktiv', tag: '', fr: '', chip: 'alle' }, SEITE = 100;
let S = { ...LEER }, sort = 'name', mehr = 0, waehlen = false, sichtbar = [], filterAuf = false;
const wahl = new Set();
const PARTNER = /Partner|Notar|Bank|Handwerker|Bauträger/;
const CHIPS = [['alle', 'Alle', () => true], ['kauf', 'Kapitalanleger', c => /Interessent \(Kauf\)|Investor|^Käufer/.test(c.kategorie || '')], ['miete', 'Mieter', c => /Interessent \(Miete\)|^Mieter/.test(c.kategorie || '')], ['partner', 'Partner', c => PARTNER.test(c.kategorie || '')],
  ['nach', 'Nachfassen fällig', c => frische(c).k === 'ueber'], ['ohnetel', 'Ohne Telefonnummer', c => !nummern(c).length], ['neu', 'Neu diese Woche', c => Date.now() - Date.parse(c.created || 0) < 7 * 864e5]];
const eigene = () => db.settings().kontaktFilter || [];
export function vorfiltern(k) { S = { ...LEER }; waehlen = false; if (k === 'nachfassen' || k === 'ueber') S.chip = 'nach'; else if (FRISCHE.some(f => f[0] === k)) { S.fr = k; filterAuf = true; } }

// Suchtext je Kontakt nur einmal bauen (450 Kontakte, jede Taste)
const cache = new WeakMap();
const text = c => { let t = cache.get(c); if (!t || t[2] !== c.updated) cache.set(c, t = [' ' + nameKern([fullName(c), c.firma, c.ort, c.plz, c.strasse, c.tags, c.kategorie, artName(c.kategorie), c.notiz].join(' ')) + ' ' + emailsVon(c).map(mailKern).join(' '), nummern(c).map(telKern), c.updated]); return t; };
function sucht(q) {
  const s = q.trim(); if (!s) return null; const w = nameKern(s).split(' ').filter(Boolean), m = /@/.test(s) ? s.toLowerCase() : '', t = /^[\d\s+()/-]{3,}$/.test(s) ? s.replace(/[^\d+]/g, '').replace(/^(\+|00)49|^0+/, '') : '';
  return c => { const [a, b] = text(c); if (m) return a.includes(m); if (t) return b.some(x => x.includes(t)) || a.includes(' ' + t); return w.every(x => a.includes(x)); };
}
function treffer(F = S) {
  const chip = CHIPS.find(x => x[0] === F.chip) || CHIPS[0], such = sucht(F.q || '');
  return db.all('contacts').filter(c => (!F.status || (c.status || 'Aktiv') === F.status) && (!F.art || c.kategorie === F.art) && (!F.tag || tags(c).some(t => t.toLowerCase() === F.tag.toLowerCase())) && chip[2](c) && (!F.fr || frische(c).k === F.fr) && (!such || such(c)));
}
const aktivFilter = () => ['art', 'tag', 'fr'].filter(k => S[k]).length + (S.status !== 'Aktiv');

function zeichnen(el) {
  let R = treffer(); const ix = kontaktIndex();
  const key = { neu: c => '~' + (9e15 - Date.parse(c.created || 0)), kontakt: c => ix.get(c.id)?.last || '0', kontaktAlt: c => ix.get(c.id)?.last || '0', follow: c => c.followup || '9999', heiss: c => String(1000 - (temperatur(c)?.s ?? -1)).padStart(4, '0') }[sort] || (c => (c.nachname || c.firma || c.vorname || '').toLowerCase() + ' ' + (c.vorname || '').toLowerCase());
  const K = new Map(R.map(c => [c.id, String(key(c))])); const O = new Intl.Collator('de'); R = R.sort((a, b) => O.compare(K.get(a.id), K.get(b.id))); if (sort === 'kontakt') R.reverse();
  sichtbar = R.map(c => c.id); const t0 = today(), q = S.q.trim();
  el.querySelector('#clist').innerHTML = R.length ? html`<table class="tbl kx-tab ${waehlen ? 'waehlen' : ''}"><thead><tr>${waehlen ? raw('<th class="wahl"></th>') : ''}<th></th><th>Name</th><th>Art</th><th>Telefon und E-Mail</th><th>Ort</th><th>Letzter Kontakt</th><th>Wiedervorlage</th><th></th></tr></thead><tbody>
    ${R.slice(0, SEITE + mehr).map(c => { const T = nummern(c)[0], an = wahl.has(c.id);
      return html`<tr data-id="${c.id}" class="${an ? 'gew' : ''}">${waehlen ? html`<td class="wahl"><input type="checkbox" ${an ? raw('checked') : ''} tabindex="-1" aria-label="${fullName(c)} auswählen"></td>` : ''}<td class="c-av">${avatar(c)}</td><td class="c-name"><b><a href="#/kontakte/${c.id}">${fullName(c)}</a> ${tempBadge(c)}</b>${c.firma && c.nachname ? html`<div class="sub">${c.firma}</div>` : ''}<div class="sub m-only">${[artName(c.kategorie), c.ort].filter(Boolean).join(' · ')}</div><div class="sub m-only">${frischeTag(c, { kurz: true })}</div>${tags(c).length ? html`<div class="kx-lt">${tags(c).slice(0, 3).map(t => html`<i>${t}</i>`)}</div>` : ''}</td>
        <td class="c-art">${artName(c.kategorie)}</td><td class="c-kon">${T ? html`<a href="tel:${nr(T)}">${T}</a>` : ''}<div class="sub">${c.email || ''}</div></td><td class="c-ort">${c.ort || ''}</td><td class="c-lc">${frischeTag(c)}</td><td class="c-wv ${c.followup && c.followup <= t0 ? 'late' : ''}">${c.followup ? fmtDate(c.followup) : ''}</td>
        <td class="c-call">${waehlen ? '' : html`<button type="button" class="rowmehr" data-akt="contact:${c.id}" aria-label="Aktionen für ${fullName(c)}">⋯</button>${T ? html`<a href="tel:${nr(T)}" aria-label="${fullName(c)} anrufen" title="Anrufen">📞</a>` : c.email ? html`<a href="mailto:${c.email}" data-contact="${c.id}" aria-label="E-Mail an ${fullName(c)}">✉️</a>` : ''}`}</td></tr>`; })}</tbody></table>
    ${R.length > SEITE + mehr ? html`<div class="pad"><button type="button" class="btn ghost mehrlist" data-kx-mehr>Weitere anzeigen (${R.length - SEITE - mehr})</button></div>` : ''}`.s
    : html`<div class="pad kx-leer">${empty(q ? `Niemand gefunden für „${q}“` : 'Keine Kontakte in dieser Ansicht')}<div class="kx-da">${q ? html`<button type="button" class="btn primary" data-kx-neuq>＋ „${q}“ anlegen</button>` : ''}${S.chip !== 'alle' || aktivFilter() ? html`<button type="button" class="btn" data-kx-reset>${q ? 'In allen suchen' : 'Filter zurücksetzen'}</button>` : ''}</div></div>`.s;
  el.querySelector('#ccount').textContent = R.length;
  leiste(el);
}
function chipsZeigen(el) {
  const E = eigene();
  el.querySelector('[data-kx-chips]').innerHTML = html`${CHIPS.map(([k, l]) => { const n = k === 'alle' ? 0 : treffer({ ...LEER, chip: k }).length; return k === 'alle' || n || S.chip === k ? html`<button type="button" class="chip ${S.chip === k && !S.eigen ? 'on' : ''}" data-kx-c="${k}">${l}${n ? html` <i>${n}</i>` : ''}</button>` : ''; })}${E.map((f, i) => html`<button type="button" class="chip kx-eigen ${S.eigen === f.name ? 'on' : ''}" data-kx-e="${i}">★ ${f.name}</button>`)}`.s;
  const n = aktivFilter(); el.querySelector('[data-kx-filter]').textContent = n ? `Filter · ${n}` : 'Filter'; el.querySelector('[data-kx-filter]').classList.toggle('an', n > 0);
  el.querySelector('[data-kx-fbox]').hidden = !filterAuf; const m = el.querySelector('[data-kx-merken]'), i = S.eigen && E.some(f => f.name === S.eigen); m.textContent = i ? '★ Filter entfernen' : '☆ Als Chip merken'; m.disabled = !i && !n && S.chip === 'alle' && !S.q.trim();
}
/** Sammeländerung mit Rückgängig: fn(kontakt) → Änderungen oder null */
async function sammeln(ids, fn, meldung) {
  const vor = []; for (const id of ids) { const c = db.get('contacts', id), p = c && fn(c); if (!p) continue; vor.push([id, Object.fromEntries(Object.keys(p).map(k => [k, c[k] ?? '']))]); await db.save('contacts', { ...c, ...p }); }
  toast(vor.length ? meldung(vor.length) : 'Nichts zu ändern', '', vor.length ? { label: 'Rückgängig', fn: async () => { for (const [id, p] of vor) { const c = db.get('contacts', id); if (c) await db.save('contacts', { ...c, ...p }); } } } : null);
}
function leiste(el) {
  const bar = el.querySelector('#wahlbar'); for (const id of [...wahl]) if (!db.get('contacts', id)) wahl.delete(id);
  bar.hidden = !waehlen; if (!waehlen) return; const n = wahl.size, aus = n ? '' : raw('disabled'), alle = sichtbar.length && sichtbar.every(id => wahl.has(id));
  bar.innerHTML = html`<b>${n} ausgewählt</b><div class="kx-sammel"><button type="button" class="btn" data-kx-s="alle">${alle ? 'Keine' : `Alle ${sichtbar.length}`}</button><button type="button" class="btn" data-kx-s="tag" ${aus}>Tag</button><button type="button" class="btn" data-kx-s="art" ${aus}>Art</button><button type="button" class="btn" data-kx-s="board" ${aus}>In Tabelle</button><button type="button" class="btn" data-kx-s="kontakt" ${aus}>Kontakt gehabt</button>${n === 2 ? html`<button type="button" class="btn" data-kx-s="zus">Zusammenführen</button>` : ''}<button type="button" class="btn" data-kx-s="arch" ${aus}>Archivieren</button><button type="button" class="btn danger" data-kx-s="weg" ${aus}>Löschen</button></div><button type="button" class="btn primary" data-kx-s="fertig">Fertig</button>`.s;
}
async function sammelAktion(el, k) {
  const ids = [...wahl], fertig = () => { wahl.clear(); zeichnen(el); };
  if (k === 'alle') { const alle = sichtbar.every(id => wahl.has(id)); sichtbar.forEach(id => alle ? wahl.delete(id) : wahl.add(id)); return zeichnen(el); }
  if (k === 'fertig') { waehlen = false; wahl.clear(); return overview(el); }
  if (k === 'kontakt') return kontaktErfassen({ contactIds: ids }); if (k === 'board') return inTabelle(ids, fertig); if (k === 'zus') return zusammenDialog(ids[0], ids[1], fertig);
  if (k === 'arch') { await archivieren(ids); return fertig(); } if (k === 'weg') return loeschenDialog(ids, fertig);
  if (k === 'art') return sheet(KONTAKT_ARTEN.map(a => [artName(a), async () => { await sammeln(ids, c => c.kategorie === a ? null : { kategorie: a }, x => `✓ ${x} × ${artName(a)}`); fertig(); }]), `Art für ${ids.length} Kontakte`);
  if (k === 'tag') { const { el: m } = modal(`Tag für ${ids.length} Kontakte`, html`${inp('tag', 'Tag', '', { cls: 'full', ph: 'z. B. Vorab-Liste' })}<div class="full kchips">${alleTags().slice(0, 14).map(t => html`<button type="button" class="kchip" data-kx-t="${t}">${t}</button>`)}</div><label class="f chk full"><input type="checkbox" name="weg"><span>Diesen Tag stattdessen entfernen</span></label>`, { saveLabel: 'Übernehmen', onSave: async v => {
    const t = v.tag.replace(/,/g, ' ').trim(); if (!t) { toast('Bitte einen Tag eingeben', 'err'); return false; } const hat = c => tags(c).some(x => x.toLowerCase() === t.toLowerCase());
    await sammeln(ids, c => v.weg ? (hat(c) ? { tags: tags(c).filter(x => x.toLowerCase() !== t.toLowerCase()).join(', ') } : null) : hat(c) ? null : { tags: [...tags(c), t].join(', ') }, x => `✓ Tag „${t}“ bei ${x} ${v.weg ? 'entfernt' : 'gesetzt'}`); fertig(); } });
    m.addEventListener('click', e => { const b = e.target.closest('[data-kx-t]'); if (b) m.querySelector('[name=tag]').value = b.dataset.kxT; }); }
}
const exportieren = ids => download('kontakte.csv', toCSV(ids.map(id => db.get('contacts', id)).filter(Boolean), [...['kategorie', 'anrede', 'vorname', 'nachname', 'firma', 'email', 'tel', 'mobil'].map(k => [k, k]), [c => (c.telefone || []).join(' ::: '), 'weitere nummern'], [c => (c.emails || []).join(' ::: '), 'weitere e-mails'], ...['strasse', 'plz', 'ort', 'quelle', 'tags', 'status', 'geburtstag', 'notiz'].map(k => [k, k])]), 'text/csv');

export function overview(el) {
  const o = (L, v) => L.map(([k, l]) => html`<option value="${k}" ${k === v ? raw('selected') : ''}>${l}</option>`);
  const dran = schlange().length, chipX = el.querySelector('[data-kx-chips]')?.scrollLeft || 0;
  el.innerHTML = html`<div class="kx-liste"><div class="kx-lkopf"><h1>Kontakte <small id="ccount" class="muted"></small></h1><div class="kx-lakt2"><button type="button" class="btn" data-kx-menu aria-label="Weitere Aktionen">⋯</button><button type="button" class="btn kx-nurpc" data-kx-wahl>${waehlen ? 'Auswahl beenden' : 'Auswählen'}</button><button type="button" class="btn primary" data-kx-neu>＋ Kontakt</button></div></div>
    ${dran ? html`<button type="button" class="btn pf-knopf" data-pflege><span>☺ Kunden durchgehen</span><b>${dran}</b></button>` : ''}<div class="kx-suche"><input type="search" id="cq" aria-label="Kontakte durchsuchen" placeholder="Name, Nummer, E-Mail, Ort oder Tag" value="${S.q}" autocomplete="off" enterkeyhint="search"><button type="button" class="btn" data-kx-filter>Filter</button></div>
    <div class="chips kx-chips" data-kx-chips></div>
    <div class="kx-fbox" data-kx-fbox hidden><select id="co" aria-label="Sortierung">${o([['name', 'Nach Nachname'], ['neu', 'Neueste zuerst'], ['kontakt', 'Zuletzt gesprochen'], ['kontaktAlt', 'Am längsten kein Kontakt'], ['follow', 'Nach Wiedervorlage'], ['heiss', 'Heißeste zuerst']], sort)}</select>
      <select data-kx-s1="art" aria-label="Art">${o([['', 'Jede Art'], ...KONTAKT_ARTEN.map(a => [a, artName(a)])], S.art)}</select><select data-kx-s1="tag" aria-label="Tag">${o([['', 'Jeder Tag'], ...alleTags().map(t => [t, t])], S.tag)}</select>
      <select data-kx-s1="fr" aria-label="Letzter Kontakt">${o([['', 'Letzter Kontakt egal'], ...FRISCHE], S.fr)}</select><select data-kx-s1="status" aria-label="Status">${o([['Aktiv', 'Aktive'], ['Ruhend', 'Ruhende'], ['Archiv', 'Archiv'], ['', 'Alle Status']], S.status)}</select><button type="button" class="btn ghost" data-kx-merken>☆ Als Chip merken</button></div>
    <div class="wahlbar card" id="wahlbar" hidden></div><div class="card flush" id="clist"></div></div>`.s;
  el.querySelector('[data-pflege]')?.addEventListener('click', durchgehen);
  const box = el.firstElementChild, neu = () => { mehr = 0; chipsZeigen(el); zeichnen(el); }; neu(); if (chipX) box.querySelector('[data-kx-chips]').scrollLeft = chipX;
  const spaeter = debounce(() => { if (box.isConnected) neu(); }, 90), q = box.querySelector('#cq');
  q.oninput = () => { S.q = q.value; S.eigen = ''; spaeter(); };
  q.onkeydown = e => { if (e.key === 'Enter') { S.q = q.value; neu(); if (sichtbar.length === 1 && !waehlen) location.hash = '#/kontakte/' + sichtbar[0]; else q.blur(); } };
  box.querySelector('#co').onchange = e => { sort = e.target.value; neu(); };
  box.querySelectorAll('[data-kx-s1]').forEach(s => s.onchange = () => { S[s.dataset.kxS1] = s.value; S.eigen = ''; neu(); });
  const anlegen = v => kontaktSchnell(v, c => { location.hash = '#/kontakte/' + c.id; });
  box.addEventListener('click', async e => {
    const b = e.target.closest('button'), d = b?.dataset || {};
    if ('kxNeu' in d) return anlegen({}); if ('kxNeuq' in d) return anlegen({ text: /\d{5,}|@/.test(S.q) ? S.q : '', name: /\d{5,}|@/.test(S.q) ? '' : S.q });
    if ('kxWahl' in d) { waehlen = !waehlen; wahl.clear(); return overview(el); } if (d.kxS) return sammelAktion(el, d.kxS);
    if ('kxFilter' in d) { filterAuf = !filterAuf; return chipsZeigen(el); } if ('kxReset' in d) { S = { ...LEER, q: S.q }; return overview(el); }
    if (d.kxC) { S = { ...LEER, q: S.q, chip: d.kxC }; return overview(el); } if (d.kxE) { const f = eigene()[+d.kxE]; if (f) { S = { ...LEER, ...f.filter, eigen: f.name }; if (f.sort) sort = f.sort; } return overview(el); }
    if ('kxMehr' in d) { mehr += SEITE; return zeichnen(el); }
    if ('kxMerken' in d) {
      if (S.eigen) { const vor = eigene(), name = S.eigen; await db.saveSettings({ ...db.settings(), kontaktFilter: vor.filter(f => f.name !== name) }); S.eigen = ''; toast(`Chip „${name}“ entfernt`, '', { label: 'Rückgängig', fn: () => db.saveSettings({ ...db.settings(), kontaktFilter: vor }) }); return overview(el); }
      const { eigen, ...filter } = S; return modal('Filter als Chip merken', html`${inp('name', 'Name', [S.tag, S.art && artName(S.art), S.q].filter(Boolean).join(' ') || '', { cls: 'full', ph: 'z. B. Anleger Hof' })}`, { saveLabel: 'Merken', onSave: async v => { if (!v.name) { toast('Bitte einen Namen eingeben', 'err'); return false; } await db.saveSettings({ ...db.settings(), kontaktFilter: [...eigene().filter(f => f.name !== v.name), { name: v.name, filter, sort }] }); S.eigen = v.name; toast('✓ Filter gemerkt'); overview(el); } });
    }
    if ('kxMenu' in d) return sheet([['☑ Mehrere auswählen', () => { waehlen = !waehlen; wahl.clear(); overview(el); }], ['👥 Doppelte Kontakte finden', () => doppelDialog()], ['📥 Kontakte einlesen (CSV, vCard)', () => importDialog()], [`📤 Diese ${sichtbar.length} Kontakte als CSV sichern`, () => exportieren(sichtbar)], ['✓ Kontakt gehabt', () => kontaktErfassen()]], 'Kontakte');
    const tr = e.target.closest('tr[data-id]'); if (!tr || (b && !waehlen)) return;
    if (waehlen) { e.preventDefault(); const id = tr.dataset.id; wahl.has(id) ? wahl.delete(id) : wahl.add(id); const an = wahl.has(id); tr.classList.toggle('gew', an); setTimeout(() => { const c = tr.querySelector('.wahl input'); if (c) c.checked = an; }); return leiste(el); }
    if (!e.target.closest('a')) location.hash = '#/kontakte/' + tr.dataset.id;
  });
}
