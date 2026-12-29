// Kontaktseite: oben die Person mit den großen Aktionen, darunter Karten, Verlauf mit Direktnotiz, Angaben (direkt änderbar) und alles Verknüpfte.
import * as KO from './objekte.js';
import * as TB from '../termine/bestaetigung.js';
import * as db from '../db.js';
import { html, raw, toast, today, addDays, fullName, fmtDate, fmtDT, eur, modal, sel } from '../util.js';
import { PIPELINES, sl } from '../consts.js';
import * as boards from '../boards.js';
import { dealForm, taskForm, eventForm } from '../forms.js';
import { avatar, empty, pLink, matchesForContact, statusBadge } from '../ui.js';
import { taskRow, bindTasks, completeTask } from '../views/tasks.js';
import { tempBadge, naechsterSchritt, whatsapp } from '../crmplus.js';
import { exposeForm } from '../modellrechnung.js';
import { frischeTag } from '../kontakt.js';
import { stecker, steckerBinden } from '../stecker.js';
import { zeigtKontakt } from '../ablauf/karten.js';
import { feld as satzFeld, binden } from '../satz.js';
import { zeile, fehlende, oeffnen, sichern, editorOffen } from './felder.js';
import * as V from './verlauf.js';
import { aendern, beziehungen, beziehungLoesen, doppelZu, alsVerschiedenMerken, tags, alleTags, nummern, wahl } from './daten.js';
import { archivieren, loeschenDialog, zusammenDialog, zusammenMit, beziehungDialog, inTabelle } from './dialoge.js';
import { artName, tabellen } from './schnell.js';
import { verschieben, inTabelle as karteInTabelle } from '../board/logik.js';
import { reservierung, fristText } from '../objekte/vertrieb.js';
import { terminVorschau } from '../termine/vorschau.js';

const entwurf = new Map();   // angefangener Satz je Kontakt (übersteht das Neuzeichnen)
let reiter = 'verlauf', reiterVon = '';
const KAUF = /Interessent \(Kauf\)|Käufer|Investor/, INV = ['inv_netto', 'inv_brutto', 'inv_ek', 'inv_ziel', 'inv_horizont', 'inv_finanzierung'], SP = ['sp_vermarktung', 'sp_art', 'sp_budgetMax', 'sp_flaecheMin', 'sp_zimmerMin', 'sp_orte'];

function schritt(c, offen, deals, termin) {
  if (zeigtKontakt(c)) offen = offen.filter(t => !/^Reservierung endet/.test(t.titel || ''));   // steht schon im Ablauf
  const t = offen[0], laeuft = deals.some(boards.istOffen);
  if (!t && zeigtKontakt(c)) return '';   // der Ablauf darunter zeigt den nächsten Schritt
  if (!t && termin) return '';   // der nächste Termin steht gleich darunter
  if (!t) return laeuft ? html`<div class="kschritt fehlt"><div><span class="kl">Nächster Schritt</span><b>Noch nichts geplant</b></div><div class="kakt"><button type="button" class="btn primary" data-kx-plan>＋ Planen</button></div></div>` : '';
  const late = t.faellig && t.faellig < today();
  return html`<div class="kschritt ${late ? 'late' : ''}"><div class="grow"><span class="kl">Nächster Schritt${offen.length > 1 ? ` · ${offen.length - 1} weitere` : ''}</span><b>${(t.titel || '').replace(/^⚡ /, '')}</b> <span class="${late ? 'warn' : 'muted'}">${t.faellig ? (late ? '· überfällig seit ' : '· ') + fmtDate(t.faellig) : '· ohne Datum'}</span></div>
    <div class="kakt"><button type="button" class="btn primary" data-kx-done="${t.id}">✓ Erledigt</button><button type="button" class="btn" data-kx-morgen="${t.id}">⏭ Morgen</button></div></div>`;
}
const ROLLEN = [['eigentuemerId', 'Eigentümer / Verkäufer'], ['verwalterId', 'Hausverwaltung'], ['mieterId', 'Mieter'], ['notarId', 'Notar']];
const rolle = (p, id) => [...ROLLEN.filter(([f]) => p[f] === id).map(x => x[1]), ...(p.reserviertFuer === id ? [p.status === 'Verkauft / Vermietet' ? (p.vermarktung === 'Miete' ? 'gemietet' : 'gekauft') : `reserviert${p.reserviertBis ? ' bis ' + fmtDate(p.reserviertBis) : ''}`] : [])];
function karten(deals) {
  const T = tabellen(), L = deals.slice().sort((a, b) => boards.istOffen(b) - boards.istOffen(a) || (b.updated || '').localeCompare(a.updated || ''));
  return html`<section class="card kx-karten"><h2>In Tabellen <button type="button" class="mini" data-kx-tab>＋ In Tabelle legen</button></h2>${L.length ? html`<ul class="kx-kl">${L.map(d => { const P = PIPELINES[d.board], s = boards.stufeVon(d), B = T.some(t => t[0] === d.board) ? T : [[d.board, P?.name || d.board], ...T];
    return html`<li class="${boards.istOffen(d) ? '' : 'zu'}" data-kx-deal="${d.id}"><button type="button" class="kx-kt" data-kx-karte="${d.id}"><b>${d.titel || '(ohne Titel)'}</b><small>${[d.propertyId && db.get('properties', d.propertyId)?.titel, d.wert ? eur(d.wert) : '', !P ? '' : s === P.won ? 'gewonnen' : s === P.lost ? 'abgesagt' : ''].filter(Boolean).join(' · ') || 'Karte öffnen'}</small></button>
      <select data-kx-board aria-label="Tabelle">${B.map(([k, n]) => html`<option value="${k}" ${k === d.board ? raw('selected') : ''}>${n}</option>`)}</select><select data-kx-stufe aria-label="Stufe">${(P?.stages || [d.stage]).map(x => html`<option value="${x}" ${x === s ? raw('selected') : ''}>${sl(x, d.board)}</option>`)}</select></li>`; })}</ul>` : html`<p class="muted">Liegt in keiner Tabelle.</p>`}</section>`;
}
function dokumente(id) {
  const L = [];
  for (const a of db.all('angebote')) if (a.contactId === id) L.push(['◆', 'Angebot' + (a.name ? ' für ' + a.name : ''), `${(a.objs || []).length} Objekte · ${fmtDT(a.updated || a.created)}`, '#/angebote/' + a.id]);
  for (const l of db.all('links')) if (l.contactId === id || Object.values(l.gaeste || {}).some(g => g.contactId === id)) { const S = db.get('linkstatus', l.id + ':s') || {}; L.push(['🔗', ({ objekt: 'Unterlagen', termin: 'Terminlink', auskunft: 'Selbstauskunft', vergleich: 'Vergleich', finanzierung: 'Finanzierungsmappe', bestaetigung: 'Terminbestätigung' }[l.typ] || 'Link') + ': ' + (l.titel || ''), [l.gesendet && 'gesendet ' + fmtDT(l.gesendet), S.aufrufe ? `${S.aufrufe}× geöffnet` : l.typ === 'termin' ? '' : 'noch nicht geöffnet'].filter(Boolean).join(' · '), l.propertyId ? '#/objekte/' + l.propertyId : '#/anfragen']); }
  for (const r of db.all('rechnungen')) if (r.contactId === id || r.eingabe?.kaeuferId === id) L.push(['€', 'Rechnung ' + (r.nr || ''), [fmtDate(r.datum), r.status].filter(Boolean).join(' · '), '#/finanzen']);
  for (const e of db.all('exposes')) if (e.contactId === id) L.push(['❏', 'Exposé ' + (e.objekt?.ort || ''), fmtDT(e.updated), '#/exposes/' + e.id]);
  return L.length ? html`<section class="card" data-kx-t="mehr"><h2>Unterlagen und Rechnungen</h2><ul class="list">${L.map(([i, t, s, h]) => html`<li><span class="kx-di" aria-hidden="true">${i}</span><div class="grow"><a class="ttl lnk" href="${h}">${t}</a><div class="sub">${s}</div></div></li>`)}</ul></section>` : '';
}

export function detail(el, id) {
  const c = db.get('contacts', id);
  if (!c) { el.innerHTML = html`<a href="#/kontakte" class="back">← Kontakte</a>${empty('Diesen Kontakt gibt es nicht mehr', 'Er wurde gelöscht oder mit einem anderen zusammengeführt.')}`.s; return; }
  if (reiterVon !== id) { reiter = 'verlauf'; reiterVon = id; }
  const auf = db.all('tasks').filter(t => t.contactId === id && !t.done).sort((a, b) => (a.faellig || '9999').localeCompare(b.faellig || '9999')), deals = db.all('deals').filter(d => d.contactId === id);
  const t0 = today(), evs = db.all('events').filter(e => e.contactId === id && e.datum >= t0).sort((a, b) => (a.datum + (a.start || '')).localeCompare(b.datum + (b.start || ''))), props = db.all('properties').map(p => [p, rolle(p, id)]).filter(x => x[1].length), res = props.filter(([p]) => p.reserviertFuer === id && ['Reserviert', 'Notartermin'].includes(p.status)).map(([p]) => [p, reservierung(p)]);
  const interesse = [...new Set([...[...deals, ...evs].map(d => d.propertyId), ...(c.objekte || [])])].map(p => p && db.get('properties', p)).filter(p => p && !props.some(x => x[0].id === p.id));
  const bez = beziehungen(id), dop = doppelZu(c).filter(t => t.sicher), tel = nummern(c)[0] || '';
  const kauf = KAUF.test(c.kategorie || '') || deals.some(d => d.board === 'vertrieb') || INV.some(k => c[k]), such = c.sp_aktiv || /Interessent|Käufer|Investor/.test(c.kategorie || ''), matches = c.sp_aktiv ? matchesForContact(c) : [];
  const stand = [c.inv_datum, c.inv_am].map(x => String(x || '').slice(0, 10)).filter(x => /^\d{4}-\d\d-\d\d$/.test(x)).sort().pop() || '';   // von Hand geändert oder aus dem Website-Formular
  const nMehr = auf.length + evs.length + props.length + interesse.length + bez.length;
  const kachel = (ic, l, attr, tag = 'button') => tag === 'a' ? html`<a class="kx-a" ${raw(attr)}><i aria-hidden="true">${ic}</i><span>${l}</span></a>` : html`<button type="button" class="kx-a" ${raw(attr)}><i aria-hidden="true">${ic}</i><span>${l}</span></button>`;
  const D = ['mobil', 'tel', 'email'], zusatz = [...(c.telefone || []).map((_, i) => 'telefone.' + i), ...(c.emails || []).map((_, i) => 'emails.' + i)];
  el.innerHTML = html`<div class="kx" data-reiter="${reiter}"><a href="#/kontakte" class="back">← Kontakte</a>
    <header class="kx-kopf"><div class="who">${avatar(c)}<div class="grow"><h1><button type="button" data-kx-f="name" title="Name ändern">${fullName(c)}</button> ${tempBadge(c)}</h1>
      <div class="kx-meta"><button type="button" class="kx-chip" data-kx-f="kategorie" title="Art ändern">${artName(c.kategorie) || 'Art wählen'}</button>${c.status && c.status !== 'Aktiv' ? html`<button type="button" class="kx-chip grau" data-kx-f="status">${c.status}</button>` : ''}${c.firma && (c.vorname || c.nachname) ? html`<span>${c.firma}</span>` : ''}${frischeTag(c)}</div></div></div>
      <button type="button" class="btn kx-mehrbtn" data-akt="contact:${id}" aria-label="Weitere Aktionen">⋯</button></header>
    <div class="kx-akt fuenf">${tel ? kachel('📞', 'Anrufen', `href="tel:${wahl(tel)}"`, 'a') : kachel('📞', '＋ Nummer', 'data-kx-zu="mobil"')}${tel ? kachel('💬', 'WhatsApp', 'data-kx-wa') : ''}${c.email ? kachel('✉️', 'E-Mail', `href="mailto:${encodeURIComponent(c.email).replace('%40', '@')}" data-contact="${encodeURIComponent(id)}"`, 'a') : kachel('✉️', '＋ E-Mail', 'data-kx-zu="email"')}${kachel('▦', 'Termin', 'data-kx-termin')}${kachel('✓', 'Aufgabe', 'data-kx-aufgabe')}</div>
    <div class="kx-satz">${satzFeld({ kurz: true, platz: 'Was ist passiert? „will Samstag 14 Uhr besichtigen“', wert: entwurf.get(id) || '' })}</div>
    ${dop.length ? html`<div class="kx-warn"><span>Vermutlich doppelt: <a class="lnk" href="#/kontakte/${dop[0].c.id}">${fullName(dop[0].c)}</a> (gleiche ${dop[0].grund === 'Telefon' ? 'Nummer' : 'E-Mail'})</span><div class="kx-da"><button type="button" class="btn" data-kx-zus="${dop[0].c.id}">Zusammenführen</button><button type="button" class="btn ghost" data-kx-zwei="${dop[0].c.id}">Zwei Personen</button></div></div>` : ''}
    ${res.map(([p, r]) => { const f = fristText(r); return html`<div class="kx-warn kx-res ${r?.tage < 0 ? 'late' : ''}"><span>${p.status === 'Notartermin' ? 'Notartermin' : 'Reserviert'}: <a class="lnk" href="#/objekte/${p.id}">${p.titel}</a></span><b>${p.status === 'Notartermin' ? [fmtDate(p.notarAm), p.notarZeit].filter(Boolean).join(', ') : p.reserviertBis ? f || 'bis ' + fmtDate(p.reserviertBis) : 'ohne Frist'}</b></div>`; })}
    ${schritt(c, auf, deals, TB.naechster(id))}
    ${KO.karte(c, TB.naechster(id))}
    ${raw(stecker('kontakt', c))}
    <nav class="kx-reiter" role="tablist">${[['verlauf', 'Verlauf'], ['angaben', 'Angaben'], ['mehr', `Verknüpft${nMehr ? ' · ' + nMehr : ''}`]].map(([k, l]) => html`<button type="button" role="tab" data-kx-r="${k}" aria-selected="${k === reiter ? 'true' : 'false'}">${l}</button>`)}</nav>
    <div class="kx-spalten"><div class="kx-links">
      ${karten(deals)}
      <section class="card" data-kx-t="verlauf"><h2>Verlauf</h2>
        <div data-kx-verlauf>${raw(V.zeichnen(id))}</div></section>
      ${props.length || interesse.length ? html`<section class="card" data-kx-t="mehr"><h2>Objekte <button type="button" class="mini" data-kx-expose>Exposé senden</button></h2><ul class="list">${[...props.map(([p, r]) => [p, r.join(', ')]), ...interesse.map(p => [p, 'interessiert sich'])].map(([p, w]) => html`<li><div class="grow"><div class="ttl">${pLink(p.id)}</div><div class="sub">${[w, p.ort, eur(p.preis)].filter(Boolean).join(' · ')}</div></div>${statusBadge(p.status)}</li>`)}</ul></section>` : ''}
      ${dokumente(id)}
    </div><div class="kx-rechts">
      <section class="card" data-kx-t="angaben" data-kx-angaben><h2>Kontaktdaten</h2>
        ${[...D, ...zusatz].map(k => zeile(c, k))}${zeile(c, 'adresse')}${c.firma ? zeile(c, 'firma') : ''}${zeile(c, 'geburtstag')}${zeile(c, 'followup')}${zeile(c, 'quelle')}
        <div class="kx-f"><span class="kx-l">Tags</span><div class="kx-tags">${tags(c).map(t => html`<span class="kx-tag">${t}<button type="button" data-kx-tagweg="${t}" aria-label="Tag ${t} entfernen">×</button></span>`)}<input type="text" data-kx-tag list="kx-tagl" placeholder="＋ Tag" aria-label="Tag hinzufügen" autocomplete="off" enterkeyhint="done"><datalist id="kx-tagl">${alleTags().slice(0, 60).map(t => html`<option value="${t}">`)}</datalist></div></div>
        ${zeile(c, 'notiz')}${fehlende(c, ['mobil', 'tel', 'email', 'adresse', 'firma', 'geburtstag', 'followup', 'quelle', 'notiz'])}<div class="kx-plus">${tel ? html`<button type="button" data-kx-f="telefone.neu">＋ Weitere Nummer</button>` : ''}${c.email ? html`<button type="button" data-kx-f="emails.neu">＋ Weitere E-Mail</button>` : ''}</div>
        <label class="kx-schalter"><input type="checkbox" data-kx-ja="dsgvo" ${c.dsgvo ? raw('checked') : ''}><span>DSGVO-Einwilligung liegt vor</span></label>
        <p class="kx-fuss">Angelegt ${fmtDT(c.created)} · <button type="button" data-kx-alle>Alle Felder</button> · <button type="button" data-kx-mit>Zusammenführen</button> · ${c.status === 'Archiv' ? html`<button type="button" data-kx-aktiv>Aus dem Archiv holen</button>` : html`<button type="button" data-kx-arch>Archivieren</button>`} · <button type="button" data-kx-loesch>Löschen</button></p></section>
      <section class="card" data-kx-t="mehr"><h2>Aufgaben <button type="button" class="mini" data-kx-aufgabe>＋</button></h2>${auf.length ? html`<ul class="tasks">${auf.map(taskRow)}</ul>` : html`<p class="muted">Keine offenen Aufgaben</p>`}</section>
      <section class="card" data-kx-t="mehr"><h2>Anstehende Termine <button type="button" class="mini" data-kx-termin>＋</button></h2>${evs.length ? html`<ul class="list">${evs.map(e => html`<li data-ev="${e.id}" class="${TB.klasse(e)}"><b class="when">${fmtDate(e.datum).slice(0, 6)}${e.start ? html`<br><small>${e.start}</small>` : ''}</b><div class="grow"><div class="ttl">${TB.marke(e)}${e.titel}</div><div class="sub">${[e.art, e.ort].filter(Boolean).join(' · ')}</div></div></li>`)}</ul>` : html`<p class="muted">Kein Termin geplant</p>`}</section>
      ${kauf ? html`<section class="card" data-kx-t="angaben"><h2>Investor-Profil ${stand ? html`<small class="muted">Stand ${fmtDate(stand)}</small>` : ''}</h2>${INV.map(k => zeile(c, k))}${fehlende(c, INV)}</section>` : ''}
      ${such ? html`<section class="card" data-kx-t="angaben"><h2>Suchprofil</h2><label class="kx-schalter"><input type="checkbox" data-kx-ja="sp_aktiv" ${c.sp_aktiv ? raw('checked') : ''}><span>Passende Objekte automatisch vorschlagen</span></label>${SP.map(k => zeile(c, k))}${c.sp_aktiv ? fehlende(c, SP) : ''}
        ${matches.length ? html`<h3>Passende Objekte</h3><ul class="list">${matches.slice(0, 5).map(x => html`<li><b class="when">${x.m.score}%</b><div class="grow"><div class="ttl">${pLink(x.p.id)}</div><div class="sub">${x.p.ort || ''} · ${eur(x.p.preis)}</div></div></li>`)}</ul>` : c.sp_aktiv ? html`<p class="muted">Aktuell passt kein Objekt.</p>` : ''}</section>` : ''}
      <section class="card" data-kx-t="mehr"><h2>Verbindungen <button type="button" class="mini" data-kx-bez>＋</button></h2>${bez.length ? html`<ul class="list">${bez.map(b => html`<li>${avatar(b.c)}<div class="grow"><a class="ttl lnk" href="#/kontakte/${b.c.id}">${fullName(b.c)}</a><div class="sub">${b.art}</div></div>${nummern(b.c)[0] ? html`<a class="kx-go" href="tel:${wahl(nummern(b.c)[0])}" aria-label="${fullName(b.c)} anrufen">📞</a>` : ''}<button type="button" class="kx-go" data-kx-bezweg="${b.c.id}" aria-label="Verbindung lösen">×</button></li>`)}</ul>` : html`<p class="muted">Zum Beispiel Ehepartner, Steuerberater oder Bank</p>`}</section>
    </div></div></div>`.s;

  const box = el.firstElementChild, neu = () => { if (box.isConnected) detail(el, id); }, verlauf = box.querySelector('[data-kx-verlauf]');
  steckerBinden('kontakt', el, c); bindTasks(el); V.binden(verlauf, id, terminVorschau);
  // offenes Eingabefeld: ein Klick daneben speichert erst und wirkt danach normal weiter (sonst ginge der Klick beim Neuzeichnen verloren)
  box.addEventListener('mousedown', e => { if (editorOffen() && !e.target.closest('.kx-edit') && !e.target.closest('input,textarea,select')) e.preventDefault(); });
  box.addEventListener('click', async e => {
    if (e.target.closest('.kx-edit')) return; const b = e.target.closest('button,a,li[data-ev]'); const war = editorOffen(); if (war && !(await sichern({ still: true }))) return;
    if (!b) { if (war) neu(); return; }
    const d = b.dataset;
    if (d.kxF) { let k = b; const stift = d.kxF; if (war) { neu(); k = el.querySelector(`[data-kx-f="${CSS.escape(stift)}"]`); if (!k) return; } oeffnen(k, id, () => { if (el.contains(k)) neu(); }); return; }
    if (d.kxZu) { reiter = 'angaben'; neu(); const k = el.querySelector(`[data-kx-angaben] [data-kx-f="${d.kxZu}"]`); if (k) { oeffnen(k, id, neu); el.querySelector('.kx-edit')?.scrollIntoView({ block: 'center' }); } return; }
    if (d.kxR) { reiter = d.kxR; box.dataset.reiter = reiter; box.querySelectorAll('[data-kx-r]').forEach(x => x.setAttribute('aria-selected', x === b ? 'true' : 'false')); return; }
    if ('kxWa' in d) return whatsapp(db.get('contacts', id));
    if ('kxTermin' in d) return eventForm({ titel: 'Termin ' + fullName(c), contactId: id, propertyId: deals.find(boards.istOffen)?.propertyId || KO.objekteVon(c)[0] || '' });
    if ('kxAufgabe' in d) return taskForm({ contactId: id, faellig: addDays(t0, 1) });
    if ('kxNotiz' in d) { box.querySelector('[data-sz-t]').focus(); return; }
    if ('kxPlan' in d) return naechsterSchritt(c);
    if (d.kxDone) { await completeTask(db.get('tasks', d.kxDone), true, true); return toast('✓ Erledigt'); }
    if (d.kxMorgen) { const t = { ...db.get('tasks', d.kxMorgen) }; await db.save('tasks', { ...t, faellig: addDays(today(), 1) }); return toast('⏭ Auf morgen verschoben', '', { label: 'Rückgängig', fn: () => db.save('tasks', t) }); }
    if ('kxTab' in d) return inTabelle([id]);
    if (d.kxKarte) return dealForm(db.get('deals', d.kxKarte));
    if (d.kxTagweg) return void tagSetzen(tags(db.get('contacts', id)).filter(t => t !== d.kxTagweg));
    if ('kxAlle' in d) { const { contactForm } = await import('../forms.js'); return contactForm(db.get('contacts', id)); }
    if ('kxMit' in d) return zusammenMit(db.get('contacts', id));
    if (d.kxZus) return zusammenDialog(id, d.kxZus);
    if (d.kxZwei) { await alsVerschiedenMerken(c, db.get('contacts', d.kxZwei)); return toast('Gemerkt: zwei verschiedene Personen'); }
    if ('kxArch' in d) return archivieren([id]); if ('kxAktiv' in d) return archivieren([id], false); if ('kxLoesch' in d) return loeschenDialog([id]);
    if ('kxBez' in d) return beziehungDialog(c); if (d.kxBezweg) { await beziehungLoesen(id, d.kxBezweg); return toast('Verbindung gelöst'); }
    if ('kxExpose' in d) return expose(c, deals);
    if (d.ev) return terminVorschau(d.ev);
    if ('koWahl' in d) return KO.waehlen(id);
    if (d.koWeg) return KO.entfernen(id, d.koWeg);
  });
  const tagSetzen = async L => { const r = await aendern(id, { tags: L.join(', ') }); if (r) toast('✓ Tags gespeichert', '', { label: 'Rückgängig', fn: r.zurueck }); neu(); };
  const tagF = box.querySelector('[data-kx-tag]'), tagDazu = async () => { const v = tagF.value.split(',').map(s => s.trim()).filter(Boolean); tagF.value = ''; if (v.length) { const da = tags(db.get('contacts', id)); await tagSetzen([...da, ...v.filter(x => !da.some(y => y.toLowerCase() === x.toLowerCase()))]); } };
  tagF.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); tagDazu().then(() => el.querySelector('[data-kx-tag]')?.focus()); } }); tagF.addEventListener('blur', tagDazu);
  box.addEventListener('change', async e => {
    const x = e.target, li = x.closest('[data-kx-deal]');
    if (x.dataset.kxJa) { await aendern(id, { [x.dataset.kxJa]: x.checked, ...(x.dataset.kxJa === 'sp_aktiv' && x.checked && !c.sp_vermarktung ? { sp_vermarktung: /Miete/.test(c.kategorie || '') ? 'Miete' : 'Kauf' } : {}) }); return neu(); }
    if (!li || !(x.matches('[data-kx-board]') || x.matches('[data-kx-stufe]'))) return;
    const d = db.get('deals', li.dataset.kxDeal), bd = li.querySelector('[data-kx-board]').value; x.blur();
    await (bd !== d.board ? karteInTabelle(d, bd) : verschieben(d, li.querySelector('[data-kx-stufe]').value)); neu();
  });
  // Ein Satz genügt
  binden(box, { contactId: id, merken: v => v ? entwurf.set(id, v) : entwurf.delete(id), fertig: () => { reiter = 'verlauf'; if (box.isConnected) neu(); if (matchMedia('(hover:hover)').matches) el.querySelector('[data-sz-t]')?.focus(); } });
}
function expose(c, deals) {
  const ps = db.all('properties').filter(p => !['Archiv', 'Verkauft / Vermietet'].includes(p.status)); if (!ps.length) return toast('Noch keine aktiven Objekte', 'err');
  modal('Objekt für Exposé / Modellrechnung', html`${sel('pid', 'Objekt', ps.map(p => [p.id, `${p.nr || ''} ${p.titel}`.trim()]), deals.find(d => d.propertyId)?.propertyId || ps[0].id, { cls: 'full' })}`, { saveLabel: 'Weiter', onSave: v => { setTimeout(() => exposeForm(db.get('properties', v.pid), { contactId: c.id }), 0); } });
}
