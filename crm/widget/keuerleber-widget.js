// Keuerleber CRM – Widget für den iPhone (App „Scriptable“), Home- und Sperrbildschirm
// KRE-WIDGET 20
// Zeigt den nächsten Termin mit laufendem Countdown, Aufgaben, neue Anfragen, neue Mails und offene Vorgänge.
// Die Szene lebt mit: Sonne oder Mond stehen dort, wo der Tag gerade ist, die Punkte auf dem Bogen sind deine Termine.
// Sicherheit: Dein Passwort wird NICHT gespeichert. Nach der einmaligen Anmeldung liegen nur ein Sitzungs-Schlüssel und der
// letzte Stand im iOS-Schlüsselbund. „Auf allen Geräten abmelden“ im CRM sperrt auch das Widget.
// Aktualisierung: holt sich neue Fassungen selbst von keuerleber-immobilien.de (siehe selbstUpdate).
const VERSION = 20;
const URL_ = 'https://silkguwwkfwoqdfisfky.supabase.co';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNpbGtndXd3a2Z3b3FkZmlzZmt5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE0ODQyNDQsImV4cCI6MjEwNzA2MDI0NH0.zetUJKtz6w4za2-M1yaEYPenE84ML0sPUXFS3DLaABA';
const SEITE = 'https://keuerleber-immobilien.de', CRM = SEITE + '/crm/#/';
const KC = 'keuerleber-crm-widget', KC_STAND = KC + '-stand';
const F = (h, a = 1) => new Color(h, a);
const GOLD = F('#d9b877'), TXT = F('#f6f0e4'), LEISE = F('#c9bda6'), ROT = F('#ff8f7a');
const SERIF = g => new Font('Baskerville-SemiBold', g), RUND = g => Font.boldRoundedSystemFont(g);

class AbmeldeFehler extends Error {}
async function api(path, { method = 'GET', body, token } = {}) {
  const r = new Request(URL_ + path); r.method = method; r.timeoutInterval = 15;
  r.headers = { apikey: KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || KEY) };
  if (body) r.body = JSON.stringify(body);
  const j = await r.loadJSON().catch(() => null), st = r.response && r.response.statusCode;
  if (st >= 400 || !j) { const m = (j && (j.msg || j.error_description || j.message)) || (st ? 'Fehler ' + st : 'kein Netz'); throw path.startsWith('/auth/') && st >= 400 && st < 429 ? new AbmeldeFehler(m) : new Error(m); }
  return j;
}
function speichern(s) { Keychain.set(KC, JSON.stringify({ refresh: s.refresh_token })); }
function vergessen() { for (const k of [KC, KC_STAND]) if (Keychain.contains(k)) Keychain.remove(k); }
async function sitzung() {
  if (!Keychain.contains(KC)) return null;
  const { refresh } = JSON.parse(Keychain.get(KC));
  const s = await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refresh } });
  speichern(s); return s.access_token;
}
async function eingabe(titel, text, felder) {
  const a = new Alert(); a.title = titel; a.message = text;
  felder.forEach(([ph, geheim]) => geheim ? a.addSecureTextField(ph) : a.addTextField(ph));
  a.addAction('Weiter'); a.addCancelAction('Abbrechen');
  if ((await a.presentAlert()) === -1) return null;
  return felder.map((_, i) => a.textFieldValue(i).trim());
}
async function anmelden() {
  const e = await eingabe('Keuerleber CRM', 'Einmal mit deinen CRM-Zugangsdaten anmelden. Das Passwort wird nicht gespeichert.', [['E-Mail', false], ['Passwort', true]]);
  if (!e) return false;
  let s = await api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: e[0], password: e[1] } });
  const f = ((s.user && s.user.factors) || []).find(x => x.status === 'verified');
  if (f) {   // Zwei-Faktor aktiv → Code aus der Authenticator-App
    const c = await eingabe('Bestätigungscode', '6-stelliger Code aus deiner Authenticator-App', [['123456', false]]);
    if (!c) return false;
    const ch = await api(`/auth/v1/factors/${f.id}/challenge`, { method: 'POST', token: s.access_token, body: {} });
    s = await api(`/auth/v1/factors/${f.id}/verify`, { method: 'POST', token: s.access_token, body: { challenge_id: ch.id, code: c[0] } });
  }
  speichern(s); return true;
}

// ---------- Daten ----------
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const plus = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const zeitpunkt = e => new Date(`${e.datum}T${e.start || '00:00'}:00`);
const kurz = t => (t || '').replace(/^(⚡|📞|📅|✓)\s*/u, '');
async function daten(token) {
  const heute = iso(new Date()), alle = async p => (await api('/rest/v1/records?' + p.replace(/>/g, '%3E'), { token }));
  const q = p => alle('select=data&' + p).then(r => r.map(x => x.data));
  const [tasks, events, deals, anfr, mails] = await Promise.all([
    q('collection=eq.tasks&or=(data->>done.is.null,data->>done.eq.false)'),
    q(`collection=eq.events&and=(data->>datum.gte.${heute},data->>datum.lte.${plus(7)})`),
    alle('select=b:data->>board,s:data->>stage&collection=eq.deals'),
    alle('select=id,c:data->>contactId&collection=in.(leads,anfragen)&data->>status=eq.neu'),
    alle('select=id&collection=eq.mails&data->>status=eq.neu'),
  ]);
  const ende = { akquise: ['Auftrag erhalten', 'Verloren'], vertrieb: ['Abgeschlossen', 'Absage'] };
  const faellig = tasks.filter(t => t.faellig && t.faellig <= heute).sort((a, b) => ((b.prio === 'hoch') - (a.prio === 'hoch')) || a.faellig.localeCompare(b.faellig));
  return {
    am: Date.now(), faellig: faellig.length, ueber: faellig.filter(t => t.faellig < heute).length,
    aufgaben: faellig.slice(0, 6).map(t => ({ titel: kurz(t.titel).slice(0, 80), alt: t.faellig < heute, zeit: t.zeit || '' })),
    termine: events.sort((a, b) => (a.datum + (a.start || '')).localeCompare(b.datum + (b.start || ''))).slice(0, 14).map(e => ({ id: e.id, titel: (e.titel || e.art || 'Termin').slice(0, 80), datum: e.datum, start: e.start || '', ende: e.ende || '', ort: (e.ort || '').slice(0, 60) })),
    anfragen: new Set(anfr.map(a => a.c || a.id)).size, mails: mails.length,
    offen: deals.filter(d => ende[d.b] && !ende[d.b].includes(d.s)).length,
  };
}
/** Was gilt genau jetzt? (auch richtig, wenn der letzte Stand schon etwas älter ist) */
function lage(D) {
  const jetzt = new Date(), heute = iso(jetzt), heutige = D.termine.filter(e => e.datum === heute), vorbei = e => (e.ende && e.ende >= e.start ? new Date(`${e.datum}T${e.ende}:00`) : new Date(zeitpunkt(e).getTime() + 36e5)) <= jetzt;
  const laeuft = heutige.find(e => e.start && zeitpunkt(e) <= jetzt && !vorbei(e)), kommt = D.termine.find(e => e.start && zeitpunkt(e) > jetzt);
  return { jetzt, heute, heutige, laeuft, kommt, vorbei };
}
const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'], MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const tagWort = d => d === plus(0) ? 'Heute' : d === plus(1) ? 'Morgen' : TAGE[new Date(d + 'T12:00:00').getDay()];
const tagKurz = d => TAGE[new Date(d + 'T12:00:00').getDay()].slice(0, 2);
const gruss = h => h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 18 ? 'Guten Tag' : 'Guten Abend';

// ---------- Szene: Himmel, Tagesbogen, Dächer von Hof ----------
const misch = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
const hex = c => '#' + c.map(x => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('');
//            Uhr   oben            Mitte           Horizont        Dächer          Licht in den Fenstern (0–1)
const HIMMEL = [[0, [15, 14, 17], [24, 21, 24], [48, 38, 32], [9, 8, 9], .35], [6, [24, 20, 22], [58, 41, 34], [138, 88, 50], [14, 11, 11], .5], [8.5, [48, 38, 28], [106, 76, 43], [200, 146, 76], [24, 19, 15], .1],
  [13, [56, 44, 30], [120, 90, 50], [216, 168, 94], [28, 22, 17], .06], [16, [46, 33, 26], [124, 78, 42], [224, 142, 66], [22, 16, 13], .3], [18, [29, 22, 25], [88, 50, 38], [186, 98, 50], [13, 10, 10], .75], [21, [17, 15, 18], [32, 26, 27], [66, 48, 36], [9, 8, 9], .7], [24, [15, 14, 17], [24, 21, 24], [48, 38, 32], [9, 8, 9], .35]];
function himmel(h) { const i = Math.max(1, HIMMEL.findIndex(x => x[0] >= h)), a = HIMMEL[i - 1], b = HIMMEL[i], t = (h - a[0]) / (b[0] - a[0]); return [1, 2, 3, 4].map(k => misch(a[k], b[k], t)).concat(a[5] + (b[5] - a[5]) * t); }
const VON = 6, BIS = 21;   // Tagesbogen
/** Sonnenauf- und -untergang in Hof (50,3° N, 11,9° O), auf wenige Minuten genau, Sommerzeit inklusive */
function sonne(d) {
  const n = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5), b = 2 * Math.PI * (n - 81) / 364, eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b), dek = 23.44 * Math.PI / 180 * Math.sin(2 * Math.PI * (n - 81) / 365), lat = 50.3 * Math.PI / 180;
  const halb = Math.acos((-0.0145 - Math.sin(lat) * Math.sin(dek)) / (Math.cos(lat) * Math.cos(dek))) * 12 / Math.PI, mittag = 12 - 11.9 / 15 - d.getTimezoneOffset() / 60 - eot / 60; return [mittag - halb, mittag + halb];
}
/** echte Uhrzeit → Uhrzeit in der Farbtabelle (Aufgang dort 7, Untergang 17.5) */
const farbzeit = (h, [a, u]) => h < a ? h / a * 7 : h < u ? 7 + (h - a) / (u - a) * 10.5 : 17.5 + (h - u) / (24 - u) * 6.5;
/** Größe des Widgets in Punkten, je nach iPhone; passt sie nicht genau, skaliert iOS das Bild */
function masse(fam) {
  const s = Device.screenSize(), H = Math.max(s.width, s.height);
  const T = [[926, 170, 364, 382], [896, 169, 360, 379], [844, 158, 338, 354], [812, 155, 329, 345], [736, 159, 348, 357], [667, 148, 321, 324], [0, 141, 292, 311]].find(x => H >= x[0]);
  return fam === 'small' ? [T[1], T[1]] : fam === 'large' ? [T[2], T[3]] : [T[2], T[1]];
}
function szene(fam, L) {
  const [W, H] = masse(fam), h = L.jetzt.getHours() + L.jetzt.getMinutes() / 60, [oben, mitte, unten, dach, licht] = himmel(farbzeit(h, sonne(L.jetzt)));
  const c = new DrawContext(); c.size = new Size(W, H); c.opaque = true; c.respectScreenScale = true;
  const boden = fam === 'large' ? H * (.41 + Math.max(0, 5 - (L.zeilen ?? 5)) * .05) : fam === 'small' ? H * .775 : H * .655;   // Fußlinie der Dächer
  const R = (x, y, w, hh, f, a = 1) => { c.setFillColor(F(f, a)); c.fillRect(new Rect(x, y, w, hh)); };
  const kreis = (x, y, r, f, a = 1) => { c.setFillColor(F(f, a)); c.fillEllipse(new Rect(x - r, y - r, 2 * r, 2 * r)); };
  const flaeche = (P, f, a = 1) => { const p = new Path(); p.move(new Point(...P[0])); P.slice(1).forEach(q => p.addLine(new Point(...q))); p.closeSubpath(); c.addPath(p); c.setFillColor(F(f, a)); c.fillPath(); };
  for (let y = 0; y < boden; y += 1) { const t = y / boden; R(0, y, W, 1.6, hex(t < .55 ? misch(oben, mitte, t / .55) : misch(mitte, unten, (t - .55) / .45))); }
  // Bogen des Tages rechts, darauf die Termine von heute
  const x0 = fam === 'small' ? W * .6 : W * .63, x1 = W * .95, y0 = boden - H * (fam === 'large' ? .09 : fam === 'small' ? .3 : .13), hoch = fam === 'large' ? H * .24 : fam === 'small' ? H * .3 : H * .37;
  const auf = u => { const t = Math.max(0, Math.min(1, (u - VON) / (BIS - VON))); return [x0 + (x1 - x0) * t, y0 - Math.sin(Math.PI * t) * hoch]; };
  const [auf0, unter0] = sonne(L.jetzt), tag = h >= auf0 && h <= unter0, [sx, sy] = h >= VON && h <= BIS ? auf(h) : [x0 + (x1 - x0) * .5, y0 - hoch], gr = fam === 'large' ? 1.15 : 1;
  for (let i = tag ? 14 : 7; i > 0; i--) kreis(sx, sy, 8 * gr + i * (tag ? 6.2 : 3.5) * gr, tag ? '#f0b862' : '#ecdcbc', tag ? .032 : .03);
  for (let i = 0; i <= 44; i++) { const [x, y] = auf(VON + (BIS - VON) * i / 44); kreis(x, y, .8, '#f3dfb6', .38); }
  if (tag) { kreis(sx, sy, 9 * gr, '#ffdf9e'); kreis(sx, sy, 6.5 * gr, '#fff0cd'); } else { const P = [], m = 8.5 * gr; for (let i = 0; i <= 24; i++) { const w = .6 + (Math.PI) * i / 24; P.push([sx + m * Math.cos(w), sy + m * Math.sin(w)]); }
    for (let i = 24; i >= 0; i--) { const w = Math.PI * i / 24, a = m * Math.cos(w), b = m * .42 * Math.sin(w); P.push([sx + a * Math.cos(.6) - b * Math.sin(.6), sy + a * Math.sin(.6) + b * Math.cos(.6)]); } flaeche(P, '#f2e7cf'); for (const [a, b, r] of [[.6, .16, .8], [.72, .3, .6], [.9, .12, .9], [.83, .4, .6], [.5, .26, .6], [.95, .33, .7], [.4, .1, .6]]) kreis(W * a, boden * b, r, '#f2e7cf', .75); }
  for (const e of L.heutige) if (e.start) { const [x, y] = auf(+e.start.slice(0, 2) + e.start.slice(3, 5) / 60), alt = L.vorbei(e); kreis(x, y, alt ? 2.4 : 4.4, hex(dach), alt ? .5 : .9); kreis(x, y, alt ? 1.8 : 3, alt ? '#bfa874' : '#ffffff'); }
  // Dächer: hintere Reihe, dann Altbauten mit Gauben und die zwei Türme von St. Michaelis
  const s = (fam === 'large' ? 1.12 : fam === 'small' ? .8 : 1) * W / (fam === 'small' ? 158 : 338), hint = hex(misch(dach, mitte, .4)), vorn = hex(dach), fl = '#ffcf7d';
  const B = (x, y) => [x * s, boden - y * s];
  const haus = (x, b, w, d, f, form) => { flaeche(form === 'flach' ? [B(x, 0), B(x, w), B(x + 5, w + d), B(x + b - 5, w + d), B(x + b, w), B(x + b, 0)] : [B(x, 0), B(x, w), B(x + b / 2, w + d), B(x + b, w), B(x + b, 0)], f); };
  const breit = W / s; for (let i = 0, x = -8; x < breit; i++) { const b = 26 + (i * 13) % 17, w = 15 + (i * 7) % 11; haus(x, b, w, 9 + (i * 5) % 7, hint, i % 3 ? 'spitz' : 'flach'); x += b - 1; }
  const turm = x => { haus(x, 9, 47, 0, vorn, 'spitz'); flaeche([B(x - 1, 46), B(x + 4.5, 73), B(x + 10, 46)], vorn); R(x * s + 3.4 * s, boden - 41 * s, 2.2 * s, 5 * s, fl, .25 + licht * .7); };
  const tx = breit * (fam === 'small' ? .7 : .8); haus(tx + 4, 20, 30, 11, vorn, 'spitz'); turm(tx); turm(tx + 19);
  for (let i = 0, x = -6; x < breit; i++) {
    const b = 30 + (i * 11) % 15, w = 13 + (i * 9) % 9, d = 9 + (i * 4) % 6, form = i % 2 ? 'flach' : 'spitz'; haus(x, b, w, d, vorn, form);
    R((x + b * .72) * s, boden - (w + d + 2) * s, 3 * s, 7 * s, vorn);   // Kamin
    const n = Math.floor((b - 6) / 7); for (let k = 0; k < n; k++) { const xx = (x + 5 + k * 7) * s; if (fam !== 'large' && xx < W * (fam === 'small' ? .66 : .6)) continue; const an = ((i * 31 + k * 17 + 7) % 10) / 10 < licht; R((x + 5 + k * 7) * s, boden - (w - 3) * s, 2.8 * s, 4.2 * s, an ? fl : '#ffffff', an ? .92 : .05); }
    if (form === 'flach' && (fam === 'large' || x * s > W * .6)) { const an = ((i * 7 + 3) % 10) / 10 < licht; R((x + b / 2 - 1.6) * s, boden - (w + d * .62) * s, 3.2 * s, 3.2 * s, an ? fl : '#ffffff', an ? .9 : .06); }
    x += b - 1;
  }
  for (let y = boden - .5; y < H; y += 1) R(0, y, W, 1.6, hex(misch(dach, [14, 12, 12], Math.min(1, (y - boden) / (H * .22)))));
  // ruhiger Grund hinter dem Text links
  const br = fam === 'small' ? W : W * .64; for (let x = 0; x < br; x += 2) R(x, 0, 2, boden, hex(dach), (fam === 'small' ? .34 : .5) * (1 - (x / br) ** 2));
  return c.getImage();
}

// ---------- Bausteine ----------
const text = (st, t, font, farbe = TXT, zeilen = 1) => { const x = st.addText(String(t)); x.font = font; x.textColor = farbe; x.lineLimit = zeilen; x.minimumScaleFactor = .8; return x; };
const zeichen = (st, name, g, farbe) => { const s = SFSymbol.named(name); if (!s) return; s.applySemiboldWeight(); const i = st.addImage(s.image); i.imageSize = new Size(g, g); i.tintColor = farbe; };
const reihe = (st, abstand = 0) => { const r = st.addStack(); r.centerAlignContent(); r.spacing = abstand; return r; };
/** Kachel: Symbol und Zahl, darunter das Wort. Ganze Kachel ist antippbar. */
function kachel(st, sym, wert, wort, ziel, { farbe = TXT, hell = false, breite } = {}) {
  const k = st.addStack(); k.layoutVertically(); k.cornerRadius = 15; k.url = CRM + ziel; k.setPadding(7, 10, 7, 8); k.size = new Size(breite, 46);
  k.backgroundColor = hell ? F('#d9b877', .24) : F('#fff3dc', .085);
  const z = reihe(k, 5); zeichen(z, sym, 13, hell ? GOLD : LEISE); text(z, wert, RUND(17), farbe); z.addSpacer();
  text(k, wort, Font.mediumSystemFont(10), LEISE);
}
function kacheln(w, D, fam) {
  const [W] = masse(fam), b = Math.floor((W - 28 - 21) / 4), r = w.addStack(); r.spacing = 7;
  kachel(r, 'checkmark.circle.fill', D.faellig, D.ueber ? `${D.ueber} überfällig` : 'Aufgaben', 'aufgaben', { breite: b, farbe: D.ueber ? ROT : TXT });
  kachel(r, 'flame.fill', D.anfragen, D.anfragen === 1 ? 'Anfrage' : 'Anfragen', 'anfragen', { breite: b, hell: D.anfragen > 0, farbe: D.anfragen ? GOLD : TXT });
  kachel(r, 'envelope.fill', D.mails, D.mails === 1 ? 'neue Mail' : 'neue Mails', 'posteingang', { breite: b });
  kachel(r, 'key.fill', D.offen, 'Vorgänge', 'pipeline', { breite: b });
}
/** Großer Block: laufender oder nächster Termin mit Countdown, sonst Gruß */
function held(st, L, fam) {
  const e = L.laeuft || L.kommt, klein = fam === 'small', [W] = masse(fam), max = klein ? W - 26 : Math.round(W * .58);
  if (!e || (e.datum !== L.heute && !klein)) {
    text(st, `${gruss(L.jetzt.getHours())}, Paul`, SERIF(24)); st.addSpacer(3);
    const z = st.addStack(); z.size = new Size(max, 0); text(z, e ? `${tagWort(e.datum)} ${e.start} · ${e.titel}` : 'Keine Termine in den nächsten 7 Tagen', Font.mediumSystemFont(12.5), LEISE, 2); z.addSpacer(); return;
  }
  const v = st.addStack(); v.layoutVertically(); v.url = CRM + 'kalender/' + encodeURIComponent(e.id);
  const o = v.addStack(); o.bottomAlignContent(); o.spacing = 7; text(o, e.start, SERIF(klein ? 31 : fam === 'large' ? 37 : 33), e === L.laeuft ? GOLD : TXT);
  const rest = v => { const x = v.addDate(zeitpunkt(e)); x.applyRelativeStyle(); x.font = Font.semiboldRoundedSystemFont(12); x.textColor = GOLD; x.lineLimit = 1; x.minimumScaleFactor = .7; };
  const bald = e !== L.laeuft && zeitpunkt(e) - L.jetzt < 12 * 36e5, u = klein ? v : o;
  if (!klein) { const p = o.addStack(); p.setPadding(0, 0, 6, 0); p.spacing = 3; if (bald) { text(p, 'in', Font.semiboldRoundedSystemFont(12), GOLD); rest(p); } else text(p, e === L.laeuft ? 'läuft gerade' : tagWort(e.datum), Font.semiboldRoundedSystemFont(12), GOLD); }
  else if (bald) { const p = u.addStack(); p.spacing = 3; text(p, 'in', Font.semiboldRoundedSystemFont(12), GOLD); rest(p); } else text(u, e === L.laeuft ? 'läuft gerade' : tagWort(e.datum), Font.semiboldRoundedSystemFont(12), GOLD);
  v.addSpacer(2); const z = v.addStack(); z.size = new Size(max, 0); text(z, e.titel, Font.semiboldSystemFont(klein ? 12.5 : 14), TXT, klein ? 2 : 1); z.addSpacer();
  if (e.ort && fam === 'large') { const r = reihe(v, 4); r.size = new Size(max, 0); zeichen(r, 'mappin.and.ellipse', 10, LEISE); text(r, e.ort, Font.systemFont(11), LEISE); r.addSpacer(); }
}
async function wappen() {
  try {
    const fm = FileManager.local(), p = fm.joinPath(fm.cacheDirectory(), 'kre-wappen.png'); if (fm.fileExists(p)) return fm.readImage(p);
    const b = await new Request(SEITE + '/logo/Wappen_gold_512px.png').loadImage(), c = new DrawContext(); c.size = new Size(35, 40); c.opaque = false; c.respectScreenScale = true; c.drawImageInRect(b, new Rect(0, 0, 35, 40)); const i = c.getImage(); fm.writeImage(p, i); return i;
  } catch (_) { return null; }
}
async function kopf(w, D, L, fam) {
  const r = reihe(w, 6), g = await wappen(); if (g) { const i = r.addImage(g); i.imageSize = new Size(16, 18.5); }
  const d = L.jetzt, t = `${TAGE[d.getDay()]}, ${d.getDate()}. ${MON[d.getMonth()]}`;
  text(r, fam === 'small' ? `${TAGE[d.getDay()].slice(0, 2)}, ${d.getDate()}. ${MON[d.getMonth()].slice(0, 3)}` : t, Font.semiboldSystemFont(11.5), LEISE); r.addSpacer();
  if (Date.now() - D.am > 45 * 60000) { zeichen(r, 'wifi.slash', 10, LEISE); text(r, 'Stand ' + new Date(D.am).toTimeString().slice(0, 5), Font.systemFont(10), LEISE); }
}

function sperrbildschirm(D, L, fam) {
  const w = new ListWidget(), e = L.laeuft || L.kommt, wann = e ? `${e.datum === L.heute ? '' : tagKurz(e.datum) + ' '}${e.start}` : ''; w.url = CRM + 'dashboard';
  if (fam === 'accessoryInline') { w.addText(e ? `${wann} ${e.titel}` : `${D.faellig} Aufgaben, ${D.anfragen} Anfragen`); return w; }
  w.addAccessoryWidgetBackground = fam === 'accessoryCircular';
  if (fam === 'accessoryCircular') { w.addSpacer(); const s = SFSymbol.named(D.anfragen ? 'flame.fill' : 'checkmark'), i = w.addImage(s.image); i.imageSize = new Size(15, 15); i.centerAlignImage(); const t = w.addText(String(D.anfragen || D.faellig)); t.font = RUND(20); t.centerAlignText(); w.addSpacer(); w.url = CRM + (D.anfragen ? 'anfragen' : 'aufgaben'); return w; }
  if (e) { const o = w.addStack(); o.spacing = 5; o.centerAlignContent(); const a = o.addText(wann); a.font = RUND(16); if (!L.laeuft && zeitpunkt(e) - L.jetzt < 12 * 36e5) { const x = o.addDate(zeitpunkt(e)); x.applyRelativeStyle(); x.font = Font.systemFont(11); x.lineLimit = 1; } const t = w.addText(e.titel); t.font = Font.semiboldSystemFont(13); t.lineLimit = 1; }
  else { const t = w.addText('Keine Termine'); t.font = RUND(15); }
  const u = w.addText(`${D.faellig} Aufgaben · ${D.anfragen} Anfragen`); u.font = Font.systemFont(11); u.lineLimit = 1; return w;
}

async function widget(D, fam) {
  const L = lage(D); if (/^accessory/.test(fam)) return sperrbildschirm(D, L, fam);
  const w = new ListWidget(); w.url = CRM + 'dashboard'; w.backgroundColor = F('#0e0c0c'); const nx = D.termine.filter(e => e !== L.laeuft && e !== (L.kommt && L.kommt.datum === L.heute && !L.laeuft ? L.kommt : null) && zeitpunkt(e) > L.jetzt).slice(0, 2); L.zeilen = Math.max(1, nx.length + Math.min(D.aufgaben.length, 5 - nx.length));
  w.backgroundImage = szene(fam, L); w.setPadding(13, 14, 14, 14);
  await kopf(w, D, L, fam);
  if (fam === 'small') {
    w.addSpacer(5); held(w, L, fam); w.addSpacer();
    const r = reihe(w, 4); for (const [s, n, f] of [['checkmark.circle.fill', D.faellig, D.ueber ? ROT : TXT], ['flame.fill', D.anfragen, D.anfragen ? GOLD : TXT], ['envelope.fill', D.mails, TXT]]) { r.addSpacer(); zeichen(r, s, 12, f === TXT ? LEISE : f); text(r, n, RUND(14), f); } r.addSpacer();
    return w;
  }
  w.addSpacer(fam === 'large' ? 12 : 4); held(w, L, fam); w.addSpacer();
  if (fam === 'large') {
    const kasten = w.addStack(); kasten.layoutVertically(); kasten.cornerRadius = 18; kasten.backgroundColor = F('#fff3dc', .07); kasten.setPadding(11, 13, 11, 13);     const naechste = nx, aufg = D.aufgaben.slice(0, 5 - naechste.length); kasten.spacing = 7.5 + Math.max(0, 5 - naechste.length - aufg.length) * 2.5;
    for (const e of naechste) { const r = reihe(kasten, 8); r.url = CRM + 'kalender/' + encodeURIComponent(e.id); const p = r.addStack(); p.size = new Size(68, 19); p.cornerRadius = 9.5; p.centerAlignContent(); p.backgroundColor = F('#d9b877', .22); text(p, `${e.datum === L.heute ? '' : tagKurz(e.datum) + ' '}${e.start || 'ganztags'}`, RUND(11.5), GOLD); text(r, e.titel, Font.mediumSystemFont(13)); r.addSpacer(); }
    for (const t of aufg) { const r = reihe(kasten, 8); r.url = CRM + 'aufgaben'; zeichen(r, t.alt ? 'exclamationmark.circle.fill' : 'circle', 14, t.alt ? ROT : GOLD); text(r, t.titel, Font.mediumSystemFont(13)); r.addSpacer(); if (t.zeit) text(r, t.zeit, RUND(11.5), LEISE); }
    if (!naechste.length && !aufg.length) { const r = reihe(kasten, 8); zeichen(r, 'sparkles', 15, GOLD); text(r, 'Alles erledigt', Font.mediumSystemFont(13)); r.addSpacer(); }
    w.addSpacer(8);
  }
  kacheln(w, D, fam);
  const naechst = L.kommt ? zeitpunkt(L.kommt).getTime() + 60000 : Infinity; w.refreshAfterDate = new Date(Math.min(Date.now() + 15 * 60000, naechst));
  return w;
}
async function hinweis(txt) {
  const w = new ListWidget(), fam = config.widgetFamily || 'medium'; w.url = 'scriptable:///run/' + encodeURIComponent(Script.name());
  if (/^accessory/.test(fam)) { w.addText(txt); return w; }
  w.backgroundImage = szene(fam, { jetzt: new Date(), heutige: [], vorbei: () => false }); w.setPadding(14, 15, 14, 15); const g = await wappen(); if (g) { const i = w.addImage(g); i.imageSize = new Size(21, 24); }
  w.addSpacer(8); text(w, 'Keuerleber CRM', SERIF(fam === 'small' ? 15 : 18)); w.addSpacer(2); text(w, txt, Font.mediumSystemFont(12), LEISE, 3); w.addSpacer(); return w;
}

/** Neue Fassung von der eigenen Website übernehmen (höchstens alle 6 Stunden; nur vollständige, höhere Fassungen) */
async function selbstUpdate() {
  try {
    const fm0 = FileManager.local(), merk = fm0.joinPath(fm0.cacheDirectory(), 'kre-widget-update'); if (fm0.fileExists(merk) && Date.now() - Number(fm0.readString(merk)) < 6 * 36e5) return;
    fm0.writeString(merk, String(Date.now()));
    const r = new Request(SEITE + '/crm/widget/keuerleber-widget.js?t=' + Date.now()); r.timeoutInterval = 8; const neu = await r.loadString();
    const v = Number((neu.match(/^\/\/ KRE-WIDGET (\d+)$/m) || [])[1]); if (r.response.statusCode !== 200 || !(v > VERSION) || !neu.trimEnd().endsWith('// KRE-ENDE')) return;
    const p = module.filename, fm = /Mobile Documents|iCloud/i.test(p) ? FileManager.iCloud() : FileManager.local(); fm.writeString(p, neu);
  } catch (_) { /* beim nächsten Mal */ }
}

// ---------- Ablauf ----------
let w, fam = config.widgetFamily || 'medium';
const letzter = () => { try { return JSON.parse(Keychain.get(KC_STAND)); } catch (_) { return null; } };
try {
  if (!config.runsInWidget) {
    if (Keychain.contains(KC)) {
      const a = new Alert(); a.title = 'Keuerleber CRM Widget'; ['Vorschau klein', 'Vorschau mittel', 'Vorschau groß', 'Neu anmelden'].forEach(x => a.addAction(x)); a.addDestructiveAction('Abmelden'); a.addCancelAction('Schließen');
      const i = await a.presentSheet(); if (i === -1) { Script.complete(); return; }
      if (i < 3) fam = ['small', 'medium', 'large'][i];
      if (i === 3) { vergessen(); await anmelden(); }
      if (i === 4) vergessen();
    } else if (!(await anmelden())) { Script.complete(); return; }
  }
  const token = await sitzung();
  if (token) { const D = await daten(token); Keychain.set(KC_STAND, JSON.stringify(D)); w = await widget(D, fam); } else w = await hinweis('Einmal antippen und anmelden');
} catch (e) {
  if (e instanceof AbmeldeFehler) { vergessen(); w = await hinweis('Bitte antippen und neu anmelden'); }
  else { const D = letzter(); w = D ? await widget(D, fam) : await hinweis('Gerade keine Verbindung. Ich versuche es gleich wieder.'); }   // kein Netz: letzten Stand zeigen
}
if (config.runsInWidget) Script.setWidget(w); else await (fam === 'small' ? w.presentSmall() : fam === 'large' ? w.presentLarge() : w.presentMedium());
await selbstUpdate();
Script.complete();
// KRE-ENDE
