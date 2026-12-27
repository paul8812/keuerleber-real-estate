import * as db from './db.js';
import { html, esc, debounce, fullName, toast, modal, inp } from './util.js';
import { NAV, NAV_GRUPPEN, TABBAR_STANDARD } from './consts.js';
import * as boards from './boards.js';
import { initBefehle } from './befehle.js';
import { contactForm, propertyForm, taskForm, eventForm, activityForm } from './forms.js';
import * as dashboard from './views/dashboard.js';
import * as contacts from './views/contacts.js';
import * as properties from './views/properties.js';
import * as pipeline from './views/pipeline.js';
import * as tasks from './views/tasks.js';
import * as calendar from './views/calendar.js';
import * as templates from './views/templates.js';
import * as calc from './views/calc.js';
import * as stats from './views/stats.js';
import * as settings from './views/settings.js';
import * as automation from './views/automation.js';
import * as inbox from './views/inbox.js';
import * as finanzen from './views/finanzen.js';
import * as social from './views/social.js';
import * as fahrten from './views/fahrten.js';
import * as exposes from './views/expose.js';
import * as angebote from './views/angebote.js';
import * as anfragenView from './views/anfragen.js';
import * as portal from './portal.js';
import * as wuensche from './views/wuensche.js';
import { offene as wunschOffen } from './wuensche.js';
import * as ablaeufe from './views/ablaeufe.js';
import * as mappen from './views/mappen.js';
import * as auto from './automation.js';
import * as anfragen from './anfragen.js';
import * as mailsort from './mailsort.js';
import { schnellerfassung } from './schnellerfassung.js';
import { initMobil } from './mobil.js';
import { initHaptik, uebergang } from './haptik.js';
import { initAktionen } from './aktionen.js';
import * as mail from './mail.js';
import * as assistent from './assistent.js';
import * as push from './push.js';
mail.einrichten();
import { initCrmPlus } from './crmplus.js';
import { initKontakt, kontaktErfassen } from './kontakt.js';
import { feld, binden } from './satz.js';
import { belegeHochladen } from './views/finanzen.js';
function belegFoto() { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*,application/pdf'; i.multiple = true; i.onchange = () => { if (i.files.length) { location.hash = '#/finanzen'; setTimeout(() => belegeHochladen(i.files), 300); } }; i.click(); }

const VIEWS = { dashboard, posteingang: inbox, kontakte: contacts, objekte: properties, pipeline, aufgaben: tasks, kalender: calendar, finanzen, vorlagen: templates, automation, rechner: calc, statistik: stats, social, fahrten, exposes, angebote, anfragen: anfragenView, einstellungen: settings, wuensche, ablaeufe, mappen };
const main = document.getElementById('main');

function route() {
  const [, name = 'dashboard', arg] = location.hash.split('/');
  const view = VIEWS[name] || dashboard;
  const key = VIEWS[name] ? name : 'dashboard';
  document.querySelectorAll('#nav a, #tabbar a').forEach(a => a.classList.toggle('on', a.dataset.k === key));
  navBadges();
  document.body.classList.remove('nav-open');
  const y = window.scrollY, gleich = location.hash === window._lastHash, wechsel = !!window._lastHash && !gleich;
  const zeichnen = () => {
    try { view.render(main, arg); } catch (e) { console.error(e); main.innerHTML = `<div class="card"><h2>Fehler</h2><pre>${esc(e.stack || e.message)}</pre></div>`; }
    window.scrollTo(0, gleich ? y : 0);
  };
  window._lastHash = location.hash;
  if (wechsel) uebergang(zeichnen, main); else zeichnen();   // Ansichtswechsel weich, Neuzeichnen nach Datenänderung sofort
}
function navBadges() {
  const t0 = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const faellig = db.all('tasks').filter(t => !t.done && t.faellig && t.faellig <= t0).length;
  for (const [k, n] of [['posteingang', inbox.newCount()], ['fahrten', fahrten.offenAnzahl()], ['anfragen', anfragenView.neuAnzahl()], ['wuensche', wunschOffen().length], ['aufgaben', faellig]]) {
    for (const a of document.querySelectorAll(`#nav a[data-k="${k}"], #tabbar a[data-k="${k}"]`)) {
      let b = a.querySelector('b.nb');
      if (!n) { b && b.remove(); continue; }
      if (!b) { b = document.createElement('b'); b.className = 'nb'; a.appendChild(b); }
      b.textContent = n > 99 ? '99+' : n;
    }
  }
}
const tippt = () => { const a = document.activeElement; return !!a && main.contains(a) && (a.matches('input, textarea, select') || a.isContentEditable); };
// Live-Änderungen: nicht neu zeichnen, solange ein Dialog offen ist, getippt wird oder die App im Hintergrund liegt (spart Akku) – danach einmal nachholen
const rerender = debounce(() => { if (!document.hidden && !document.querySelector('.modal-bg') && !tippt()) route(); else pending = true; }, 60);
document.addEventListener('visibilitychange', () => { if (!document.hidden && pending && !document.querySelector('.modal-bg') && !tippt()) { pending = false; route(); } });
main.addEventListener('focusout', () => setTimeout(() => { if (pending && !document.querySelector('.modal-bg') && !tippt()) { pending = false; route(); } }, 120));
let pending = false;
new MutationObserver(() => { if (pending && !document.querySelector('.modal-bg')) { pending = false; route(); } }).observe(document.getElementById('modal-root'), { childList: true });

// Sync-Anzeige oben rechts (auch auf dem Handy sichtbar): live · speichert · offline mit Anzahl ausstehender Änderungen
function syncAnzeige() {
  const top = document.querySelector('header.top'); if (!top || document.getElementById('syncdot')) return;
  top.insertBefore(Object.assign(document.createElement('button'), { id: 'syncdot', type: 'button', className: 'syncdot' }), document.getElementById('quick'));
  const el = document.getElementById('syncdot'), mode = document.getElementById('mode');
  const zeit = t => t ? new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–';
  db.onStatus(st => {
    if (!st.cloud) { el.hidden = true; return; }
    const off = !st.online, p = st.pending;
    const [cls, txt, tip] = off ? ['off', p ? `Offline · ${p}` : 'Offline', `Kein Netz. ${p ? p + ' Änderung(en) werden gesendet, sobald wieder Netz da ist – auch nach Schließen der App.' : 'Du siehst den zuletzt geladenen Stand.'}`]
      : st.error && p ? ['warn', `⟳ ${p}`, `Senden hakt (${st.error}) – neuer Versuch läuft automatisch.`]
      : p || st.busy ? ['busy', p ? `⟳ ${p}` : '⟳', 'Speichert …']
      : st.live ? ['ok', '', `Live verbunden – Änderungen von anderen Geräten erscheinen sofort. Zuletzt abgeglichen ${zeit(st.lastSync)}.`]
      : ['wait', '', `Verbinde … (zuletzt abgeglichen ${zeit(st.lastSync)})`];
    el.className = 'syncdot ' + cls; el.textContent = txt; el.title = tip; el.setAttribute('aria-label', tip);
    if (mode) mode.textContent = '☁ ' + (off ? 'Offline' : st.live ? 'Live' : 'Cloud') + (p ? ` · ${p} ausstehend` : '');
  });
  el.onclick = async () => { toast(el.title); try { await db.resume({ force: true }); } catch { /* Anzeige zeigt den Fehler */ } };
}
function shell() {
  boards.anwenden();
  assistent.einrichten();
  const navE = Object.fromEntries(NAV.map(n => [n[0], n]));
  const link = k => { const [, l, ic] = navE[k]; return `<a href="#/${k}" data-k="${k}"><i>${ic}</i><span>${l}</span></a>`; };
  const gruppiert = new Set(NAV_GRUPPEN.flatMap(g => g[1]));
  document.getElementById('nav').innerHTML = NAV_GRUPPEN.map(([name, ks]) => `<div class="navg"><span class="navt">${name}</span>${ks.filter(k => navE[k]).map(link).join('')}</div>`).join('') + NAV.filter(n => !gruppiert.has(n[0])).map(n => link(n[0])).join('');
  // Handy: Leiste unten mit den wichtigsten Bereichen
  if (!document.getElementById('tabbar')) {
    document.body.insertAdjacentHTML('beforeend', '<nav id="tabbar"></nav>');
    const leiste = () => {
      const wahl = (db.settings().tabbar || []).filter(k => navE[k]), ks = [...new Set([...wahl, ...TABBAR_STANDARD])].slice(0, 4);
      const sig = ks.join(); const tb = document.getElementById('tabbar'); if (tb.dataset.sig === sig) return; tb.dataset.sig = sig;
      const kurz = { dashboard: 'Übersicht', posteingang: 'Post', fahrten: 'Fahrten', automation: 'Automatik', einstellungen: 'Einstell.', social: 'Social' };
      const a = k => `<a href="#/${k}" data-k="${k}"><i>${navE[k][2]}</i><span>${kurz[k] || navE[k][1]}</span></a>`;
      tb.innerHTML = a(ks[0]) + a(ks[1]) + '<button type="button" data-tabneu><i>+</i><span>Neu</span></button>' + a(ks[2]) + a(ks[3]);
      tb.querySelector('[data-tabneu]').onclick = () => document.getElementById('quick').click();
      const key = location.hash.split('/')[1] || 'dashboard'; tb.querySelectorAll('a').forEach(x => x.classList.toggle('on', x.dataset.k === key));
    };
    leiste(); db.onChange(() => { leiste(); });
  }
  document.getElementById('burger').onclick = e => { e.stopPropagation(); document.body.classList.toggle('nav-open'); };
  document.addEventListener('click', e => { if (document.body.classList.contains('nav-open') && !e.target.closest('#side')) document.body.classList.remove('nav-open'); });
  if (matchMedia('(max-width:700px)').matches) document.getElementById('gsearch').placeholder = 'Suchen …';
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') db.resume(); });
  document.getElementById('mode').textContent = db.isCloud() ? '☁ Cloud' : '💾 Lokal';
  if (!db.isCloud() && !document.getElementById('lokalhinweis')) main.insertAdjacentHTML('beforebegin', '<div id="lokalhinweis" class="lokalhinweis">💾 Dieses Gerät arbeitet im <b>lokalen Modus</b> – du siehst nicht die Daten aus der Cloud. <a href="?cloud=1">Zur Cloud wechseln und anmelden</a></div>');
  const NEU = [['kontakt', '✓ Kontakt gehabt', () => kontaktErfassen()], ['anfrage', '📋 Anfrage einfügen', () => schnellerfassung()], ['contact', '☺ Kontakt', () => contactForm({}, c => location.hash = '#/kontakte/' + c.id)],
    ['property', '⌂ Objekt', () => propertyForm({}, p => location.hash = '#/objekte/' + p.id)], ['task', '✓ Aufgabe', () => taskForm()], ['event', '▦ Termin', () => eventForm()], ['note', '📝 Notiz', () => activityForm()],
    ['call', '📞 Anruf festhalten', () => activityForm({ art: 'anruf' })], ['beleg', '📷 Beleg fotografieren', belegFoto],
    ['fahrt', '🚗 Fahrt eintragen', () => { if (!location.hash.startsWith('#/fahrten')) location.hash = '#/fahrten/fahrten'; setTimeout(() => fahrten.fahrtEintragen(), 60); }]];
  const VORN = [['contact', '☺', 'Kontakt'], ['event', '▦', 'Termin'], ['task', '✓', 'Aufgabe'], ['anfrage', '📋', 'Anfrage einfügen'], ['fahrt', '🚗', 'Fahrt'], ['beleg', '📷', 'Beleg']];
  document.getElementById('quick').onclick = () => modal('Was gibt’s Neues?', html`<div class="full"><p class="neu-l">Schreib oder diktiere einen Satz. Das CRM macht den Rest.</p>${feld({ platz: 'z. B. „Neumann will Samstag 14 Uhr besichtigen“' })}</div>
    <div class="full neu-t">${VORN.map(([k, ic, l]) => html`<button type="button" class="btn" data-k="${k}"><i aria-hidden="true">${ic}</i>${l}</button>`)}</div>
    <details class="full neu-m"><summary>Mehr</summary><div class="quickgrid">${NEU.filter(x => !VORN.some(v => v[0] === x[0])).map(([k, l]) => html`<button type="button" class="btn big" data-k="${k}">${l}</button>`)}</div></details>`, {
    onSave: () => false, onMount: (el, close) => { el.querySelector('footer').hidden = true; binden(el, { fertig: () => close() }); el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { close(); NEU.find(x => x[0] === b.dataset.k)[2](); }); } });
  initBefehle({ neu: NEU, nav: NAV });
  db.onChange(rerender); db.onChange(debounce(navBadges, 80));   // Zähler gebündelt: bei vielen Änderungen am Stück (Automationen, Import) nicht jedes Mal neu rechnen
  window.addEventListener('hashchange', route);
  window.addEventListener('focus', () => db.resume());
  // Antippen einer Mitteilung öffnet genau den Eintrag; neue Mitteilung → Daten gleich nachladen
  navigator.serviceWorker?.addEventListener('message', e => { if (/^#\//.test(e.data?.oeffne || '')) location.hash = e.data.oeffne; if (e.data?.push) db.resume(); });
  setTimeout(push.auffrischen, 6000);
  syncAnzeige();
  route(); auto.start(); anfragen.start(); mailsort.start(); portal.start(); idleWatch(); initHaptik(); initMobil(); initAktionen(); initCrmPlus(); initKontakt();
}

async function boot() {
  const r = await db.init();
  if (r.offline) { const b = document.getElementById('login'); b.hidden = false; b.querySelector('.err').textContent = 'Keine Internetverbindung. Beim ersten Öffnen auf diesem Gerät braucht das CRM einmal Netz – danach geht es auch offline.'; return; }
  if (db.RECOVERY || db.AUTH_ERROR) history.replaceState(null, '', location.pathname + location.search);
  if (r.needsLogin) return loginScreen({ mfa: r.needsMfa });
  if (db.isCloud() && abgelaufen()) { await db.logout(); return; }
  document.getElementById('login').hidden = true; document.getElementById('app').hidden = false; shell();
  if (db.RECOVERY) newPassword();
}
function newPassword() {
  modal('Neues Passwort festlegen', html`<p class="full muted">Du bist über den Link aus der E-Mail angemeldet. Lege jetzt dein neues Passwort fest (mind. 8 Zeichen).</p>
    ${inp('pw1', 'Neues Passwort', '', { type: 'password', req: 1, cls: 'full' })}${inp('pw2', 'Passwort wiederholen', '', { type: 'password', req: 1, cls: 'full' })}`, {
    saveLabel: 'Passwort speichern',
    onSave: async v => {
      if (v.pw1.length < 8) { toast('Mindestens 8 Zeichen', 'err'); return false; }
      if (v.pw1 !== v.pw2) { toast('Die Passwörter stimmen nicht überein', 'err'); return false; }
      try { await db.setPassword(v.pw1); toast('✓ Neues Passwort gespeichert'); } catch (e) { toast('Fehler: ' + e.message, 'err'); return false; }
    },
  });
}
// Automatisch abmelden nach Inaktivität (Einstellung „Mein Zugang“, Standard 60 Min.)
const LA = 'kre-last-active';
const idleMin = () => { const v = db.settings().autoLogoutMin; return v === 0 || v === '0' ? 0 : Number(v) || 60; };
function abgelaufen() { try { const t = Number(localStorage.getItem(LA)); return idleMin() > 0 && t && Date.now() - t > idleMin() * 60000; } catch { return false; } }
function aktiv() { try { localStorage.setItem(LA, String(Date.now())); } catch { /* egal */ } }
function idleWatch() {
  if (!db.isCloud()) return; aktiv(); let t = 0;
  ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(ev => window.addEventListener(ev, () => { if (Date.now() - t > 15000) { t = Date.now(); aktiv(); } }, { passive: true }));
  setInterval(() => { if (abgelaufen()) db.logout(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && abgelaufen()) db.logout(); });
}
function loginScreen({ mfa = false } = {}) {
  const box = document.getElementById('login'); box.hidden = false;
  const form = box.querySelector('form'), err = box.querySelector('.err'), btn = form.querySelector('button.primary'), tog = box.querySelector('[data-toggle]');
  let signup = false;
  const setMode = m => { signup = m; btn.textContent = m ? 'Konto erstellen' : 'Anmelden'; tog.textContent = m ? 'Schon ein Konto? Anmelden' : 'Erstes Mal? Konto erstellen'; err.textContent = ''; form.password.autocomplete = m ? 'new-password' : 'current-password'; };
  tog.onclick = e => { e.preventDefault(); setMode(!signup); };
  let mfaMode = false;
  const mfaStufe = () => { mfaMode = true; for (const n of ['email', 'password']) { form[n].hidden = true; form[n].required = false; } form.code.hidden = false; form.code.required = true; box.querySelector('.mfahint').hidden = false; box.querySelector('.mfamerken').hidden = false; btn.textContent = 'Bestätigen'; tog.hidden = true; box.querySelector('[data-forgot]').hidden = true; box.querySelector('[data-linkfix]').hidden = true; setTimeout(() => form.code.focus(), 50); };
  if (mfa) mfaStufe();
  if (db.AUTH_ERROR) err.textContent = db.AUTH_ERROR === 'otp_expired' ? 'Der Link aus der E-Mail ist abgelaufen oder wurde schon benutzt – bitte unten „Passwort vergessen?“ erneut klicken.' : 'Anmeldung über den Link fehlgeschlagen (' + db.AUTH_ERROR + ').';
  const lf = box.querySelector('.linkfix');
  box.querySelector('[data-linkfix]').onclick = e => { e.preventDefault(); lf.hidden = !lf.hidden; if (!lf.hidden) lf.querySelector('input').focus(); };
  lf.querySelector('input').addEventListener('input', e => {
    const v = e.target.value.trim(), frag = v.includes('#') ? v.slice(v.indexOf('#') + 1) : '';
    if (/access_token=/.test(frag)) { err.style.color = 'var(--ok)'; err.textContent = 'Link erkannt – einen Moment …'; location.hash = frag; location.reload(); }
    else if (/error_code=otp_expired/.test(v)) { err.style.color = ''; err.textContent = 'Dieser Link ist abgelaufen oder wurde schon benutzt – bitte „Passwort vergessen?“ erneut klicken und den neuen Link verwenden.'; }
    else if (v.length > 20) { err.style.color = ''; err.textContent = 'In dieser Adresse fehlt „#access_token=…“. Bitte die Adresse der Fehlerseite kopieren, nachdem du den Link angeklickt hast.'; }
  });
  box.querySelector('[data-forgot]').onclick = async e => {
    e.preventDefault(); err.style.color = '';
    const email = form.email.value.trim();
    if (!email) { err.textContent = 'Bitte oben zuerst deine E-Mail-Adresse eintragen, dann erneut klicken.'; form.email.focus(); return; }
    try { await db.resetPassword(email); err.style.color = 'var(--ok)'; err.textContent = `Falls ein Konto zu ${email} existiert, kommt gleich eine E-Mail mit einem Link. Link anklicken → neues Passwort festlegen.`; }
    catch (x) { err.textContent = /rate|seconds/i.test(x.message) ? 'Zu viele Versuche – bitte in ein paar Minuten erneut.' : 'Fehler: ' + x.message; }
  };
  const showSetup = () => {
    const sb = box.querySelector('.setup'); sb.hidden = false;
    sb.innerHTML = `<b>Einmalige Einrichtung der Datenbank</b><ol><li><a target="_blank" rel="noopener" href="${esc(db.SQL_URL())}">SQL-Editor in Supabase öffnen</a> (dort einloggen)</li><li><button type="button" class="btn" data-copy>SQL kopieren</button> und im Editor einfügen</li><li>Auf <b>Run</b> klicken, dann hier erneut anmelden</li></ol>`;
    sb.querySelector('[data-copy]').onclick = async () => { await navigator.clipboard.writeText(db.SETUP_SQL + '\n\n' + db.SYNC_SQL); toast('SQL kopiert'); };
  };
  form.onsubmit = async e => {
    e.preventDefault(); err.textContent = ''; btn.disabled = true;
    try {
      if (mfaMode) { const r = await db.mfaLogin(form.code.value, form.merken.checked); if (r.fehler) toast('Gerät nicht gemerkt: ' + r.fehler, 'err'); else if (r.gemerkt) toast('✓ Dieses Gerät wird 90 Tage gemerkt'); aktiv(); box.hidden = true; document.getElementById('app').hidden = false; shell(); if (db.RECOVERY) newPassword(); return; }
      const email = form.email.value.trim(), pw = form.password.value;
      if (signup) {
        if (pw.length < 8) throw new Error('Passwort mindestens 8 Zeichen');
        const r = await db.signup(email, pw);
        if (r === 'confirm') { err.style.color = 'var(--ok)'; err.textContent = 'Bestätigungs-E-Mail gesendet – Link klicken, dann hier anmelden.'; setMode(false); btn.disabled = false; return; }
      } else if (await db.login(email, pw) === 'mfa') { form.password.value = ''; mfaStufe(); btn.disabled = false; return; }
      aktiv(); box.hidden = true; document.getElementById('app').hidden = false; shell();
    } catch (x) {
      err.style.color = ''; const m = x.message || String(x);
      if (/records|relation|schema cache|does not exist/i.test(m)) { err.textContent = 'Datenbank-Tabelle fehlt noch.'; showSetup(); }
      else err.textContent = /invalid login credentials/i.test(m) ? 'E-Mail oder Passwort falsch.' : (signup ? 'Registrierung fehlgeschlagen: ' : 'Anmeldung fehlgeschlagen: ') + m;
      btn.disabled = false;
    }
  };
  box.querySelector('[data-local]').onclick = () => { if (confirm('Cloud-Verbindung trennen und lokal arbeiten?')) { db.setCfg({ off: true }); location.reload(); } };
}
boot();
// App-Dateien fürs Öffnen ohne Netz (Daten laufen über den Gerätespeicher, siehe db.js)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Neue Fassung → lädt sich von selbst neu: beim Öffnen, beim Zurückkommen in die App oder nach 10 Min. Ruhe, nie mitten in einer Eingabe.
  // Noch nicht übertragene Änderungen liegen im Gerätespeicher (db.js) und bleiben dabei erhalten.
  const sw = navigator.serviceWorker, lief = !!sw.controller; let neu = false, beruehrt = 0, gefragt = Date.now();
  const wechseln = () => {
    const a = document.activeElement, eingabe = !!a && (a.matches('input, textarea, select') || a.isContentEditable);
    if (!neu || document.hidden || eingabe || document.querySelector('.modal-bg, .msheet-bg, .toast.mitaktion') || Date.now() - (+sessionStorage.getItem('kre-neu') || 0) < 120000) return;
    sessionStorage.setItem('kre-neu', Date.now()); location.reload();
  };
  ['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => { beruehrt = Date.now(); }, { passive: true, capture: true }));
  sw.addEventListener('controllerchange', () => { if (lief) { neu = true; if (!beruehrt) wechseln(); } });
  setInterval(() => { if (Date.now() - beruehrt > 600000) wechseln(); }, 60000);
  sw.register('sw.js').then(reg => document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    beruehrt = 0; setTimeout(() => { if (!beruehrt) wechseln(); }, 1200);   // kurz warten: das Antippen einer Mitteilung setzt erst die Seite
    if (Date.now() - gefragt > 900000) { gefragt = Date.now(); reg.update().catch(() => {}); }
  })).catch(e => console.warn('Service Worker', e));
  // alle beim Start geladenen App-Dateien merken lassen (Module, Logos) → nächstes Öffnen klappt auch ohne Netz
  navigator.serviceWorker.ready.then(r => setTimeout(() => r.active?.postMessage({ cache: [location.href.split('#')[0], ...performance.getEntriesByType('resource').map(e => e.name).filter(u => u.startsWith(location.origin))] }), 3000)).catch(() => {});
}
