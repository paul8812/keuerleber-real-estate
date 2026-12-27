// Kapitalanleger-Leads anzeigen und mit einem Tipp bearbeiten (Teil der Ansicht „Anfragen“)
import * as db from '../db.js';
import * as L from './leads.js';
import { zusammenlegen, INV } from './person.js';
import { wunschtermin } from './formular.js';
import { html, toast, today, addDays, fmtDT, fmtDate, fullName } from '../util.js';
import { PIPELINES, sl } from '../consts.js';
import { eventForm, dealForm, contactForm, taskForm } from '../forms.js';
import { whatsapp, naechsterSchritt } from '../crmplus.js';
import { haptik } from '../haptik.js';

const z = { filter: 'offen', auf: new Set(), menge: 40, zeig: '' };
const FILTER = [['offen', 'Offen', s => L.OFFEN.includes(s)], ['neu', 'Neu', s => s === 'neu'], ['versucht', 'Nicht erreicht', s => s === 'versucht'], ['kontaktiert', 'In Kontakt', s => s === 'kontaktiert'], ['termin', 'Termin', s => s === 'termin'], ['erledigt', 'Erledigt', s => ['absage', 'archiv'].includes(s)], ['alle', 'Alle', () => true]];
const RANG = { neu: 0, versucht: 1, kontaktiert: 2 };
const nr = t => String(t || '').replace(/[^\d+]/g, '');
const kurzTag = d => d === today() ? 'heute' : d === addDays(today(), 1) ? 'morgen' : fmtDate(d).slice(0, 6);
const kontakt = l => (l.contactId && db.get('contacts', l.contactId)) || null;
const nameVon = l => { const c = kontakt(l); return c ? fullName(c) : l.name || l.email || l.tel || 'Ohne Kontaktdaten'; };

/** Hinweise zum Abgleich: „Gleiche Person?“ und abweichende Angaben – auch an Mietanfragen */
export function personHinweis(a) {
  const d = a.doppelt && a.contactId && db.get('contacts', a.contactId) && db.get('contacts', a.doppelt);
  return html`${d ? html`<div class="le-dop" data-doppelt="${a.id}"><p><b>Gleiche Person?</b> <a class="lnk" href="#/kontakte/${d.id}">${fullName(d)}</a> gibt es schon${[d.mobil || d.tel, d.email].filter(Boolean).length ? ' (' + [d.mobil || d.tel, d.email].filter(Boolean).join(', ') + ')' : ''}.</p><div><button type="button" class="btn" data-zus>Zusammenlegen</button><button type="button" class="btn" data-getrennt>Getrennt lassen</button></div></div>` : ''}
    ${a.abweichend?.length ? html`<p class="le-abw">Andere Angaben als beim Kontakt: ${a.abweichend.map(([l, v], i) => html`${i ? ' · ' : ''}${l} <b>${v}</b>`)}</p>` : ''}`;
}
export function hinweisBinden(el, neu) {
  const col = id => db.get('leads', id) ? 'leads' : 'anfragen', holen = b => { const id = b.closest('[data-doppelt]').dataset.doppelt; return db.get(col(id), id); };
  el.querySelectorAll('[data-zus]').forEach(b => b.onclick = async () => {
    const a = holen(b); b.disabled = true;
    try { const n = fullName(db.get('contacts', a.doppelt)), zurueck = await zusammenlegen(a.doppelt, a.contactId); haptik('erfolg'); toast(`${n} zusammengelegt`, 'ok', { label: 'Rückgängig', fn: zurueck }); } catch (e) { toast(e.message, 'err'); }
    neu();
  });
  el.querySelectorAll('[data-getrennt]').forEach(b => b.onclick = async () => { const a = holen(b); const k = col(a.id); await db.save(k, { ...a, doppelt: '' }); toast('Bleibt getrennt', '', { label: 'Rückgängig', fn: () => db.save(k, { ...db.get(k, a.id), doppelt: a.doppelt }) }); neu(); });
}

function schritt(l, s) {
  if (!kontakt(l) || ['absage', 'archiv'].includes(s)) return '';
  const n = L.naechster(l);
  if (!n) return html`<button type="button" class="le-next leer" data-plan>＋ Nächsten Schritt planen</button>`;
  const t = n.art === 'termin', ueber = !t && n.r.faellig && n.r.faellig < today();
  return html`<button type="button" class="le-next ${ueber ? 'ueber' : ''}" data-next="${n.art}:${n.r.id}"><span aria-hidden="true">${t ? '▦' : '→'}</span><b>${(n.r.titel || '').replace(/^⚡ /, '')}</b><small>${t ? `${kurzTag(n.r.datum)} ${n.r.start || ''}` : n.r.faellig ? (ueber ? 'überfällig' : kurzTag(n.r.faellig)) : ''}</small></button>`;
}
export function leadKarte(g) {
  const { l, s } = g, c = kontakt(l), d = L.karte(l), auf = z.auf.has(l.id), tel = nr(l.tel || c?.mobil || c?.tel), mail = l.email || c?.email, warten = Date.now() - Date.parse(g.eingang), text = l.nachricht || '', lang = text.length > 220 || text.split('\n').length > 4;
  const zu = ['absage', 'archiv'].includes(s), ang = [...INV.map(([k, n]) => [n, l.inv?.[k]]), ['Wunschtermin', l.wunsch], ['Objekt', l.objekt], ...Object.entries(l.extra || {})].filter(x => x[1]);
  return html`<article class="card an-karte le-karte ${s} ${z.zeig === l.id ? 'zeig' : ''}" data-lead="${l.id}" id="${l.id}">
    <header class="le-kopf"><div class="le-wer"><b>${c ? html`<a href="#/kontakte/${c.id}">${nameVon(l)}</a>` : nameVon(l)}</b><small title="${fmtDT(g.eingang)}">${[L.vorZeit(g.eingang), l.formular, l.kanal && l.kanal !== l.formular ? l.kanal : ''].filter(Boolean).join(' · ')}</small></div>
      ${s === 'neu' ? html`<span class="le-wart ${warten > 864e5 ? 'rot' : warten > 36e5 ? 'gelb' : ''}">wartet seit ${L.dauer(warten)}</span>` : html`<span class="an-st" style="--a:${L.STATUS[s]?.farbe || '#888'}">${L.STATUS[s]?.name || s}${s === 'versucht' && (l.versuche || []).length > 1 ? ` ${l.versuche.length}×` : ''}</span>`}
      ${c ? html`<button type="button" class="rowmehr" data-akt="contact:${c.id}" aria-label="Weitere Aktionen">⋯</button>` : ''}</header>
    ${personHinweis(l)}
    ${l.ergebnis || ang.length ? html`<div class="an-ang">${l.ergebnis ? html`<span class="an-chip le-erg ${l.stufe}"><small>Prüfung</small>${l.ergebnis.replace(/\.$/, '')}</span>` : ''}${ang.map(([k, v]) => html`<span class="an-chip"><small>${k}</small>${v}</span>`)}</div>` : ''}
    ${text ? html`<div class="an-text ${auf ? 'auf' : ''}"><p>${text}</p></div>${lang ? html`<button type="button" class="an-mehr" data-lmehr>${auf ? 'weniger' : 'alles lesen'}</button>` : ''}` : ''}
    ${g.frueher.length ? html`<p class="le-frueher">${g.frueher.length + 1}. Anfrage. Zuvor: ${g.frueher.slice(0, 3).map((f, i) => `${i ? ', ' : ''}${f.formular || 'Anfrage'} ${L.vorZeit(f.eingang)}`).join('')}</p>` : l.bekannt ? html`<p class="le-frueher">War schon als Kontakt gespeichert.</p>` : ''}
    <div class="le-akt">${tel ? html`<a class="btn primary" href="tel:${tel}">📞 ${l.tel || c?.mobil || c?.tel}</a>` : ''}
      <div>${tel && c ? html`<button type="button" class="btn" data-lwa>WhatsApp</button>` : ''}${mail ? html`<a class="btn" href="mailto:${mail}?subject=${encodeURIComponent('Ihre Anfrage bei Keuerleber Immobilien')}" data-contact="${c?.id || ''}">E-Mail</a>` : ''}<button type="button" class="btn" data-ltermin>Termin</button></div></div>
    ${zu ? html`<button type="button" class="btn ghost" data-loeffnen>Wieder öffnen</button>` : html`<div class="le-erg-b" role="group" aria-label="Ergebnis festhalten">${Object.entries(L.ERGEBNIS).map(([k, e]) => html`<button type="button" class="btn" data-erg="${k}"><span aria-hidden="true">${e.icon}</span> ${e.name}</button>`)}</div>`}
    ${schritt(l, s)}
    <footer class="le-fuss">${c ? html`<a href="#/kontakte/${c.id}">Kontakt</a>` : html`<button type="button" data-lkontakt>Kontakt anlegen</button>`}${d ? html`<button type="button" data-lkarte="${d.id}">${PIPELINES[d.board]?.name || 'Karte'}: ${sl(d.stage, d.board)}</button>` : ''}${zu ? '' : html`<button type="button" data-labl>Ablegen</button>`}</footer>
  </article>`;
}
/** Liste mit Filter – zeig = ID eines Leads, der auf jeden Fall sichtbar sein soll */
export function leadListe(zeig) {
  const G = L.gruppen(), da = zeig && G.find(g => g.l.id === zeig || g.frueher.some(f => f.id === zeig)); if (da) z.zeig = da.l.id; if (da && !FILTER.find(f => f[0] === z.filter)[2](da.s)) z.filter = 'alle';
  const f = FILTER.find(x => x[0] === z.filter), liste = G.filter(g => f[2](g.s)); if (z.filter === 'offen') liste.sort((a, b) => RANG[a.s] - RANG[b.s] || b.eingang.localeCompare(a.eingang));
  if (da) z.menge = Math.max(z.menge, liste.indexOf(da) + 1);
  const neu = G.filter(g => g.s === 'neu'), alt = neu.at(-1), r = L.reaktion();
  return html`${alt || r != null ? html`<p class="le-tempo">${alt ? html`Am längsten wartet <b>${nameVon(alt.l)}</b> (${L.dauer(Date.now() - Date.parse(alt.eingang))}).` : 'Niemand wartet auf dich.'}${r != null ? html` Deine erste Reaktion kommt meist nach <b>${L.dauer(r)}</b>.` : ''}</p>` : ''}
    <div class="chips" role="group" aria-label="Status">${FILTER.map(([k, n, t]) => { const x = k === 'alle' ? 0 : G.filter(g => t(g.s)).length; return x || ['offen', 'alle', z.filter].includes(k) ? html`<button type="button" class="chip ${z.filter === k ? 'on' : ''}" data-lf="${k}">${n}${x ? html` <i>${x}</i>` : ''}</button>` : ''; })}</div>
    ${liste.length ? html`<div class="an-liste">${liste.slice(0, z.menge).map(leadKarte)}</div>${liste.length > z.menge ? html`<button type="button" class="btn le-mehr" data-lweiter>Weitere ${Math.min(40, liste.length - z.menge)} zeigen</button>` : ''}`
      : html`<div class="card an-leer"><h3>${G.length ? 'Hier ist nichts offen' : 'Noch keine Kapitalanleger-Anfragen'}</h3><p class="muted">${G.length ? 'Neue Anfragen von der Website erscheinen hier von selbst.' : 'Anfragen von der Website (Checks, Rückruf, Erstgespräch, Objekte) erscheinen hier von selbst. Nachrichten aus WhatsApp oder Instagram fügst du oben ein.'}</p></div>`}`;
}
export function leadsBinden(el, neu, zeig) {
  const grp = e => { const id = e.closest('[data-lead]')?.dataset.lead; return L.gruppen().find(g => g.l.id === id); };
  const an = (s, f) => el.querySelectorAll(s).forEach(b => b.addEventListener('click', e => { const g = grp(b); if (g) f(g, b, e); }));
  hinweisBinden(el, neu);
  el.querySelectorAll('[data-lf]').forEach(b => b.onclick = () => { z.filter = b.dataset.lf; z.menge = 40; z.zeig = ''; neu(); });
  el.querySelector('[data-lweiter]')?.addEventListener('click', () => { z.menge += 40; neu(); });
  an('[data-lmehr]', g => { z.auf.has(g.l.id) ? z.auf.delete(g.l.id) : z.auf.add(g.l.id); neu(); });
  an('[data-lwa]', g => whatsapp({ ...kontakt(g.l), mobil: g.l.tel || kontakt(g.l).mobil }));
  an('[data-ltermin]', g => { const w = wunschtermin(g.l.wunsch), h = w.start && Number(w.start.slice(0, 2)) + 1; eventForm({ titel: `Beratungsgespräch ${nameVon(g.l)}`, art: 'Beratungsgespräch', contactId: g.l.contactId || '', propertyId: g.l.propertyId || '', ...(w.datum >= today() ? w : {}), ...(h && w.datum >= today() ? { ende: `${String(h).padStart(2, '0')}${w.start.slice(2)}` } : {}) }, async () => { await L.setzen(g, 'termin'); haptik('erfolg'); neu(); }); });
  an('[data-erg]', async (g, b) => {
    const k = b.dataset.erg, n = nameVon(g.l); b.disabled = true;
    const r = await L.ergebnis(g, k); haptik(k === 'erreicht' ? 'erfolg' : 'leicht');
    toast(k === 'nichtErreicht' ? `📵 ${n}: Wiedervorlage ${kurzTag(r.wann)}` : k === 'erreicht' ? `✅ ${n} erreicht` : `${n}: kein Interesse`, 'ok', { label: 'Rückgängig', fn: r.zurueck }); neu();
  });
  an('[data-labl]', async g => { const zurueck = await L.setzen(g, 'archiv'); toast(`${nameVon(g.l)} abgelegt`, '', { label: 'Rückgängig', fn: zurueck }); neu(); });
  an('[data-loeffnen]', async g => { await L.setzen(g, 'kontaktiert'); neu(); });
  an('[data-plan]', g => { const d = L.karte(g.l); naechsterSchritt(kontakt(g.l), d ? { deal: d } : {}); });
  an('[data-next]', (g, b) => { const [art, id] = b.dataset.next.split(/:(.*)/s); art === 'termin' ? eventForm(db.get('events', id)) : taskForm(db.get('tasks', id)); });
  an('[data-lkarte]', (g, b) => dealForm(db.get('deals', b.dataset.lkarte)));
  an('[data-lkontakt]', g => contactForm(L.kontaktVorlage(g.l), async c => { if (!c) return; const { d } = await L.karteSichern(c.id, { titel: `Anfrage: ${fullName(c)}`, quelle: g.l.quelle }); await db.save('leads', { ...db.get('leads', g.l.id), contactId: c.id, dealId: d.id }); neu(); }));
  if (zeig) setTimeout(() => document.querySelector('.le-karte.zeig')?.scrollIntoView({ block: 'center' }), 60);
}
