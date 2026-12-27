// Mitteilungen aufs Handy (Web Push): Anmeldung dieses Geräts, Einstellungen und Test.
// Verschickt wird vom Server (supabase/functions/push, Datenbank-Teil in supabase/push.sql) – auch wenn das CRM geschlossen ist.
import * as db from './db.js';
import { html, raw, toast, esc, fmtDT } from './util.js';

export const STANDARD = { termine: true, anfragen: true, mails: true, aufgaben: true, morgens: true, morgensUm: '07:30', ruhe: true, ruheVon: '21:30', ruheBis: '07:00' };
export const optionen = () => ({ ...STANDARD, ...(db.settings().push || {}) });
const ua = navigator.userAgent, iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const alsApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const kann = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const geraeteName = () => (iOS ? (/iPad/.test(ua) || /Macintosh/.test(ua) ? 'iPad' : 'iPhone') : /Android/.test(ua) ? 'Android-Handy' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows-PC' : 'Computer') + (alsApp() ? '' : ' (Browser)');
const u8 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
async function rpc(fn, args = {}) { const sb = db.client(); if (!sb) throw new Error('nur in der Cloud'); const { data, error } = await sb.rpc(fn, args); if (error) throw Object.assign(new Error(error.message), { fehlt: /schema cache|not find|does not exist|PGRST202/i.test(error.message) }); return data; }
const abo = async () => { if (!kann()) return null; const r = await Promise.race([navigator.serviceWorker.ready, new Promise(x => setTimeout(() => x(null), 4000))]); return r ? r.pushManager.getSubscription() : null; };

let st = { geladen: false };
export async function laden() {
  try { const s = await rpc('push_status'), a = await abo(); st = { geladen: true, ...s, hier: !!a && s.geraete.some(g => a.endpoint.endsWith(g.kennung)), abo: a }; }
  catch (e) { st = { geladen: true, fehlt: !!e.fehlt, fehler: e.message, geraete: [] }; }
  return st;
}
async function anmelden() {
  if (await Notification.requestPermission() !== 'granted') throw new Error(iOS ? 'Nicht erlaubt. iPhone: Einstellungen → Mitteilungen → Keuerleber → „Mitteilungen erlauben“.' : 'Der Browser hat Mitteilungen blockiert. Bitte über das Schloss-Symbol neben der Adresse erlauben.');
  if (!st.oeffentlich) await laden(); if (!st.oeffentlich) throw new Error('Der Server ist noch nicht bereit – bitte in einer Minute noch einmal.');
  const reg = await navigator.serviceWorker.ready; let a = await reg.pushManager.getSubscription();
  if (a) { const k = a.options?.applicationServerKey; if (k && btoa(String.fromCharCode(...new Uint8Array(k))) !== btoa(String.fromCharCode(...u8(st.oeffentlich)))) { await a.unsubscribe(); a = null; } }
  a ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(st.oeffentlich) });
  const j = a.toJSON(); await rpc('push_anmelden', { p_endpoint: a.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_name: geraeteName() });
  try { localStorage.setItem('kre-push', '1'); } catch { /* egal */ }
  await rpc('push_test');
}
async function abmelden() { const a = await abo(); if (a) { await rpc('push_abmelden', { p_endpoint: a.endpoint }).catch(() => {}); await a.unsubscribe(); } try { localStorage.removeItem('kre-push'); } catch { /* egal */ } }
/** „Überall abmelden“: auch keine Mitteilungen mehr auf alten Geräten */
export const alleAbmelden = () => rpc('push_abmelden', { p_alle: true });

/** Beim Start: iOS/Chrome erneuern Anmeldungen manchmal – dann still nachmelden */
export async function auffrischen() {
  try { if (!localStorage.getItem('kre-push') || !db.isCloud() || !kann() || Notification.permission !== 'granted') return; await laden(); if (st.fehlt || st.fehler || st.hier || !st.oeffentlich) return;
    const reg = await navigator.serviceWorker.ready, a = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(st.oeffentlich) }), j = a.toJSON();
    await rpc('push_anmelden', { p_endpoint: a.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_name: geraeteName() }); } catch (e) { console.warn('Mitteilungen', e.message); }
}

const an = (k, t, sub, o) => html`<label class="push-z"><input type="checkbox" data-po="${k}" ${o[k] ? raw('checked') : ''}><span><b>${t}</b><small class="muted">${sub}</small></span></label>`;
export function karte() {
  const o = optionen(), std = db.settings().erinnerungStandard ?? 30;
  const oben = !db.isCloud() ? html`<p class="muted">Mitteilungen gibt es nur mit der Cloud-Anmeldung.</p>`
    : !st.geladen ? html`<p class="muted">Lade …</p>`
    : st.fehlt ? html`<p><b>Einmal einrichten:</b> Der Server-Teil fehlt noch.</p><ol class="steps"><li>Edge Function „push“ in Supabase bereitstellen (Quelltext: supabase/functions/push/index.ts).</li><li><a class="lnk" target="_blank" rel="noopener" href="${db.SQL_URL()}">SQL-Editor öffnen</a>, <button type="button" class="btn small" data-psql>SQL kopieren</button>, einfügen, „Run“.</li></ol>`
    : st.fehler ? html`<p class="bad">${st.fehler}</p>`
    : iOS && !alsApp() ? html`<div class="push-ios"><b>Am iPhone zuerst zum Home-Bildschirm hinzufügen</b><ol class="steps"><li>In Safari unten auf <b>Teilen</b> tippen (Quadrat mit Pfeil)</li><li><b>„Zum Home-Bildschirm“</b> wählen</li><li>Das CRM über das neue Symbol öffnen und hier <b>„Einschalten“</b> tippen</li></ol><small class="muted">Apple erlaubt Mitteilungen nur für Web-Apps auf dem Home-Bildschirm (ab iOS 16.4).</small></div>`
    : !kann() ? html`<p class="muted">Dieser Browser unterstützt keine Mitteilungen. Am iPhone geht es ab iOS 16.4, am Mac mit Safari oder Chrome.</p>`
    : st.hier ? html`<p class="push-an"><b>✓ Auf diesem Gerät eingeschaltet</b></p><div class="actions"><button type="button" class="btn" data-ptest>Test senden</button><button type="button" class="btn ghost" data-paus>Hier ausschalten</button></div>`
    : html`<button type="button" class="btn primary big" data-pan>🔔 Auf diesem Gerät einschalten</button>`;
  return html`<section class="card pushcard" id="push"><h2>🔔 Mitteilungen aufs Handy</h2><p class="muted small">Kommen auch, wenn das CRM geschlossen ist.</p>${oben}
    ${db.isCloud() && st.geladen && !st.fehlt ? html`<div class="push-liste">
      <label class="push-z"><input type="checkbox" data-po="termine" ${o.termine ? raw('checked') : ''}><span><b>Termine</b><small class="muted">Erinnerung vor Beginn – je Termin änderbar</small></span><select data-pstd aria-label="Standard-Erinnerung">${[[0, 'zum Beginn'], [10, '10 Min.'], [15, '15 Min.'], [30, '30 Min.'], [60, '1 Std.'], [120, '2 Std.'], [1440, '1 Tag']].map(([v, l]) => html`<option value="${v}" ${v === Number(std) ? raw('selected') : ''}>${l}${v ? ' vorher' : ''}</option>`)}</select></label>
      ${an('anfragen', 'Neue Anfragen', 'Website und Einsteiger-Check, sofort', o)}${an('mails', 'Neue E-Mails', 'Kunden und unbekannte Absender, keine Newsletter', o)}${an('aufgaben', 'Aufgaben mit Uhrzeit', 'genau zur eingestellten Zeit', o)}
      <label class="push-z"><input type="checkbox" data-po="morgens" ${o.morgens ? raw('checked') : ''}><span><b>Tagesüberblick</b><small class="muted">Termine und Aufgaben des Tages</small></span><input type="time" data-pz="morgensUm" value="${o.morgensUm}" aria-label="Uhrzeit"></label>
      <label class="push-z"><input type="checkbox" data-po="ruhe" ${o.ruhe ? raw('checked') : ''}><span><b>Nachtruhe für E-Mails</b><small class="muted">kommen gesammelt danach; Termine und Anfragen immer</small></span><span class="push-rz"><input type="time" data-pz="ruheVon" value="${o.ruheVon}" aria-label="Ruhe von">–<input type="time" data-pz="ruheBis" value="${o.ruheBis}" aria-label="Ruhe bis"></span></label></div>
      ${st.geraete.length ? html`<details class="push-ger"><summary class="muted">${st.geraete.length} Gerät${st.geraete.length > 1 ? 'e' : ''} angemeldet</summary>${st.geraete.map(g => html`<div class="kv"><span>${g.name || 'Gerät'}</span><b>${g.zuletzt ? 'zuletzt ' + fmtDT(g.zuletzt) : 'seit ' + fmtDT(g.erstellt)} <button type="button" class="mini" data-pweg="${g.id}" aria-label="Gerät entfernen">×</button></b></div>`)}</details>` : ''}` : ''}</section>`;
}
/** Karte in einen Platzhalter zeichnen und verdrahten */
export async function einbauen(box, neu = true) {
  if (!box) return; const malen = () => { box.innerHTML = karte().s; binden(); };
  const tun = async (b, f, ok) => { b.disabled = true; try { await f(); if (ok) toast(ok); } catch (e) { toast(e.message, 'err'); } await laden(); if (box.isConnected) malen(); };
  const binden = () => {
    const q = s => box.querySelector(s);
    q('[data-pan]')?.addEventListener('click', e => tun(e.currentTarget, anmelden, '✓ Eingeschaltet – gleich kommt eine Test-Mitteilung'));
    q('[data-paus]')?.addEventListener('click', e => tun(e.currentTarget, abmelden, 'Auf diesem Gerät ausgeschaltet'));
    q('[data-ptest]')?.addEventListener('click', e => tun(e.currentTarget, () => rpc('push_test'), 'Test ist unterwegs'));
    q('[data-psql]')?.addEventListener('click', async () => { try { const c = db.cfg(), sql = await (await fetch('../supabase/push.sql')).text(); await navigator.clipboard.writeText(sql.replace('null /*ANON*/', `'${c.key}'`).replaceAll('https://silkguwwkfwoqdfisfky.supabase.co', c.url)); toast('SQL kopiert'); } catch { toast('Konnte nicht kopiert werden', 'err'); } });
    box.querySelectorAll('[data-pweg]').forEach(b => b.onclick = () => tun(b, () => rpc('push_abmelden', { p_id: b.dataset.pweg }), 'Gerät entfernt'));
    const sp = async p => { await db.saveSettings({ ...db.settings(), push: { ...optionen(), ...p } }); toast('Gespeichert'); };
    box.querySelectorAll('[data-po]').forEach(i => i.onchange = () => sp({ [i.dataset.po]: i.checked }));
    box.querySelectorAll('[data-pz]').forEach(i => i.onchange = () => i.value && sp({ [i.dataset.pz]: i.value }));
    const s = q('[data-pstd]'); if (s) s.onchange = async () => { await db.saveSettings({ ...db.settings(), erinnerungStandard: Number(s.value) }); toast('Gespeichert'); };
  };
  malen(); if (neu && db.isCloud()) { await laden(); if (box.isConnected) malen(); }
}
