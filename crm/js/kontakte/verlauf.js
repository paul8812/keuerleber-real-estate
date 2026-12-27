// EIN gemeinsamer Verlauf je Kontakt: Gespräche, Notizen, E-Mails (mit Text), Anfragen (mit Nachricht), Termine, erledigte Aufgaben,
// Rechnungen und automatische Einträge. Doppeltes (Mail + Protokollzeile derselben Mail) erscheint nur einmal.
import * as db from '../db.js';
import { html, toast, today, eur2, iso, idFor } from '../util.js';
import { wegIcon, wegLabel, vorWann, eintragBearbeiten } from '../kontakt.js';
import { summen } from '../finanzen.js';
import { trennen } from './daten.js';
import { INV } from '../anfragen/person.js';

export const FILTER = [['alles', 'Alles'], ['gespraech', 'Gespräche'], ['notiz', 'Notizen'], ['mail', 'E-Mails'], ['anfrage', 'Anfragen'], ['termin', 'Termine'], ['aufgabe', 'Aufgaben'], ['rechnung', 'Rechnungen'], ['auto', 'Automatisch']];
const FM = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }), FT = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }), FZ = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const sauber = s => String(s || '').replace(/^(⚡|✉️|🏠|🌐)\s*/u, '').trim();

export function eintraege(id) {
  const L = [], weg = new Set(), t0 = today();
  for (const m of db.all('mails')) if (m.contactId === id) { const k = String(m.id).replace(/^mail-/, ''); weg.add('mail-act-' + k); L.push({ g: 'mail', ts: m.datum || m.created, ic: '✉️', kopf: m.richtung === 'aus' ? 'E-Mail gesendet' : 'E-Mail erhalten', titel: m.betreff || '(ohne Betreff)', text: m.text, link: ['#/posteingang/' + m.id, 'Im Posteingang'], mail: m }); }
  for (const a of db.all('anfragen')) if (a.contactId === id) { weg.add(idFor('anf-notiz', a.id)); L.push({ g: 'anfrage', ts: a.eingang || a.created, ic: '✆', kopf: 'Anfrage' + (a.quelle ? ' über ' + a.quelle : ''), titel: a.inseratTitel || a.inseratNr || '', text: a.nachricht, link: ['#/anfragen/miete', 'Zu den Anfragen'] }); }
  // Kapitalanleger-Anfrage: zeigt alles, was die Person angegeben hat – die gleichlautende Notiz (wa-notiz-…) entfällt dafür
  for (const a of db.all('leads')) if (a.contactId === id) { weg.add('wa-notiz-' + a.id.replace(/^lead-/, '')); L.push({ g: 'anfrage', ts: a.eingang || a.created, ic: '✆', kopf: 'Anfrage' + (a.quelle && a.quelle !== 'Manuell' ? ' über ' + a.quelle : ''), titel: [a.formular, a.ergebnis].filter(Boolean).join(' · '), text: [INV.filter(([k]) => a.inv?.[k]).map(([k, l]) => `${l}: ${a.inv[k]}`).join(' · '), a.wunsch && 'Wunschtermin: ' + a.wunsch, a.objekt && 'Objekt: ' + a.objekt, a.nachricht].filter(Boolean).join('\n'), link: ['#/anfragen/' + a.id, 'Zur Anfrage'] }); }
  for (const a of db.all('activities')) if (a.contactId === id && !weg.has(a.id)) {
    const auto = a.art === 'system' || / geplant am \d{4}-\d\d/.test(a.text || '');
    L.push({ g: auto ? 'auto' : a.art === 'email' ? 'mail' : a.art === 'notiz' || !['anruf', 'meeting', 'whatsapp', 'besichtigung'].includes(a.art) ? 'notiz' : 'gespraech', ts: a.datum || a.created, ic: auto ? '⚙️' : wegIcon(a.art), kopf: auto ? 'Automatisch' : wegLabel(a.art), text: sauber(a.text), akt: auto ? '' : a.id, trennen: a.zusammen ? a.id : '' });
  }
  for (const e of db.all('events')) if (e.contactId === id) L.push({ g: 'termin', ts: new Date(`${e.datum}T${e.start || '12:00'}:00`).toISOString(), ic: '▦', kopf: (e.datum >= t0 ? 'Termin' : 'Termin war') + (e.art ? ' · ' + e.art : ''), titel: e.titel, text: e.notiz, ev: e.id, kommt: e.datum >= t0 });
  for (const t of db.all('tasks')) if (t.contactId === id && t.done) L.push({ g: 'aufgabe', ts: t.doneAt || t.updated, ic: '✓', kopf: 'Aufgabe erledigt', titel: sauber(t.titel), text: t.notiz, aufgabe: t.id });
  for (const r of db.all('rechnungen')) if (r.contactId === id || r.eingabe?.kaeuferId === id) { let s = 0; try { s = summen(r).brutto; } catch { /* unvollständig */ } L.push({ g: 'rechnung', ts: (r.datum || '').length === 10 ? r.datum + 'T12:00:00' : r.created, ic: '€', kopf: 'Rechnung ' + (r.nr || ''), titel: `${eur2(s)} · ${r.status || ''}`, link: ['#/finanzen', 'Zu den Finanzen'] }); }
  return L.filter(x => x.ts && !isNaN(Date.parse(x.ts))).sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}
const st = new Map(); const z = id => { if (!st.has(id)) st.set(id, { f: 'alles', n: 8 }); return st.get(id); };
export function zeichnen(id) {
  const Z = z(id), L = eintraege(id), zahl = k => L.filter(x => x.g === k).length;
  // „Alles“ = alles, was zählt; Automatisches und erledigte Aufgaben nur auf Wunsch
  const passt = x => Z.f === 'alles' ? !['auto', 'aufgabe'].includes(x.g) : x.g === Z.f, S = L.filter(passt), zeig = S.slice(0, Z.n); let monat = '';
  const chips = FILTER.filter(([k]) => k === 'alles' || zahl(k) || k === Z.f);
  return html`${chips.length > 2 ? html`<div class="kx-filter" role="group" aria-label="Verlauf filtern">${chips.map(([k, l]) => html`<button type="button" class="chip ${k === Z.f ? 'on' : ''}" data-kx-vf="${k}" aria-pressed="${k === Z.f ? 'true' : 'false'}">${l}${k !== 'alles' ? html` <i>${zahl(k)}</i>` : ''}</button>`)}</div>` : ''}
    ${zeig.length ? html`<ul class="ktl kx-tl">${zeig.map(x => { const d = new Date(x.ts), mk = FM.format(d), kopf = mk !== monat ? (monat = mk, html`<li class="kmonat" aria-hidden="true">${mk}</li>`) : '';
      const lang = (x.text || '').length > 190 || (x.text || '').split('\n').length > 3;
      return html`${kopf}<li class="kev g-${x.g} ${x.kommt ? 'kommt' : ''}"><span class="kic" aria-hidden="true">${x.ic}</span><div class="kx-ev"><div class="kmeta"><b>${x.kopf}</b> · ${FT.format(d)}${d.getHours() !== 12 || d.getMinutes() ? ', ' + FZ.format(d) : ''} · <span class="muted">${x.kommt ? 'steht an' : vorWann(iso(d))}</span></div>
        ${x.titel ? html`<div class="kx-et">${x.titel}</div>` : ''}${x.text ? html`<div class="ktxt ${lang ? 'kx-lang' : ''}">${x.text}</div>` : ''}
        <div class="kx-ea">${lang ? html`<button type="button" data-kx-auf>Ganz lesen</button>` : ''}${x.akt ? html`<button type="button" data-kx-edit="${x.akt}">Ändern</button>` : ''}${x.ev ? html`<button type="button" data-kx-ev="${x.ev}">Termin öffnen</button>` : ''}${x.mail && x.mail.vonAdresse && x.mail.richtung !== 'aus' ? html`<a href="mailto:${x.mail.antwortAn || x.mail.vonAdresse}?subject=${encodeURIComponent(/^(re|aw):/i.test(x.titel) ? x.titel : 'Re: ' + x.titel)}" data-contact="${id}" data-antwort-auf="${x.mail.messageId || ''}">Antworten</a>` : ''}${x.link ? html`<a href="${x.link[0]}">${x.link[1]}</a>` : ''}${x.trennen ? html`<button type="button" data-kx-trennen="${x.trennen}">Zusammenführung rückgängig</button>` : ''}</div></div></li>`; })}</ul>`
      : html`<p class="muted kleer">${Z.f === 'alles' ? 'Noch nichts festgehalten. Schreib oben einfach los und drück Enter.' : 'Hier gibt es nichts.'}</p>`}
    ${S.length > Z.n ? html`<button type="button" class="btn ghost kx-weiter" data-kx-vm>Ältere anzeigen (${S.length - Z.n})</button>` : ''}`.s;
}
/** box = Element mit dem Verlauf; Klicks darin */
export function binden(box, id, terminOeffnen) {
  box.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset, neu = () => { box.innerHTML = zeichnen(id); };
    if (d.kxVf) { Object.assign(z(id), { f: d.kxVf, n: 8 }); const x = box.querySelector('.kx-filter')?.scrollLeft; neu(); if (x) box.querySelector('.kx-filter').scrollLeft = x; }
    else if ('kxVm' in d) { z(id).n += 25; neu(); }
    else if ('kxAuf' in d) { const t = b.closest('.kx-ev').querySelector('.ktxt'); b.textContent = t.classList.toggle('kx-offen') ? 'Weniger' : 'Ganz lesen'; }
    else if (d.kxEdit) eintragBearbeiten(db.get('activities', d.kxEdit));
    else if (d.kxEv) terminOeffnen(d.kxEv);
    else if (d.kxTrennen) { b.disabled = true; try { await trennen(d.kxTrennen); toast('Wieder zwei Kontakte'); } catch (x) { toast(x.message, 'err'); } }
  });
}
