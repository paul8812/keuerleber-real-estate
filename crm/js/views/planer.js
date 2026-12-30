// Social Media → Planer: Reels planen, verschieben, bearbeiten und freigeben – auf jedem Gerät.
// Die Videos liegen auf dem Mac. Dort läuft der Helfer „Reel-Planer“: Er liest den Ordner, lädt hoch und schickt seinen Stand
// als Datensatz social/social-planer (+ -bilder). Änderungen aus dem CRM gehen als Auftrag (planer-a-…) an ihn, siehe PLANER_SQL in db.js.
// Zugänge zu den Plattformen liegen nur auf dem Mac, nie hier.
import * as db from '../db.js';
import { html, raw, esc, num, today, addDays, fmtDateShort, toast, modal, uid } from '../util.js';
import { KANAL, auswerten } from './social.js';

const PL = ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin'], NAME = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', linkedin: 'LinkedIn' };
const GRENZE = { instagram: 2200, tiktok: 2200, youtube: 5000, facebook: 5000, linkedin: 3000 };
const STAT = { entwurf: 'Entwurf', wartet: 'Wartet auf Upload', laedt: 'Wird hochgeladen', geplant: 'Fest eingeplant', live: 'Veröffentlicht', inbox: 'Liegt im TikTok-Postfach', fehler: 'Fehler' };
const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], LS = 'kre-planer', FEST = ['live', 'inbox', 'laedt', 'wartet'];
let z = { ansicht: 'woche', marke: 'alle', filter: 'bereit', weg: [] }; try { z = { ...z, ...JSON.parse(localStorage.getItem(LS) || '{}') }; } catch { /* egal */ }
const merken = () => { try { localStorage.setItem(LS, JSON.stringify({ ...z, weg: z.weg.slice(-60) })); } catch { /* egal */ } };
let anker = today(), wahl = new Set(), suche = '', zieht = false, nachher = null, puls = { zeit: 0, wert: null, fehlt: false }, offenLib = matchMedia('(min-width:901px)').matches;
const TOUCH = matchMedia('(hover:none)').matches;   // am Handy die Uhr des Geräts, am Rechner immer 24 Stunden
/** „9“, „930“, „18.30“ → „18:30“, sonst '' */
const uhrzeit = t => { const m = /^(\d{1,2})(?:\D?(\d{2}))?$/.exec(t.trim()); return m && +m[1] < 24 && +(m[2] || 0) < 60 ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : ''; };
const wt = d => new Date(d + 'T12:00:00').getDay(), montag = d => addDays(d, -((wt(d) + 6) % 7)), kurz = d => `${+d.slice(8)}.${+d.slice(5, 7)}.`;

// ---------------------------------------------------------------- Daten
const auftraege = () => db.all('social').filter(r => r.typ === 'planer-auftrag').sort((a, b) => a.zeit < b.zeit ? -1 : 1);
const sende = (aktion, daten = {}) => db.save('social', { id: `planer-a-${Date.now()}-${uid().slice(0, 8)}`, typ: 'planer-auftrag', aktion, daten, zeit: new Date().toISOString() });
/** Stand vom Mac + noch nicht abgeholte Aufträge, damit Änderungen sofort sichtbar sind */
function stand() {
  const r = db.get('social', 'social-planer'); if (!r) return null;
  const s = JSON.parse(JSON.stringify(r)), offen = auftraege();
  for (const p of s.posts) for (const k of [...PL, 'ytTitel']) if (p.texte[k] === undefined) p.texte[k] = p.texte.instagram || '';
  for (const { aktion, daten: d } of offen) {
    const p = s.posts.find(x => x.id === d.id);
    if (aktion === 'aendern' && p) { for (const f of ['datum', 'marke', 'ki', 'tiktokEntwurf']) if (d[f] !== undefined) p[f] = d[f]; Object.assign(p.texte, d.texte); for (const k of PL) Object.assign(p.ziele[k], d.ziele?.[k]); p.offen = true; if (d.freigeben) freigabeZeigen(p); }
    if (aktion === 'loeschen') s.posts = s.posts.filter(x => x.id !== d.id);
    if (aktion === 'freigeben') s.posts.filter(x => d.posts.includes(x.id)).forEach(freigabeZeigen);
    if (aktion === 'planen') for (const i of d.videos) { const v = s.videos.find(x => x.id === i); if (v) { v.offen = true; if (d.datum) s.posts.push({ id: 'neu-' + i, neu: true, offen: true, video: i, titel: v.titel, marke: v.marke, datum: d.datum, da: true, texte: {}, ziele: Object.fromEntries(PL.map(k => [k, { an: false, status: 'entwurf', zeit: s.cfg.zeiten[k] }])) }); } }
    if (aktion === 'regeln') Object.assign(s.cfg, d);
  }
  s.offen = offen.length; return s;
}
function freigabeZeigen(p) { p.offen = true; for (const k of PL) if (p.ziele[k].an && ['entwurf', 'fehler'].includes(p.ziele[k].status)) Object.assign(p.ziele[k], { status: 'wartet', fehler: '' }); }
const unfertig = p => !p.neu && PL.some(k => p.ziele[k].an && ['entwurf', 'fehler'].includes(p.ziele[k].status));
/** Beste Uhrzeit aus den eigenen Zahlen (Auswertung): Stunde mit den meisten Aufrufen je Beitrag, ab 3 Beiträgen */
function besteZeit(k) {
  const posts = auswerten(db.get('social', 'social-stats'))[k]?.posts || [], h = new Map();
  posts.forEach(p => { const s = +p.zeit.slice(11, 13); if (!isNaN(s)) h.set(s, [...(h.get(s) || []), p.aufrufe]); });
  const l = [...h].filter(([, a]) => a.length >= 3).map(([s, a]) => ({ s, n: a.length, avg: a.reduce((x, y) => x + y, 0) / a.length })).sort((a, b) => b.avg - a.avg);
  return l.length > 1 ? l[0] : null;
}
const bilder = () => db.get('social', 'social-planer-bilder')?.bilder || {};
const bild = (v, B) => /^[A-Za-z0-9+/=]+$/.test(B[v] || '') ? html`<img class="pl-bild" src="data:image/jpeg;base64,${B[v]}" alt="" draggable="false">` : html`<span class="pl-bild"></span>`;
async function pulsHolen(el) {
  if (!db.isCloud() || Date.now() - puls.zeit < 20000) return; puls.zeit = Date.now();
  try { puls.wert = await db.planerPuls(); puls.fehlt = false; } catch (e) { puls.fehlt = /planer_puls|PGRST202|42883|schema cache/i.test((e?.message || '') + (e?.code || '')); }
  const s = el.querySelector('[data-puls]'); if (s) s.innerHTML = String(pulsText());
}
function pulsText() {
  if (!db.isCloud() || puls.wert == null) return html`<i class="pl-pkt"></i>Mac: ${puls.fehlt ? 'Einrichtung fehlt' : 'wird geprüft'}`;
  const min = (Date.now() - new Date(puls.wert)) / 6e4;
  return min < 2 ? html`<i class="pl-pkt an"></i>Mac ist verbunden` : html`<i class="pl-pkt aus"></i>Mac zuletzt verbunden ${new Date(puls.wert).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} Uhr`;
}

// ---------------------------------------------------------------- Ansicht
export const reiter = an => html`<nav class="sm-reiter" aria-label="Social Media"><a href="#/social" class="${an === 'zahlen' ? 'on' : ''}">Auswertung</a><a href="#/social/planer" class="${an === 'planer' ? 'on' : ''}">Planer</a></nav>`;
export function render(el) {
  if (zieht) { nachher = () => render(el); return; }                  // nicht mitten im Ziehen neu zeichnen
  const s = stand();
  if (!s) { el.innerHTML = String(html`<div class="pl"><div class="head"><div><h1>Social Media</h1>${reiter('planer')}</div></div><div class="card"><h2>Planer einrichten</h2><p class="muted">Plane Reels für Instagram, TikTok, YouTube, Facebook und LinkedIn direkt hier. Ein kleiner Helfer auf deinem Mac lädt die Videos hoch.</p>${TOUCH ? html`<p>Bitte einmal am MacBook öffnen und dort auf „Mac verbinden“ klicken. Danach geht der Planer auch hier.</p>` : ""}<div class="actions" style="margin-top:14px">${TOUCH ? "" : html`<button type="button" class="btn primary" data-mac>Mac verbinden</button>`}<button type="button" class="btn ${TOUCH ? "" : "ghost"}" data-einr>Einrichtung ansehen</button></div></div></div>`); el.querySelector('[data-einr]').onclick = einrichtung; const mb = el.querySelector('[data-mac]'); if (mb) mb.onclick = () => macVerbinden(mb); return; }
  const B = bilder(), mk = s.cfg.marken, passt = x => z.marke === 'alle' || x.marke === z.marke, posts = s.posts.filter(passt), h = today(), frei = posts.filter(unfertig);
  const vids = s.videos.filter(v => passt(v) && !v.offen && (z.filter === 'alle' || (z.filter === 'bereit') === !!v.caption) && (!suche || (v.titel + v.ordner).toLowerCase().includes(suche)));
  for (const i of [...wahl]) if (!vids.some(v => v.id === i)) wahl.delete(i);
  const meld = (s.quittung || []).filter(q => !q.ok && !z.weg.includes(q.id) && Date.now() - new Date(q.zeit) < 864e5), konten = mk.reduce((n, m) => n + Object.keys(m.ziele).length, 0);
  const bald = mk.flatMap(m => Object.entries(m.ziele).filter(([, x]) => x.bis && x.bis - Date.now() < 7 * 864e5).map(([k, x]) => `${NAME[k]} (${m.name}) ${x.bis < Date.now() ? 'ist abgemeldet' : 'läuft am ' + new Date(x.bis).toLocaleDateString('de-DE') + ' ab'}`));
  let ab, n, titel;
  if (z.ansicht === 'woche') { ab = montag(anker); n = 7; titel = `${kurz(ab)} bis ${kurz(addDays(ab, 6))}${addDays(ab, 6).slice(0, 4)}`; }
  else { const e = anker.slice(0, 8) + '01', l = addDays(addDays(e, 32).slice(0, 8) + '01', -1); ab = montag(e); n = Math.ceil((Math.round((new Date(l) - new Date(ab)) / 864e5) + 1) / 7) * 7; titel = new Date(e + 'T12:00:00').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }); }
  const gruppen = new Map(); vids.forEach(v => gruppen.set(v.ordner, [...(gruppen.get(v.ordner) || []), v]));
  const alt = el.querySelector('.pl-liste')?.scrollTop || 0;
  el.innerHTML = String(html`<div class="pl">
    <div class="head"><div><h1>Social Media</h1>${reiter('planer')}</div>
      <div class="actions"><div class="seg" role="group" aria-label="Marke">${[{ id: 'alle', name: 'Alle' }, ...mk].map(m => html`<button type="button" data-marke="${m.id}" class="${z.marke === m.id ? 'on' : ''}" aria-pressed="${z.marke === m.id}">${m.name}</button>`)}</div><button type="button" class="btn" data-regeln>Zeiten &amp; Autopilot</button><button type="button" class="btn" data-einr>Einrichtung</button></div></div>
    <div class="pl-stat"><span data-puls>${pulsText()}</span><span>${konten ? `${konten} ${konten === 1 ? 'Konto' : 'Konten'} verbunden` : 'Noch keine Konten verbunden'}</span>${s.cfg.autopilot ? html`<span><i class="pl-pkt wartet"></i>Autopilot ist an</span>` : ''}${s.offen ? html`<span>${s.offen} ${s.offen === 1 ? 'Änderung wartet' : 'Änderungen warten'} auf den Mac</span>` : ''}</div>
    ${[...meld.map(q => [q.fehler, q.id]), ...bald.map(t => [t + '. Bitte am Mac neu verbinden.', '']), ...(s.scanFehler ? [[s.scanFehler, '']] : [])].map(([t, id]) => html`<div class="pl-meld" role="alert"><div>${t}</div>${id ? html`<button type="button" class="mini" data-weg="${id}">Ausblenden</button>` : ''}</div>`)}
    <div class="pl-wrap">
      <aside class="pl-lib"><details ${offenLib ? raw('open') : ''}><summary><span>Videos vom Mac</span><span class="muted">${vids.length}</span></summary>
        <div class="pl-tools"><input type="search" data-suche placeholder="Video suchen" aria-label="Video suchen" value="${suche}"><select data-filter aria-label="Filter">${[['bereit', 'Mit Caption'], ['ohne', 'Ohne Caption'], ['alle', 'Alle']].map(([v, t]) => html`<option value="${v}" ${z.filter === v ? raw('selected') : ''}>${t}</option>`)}</select>
          <div class="zeile"><span class="muted">${wahl.size ? `${wahl.size} ausgewählt` : 'Auswählen oder ziehen'}</span><button type="button" class="btn primary" data-vert ${wahl.size ? '' : raw('disabled')}>Verteilen</button></div></div>
        <div class="pl-liste">${vids.length ? [...gruppen].map(([o, vs]) => html`<div class="pl-gr">${o || 'Hauptordner'}</div>${vs.map(v => video(v, B, mk))}`) : html`<p class="muted" style="padding:10px 0">Keine Videos in dieser Auswahl.</p>`}</div></details></aside>
      <section><div class="pl-kopf"><button type="button" class="btn" data-nav="-1" aria-label="Zurück">‹</button><button type="button" class="btn" data-nav="0">Heute</button><button type="button" class="btn" data-nav="1" aria-label="Weiter">›</button><h2>${titel}</h2>
          <div class="seg" role="group" aria-label="Ansicht">${[['woche', 'Woche'], ['monat', 'Monat']].map(([v, t]) => html`<button type="button" data-ans="${v}" class="${z.ansicht === v ? 'on' : ''}" aria-pressed="${z.ansicht === v}">${t}</button>`)}</div>
          <button type="button" class="btn primary" data-frei ${frei.length ? '' : raw('disabled')}>${frei.length ? `${frei.length} ${frei.length === 1 ? 'Entwurf' : 'Entwürfe'} freigeben` : 'Alles freigegeben'}</button></div>
        <div class="pl-${z.ansicht}">${Array.from({ length: n }, (_, i) => { const d = addDays(ab, i), ps = posts.filter(p => p.datum === d).sort((a, b) => erste(a).localeCompare(erste(b))); return html`<div class="pl-tag ${d === h ? 'heute' : ''} ${d < h || (z.ansicht === 'monat' && d.slice(0, 7) !== anker.slice(0, 7)) ? 'weg' : ''} ${ps.length ? '' : 'leer'}" data-d="${d}"><div class="pl-dat">${TAGE[wt(d)]} <span>${kurz(d)}</span></div>${ps.map(p => z.ansicht === 'woche' ? karte(p, B, mk) : html`<button type="button" class="pl-mini" draggable="${!p.neu}" data-post="${p.id}"><i class="pl-pkt ${gesamt(p)}"></i><span>${p.titel}</span></button>`)}</div>`; })}</div>
        ${posts.some(p => p.datum >= ab && p.datum < addDays(ab, n)) ? '' : html`<p class="empty">In diesem Zeitraum ist nichts geplant.</p>`}
      </section></div></div>`);
  const L = el.querySelector('.pl-liste'); if (L) L.scrollTop = alt;
  binden(el, s, frei); pulsHolen(el);
}
const erste = p => PL.filter(k => p.ziele[k].an).map(k => p.ziele[k].zeit).sort()[0] || '';
const gesamt = p => ['fehler', 'laedt', 'wartet', 'entwurf', 'geplant', 'inbox', 'live'].find(s => PL.some(k => p.ziele[k].an && p.ziele[k].status === s)) || '';
const statusText = q => (q.lokal && q.status === 'geplant' ? 'Eingeplant, der Mac muss zur Uhrzeit an sein' : STAT[q.status] || '') + (q.fehler ? ': ' + q.fehler : '');
function video(v, B, mk) {
  const w = [v.breite && !v.ist916 && `Nicht 9:16 (${v.breite}×${v.hoehe})`, v.dauer > 180 ? 'Über 3 Min.: kein YouTube Short' : v.dauer > 90 && 'Über 90 Sek.: auf Facebook normales Video', !v.caption ? 'Keine Caption gefunden' : !v.caption.sicher && 'Caption aus anderem Ordner'].filter(Boolean);
  return html`<div class="pl-v" draggable="true" data-video="${v.id}"><input type="checkbox" data-w="${v.id}" ${wahl.has(v.id) ? raw('checked') : ''} aria-label="${v.titel} auswählen">${bild(v.id, B)}<div class="grow"><b>${v.titel}</b>${v.marke !== mk[0].id ? html`<span class="pl-m">${mk.find(m => m.id === v.marke)?.name}</span>` : ''}<small>${v.dauer ? v.dauer + ' Sek.' : ''}</small>${w.map(t => html`<span class="w">${t}</span>`)}</div></div>`;
}
function karte(p, B, mk) {
  const an = PL.filter(k => p.ziele[k].an).sort((a, b) => p.ziele[a].zeit.localeCompare(p.ziele[b].zeit)), f = [...new Set(an.filter(k => p.ziele[k].status === 'fehler').map(k => (p.ziele[k].fehler || '').replace(/^\w+: (?=Caption fehlt)/, '')))];
  return html`<article class="pl-k ${p.offen ? 'offen' : ''}" draggable="${!p.neu}" data-karte="${p.id}"><button type="button" class="pl-ob" data-post="${p.id}">${bild(p.video, B)}<span><b>${p.titel}</b>${p.marke !== mk[0].id ? html`<span class="pl-m">${mk.find(m => m.id === p.marke)?.name}</span>` : ''}${p.offen ? html`<small>Wartet auf den Mac</small>` : ''}</span></button>
    <ul class="pl-z">${an.map(k => { const q = p.ziele[k]; return html`<li title="${statusText(q)}"><i class="pl-pkt ${q.status}"></i>${/^https:\/\//.test(q.link || '') && q.status === 'live' ? html`<a class="lnk" href="${q.link}" target="_blank" rel="noopener">${NAME[k]}</a>` : html`<span>${NAME[k]}</span>`}<input ${raw(TOUCH ? 'type="time"' : 'type="text" inputmode="numeric" maxlength="5" autocomplete="off"')} value="${q.zeit}" data-zeit="${p.id}|${k}" aria-label="${NAME[k]}: Uhrzeit" ${FEST.includes(q.status) ? raw('disabled') : ''}></li>`; })}</ul>
    ${!p.da ? html`<p class="pl-f">Videodatei fehlt auf dem Mac.</p>` : ''}${f.map(t => html`<p class="pl-f">${t}</p>`)}</article>`;
}

function binden(el, s, frei) {
  const $ = q => el.querySelector(q), A = (q, f) => el.querySelectorAll(q).forEach(f), neu = () => render(el);
  A('[data-marke]', b => b.onclick = () => { z.marke = b.dataset.marke; wahl.clear(); merken(); neu(); });
  A('[data-ans]', b => b.onclick = () => { z.ansicht = b.dataset.ans; merken(); neu(); });
  A('[data-nav]', b => b.onclick = () => { const n = +b.dataset.nav; anker = !n ? today() : z.ansicht === 'woche' ? addDays(anker, 7 * n) : addDays(anker.slice(0, 8) + '15', 30 * n).slice(0, 8) + '15'; neu(); });
  A('[data-weg]', b => b.onclick = () => { z.weg.push(b.dataset.weg); merken(); neu(); });
  $('[data-einr]').onclick = einrichtung; $('[data-regeln]').onclick = () => regeln(s.cfg);
  $('.pl-lib details').ontoggle = e => { offenLib = e.target.open; };
  $('[data-filter]').onchange = e => { z.filter = e.target.value; merken(); neu(); };
  let t; $('[data-suche]').oninput = e => { suche = e.target.value.toLowerCase(); clearTimeout(t); t = setTimeout(() => { neu(); const i = $('[data-suche]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  A('[data-w]', c => c.onchange = () => { c.checked ? wahl.add(c.dataset.w) : wahl.delete(c.dataset.w); neu(); });
  $('[data-vert]').onclick = () => { const l = s.videos.filter(v => wahl.has(v.id)).sort((a, b) => a.zeit - b.zeit).map(v => v.id); wahl.clear(); sende('planen', { videos: l }); toast(`${l.length} ${l.length === 1 ? 'Video wird' : 'Videos werden'} auf die nächsten freien Tage verteilt`); };
  $('[data-frei]').onclick = () => { sende('freigeben', { posts: frei.map(p => p.id) }); toast('Freigegeben. Der Mac lädt die Videos hoch, lass ihn so lange an.'); };
  A('[data-post]', b => b.onclick = () => bearbeiten(s, b.dataset.post));
  A('[data-zeit]', i => { const w = i.value; i.onkeydown = e => { if (e.key === 'Enter') i.blur(); }; i.onfocus = () => { if (!TOUCH) i.select(); }; i.onblur = () => { const [id, k] = i.dataset.zeit.split('|'); i.value = uhrzeit(i.value) || w; if (i.value !== w) { sende('aendern', { id, ziele: { [k]: { zeit: i.value } } }); toast(`${NAME[k]} auf ${i.value} Uhr verschoben`); } }; });
  const ende = () => { zieht = false; A('.ziel', x => x.classList.remove('ziel')); const f = nachher; nachher = null; f && f(); };
  A('[data-video],[data-karte],.pl-mini', x => { x.ondragstart = e => { zieht = true; e.dataTransfer.setData('text/plain', x.dataset.video ? 'v:' + x.dataset.video : 'p:' + (x.dataset.karte || x.dataset.post)); e.dataTransfer.effectAllowed = 'move'; }; x.ondragend = ende; });
  A('.pl-tag', d => {
    d.ondragover = e => { if (zieht) { e.preventDefault(); d.classList.add('ziel'); } }; d.ondragleave = e => { if (!d.contains(e.relatedTarget)) d.classList.remove('ziel'); };
    d.ondrop = e => { const [a, id] = (e.dataTransfer.getData('text/plain') || '').split(':'); if (!zieht || !id) return; e.preventDefault(); ende(); const tag = d.dataset.d;
      if (tag < today()) return toast('Dieser Tag liegt in der Vergangenheit', 'err');
      if (a === 'v') sende('planen', { videos: [id], datum: tag }); else if (a === 'p' && s.posts.find(p => p.id === id)?.datum !== tag) { sende('aendern', { id, datum: tag }); toast(`Auf ${TAGE[wt(tag)]}, ${kurz(tag)} verschoben`); } };
  });
}

// ---------------------------------------------------------------- Bearbeiten
function bearbeiten(s, id) {
  const p = s.posts.find(x => x.id === id); if (!p || p.neu) return toast('Der Mac legt den Post gerade an. Einen Moment.');
  const mk = s.cfg.marken, start = PL.find(k => p.ziele[k].an) || 'instagram', fertig = PL.some(k => [...FEST, 'geplant'].includes(p.ziele[k].status)); let freigeben = false;
  const teil = k => { const q = p.ziele[k], zu = FEST.includes(q.status) ? raw('disabled') : '', b = besteZeit(k);
    return html`<div class="pl-teil" data-teil="${k}" ${k === start ? '' : raw('hidden')}>
      <div class="an"><label><input type="checkbox" name="an_${k}" ${q.an ? raw('checked') : ''} ${zu}> Auf ${NAME[k]} posten um</label><input type="time" name="zeit_${k}" value="${q.zeit}" ${zu} aria-label="${NAME[k]}: Uhrzeit"></div>
      ${b ? html`<small>Beste Uhrzeit bisher: ${b.s} Uhr, im Schnitt ${num(Math.round(b.avg))} Aufrufe bei ${b.n} Beiträgen</small>` : ''}
      <small class="${q.status === 'fehler' ? 'bad' : ''}">${statusText(q)}${/^https:\/\//.test(q.link || '') ? html` · <a class="lnk" href="${q.link}" target="_blank" rel="noopener">Ansehen</a>` : ''}</small>
      ${k === 'youtube' ? html`<label class="f"><span>Titel (höchstens 100 Zeichen)</span><input name="ytTitel" maxlength="100" value="${p.texte.ytTitel}" ${zu}></label>` : ''}
      <textarea name="text_${k}" aria-label="Caption für ${NAME[k]}" ${zu}>${p.texte[k]}</textarea>
      <div class="pl-zahl"><button type="button" class="mini" data-kopie="${k}">Caption kopieren</button><span data-zahl="${k}"></span></div>
      ${k === 'tiktok' ? html`<label class="f chk"><input type="checkbox" name="tiktokEntwurf" ${p.tiktokEntwurf ? raw('checked') : ''} ${zu}><span>Nur ins TikTok-Postfach schicken: Sound und Caption fügst du in der App ein und veröffentlichst dort</span></label>` : ''}</div>`; };
  modal(p.titel, html`<div class="pl-ed"><div class="oben">${bild(p.video, bilder())}<div class="felder"><label class="f"><span>Tag</span><input type="date" name="datum" value="${p.datum}" min="${today()}"></label><label class="f"><span>Marke</span><select name="marke" ${fertig ? raw('disabled') : ''}>${mk.map(m => html`<option value="${m.id}" ${m.id === p.marke ? raw('selected') : ''}>${m.name}</option>`)}</select></label><label class="f chk"><input type="checkbox" name="ki" ${p.ki ? raw('checked') : ''}><span>Als KI-Inhalt kennzeichnen (TikTok, Instagram, YouTube)</span></label></div></div>
    <div class="chips" role="group" aria-label="Plattform">${PL.map(k => html`<button type="button" data-chip="${k}" class="${k === start ? 'on' : ''} ${p.ziele[k].an ? '' : 'off'}" aria-pressed="${k === start}"><i class="pl-pkt ${p.ziele[k].an ? p.ziele[k].status : ''}"></i>${NAME[k]}</button>`)}</div>${PL.map(teil)}</div>`, {
    wide: true, danger: { label: 'Aus Plan entfernen', confirm: 'Diesen Post aus dem Plan entfernen? Noch nicht veröffentlichte Uploads werden auf den Plattformen gelöscht. Die Videodatei bleibt.', fn: () => sende('loeschen', { id }) },
    onMount: el => {
      el.querySelectorAll('[data-chip]').forEach(c => c.onclick = () => { el.querySelectorAll('[data-chip]').forEach(x => { x.classList.toggle('on', x === c); x.ariaPressed = String(x === c); }); el.querySelectorAll('[data-teil]').forEach(t => { t.hidden = t.dataset.teil !== c.dataset.chip; }); });
      PL.forEach(k => { const t = el.querySelector(`[name=text_${k}]`), n = el.querySelector(`[data-zahl=${k}]`), f = () => { n.textContent = `${num(t.value.length)} von ${num(GRENZE[k])} Zeichen`; n.classList.toggle('zuviel', t.value.length > GRENZE[k]); }; t.oninput = f; f(); el.querySelector(`[name=an_${k}]`).onchange = e => el.querySelector(`[data-chip=${k}]`).classList.toggle('off', !e.target.checked); });
      el.querySelectorAll('[data-kopie]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(el.querySelector(`[name=text_${b.dataset.kopie}]`).value); b.textContent = 'Kopiert'; } catch { toast('Kopieren nicht möglich', 'err'); } });
      if (unfertig(p)) { const b = Object.assign(document.createElement('button'), { type: 'submit', className: 'btn primary', textContent: 'Speichern und freigeben' }), sp = el.querySelector('footer .btn.primary'); sp.classList.remove('primary'); sp.onclick = () => { freigeben = false; }; b.onclick = () => { freigeben = true; }; sp.after(b); }
    },
    onSave: v => {
      const d = { id, texte: {}, ziele: {} };
      if (v.datum && v.datum !== p.datum) d.datum = v.datum; if (!fertig && v.marke !== p.marke) d.marke = v.marke; if (v.ki !== p.ki) d.ki = v.ki; if (v.tiktokEntwurf !== !!p.tiktokEntwurf) d.tiktokEntwurf = v.tiktokEntwurf; if (v.ytTitel !== p.texte.ytTitel) d.texte.ytTitel = v.ytTitel;
      for (const k of PL) { if (FEST.includes(p.ziele[k].status)) continue; if (v['text_' + k].length > GRENZE[k]) { toast(`${NAME[k]}: Caption ist zu lang`, 'err'); return false; } if (v['text_' + k] !== p.texte[k].trim()) d.texte[k] = v['text_' + k]; const q = {}; if (v['an_' + k] !== p.ziele[k].an) q.an = v['an_' + k]; if (v['zeit_' + k] && v['zeit_' + k] !== p.ziele[k].zeit) q.zeit = v['zeit_' + k]; if (Object.keys(q).length) d.ziele[k] = q; }
      if (freigeben) d.freigeben = true;
      if (Object.keys(d).length > 3 || Object.keys(d.texte).length || Object.keys(d.ziele).length) { sende('aendern', d); toast(freigeben ? 'Gespeichert und freigegeben' : 'Gespeichert'); }
    },
  });
}

// ---------------------------------------------------------------- Regeln und Einrichtung
function regeln(c) {
  modal('Zeiten und Autopilot', html`${PL.map(k => { const b = besteZeit(k); return html`<label class="f"><span>${NAME[k]}${b ? html` <small>(beste bisher: ${b.s} Uhr)</small>` : ''}</span><input type="time" name="z_${k}" value="${c.zeiten[k]}" required></label>`; })}
    <div class="full"><span class="muted">An diesen Tagen automatisch verteilen (ein Video pro Tag und Marke)</span></div><div class="pl-tagw">${[1, 2, 3, 4, 5, 6, 0].map(t => html`<label><input type="checkbox" name="tage[]" value="${t}" ${c.tage.includes(t) ? raw('checked') : ''}> ${TAGE[t]}</label>`)}</div>
    <label class="f chk full"><input type="checkbox" name="autopilot" ${c.autopilot ? raw('checked') : ''}><span>Autopilot: Neue 9:16-Videos mit Caption im selben Ordner werden ohne Rückfrage eingeplant und gepostet. Vorhandene Videos bleiben unberührt.</span></label>`, {
    onSave: v => { sende('regeln', { tage: (v.tage || []).map(Number), zeiten: Object.fromEntries(PL.map(k => [k, v['z_' + k]])), ...(v.autopilot !== c.autopilot ? { autopilot: v.autopilot } : {}) }); toast('Gespeichert'); } });
}
const HELFER = 'http://localhost:4860';
/** Ein Klick: Das Fenster des Helfers meldet sich, bekommt den Verbindungscode direkt (nur an genau diese Adresse) und bestätigt. */
function macVerbinden(b) {
  const w = window.open(HELFER + '/?crm=1', 'reelplaner', 'popup,width=760,height=640'); if (!w) return toast('Der Browser hat das Fenster blockiert. Bitte Pop-ups für das CRM erlauben.', 'err');
  const alt = b.textContent; b.disabled = true; b.textContent = 'Verbinde …'; let gemeldet = false;
  const fertig = (t, art) => { removeEventListener('message', hoer); clearTimeout(uhr); b.disabled = false; b.textContent = alt; if (t) toast(t, art); };
  const uhr = setTimeout(() => fertig(gemeldet ? 'Das hat zu lange gedauert. Bitte noch einmal versuchen.' : 'Der Helfer auf dem Mac antwortet nicht. Unter „Klappt nicht?“ steht, wie du ihn startest.', 'err'), 25000);
  const hoer = async e => {
    if (e.origin !== HELFER || e.source !== w) return; const d = e.data || {};
    if (d.typ === 'reelplaner-bereit' && !gemeldet) { gemeldet = true; try { w.postMessage({ typ: 'crm-code', code: await db.planerGeheim(false) }, HELFER); } catch (x) { fertig('Nicht möglich: ' + (x.message || x), 'err'); } }
    if (d.typ === 'reelplaner-verbunden') { w.close(); fertig('✓ Dein Mac ist verbunden. Die Videos erscheinen gleich hier.'); document.querySelector('.modal .pl-schritte')?.closest('.modal-bg')?.querySelector('[data-close]')?.click(); }
    if (d.typ === 'reelplaner-fehler') fertig(String(d.text || 'Verbinden hat nicht geklappt').slice(0, 200), 'err');
  };
  addEventListener('message', hoer);
}
function einrichtung() {
  modal('Planer einrichten', html`<ol class="pl-schritte">
    <li><b>Mac verbinden</b><br><span class="muted">Am MacBook klicken. Das kleine Fenster vom Reel-Planer geht kurz auf und verbindet sich von selbst.</span><div class="actions"><button type="button" class="btn primary" data-mac>Mac verbinden</button></div></li>
    <li><b>Konten verbinden</b><br><span class="muted">TikTok, Instagram, YouTube, Facebook und LinkedIn verbindest du am Mac im Reel-Planer unter „Einstellungen“.</span><div class="actions"><a class="btn" target="_blank" rel="noopener" href="${HELFER}/?einstellungen=1">Reel-Planer öffnen (nur am Mac)</a></div></li></ol>
    <details><summary class="muted">Klappt nicht?</summary><p class="muted">Öffnet sich kein Fenster, starte den Helfer: im Ordner „Applications/Reel-Planer“ in deinem Benutzerordner „Reel-Planer starten“ doppelklicken. Du kannst den geheimen Code auch von Hand übertragen.</p><div class="actions"><button type="button" class="btn" data-code>Verbindungscode kopieren</button><button type="button" class="btn ghost" data-neu>Neuen Code erzeugen</button><button type="button" class="btn ghost" data-sql>SQL kopieren</button></div></details>`, {
    onMount: el => {
      const mb = el.querySelector('[data-mac]'); mb.onclick = () => macVerbinden(mb);
      el.querySelector('[data-sql]').onclick = async e => { await navigator.clipboard.writeText(db.PLANER_SQL); e.target.textContent = 'SQL kopiert'; };
      const holen = neu => async e => { const b = e.target; b.disabled = true; try { const c = await db.planerGeheim(neu); await navigator.clipboard.writeText(c); toast(neu ? 'Neuer Code kopiert. Bitte am Mac einfügen.' : 'Verbindungscode kopiert'); } catch (x) { toast(/planer_geheim|PGRST202|42883|schema cache/i.test((x?.message || '') + (x?.code || '')) ? 'Zuerst das SQL ausführen („SQL kopieren“)' : 'Nicht möglich: ' + (x.message || x), 'err'); } b.disabled = false; };
      el.querySelector('[data-code]').onclick = holen(false); el.querySelector('[data-neu]').onclick = holen(true);
    } });
}
