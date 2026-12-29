// Kundenseite: gemeinsame Bausteine (Elemente bauen, Server ansprechen, Kopf, Fuß, Kontaktkarte)
const API = 'https://silkguwwkfwoqdfisfky.supabase.co/functions/v1/kunde';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNpbGtndXd3a2Z3b3FkZmlzZmt5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE0ODQyNDQsImV4cCI6MjEwNzA2MDI0NH0.zetUJKtz6w4za2-M1yaEYPenE84ML0sPUXFS3DLaABA';
export const [token = '', gast = ''] = decodeURIComponent(location.hash.slice(1)).split('.');
export const vorschau = new URLSearchParams(location.search).has('v');
export const seite = document.getElementById('seite'), fuss = document.getElementById('fuss');

/** h('div.klasse', {attr}, kind, …) – baut Elemente ohne innerHTML (Texte bleiben Texte) */
export function h(sel, attr, ...kinder) {
  const [tag, ...kl] = sel.split('.'), e = document.createElement(tag || 'div');
  if (kl.length) e.className = kl.join(' ');
  if (attr && (typeof attr !== 'object' || attr instanceof Node || Array.isArray(attr))) { kinder.unshift(attr); attr = null; }
  for (const [k, v] of Object.entries(attr || {})) { if (v == null || v === false) continue; if (k.startsWith('on')) e[k] = v; else if (k in e && k !== 'list' && k !== 'form') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const k of kinder.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}
export async function api(a, mehr = {}) {
  let r;
  try { r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY, apikey: KEY }, body: JSON.stringify({ t: token, g: gast || undefined, a, v: vorschau || undefined, ...mehr }) }); }
  catch { throw Object.assign(new Error('Keine Verbindung – bitte Internet prüfen und noch einmal versuchen.'), { netz: true }); }
  const j = await r.json().catch(() => ({ ok: false, fehler: 'Das hat gerade nicht geklappt.' }));
  if (!j.ok) throw Object.assign(new Error(j.fehler || 'Das hat gerade nicht geklappt.'), { status: r.status, daten: j });
  return j;
}
const WT = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
export const tagText = d => WT.format(new Date(d + 'T12:00:00'));
export const groesse = b => !b ? '' : b > 1048576 ? (b / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
export const setze = (...k) => { seite.replaceChildren(...k.flat().filter(Boolean)); window.scrollTo(0, 0); };
export const meldung = t => h('p.meldung', { role: 'alert' }, t);

export function fussZeile(a = {}) {
  fuss.replaceChildren(
    h('div', {}, [a.firma || 'Keuerleber Immobilien', a.name].filter(Boolean).join(' · ')),
    h('div', {}, a.tel ? h('a', { href: 'tel:' + String(a.tel).replace(/[^\d+]/g, '') }, a.tel) : null, a.tel && a.email ? ' · ' : null, a.email ? h('a', { href: 'mailto:' + a.email }, a.email) : null),
    h('div', {}, h('a', { href: '/#impressum' }, 'Impressum'), ' · ', h('a', { href: '/#datenschutz' }, 'Datenschutz')));
}
export function kopf(D, ueber) {
  const vor = String(D.name || '').trim();
  return [h('p.ueber', {}, ueber), h('h1', {}, D.titel || 'Ihre Unterlagen'), D.adresse ? h('p.muted', {}, D.adresse) : null,
    D.bild && /^data:image\//.test(D.bild) ? h('img.bild', { src: D.bild, alt: '' }) : null,
    vor ? h('p', { style: null }, `Guten Tag ${vor},`) : null];
}

export function kontaktKarte(D) {
  const a = D.absender || {};
  if (!a.tel && !a.email) return null;
  return h('div.karte', {}, h('h2', {}, 'Fragen?'), h('p.muted', {}, `${a.name || 'Wir'} ${a.name ? 'ist' : 'sind'} gerne für Sie da.`),
    h('div.reihe', {}, a.tel ? h('a.btn', { href: 'tel:' + String(a.tel).replace(/[^\d+]/g, '') }, '📞 ' + a.tel) : null, a.email ? h('a.btn', { href: 'mailto:' + a.email }, '✉ E-Mail schreiben') : null));
}
/** Termin als Kalenderdatei */
export function ics(D, t) {
  const z = s => s.replace(/[-:]/g, ''), ende = t.ende || `${String((Number(t.start.slice(0, 2)) + (Number(t.start.slice(3)) >= 30 ? 1 : 0)) % 24).padStart(2, '0')}:${Number(t.start.slice(3)) >= 30 ? String(Number(t.start.slice(3)) - 30).padStart(2, '0') : String(Number(t.start.slice(3)) + 30).padStart(2, '0')}`;
  const esc = s => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const txt = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Keuerleber Immobilien//Termin//DE', 'BEGIN:VEVENT', `UID:${token.slice(0, 12)}-${z(t.datum)}${z(t.start)}@keuerleber-immobilien.de`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART;TZID=Europe/Berlin:${z(t.datum)}T${z(t.start)}00`, `DTEND;TZID=Europe/Berlin:${z(t.datum)}T${z(ende)}00`, `SUMMARY:${esc(D.anlass || 'Besichtigung: ' + (D.titel || 'Wohnung'))}`, `LOCATION:${esc(D.ort || D.adresse)}`,
    `DESCRIPTION:${esc([D.absender?.firma, D.absender?.name, D.absender?.tel].filter(Boolean).join(' · '))}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([txt], { type: 'text/calendar' })), download: D.anlass ? 'Termin.ics' : 'Besichtigung.ics' }); document.body.append(a); a.click(); a.remove();
}
