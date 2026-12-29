// Termin antippen → erst eine kompakte Vorschau (anrufen, Route, verschieben, absagen), nicht gleich das Formular.
// Nach dem Termin: „Wie war's?“ – Ergebnis, nächster Schritt und Folgetermin in einem kleinen Dialog.
import * as db from '../db.js';
import { html, raw, modal, toast, today, addDays, fmtDate, fullName } from '../util.js';
import { eventForm } from '../forms.js';
import * as TB from './bestaetigung.js';
import { whatsapp } from '../crmplus.js';
import { kontaktSpeichern } from '../kontakt.js';
import { adresse } from '../ui.js';
import { aktive, abgesagt, farbe, minuten, dauerText, tagKurz, tagName, datumLang, zeitText, istVorbei, ueberNacht, kollisionen, spanne, erinnerungText, telVon, telLink, istAdresse, routeLink } from './zeit.js';

const ausGoogle = e => e.source === 'google';
/** Termin ändern mit „Rückgängig“ – es werden nur die geänderten Felder zurückgesetzt (Google-Verknüpfung bleibt erhalten) */
export async function aendern(id, patch, text = 'Termin verschoben') {
  const e = db.get('events', id); if (!e) return;
  if (!Object.keys(patch).some(k => patch[k] !== (e[k] ?? ''))) return;
  const vorher = Object.fromEntries(Object.keys(patch).map(k => [k, e[k] ?? '']));
  const neu = await db.save('events', { ...e, ...patch }), k = neu.start ? kollisionen({ datum: neu.datum, start: neu.start, dauer: spanne(neu)[1] - spanne(neu)[0], id }) : [];
  toast(`${text}: ${zeitText(neu)}${k.length ? ` · ⚠ überschneidet „${k[0].titel}“` : ''}${ausGoogle(e) ? ' · bitte auch im Google-Kalender ändern' : ''}`, '', { label: 'Rückgängig', fn: async () => { const j = db.get('events', id); if (j) await db.save('events', { ...j, ...vorher }); } });
  return neu;
}
/** Termin löschen mit „Rückgängig“. Zurückgeholt wird er ohne alte Google-ID, damit er dort neu angelegt wird. */
export async function entfernen(id, text = 'Termin abgesagt', notiz = '') {
  const e = db.get('events', id); if (!e) return; const alt = { ...e }; let akt = null;
  await db.del('events', id);
  if (notiz && e.contactId) akt = await db.log('system', notiz, { contactId: e.contactId, propertyId: e.propertyId || '' });
  toast(text, '', { label: 'Rückgängig', fn: async () => { if (!ausGoogle(alt)) { delete alt.googleId; delete alt.googleSynced; } await db.save('events', alt); if (akt) await db.del('activities', akt.id); } });
}

export function terminVorschau(id) {
  const e = typeof id === 'string' ? db.get('events', id) : id; if (!e) return;
  const c = e.contactId && db.get('contacts', e.contactId), p = e.propertyId && db.get('properties', e.propertyId), tel = telVon(c), ort = e.ort || (p ? adresse(p) : ''), vorbei = istVorbei(e);
  const [s, en] = e.start ? spanne(e) : [0, 0], k = e.start && !vorbei && !abgesagt(e) ? kollisionen({ datum: e.datum, start: e.start, dauer: en - s, id: e.id }) : [];
  const weg = abgesagt(e), { el, close } = modal(e.titel || 'Termin', html`<div class="full tv ${weg ? 'abgesagt' : ''}" style="--c:${farbe(e)}">
      <p class="tv-zeit"><b>${tagName(e.datum)}${e.start ? ` ${e.start}${e.ende && e.ende !== e.start ? '–' + e.ende : ''}` : ''}</b><span>${datumLang(e.datum)} · ${e.start ? (ueberNacht(e) ? 'bis zum nächsten Tag' : e.ende && e.ende !== e.start ? dauerText(minuten(e.ende) - minuten(e.start)) : 'ohne Ende') : 'ganztägig'} · <em>${weg ? 'Abgesagt · ' : ''}${e.art === 'Sonstiges' && e.ort === 'Telefon' ? 'Telefonat' : e.art || 'Termin'}</em></span></p>
      ${k.length ? html`<p class="tf-warn">⚠ Überschneidet sich mit <b>${k[0].titel}</b> (${k[0].start})</p>` : ''}
      ${c ? html`<div class="tv-z"><i aria-hidden="true">☺</i><div class="grow"><a class="lnk" href="#/kontakte/${c.id}">${fullName(c)}</a><small>${tel || c.email || 'keine Nummer hinterlegt'}</small></div>${tel ? html`<a class="tv-k" href="${telLink(tel)}">📞<span>Anrufen</span></a><button type="button" class="tv-k" data-wa>💬<span>WhatsApp</span></button>` : ''}</div>`
      : html`<div class="tv-z leer"><i aria-hidden="true">☺</i><div class="grow"><small>Kein Kontakt verknüpft</small></div><button type="button" class="tv-k" data-bearb>＋<span>Kontakt</span></button></div>`}
      ${ort ? html`<div class="tv-z"><i aria-hidden="true">${istAdresse(ort) ? '📍' : ort === 'Video' ? '🎥' : '☎'}</i><div class="grow">${ort}</div>${istAdresse(ort) ? html`<a class="tv-k" target="_blank" rel="noopener" href="${routeLink(ort)}">🧭<span>Route</span></a>` : ''}</div>` : ''}
      ${TB.objekte(e).map(p => html`<div class="tv-z"><i aria-hidden="true">⌂</i><div class="grow"><a class="lnk" href="#/objekte/${p.id}">${p.titel}</a></div></div>`)}
      ${TB.bereich(e)}
      ${e.notiz ? html`<div class="tv-z"><i aria-hidden="true">✎</i><div class="grow tv-notiz">${e.notiz}</div></div>` : ''}
      ${vorbei || weg || !e.start ? '' : html`<div class="tv-z"><i aria-hidden="true">⏰</i><div class="grow"><small>Erinnerung: ${erinnerungText(e)}</small></div></div>`}
      ${ausGoogle(e) ? html`<p class="muted small">Kommt aus deinem Google-Kalender. Änderungen hier stehen nur im CRM.</p>` : ''}
      ${weg ? '' : vorbei ? (c || p ? html`<button type="button" class="btn primary tv-breit" data-danach>${e.danach ? 'Ergebnis ergänzen' : "Wie war's? Ergebnis festhalten"}</button>` : '') : html`<div class="tv-schieben" role="group" aria-label="Verschieben"><button type="button" class="btn" data-plus="1">+1 Tag</button><button type="button" class="btn" data-plus="7">+1 Woche</button></div>`}
    </div>`, { saveLabel: 'Bearbeiten', onSave: () => { setTimeout(() => eventForm(db.get('events', e.id) || e), 0); },
    danger: { label: vorbei || weg ? 'Löschen' : 'Absagen', confirm: vorbei || weg ? `„${e.titel}“ aus dem Kalender löschen?` : `„${e.titel}“ am ${tagKurz(e.datum)}${e.start ? ' um ' + e.start : ''} absagen? Der Termin wird aus dem Kalender entfernt.${c ? ` ${fullName(c)} bekommt keine automatische Nachricht.${e.bestaetigung?.gesendet ? ' Auf dem Bestätigungslink steht dann, dass der Termin nicht stattfindet.' : ''}` : ''}${ausGoogle(e) ? ' Bitte auch in Google löschen, sonst kommt er beim nächsten Abgleich wieder.' : ''}`,
      fn: () => entfernen(e.id, vorbei || weg ? 'Termin gelöscht' : 'Termin abgesagt', vorbei || weg ? '' : `Termin abgesagt: ${e.titel} (${fmtDate(e.datum)}${e.start ? ' ' + e.start : ''})`) } });
  el.querySelector('.modal').classList.add('tv-modal');
  el.querySelector('footer .ghost').textContent = 'Schließen';
  el.addEventListener('click', x => { if (x.target.closest('a[href^="#"]')) close(); });
  el.querySelector('[data-wa]')?.addEventListener('click', () => { close(); whatsapp(c, p || undefined); });
  el.querySelector('[data-bearb]')?.addEventListener('click', () => { close(); eventForm(e); });
  el.querySelector('[data-danach]')?.addEventListener('click', () => { close(); wieWars(e.id); });
  el.querySelectorAll('[data-plus]').forEach(b => b.onclick = () => { close(); aendern(e.id, { datum: addDays(e.datum, +b.dataset.plus) }); });
}

// ---------- „Wie war's?“ ----------
const zeitpunkt = e => new Date(`${e.datum}T${e.start || '12:00'}:00`).toISOString();
/** Vergangene Termine mit Kontakt (letzte 7 Tage), zu denen noch nichts festgehalten ist */
export function ohneErgebnis() {
  const t0 = today(), ab = addDays(t0, -7), A = db.all('activities');
  return aktive().filter(e => e.contactId && !e.danach && e.datum >= ab && istVorbei(e) && db.get('contacts', e.contactId))
    .filter(e => { const z = zeitpunkt(e); return !A.some(a => a.contactId === e.contactId && ['besichtigung', 'meeting', 'anruf', 'notiz'].includes(a.art) && !a.eingehend && a.datum >= z && !/(geplant|angefragt)( am|:)/.test(a.text || '')); })
    .sort((a, b) => (b.datum + (b.start || '')).localeCompare(a.datum + (a.start || '')));
}
export const ergebnisUeberspringen = async id => { const e = db.get('events', id); if (!e) return; await db.save('events', { ...e, danach: new Date().toISOString() }); toast('Ausgeblendet', '', { label: 'Rückgängig', fn: () => db.save('events', { ...db.get('events', id), danach: '' }) }); };

const GESPRAECH = [['interesse', '👍 Interessiert', 'Nachfassen', 3], ['ueberlegt', '🤔 Überlegt noch', 'Nachfassen', 7], ['nein', '👎 Kein Interesse', '', 0], ['fehlt', '🚫 Nicht erschienen', 'Anrufen', 1]];
const SACHE = [['ok', '✓ Erledigt', '', 0], ['offen', '↻ Noch etwas offen', 'Nachfassen', 3], ['fehlt', '🚫 Fand nicht statt', 'Anrufen', 1]];
const SCHRITT = [['', 'Keiner'], ['Anrufen', 'Anrufen'], ['Nachfassen', 'Nachfassen'], ['Unterlagen schicken', 'Unterlagen schicken'], ['*', 'Anderes …']], WANN = [[1, 'Morgen'], [3, '3 Tage'], [7, '1 Woche'], [14, '2 Wochen']];
export function wieWars(id, done) {
  const e = db.get('events', id); if (!e) return;
  const c = e.contactId && db.get('contacts', e.contactId), E = /Notar|Übergabe|Foto|Gutachter|Bewertung/.test(e.art || '') ? SACHE : GESPRAECH, st = { erg: '', schritt: '', tage: 3, folge: false };
  const ch = (a, v, l, an) => html`<button type="button" class="tf-chip ${an ? 'on' : ''}" data-${raw(a)}="${v}" aria-pressed="${an ? 'true' : 'false'}">${l}</button>`;
  const { el } = modal("Wie war's?", html`
    <p class="full muted">${e.titel} · ${tagKurz(e.datum)}${e.start ? ', ' + e.start : ''}</p>
    <div class="full tf-block"><div class="tf-reihe tf-wrap" role="group" aria-label="Ergebnis">${E.map(([k, l]) => ch('erg', k, l))}</div></div>
    <label class="f full"><span>Notiz (optional)</span><textarea name="text" rows="2" placeholder="z. B. Finanzierung steht, möchte zweite Besichtigung"></textarea></label>
    <div class="full tf-block"><span class="tf-l">Nächster Schritt</span><div class="tf-reihe tf-wrap">${SCHRITT.map(([k, l]) => ch('schritt', k, l, !k))}</div>
      <input type="text" name="eigen" data-eigen hidden placeholder="Was ist zu tun?" aria-label="Eigener nächster Schritt"><div class="tf-reihe" data-wann hidden>${WANN.map(([k, l]) => ch('tage', k, l, k === 3))}</div></div>
    <div class="full tf-block">${ch('folge', '1', '▦ Danach gleich Folgetermin eintragen')}</div>`, {
    onSave: async v => {
      if (!st.erg && !v.text && !st.schritt && !st.folge) { toast('Bitte kurz antippen, wie es war', 'err'); return false; }
      const erg = E.find(x => x[0] === st.erg), text = [erg ? erg[1].replace(/^\S+\s/, '') : '', v.text].filter(Boolean).join(': ') || 'Termin hat stattgefunden';
      const titel = st.schritt === '*' ? v.eigen.trim() || 'Nachfassen' : st.schritt, faellig = titel ? addDays(today(), st.tage) : '';
      const art = st.erg === 'fehlt' ? 'notiz' : e.art === 'Besichtigung' ? 'besichtigung' : e.ort === 'Telefon' ? 'anruf' : 'meeting', voll = `${e.titel} – ${text}`;
      if (c) {
        const vor = new Set(db.all('tasks').map(t => t.id));
        const [a] = await kontaktSpeichern({ ids: [c.id], art, tag: e.datum, zeit: e.start || '', text: voll, naechst: faellig, naechstTitel: titel || 'Nachfassen' });
        if (e.propertyId) { if (a) await db.save('activities', { ...a, propertyId: e.propertyId }); for (const t of db.all('tasks').filter(t => !vor.has(t.id) && t.contactId === c.id && t.faellig === faellig)) await db.save('tasks', { ...t, propertyId: e.propertyId }); }
      } else { await db.save('activities', { art, text: voll, datum: zeitpunkt(e), propertyId: e.propertyId || '' }); if (titel) await db.save('tasks', { titel, faellig, prio: 'normal', done: false, propertyId: e.propertyId || '' }); }
      // automatische Rückfrage-Aufgabe zu genau diesem Termin ist damit erledigt
      for (const t of db.all('tasks').filter(t => !t.done && (t.auto === 'bf:' + e.id || t.auto === 'tb:' + e.id))) await db.save('tasks', { ...t, done: true, doneAt: new Date().toISOString() });
      await db.save('events', { ...(db.get('events', e.id) || e), danach: new Date().toISOString(), ergebnis: st.erg });
      toast(`✓ Festgehalten${titel ? ` · ${titel} ${tagKurz(faellig)}` : ''}`);
      if (st.folge) setTimeout(() => eventForm({ contactId: e.contactId || '', propertyId: e.propertyId || '', ...(e.art === 'Besichtigung' ? { art: 'Besichtigung' } : {}) }), 0);
      done && done();
    },
  });
  el.querySelector('.modal').classList.add('tf-modal');
  const an = (a, v) => el.querySelectorAll(`[data-${a}]`).forEach(b => { const x = b.getAttribute('data-' + a) === String(v); b.classList.toggle('on', x); b.setAttribute('aria-pressed', x ? 'true' : 'false'); });
  const schritt = s => { st.schritt = s; an('schritt', s); el.querySelector('[data-eigen]').hidden = s !== '*'; el.querySelector('[data-wann]').hidden = !s; };
  el.querySelectorAll('[data-erg]').forEach(b => b.onclick = () => { st.erg = b.dataset.erg; an('erg', st.erg); const x = E.find(y => y[0] === st.erg); schritt(x[2]); if (x[3]) { st.tage = x[3]; an('tage', st.tage); } });
  el.querySelectorAll('[data-schritt]').forEach(b => b.onclick = () => { schritt(b.dataset.schritt); if (st.schritt === '*') el.querySelector('[data-eigen]').focus(); });
  el.querySelectorAll('[data-tage]').forEach(b => b.onclick = () => { st.tage = +b.dataset.tage; an('tage', st.tage); });
  el.querySelector('[data-folge]').onclick = ev => { st.folge = !st.folge; ev.currentTarget.classList.toggle('on', st.folge); ev.currentTarget.setAttribute('aria-pressed', String(st.folge)); };
}
