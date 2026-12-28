// Kundenwünsche: Reservierungsanfragen, Fragen, Mappen und Merker von der Kundenseite – dazu Fristen, Warteliste und Suchkunden.
// Hier wird nur angezeigt und auf Tipp gehandelt: keine Aufgaben, kein Versand von selbst.
import { ohneWeb } from './website.js';
import * as db from './db.js';
import { html, raw, modal, toast, today, addDays, fmtDate, fullName, eur } from './util.js';
import { cLink, empty } from './ui.js';
import { haptik } from './haptik.js';
import { vorWann } from './kontakt.js';
import { finde } from './abgleich.js';
import { whatsapp } from './crmplus.js';
import * as mail from './mail.js';
import * as KL from './kundenlinks.js';
import { istKauf, vorbei } from './objekte/felder.js';
import * as V from './objekte/vertrieb.js';
import * as WL from './objekte/warteliste.js';

const P = id => (id && db.get('properties', id)) || null, W = id => db.get('wuensche', id);
const name = WL.nameVon, titel = w => WL.kurzTitel(P(w.propertyId)) || w.titel || '';
const tel = x => V.nummer(WL.person(x)) || V.nummer(x), email = x => WL.person(x)?.email || x.email || '';
export const istOffen = w => w.status === 'neu' && w.art !== 'merken';
export const offene = () => WL.wuensche().filter(istOffen).sort((a, b) => (a.created || '').localeCompare(b.created || ''));

// ---------- Bausteine ----------
const wer = x => { const c = WL.person(x); return c ? html`<a href="#/kontakte/${c.id}">${fullName(c)}</a>` : html`<b>${name(x)}</b>`; };
const wo = w => { const p = P(w.propertyId); return p ? html`<a href="#/objekte/${p.id}">${WL.kurzTitel(p)}</a>` : html`<b>${titel(w) || 'eine Wohnung'}</b>`; };
const kn = (a, l, cls = '', extra = '') => html`<button type="button" class="btn ${cls}" data-wu-a="${a}" ${extra ? raw(extra) : ''}>${l}</button>`;
const anrufen = (x, cls = '') => { const n = tel(x), m = email(x); return n ? html`<a class="btn ${cls}" href="tel:${n}">📞 Anrufen</a>` : m ? html`<a class="btn ${cls}" href="mailto:${m}">✉ E-Mail</a>` : ''; };
const FERTIG = { bestaetigt: 'Reserviert', abgelehnt: 'Abgelehnt', erledigt: 'Erledigt', zurueck: 'Zurückgezogen' };

/** Eine Anfrage mit genau einem naheliegenden nächsten Schritt */
function eintrag(w, { liste = false, ohneOrt = false } = {}) {
  const p = P(w.propertyId), c = WL.person(w), r = p && V.reservierung(p), offen = istOffen(w), N = [];
  let satz, sub = '', B = [];
  if (w.art === 'reservierung') {
    const warte = w.warteliste && (r || !p), wort = p && !istKauf(p) ? 'mieten' : 'reservieren';
    satz = warte ? html`${wer(w)} möchte auf die Warteliste für ${wo(w)}` : html`${wer(w)} möchte ${wo(w)} ${wort}`;
    if (offen) {
      const platz = p ? WL.liste(p) : [], i = platz.findIndex(e => e.wunschId === w.id || (c && e.contactId === c.id));
      if (!p) { N.push('Dieses Objekt gibt es nicht mehr.'); B = [anrufen(w, 'primary'), kn('erledigt', 'Erledigt')]; }
      else if (vorbei(p)) { N.push(p.status === 'Archiv' ? 'Das Objekt liegt im Archiv.' : `Schon ${istKauf(p) ? 'verkauft' : 'vermietet'}.`); B = [anrufen(w, 'primary'), kn('nein', 'Ablehnen')]; }
      else if (r && c && r.contactId === c.id) { N.push(`Ist schon für ${name(w)} reserviert.`); B = [kn('passt', 'Passt', 'primary'), anrufen(w)]; }
      else if (r) { N.push(`${p.status === 'Notartermin' ? 'Notartermin steht' : 'Reserviert'}${r.contactId ? ' für ' + V.nameVon(r.contactId) : ''}${r.bis ? ' bis ' + fmtDate(r.bis) : ''}.`); B = [kn('warte', `Auf Warteliste, Platz ${i < 0 ? platz.length + 1 : i + 1}`, 'primary'), anrufen(w), kn('nein', 'Ablehnen')]; }
      else {
        const andere = WL.zuObjekt(p).filter(x => x.id !== w.id && x.art === 'reservierung' && x.status === 'neu').sort((a, b) => (a.created || '').localeCompare(b.created || ''));
        if (andere.length) N.push(andere.every(x => x.created > w.created) ? `Hat zuerst angefragt, danach auch ${andere.map(name).join(', ')}.` : `${name(andere[0])} hat vorher angefragt.`);
        N.push(`${istKauf(p) ? 'Bestätigen' : 'Zusagen'} reserviert bis ${fmtDate(addDays(today(), WL.FRIST))}.${c ? '' : ' Der Kontakt wird dabei angelegt.'}`);
        B = [kn('ja', istKauf(p) ? 'Bestätigen' : 'Zusagen', andere.some(x => x.created < w.created) ? 'breit' : 'primary'), anrufen(w), kn('nein', 'Ablehnen')];
      }
      if (!liste && !ohneOrt) B.push(kn('spaeter', 'Später', 'ghost'));
    }
  } else if (w.art === 'frage') {
    satz = html`${wer(w)} fragt${titel(w) ? html` zu ${wo(w)}` : ''}`;
    if (offen) B = [tel(w) ? kn('wa', '💬 WhatsApp') : '', email(w) ? kn('mail', '✉ E-Mail') : '', tel(w) ? html`<a class="btn" href="tel:${tel(w)}">📞 Anrufen</a>` : '', kn('erledigt', 'Erledigt', 'primary')];
  } else if (w.art === 'mappe') {
    satz = html`${wer(w)} hat die Finanzierungsmappe geschickt`; sub = w.titel || '';
    B = [html`<a class="btn ${offen ? 'primary' : ''}" data-wu-a="mappe" href="#/mappen/${w.linkId}">Mappe ansehen</a>`, offen ? kn('erledigt', 'Erledigt') : ''];
  } else satz = html`${wer(w)} hat sich ${wo(w)} gemerkt`;
  if (liste && !offen && w.art === 'reservierung' && ['bestaetigt', 'abgelehnt'].includes(w.status) && db.get('links', w.linkId)) B.push(kn('bescheid', 'Bescheid geben'));
  if (liste && !offen && ['abgelehnt', 'erledigt'].includes(w.status) && w.art !== 'merken') B.push(kn('auf', 'Wieder öffnen', 'ghost'));
  const aehnlich = offen && !c && w.name ? finde({ name: w.name }).find(t => !t.sicher)?.c : null, st = w.art === 'merken' || offen ? '' : w.status === 'erledigt' && w.art === 'reservierung' && p && WL.liste(p).some(e => e.wunschId === w.id) ? 'Warteliste' : FERTIG[w.status];
  return html`<article class="wu-e ${offen ? '' : 'zu'} ${w.art}" data-wu="${w.id}"><p class="wu-t">${satz}</p>
    <p class="wu-s">${[vorWann(w.created), !ohneOrt && p?.preis ? eur(p.preis) + (istKauf(p) ? '' : ' kalt') : '', sub, w.spaeter && offen && w.spaeter > today() ? 'auf morgen gelegt' : ''].filter(Boolean).join(' · ')}${st ? html` <span class="wu-st ${w.status}">${st}</span>` : ''}</p>
    ${w.text ? html`<blockquote>${w.text}</blockquote>` : ''}
    ${N.length ? html`<p class="wu-n">${N.join(' ')}</p>` : ''}
    ${aehnlich ? html`<p class="wu-n">Ist das <a class="lnk" href="#/kontakte/${aehnlich.id}">${fullName(aehnlich)}</a>${aehnlich.ort ? ' aus ' + aehnlich.ort : ''}? <button type="button" class="wu-l" data-wu-a="gleich" data-c="${aehnlich.id}">Ja, verbinden</button></p>` : ''}
    ${B.some(Boolean) ? html`<div class="wu-b">${B}</div>` : ''}</article>`;
}

/** Reservierungen, bei denen Paul etwas entscheiden muss: Frist läuft ab, Kunde zieht zurück, Wohnung wieder frei */
function lage(p) {
  const r = V.reservierung(p), L = WL.liste(p), e = L[0];
  if (r && p.status !== 'Verkauft / Vermietet' && r.contactId) {
    const w = WL.zuObjekt(p).find(x => x.art === 'reservierung' && x.status === 'zurueck' && x.bestaetigtAm && !x.zurueckOk && WL.person(x)?.id === r.contactId);
    if (w) return { art: 'weg', p, r, L, w };
  }
  if (p.status === 'Reserviert' && r?.tage != null && r.tage <= 3) return { art: 'frist', p, r, L };
  if (p.status === 'Aktiv' && (e || (p.freiSeit && WL.merkliste(p).length))) return { art: 'frei', p, L };
  return null;
}
const gemerktVon = (p, L = []) => WL.merkliste(p).filter(w => { const id = WL.person(w)?.id; return !id || !(L.some(e => e.contactId === id) || p.reserviertFuer === id); });
function lageZeile({ art, p, r, L, w }, { objekt = false } = {}) {
  const e = L[0], ort = objekt ? '' : html`<a href="#/objekte/${p.id}">${WL.kurzTitel(p)}</a>`, G = gemerktVon(p, L), kauf = istKauf(p);
  const naechster = e ? html`<p class="wu-n">Als Nächstes: <b>${name(e)}</b> (Platz 1)</p>` : '', gem = G.length ? html`<p class="wu-n">Gemerkt von ${G.slice(0, 4).map((g, i) => html`${i ? ', ' : ''}${wer(g)}`)}${G.length > 4 ? ` und ${G.length - 4} weiteren` : ''}</p>` : '';
  const nimm = cls => e ? kn('platz', `Für ${name(e)} ${kauf ? 'reservieren' : 'zusagen'}`, cls + ' breit') : '', rc = r?.contactId && db.get('contacts', r.contactId);
  if (art === 'weg') return html`<article class="wu-e weg" data-wu-p="${p.id}" data-wu="${w.id}"><p class="wu-t">${wer(w)} zieht die Reservierung ${objekt ? '' : html`für ${ort} `}zurück</p>${naechster}<div class="wu-b">${kn('los', 'Auflösen', 'primary')}${anrufen(w)}${kn('lassen', 'So lassen', 'ghost')}</div></article>`;
  if (art === 'frist') { const ab = r.tage < 0; return html`<article class="wu-e ${ab ? 'ab' : ''}" data-wu-p="${p.id}"><p class="wu-t">${objekt ? V.fristText(r) : html`${ort}: ${V.fristText(r)}`}</p>
    <p class="wu-s">Reserviert${rc ? html` für ${cLink(rc.id)}` : ''}</p>${ab ? html`${naechster}${gem}` : ''}<div class="wu-b">${ab ? nimm('primary') : ''}${kn('lang', '+7 Tage', ab && e ? '' : 'primary')}${rc ? anrufen({ contactId: rc.id }) : ''}${kn('los', 'Auflösen')}</div></article>`; }
  return html`<article class="wu-e frei" data-wu-p="${p.id}"><p class="wu-t">${objekt ? (p.freiSeit ? 'Jetzt frei' : 'Frei') : html`${p.freiSeit ? 'Jetzt frei' : 'Frei'}: ${ort}`}</p>${naechster}${gem}
    <div class="wu-b">${nimm('primary')}${e ? anrufen(e) : G.filter(tel).slice(0, 2).map(g => html`<a class="btn breit" href="tel:${tel(g)}">📞 ${name(g)}</a>`)}${objekt ? '' : kn('freiweg', 'Ausblenden', 'ghost')}</div></article>`;
}
const suchZeile = (x, objekt) => html`<li data-wu-p="${x.p.id}"><div class="grow"><b>${WL.suchText(x.L)}</b><small>${[objekt ? '' : WL.kurzTitel(x.p), x.p.preis ? eur(x.p.preis) : '', x.grund].filter(Boolean).join(' · ')}</small></div>${kn('such', 'Anschauen')}<button type="button" class="wu-x" data-wu-a="suchweg" aria-label="Ausblenden" title="Ausblenden">×</button></li>`;

// ---------- Steckplätze ----------
let alleSuch = false;
export function uebersicht() {
  const t0 = today(), O = offene().filter(w => !(w.spaeter > t0)), L = db.all('properties').filter(p => p.status !== 'Archiv').map(lage).filter(x => x && !(x.art === 'frei' && x.p.freiWeg)), RANG = { weg: 0, frei: 1, frist: 2 };
  L.sort((a, b) => RANG[a.art] - RANG[b.art] || (a.r?.tage ?? 0) - (b.r?.tage ?? 0));
  const S = db.all('properties').map(p => { const m = WL.meldung(p); return m && { p, ...m }; }).filter(Boolean).sort((a, b) => !!b.grund - !!a.grund || (b.p.updated || '').localeCompare(a.p.updated || ''));
  return html`${O.length ? html`<section class="card wu wu-oben" data-wu-box><h2>${O.length === 1 ? 'Kundenanfrage' : `${O.length} Kundenanfragen`}<a class="mini" href="#/wuensche">Alle ansehen</a></h2>${O.slice(0, 3).map(w => eintrag(w))}${O.length > 3 ? html`<a class="wu-mehr" href="#/wuensche">${O.length - 3} weitere</a>` : ''}</section>` : ''}
    ${L.length ? html`<section class="card wu wu-oben" data-wu-box><h2>Reservierungen</h2>${L.slice(0, 4).map(x => lageZeile(x))}${L.length > 4 ? html`<a class="wu-mehr" href="#/objekte">${L.length - 4} weitere bei den Objekten</a>` : ''}</section>` : ''}
    ${S.length ? html`<section class="card wu" data-wu-box data-wu-such><h2>Kunden für deine Wohnungen${S.length > 1 ? kn('suchalle', 'Alle ausblenden', 'mini') : ''}</h2><ul class="wu-such">${S.slice(0, alleSuch ? 99 : 3).map(x => suchZeile(x))}</ul>${S.length > 3 && !alleSuch ? html`<button type="button" class="wu-mehr" data-wu-a="suchmehr">${S.length - 3} weitere Wohnungen</button>` : ''}</section>` : ''}`;
}
export function kontakt(c) {
  const Z = new Map(), an = (pid, w) => { const k = pid || w?.titel || w?.id; if (!Z.has(k)) Z.set(k, { p: P(pid), titel: w?.titel || '', T: [] }); return Z.get(k).T; };
  for (const w of WL.wuensche()) {
    if (w.status === 'zurueck' || w.art === 'mappe' || WL.person(w)?.id !== c.id) continue; const am = fmtDate((w.created || '').slice(0, 10)), T = an(w.propertyId, w);
    if (w.art === 'merken') T.push([`gemerkt am ${am}`]); else if (w.art === 'frage') T.push([`Frage vom ${am}`, w, istOffen(w)]); else T.push([`angefragt am ${am}${w.status === 'abgelehnt' ? ', abgelehnt' : w.status === 'bestaetigt' ? ', bestätigt' : ''}`, w, istOffen(w)]);
  }
  for (const p of db.all('properties')) { const L = WL.liste(p), i = L.findIndex(e => e.contactId === c.id); if (i >= 0) an(p.id).unshift([`Warteliste Platz ${i + 1} seit ${fmtDate(L[i].seit)}`, null, false, true]); }
  if (!Z.size) return '';
  return html`<section class="card wu wu-int"><h2>Interessen</h2><ul>${[...Z.values()].map(z => html`<li>${z.p ? html`<a class="wu-o" href="#/objekte/${z.p.id}">${WL.kurzTitel(z.p)}</a>` : html`<span class="wu-o muted">${z.titel || 'Objekt gelöscht'}</span>`}<span class="wu-tags">${z.T.map(([t, w, offen, stark]) => w ? html`<a class="wu-tag ${offen ? 'offen' : ''}" href="#/wuensche/${w.id}">${t}${offen ? ' · offen' : ''}</a>` : html`<span class="wu-tag ${stark ? 'stark' : ''}">${t}</span>`)}</span></li>`)}</ul></section>`;
}
export function objekt(p) {
  const O = WL.zuObjekt(p).filter(istOffen).sort((a, b) => (a.created || '').localeCompare(b.created || '')), L = vorbei(p) ? [] : WL.liste(p), G = gemerktVon(p, L), x = vorbei(p) ? null : lage(p), m = WL.meldung(p);
  const res = ['Reserviert', 'Notartermin'].includes(p.status) && istKauf(p), zeigLage = x && x.art !== 'frist' || (x && x.r.tage < 0 && L.length);   // Frist und „+7 Tage“ stehen schon in der Reservierungskarte
  const karte = O.length || L.length || G.length || res || zeigLage ? html`<section class="card wu" data-wu-box data-wu-obj data-wu-p="${p.id}"><h2>${O.length && !L.length && !res ? 'Anfragen' : L.length || res ? 'Warteliste' : 'Gemerkt'}${L.length ? html` <span class="ob-n">${L.length}</span>` : ''}${res || L.length ? kn('dazu', '＋ Auf Warteliste', 'mini') : ''}</h2>
    ${zeigLage ? lageZeile(x, { objekt: true }) : ''}${O.map(w => eintrag(w, { ohneOrt: true }))}
    ${L.length ? html`<ol class="wu-wl">${L.map((e, i) => html`<li><i>${i + 1}</i><div class="grow">${wer(e)}<small>seit ${fmtDate(e.seit)}${e.notiz ? ' · ' + e.notiz : ''}</small></div>${i ? html`<button type="button" class="wu-x" data-wu-a="hoch" data-i="${i}" aria-label="${name(e)} einen Platz nach oben">↑</button>` : ''}${tel(e) ? html`<a class="wu-x" href="tel:${tel(e)}" aria-label="${name(e)} anrufen">📞</a>` : ''}<button type="button" class="wu-x" data-wu-a="raus" data-i="${i}" aria-label="${name(e)} von der Warteliste nehmen">×</button></li>`)}</ol>` : res && !O.length ? html`<p class="muted">Noch niemand. Wer zuerst draufsteht, ist als Nächstes dran.</p>` : ''}
    ${G.length && !(zeigLage && x.art !== 'weg') ? html`<p class="wu-n">Gemerkt von ${G.map((g, i) => html`${i ? ', ' : ''}${wer(g)} <small>(${fmtDate((g.created || '').slice(0, 10))})</small>`)}</p>` : ''}</section>` : '';
  return html`${karte}${m ? html`<section class="card wu wu-eng" data-wu-box data-wu-obj><ul class="wu-such">${suchZeile({ p, ...m }, true)}</ul></section>` : ''}`;
}

/** Karten binden. Auf der Übersicht stehen Anfragen ganz oben, auf der Objektseite vor den Interessenten. */
export function binden(ort, el) {
  if (ort === 'uebersicht') { let nach = el.querySelector('.hero'); if (nach) el.querySelectorAll('.wu-oben').forEach(k => { nach.after(k); nach = k; }); }
  if (ort === 'objekt') { const ziel = el.querySelector('#ob-int'); if (ziel) el.querySelectorAll('[data-wu-obj]').forEach(k => ziel.before(k)); }
  el.querySelectorAll('[data-wu-box]').forEach(k => k.addEventListener('click', klick));
}

// ---------- Handeln ----------
const laeuft = new Set();
async function klick(e) {
  const b = e.target.closest('[data-wu-a]'); if (!b) return;
  const a = b.dataset.wuA, wid = b.closest('[data-wu]')?.dataset.wu, pid = b.closest('[data-wu-p]')?.dataset.wuP, k = wid || pid || a;
  if (a === 'mappe') { const w = W(wid); if (istOffen(w)) db.save('wuensche', { ...w, status: 'erledigt', erledigtAm: new Date().toISOString() }); return; }   // ansehen = gesehen
  if (laeuft.has(k)) return; laeuft.add(k); b.disabled = true;
  try { await (AKT[a] || (() => {}))({ w: wid && W(wid), p: P(pid), b }); } catch (x) { console.error(x); toast('Das hat nicht geklappt. Bitte noch einmal versuchen.', 'err'); } finally { laeuft.delete(k); if (b.isConnected) b.disabled = false; }
}
/** Stand vom Server holen: Hat ein anderes Gerät oder der Kunde inzwischen etwas geändert? Ohne Netz zählt der Stand auf diesem Gerät. */
async function aktuell(w, pid = w?.propertyId) {
  if (w && W(w.id)?.status !== w.status) return false;
  if (!db.isCloud() || !navigator.onLine) return true;
  let F; try {
    F = await Promise.race([(async () => { await db.flush(); if (db.syncState().pending) return null; const { data, error } = await db.klient().from('records').select('id,data').in('id', [w?.id, pid].filter(Boolean)); if (error) throw error; return new Map(data.map(r => [r.id, r.data])); })(), new Promise((_, nein) => setTimeout(() => nein(new Error('Zeit')), 3000))]);
  } catch { return true; }
  if (!F) return true;
  const s = w && F.get(w.id), p = P(pid), q = F.get(pid);
  const neu = w && (!s || s.status !== w.status) ? (s?.status === 'zurueck' ? `${name(w)} hat die Anfrage gerade zurückgezogen` : 'Schon auf einem anderen Gerät erledigt')
    : p && q && (q.status !== p.status || (q.reserviertFuer || '') !== (p.reserviertFuer || '')) ? 'Das Objekt wurde gerade auf einem anderen Gerät geändert' : '';
  if (!neu) return true;
  toast(neu); await db.resume({ force: true }); return false;
}
async function setze(w, felder, text, log) {
  if (!w || !await aktuell(w, '')) return; const M = V.merker(); await M.save('wuensche', { ...W(w.id), ...felder });
  if (log && WL.person(w)) await M.log('system', log, { contactId: WL.person(w).id, propertyId: P(w.propertyId) ? w.propertyId : '' });
  haptik('leicht'); M.toast(text);
}
const jetzt = () => new Date().toISOString();
const AKT = {
  async ja({ w }) {
    if (!await aktuell(w)) return; const p = P(w.propertyId); if (!p || vorbei(p) || V.reservierung(p)) return toast('Die Wohnung ist nicht mehr frei', 'err');
    const M = V.merker(), contactId = await WL.kontaktFuer(M, w, p); if (w.contactId !== contactId) await M.save('wuensche', { ...W(w.id), contactId });
    await V.reservieren(P(p.id), { contactId, bis: addDays(today(), WL.FRIST), M }); haptik('erfolg');
    if (db.get('links', w.linkId)) setTimeout(() => { const neu = W(w.id); if (neu?.status === 'bestaetigt') AKT.bescheid({ w: neu }); }, 350);   // gleich den Bescheid an den Kunden vorschlagen, senden musst du selbst
  },
  async warte({ w }) { if (await aktuell(w)) { await WL.aufnehmen(P(w.propertyId), W(w.id)); haptik('erfolg'); } },
  passt: ({ w }) => setze(w, { status: 'bestaetigt', bestaetigtAm: jetzt() }, 'Erledigt'),
  nein: ({ w }) => setze(w, { status: 'abgelehnt', erledigtAm: jetzt() }, 'Abgelehnt', `Reservierungsanfrage abgelehnt${titel(w) ? ': ' + titel(w) : ''}`),
  erledigt: ({ w }) => setze(w, { status: 'erledigt', erledigtAm: jetzt() }, 'Erledigt', w.art === 'frage' ? `Frage beantwortet: „${w.text}“` : ''),
  spaeter: ({ w }) => setze(w, { spaeter: addDays(today(), 1) }, 'Kommt morgen wieder'),
  auf: ({ w }) => setze(w, { status: 'neu', spaeter: '' }, 'Wieder offen'),
  gleich: ({ w, b }) => setze(w, { contactId: b.dataset.c }, 'Verbunden'),
  lassen: ({ w }) => setze(w, { zurueckOk: true }, 'Bleibt reserviert'),
  wa({ w }) { const c = WL.person(w), n = tel(w); if (c && V.nummer(c)) return whatsapp(c, P(w.propertyId)); window.open('https://wa.me/' + n.replace(/^00/, '').replace(/^\+/, '').replace(/^0/, '49'), '_blank', 'noopener'); },
  mail({ w }) { mail.oeffnen(`mailto:${encodeURIComponent(email(w))}?subject=${encodeURIComponent('Ihre Frage' + (titel(w) ? ' zu ' + titel(w) : ''))}&body=${encodeURIComponent(`${anrede(w)},\n\n\n\n${(w.text || '').split('\n').map(z => '> ' + z).join('\n')}`)}`, { contactId: WL.person(w)?.id || '', propertyId: w.propertyId || '' }); },
  bescheid({ w }) {
    const l = db.get('links', w.linkId), p = P(w.propertyId), S = db.settings(), ja = w.status === 'bestaetigt', t = titel(w);
    KL.teilen(l, { an: { name: name(w), email: email(w), tel: tel(w) }, betreff: (ja ? 'Reserviert: ' : 'Ihre Anfrage: ') + t,
      text: `${anrede(w)},\n\n${ja ? `die Wohnung ${t} ist${p?.reserviertBis ? ' bis ' + fmtDate(p.reserviertBis) : ''} für Sie reserviert. Ihre persönliche Seite finden Sie weiterhin hier:` : `leider kann ich Ihnen die Wohnung ${t} nicht reservieren. Gern suche ich mit Ihnen nach einer anderen. Ihre Seite bleibt erreichbar:`}\n\n{link}\n\nMit freundlichen Grüßen\n${[S.inhaber, S.firma].filter(Boolean).join('\n')}`,
      protokoll: { text: ja ? `Reservierung mitgeteilt: ${t}` : `Absage mitgeteilt: ${t}`, contactId: WL.person(w)?.id, propertyId: p?.id } });
  },
  async platz({ p }) { if (await aktuell(null, p.id)) { await WL.fuerPlatz(p); haptik('erfolg'); } },
  lang: ({ p }) => V.verlaengern(p),
  los: ({ w, p }) => w ? V.aufloesen(p) : V.aufloesenDlg(p),
  async freiweg({ p }) { const M = V.merker(); await M.save('properties', ohneWeb(p, { freiWeg: true })); M.toast('Ausgeblendet'); },
  dazu: ({ p }) => WL.aufWartelisteDlg(p),
  hoch: ({ p, b }) => WL.hoch(p, Number(b.dataset.i)),
  raus: ({ p, b }) => WL.entfernen(p, Number(b.dataset.i)),
  such: ({ p }) => suchDlg(p),
  suchweg: ({ p }) => WL.ausblenden([p.id]),
  suchalle: () => WL.ausblenden(db.all('properties').filter(p => WL.meldung(p)).map(p => p.id)),
  suchmehr({ b }) { alleSuch = true; const S = db.all('properties').map(p => { const m = WL.meldung(p); return m && { p, ...m }; }).filter(Boolean); b.previousElementSibling.innerHTML = html`${S.map(x => suchZeile(x))}`.s; b.remove(); },
};
function anrede(w) { const c = WL.person(w); return 'Guten Tag ' + (c ? (['Herr', 'Frau'].includes(c.anrede) && c.nachname ? c.anrede + ' ' + c.nachname : fullName(c)) : w.name || '').trim(); }

// ---------- Suchkunden: ansehen und ansprechen ----------
export function suchDlg(p) {
  const L = WL.suchkunden(p), link = c => db.all('links').filter(l => l.typ === 'objekt' && l.propertyId === p.id && l.contactId === c.id && !KL.abgelaufen(l)).sort((a, b) => (b.gesendet || '').localeCompare(a.gesendet || ''))[0];
  const { el } = modal(WL.suchText(L), html`<div class="full wu"><p class="muted">${[WL.kurzTitel(p), p.preis ? eur(p.preis) : ''].filter(Boolean).join(' · ')}</p><ul class="wu-leute">${L.slice(0, 40).map(x => { const n = V.nummer(x.c), l = link(x.c); return html`<li data-c="${x.c.id}"><div class="grow">${cLink(x.c.id)}<small>${[x.profil, ...x.gruende].filter(Boolean).join(' · ')}</small>${l ? html`<small class="wu-da">Link vom ${fmtDate((l.gesendet || '').slice(0, 10))}, ${KL.oeffnungen(l)}</small>` : ''}</div>
    <div class="wu-w">${n ? html`<a class="wu-x" href="tel:${n}" aria-label="${fullName(x.c)} anrufen">📞</a><button type="button" class="wu-x" data-wa aria-label="WhatsApp an ${fullName(x.c)}">💬</button>` : ''}<button type="button" class="btn" data-link>Link senden</button></div></li>`; })}</ul>${L.length > 40 ? html`<p class="muted">Die ersten 40 von ${L.length}</p>` : ''}</div>`, { onSave: async () => { await WL.ausblenden([p.id]); }, saveLabel: 'Fertig, ausblenden', wide: true });
  el.querySelector('footer [data-close]').textContent = 'Schließen';
  el.querySelectorAll('.wu-leute a.lnk').forEach(a => a.addEventListener('click', () => el.querySelector('[data-close]').click()));
  el.querySelectorAll('[data-wa]').forEach(b => b.onclick = () => whatsapp(db.get('contacts', b.closest('li').dataset.c), p));
  el.querySelectorAll('[data-link]').forEach(b => b.onclick = () => linkSenden(p, db.get('contacts', b.closest('li').dataset.c)));
}
async function linkSenden(p, c) {
  const vor = document.querySelectorAll('#modal-root .modal-bg').length; await KL.objektLinkDlg(p);
  const M = [...document.querySelectorAll('#modal-root .modal-bg')], s = M.length > vor && M.pop().querySelector('[name=contactId]'); if (!s) return;
  const aw = s.closest('.aw'); if (aw) import('./auswahl.js').then(a => a.setzen(aw, c.id)); else { s.value = c.id; s.dispatchEvent(new Event('change', { bubbles: true })); }
}

// ---------- Seite #/wuensche[/id] ----------
let reiter = 'offen', gesprungen = '';
export function seite(el, id) {
  const alle = WL.wuensche(), O = offene(), G = alle.filter(w => w.art === 'merken' && w.status !== 'zurueck'), Z = alle.filter(w => !istOffen(w) && !(w.art === 'merken')), neu = (a, b) => (b.updated || b.created || '').localeCompare(a.updated || a.created || '');
  const ziel = id && W(decodeURIComponent(id)), sprung = id && gesprungen !== id; if (!id) gesprungen = '';
  if (ziel && sprung) reiter = O.includes(ziel) ? 'offen' : ziel.art === 'merken' ? 'gemerkt' : 'erledigt';
  const R = [['offen', 'Offen', O], ['gemerkt', 'Gemerkt', G.sort(neu)], ['erledigt', 'Erledigt', Z.sort(neu)]], L = R.find(r => r[0] === reiter)[2];
  el.innerHTML = html`<div class="head"><h1>Kundenanfragen</h1></div><div class="wu-seite" data-wu-box>
    ${id && !ziel ? html`<p class="wu-n wu-fehlt">Diesen Eintrag gibt es nicht mehr.</p>` : ''}
    <div class="wu-reiter" role="tablist">${R.map(([k, l, X]) => html`<button type="button" role="tab" data-wu-r="${k}" aria-selected="${k === reiter ? 'true' : 'false'}">${l}${X.length ? html` <i>${X.length}</i>` : ''}</button>`)}</div>
    ${L.length ? html`<section class="card wu">${L.slice(0, 100).map(w => eintrag(w, { liste: true }))}</section>` : empty({ offen: 'Alles beantwortet', gemerkt: 'Noch nichts gemerkt', erledigt: 'Noch nichts erledigt' }[reiter], reiter === 'offen' ? 'Anfragen von deinen Kundenlinks landen hier.' : '')}</div>`.s;
  binden('seite', el);
  el.querySelectorAll('[data-wu-r]').forEach(b => b.onclick = () => { reiter = b.dataset.wuR; gesprungen = id; seite(el, id); });
  if (ziel) { const x = el.querySelector(`[data-wu="${CSS.escape(ziel.id)}"]`); x?.classList.add('ziel'); if (sprung) { gesprungen = id; if (x) setTimeout(() => x.scrollIntoView({ block: 'center' }), 60); } }
}
