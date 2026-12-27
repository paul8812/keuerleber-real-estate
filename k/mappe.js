// Kundenseite: Finanzierungsmappe in fünf Schritten. Fragen, Dokumentliste und PDF kommen aus /crm/js/mappe/fragen.js.
// Der Entwurf (nur Text, keine Dateien) bleibt bis zum Absenden auf dem Gerät; Dateien gehen sofort einzeln hoch.
import { label, SCHRITTE, FELDER, WEITERES, KEINE_BERATUNG, sichtbar, pruefe, offen, wert, sauber, docStand, zaehle, RICHTIG, EINWILLIGUNG, DATENSCHUTZ, pdf, pdfName } from '/crm/js/mappe/fragen.js';
import { h, api, token, vorschau, setze, meldung, groesse, kontaktKarte } from './basis.js';

const ENTWURF = 'kre-mappe-' + token.slice(0, 16), MAX = 20 * 1048576, NAMEN = [...SCHRITTE.map(s => s.titel), 'Unterlagen', 'Prüfen und senden'];
const TYP = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp' };
const typVon = f => Object.values(TYP).includes(f.type) ? f.type : f.type && !/octet-stream|heic|heif/.test(f.type) ? '' : TYP[(f.name.split('.').pop() || '').toLowerCase()] || '';
let D, d, dateien, firma, laeuft = [], kette = Promise.resolve(), schritt = 0, fertig = false;

const fehlerText = e => e.status === 410 ? 'Dieser Link ist inzwischen abgelaufen. Melden Sie sich bitte kurz bei uns, dann schalten wir ihn wieder frei.' : e.status === 404 && e.message === 'unbekannt' ? 'Dieser Link ist nicht mehr gültig. Melden Sie sich bitte kurz bei uns.' : e.message;
const merken = () => { if (!vorschau) try { localStorage.setItem(ENTWURF, JSON.stringify({ d, schritt })); } catch { /* privater Modus */ } };
const vergessen = () => { try { localStorage.removeItem(ENTWURF); } catch { /* egal */ } };

// ---------------------------------------------------------------- Dateien
/** Fotos auf höchstens 2200 Pixel verkleinern (dabei fallen auch Ortsdaten weg); was der Browser nicht lesen kann (HEIC), geht unverändert durch */
async function klein(f, typ) {
  if (typ === 'application/pdf') return { blob: f, typ };
  try {
    const b = await createImageBitmap(f), s = Math.min(1, 2200 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * s); c.height = Math.round(b.height * s);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); b.close?.();
    const j = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.84)); if (j) return { blob: j, typ: 'image/jpeg' };
  } catch { /* nicht lesbar */ }
  return { blob: f, typ };
}
const schicke = (url, blob, typ, melde) => new Promise((ok, nein) => {
  const x = new XMLHttpRequest(), aus = () => nein(new Error('Die Verbindung wurde unterbrochen. Bitte noch einmal versuchen.')); x.open('PUT', url); x.setRequestHeader('content-type', typ);
  x.upload.onprogress = e => e.lengthComputable && melde(e.loaded / e.total); x.onload = () => x.status < 300 ? ok() : nein(new Error('Das Hochladen hat nicht geklappt. Bitte noch einmal versuchen.')); x.onerror = aus; x.ontimeout = aus; x.timeout = 300000; x.send(blob);
});
async function lade(a) {
  a.fehler = ''; a.anteil = 0; zeichneDateien();
  try {
    const { blob, typ } = await klein(a.f, a.typ); if (blob.size > MAX) { a.endgueltig = true; throw new Error('Diese Datei ist größer als 20 MB. Bitte eine kleinere Fassung wählen.'); }
    const r = await api('hochladen', { key: a.key, name: typ === 'image/jpeg' ? a.f.name.replace(/\.[a-z0-9]+$/i, '') + '.jpg' : a.f.name, typ, groesse: blob.size });
    await schicke(r.url, blob, typ, w => { a.anteil = w; a.balken?.style.setProperty('width', Math.round(w * 100) + '%'); });
    dateien = (await api('hochgeladen', { id: r.id })).dateien; laeuft = laeuft.filter(x => x !== a);
  } catch (e) { a.fehler = fehlerText(e); }
  zeichneDateien();
}
// nacheinander: der Server schreibt je Mappe einen gemeinsamen Datensatz
const reihe = f => (kette = kette.then(f, f));
function waehle(key, files) {
  for (const f of files) { const typ = typVon(f), a = { f, key, typ, fehler: '', anteil: 0 }; laeuft.push(a);
    if (vorschau) { a.fehler = 'In der Vorschau wird nichts gespeichert.'; a.endgueltig = true; } else if (!typ) { a.fehler = 'Bitte nur PDF oder Fotos auswählen.'; a.endgueltig = true; } else if (!f.size) { a.fehler = 'Diese Datei ist leer.'; a.endgueltig = true; } else if (typ === 'application/pdf' && f.size > MAX) { a.fehler = 'Diese Datei ist größer als 20 MB. Bitte eine kleinere Fassung wählen.'; a.endgueltig = true; } else reihe(() => lade(a)); }
  zeichneDateien();
}
const arbeitet = () => laeuft.some(a => !a.fehler);
window.addEventListener('beforeunload', e => { if (arbeitet()) e.preventDefault(); });
let zeichneDateien = () => {};
function dokListe() {
  const box = h('div.m-doks'), fach = x => {
    const s = docStand(x, dateien), F = dateien.filter(f => f.key === x.key || (x.key === 'weiteres' && !D.liste.some(y => y.key === f.key))), A = laeuft.filter(a => a.key === x.key), ok = s === 'da' || s === 'liegt' || (x.key === 'weiteres' && F.length);
    const wahl = h('input', { type: 'file', multiple: true, accept: 'image/*,application/pdf', 'aria-label': x.name + ' auswählen' }); wahl.onchange = () => { waehle(x.key, [...wahl.files]); wahl.value = ''; };
    return h('section.m-dok' + (ok ? '.ok' : ''), { 'data-key': x.key },
      h('div.m-dk', {}, h('span.m-st', { 'aria-hidden': 'true' }, ok ? '✓' : ''), h('div', {}, h('h3', {}, x.name), s === 'liegt' ? h('p.m-gut', {}, 'Liegt uns bereits vor.') : s === 'nochmal' ? h('p.m-ach', {}, 'Bitte noch einmal hochladen, die letzte Fassung war unvollständig oder schlecht lesbar.') : null, x.hinweis && s !== 'liegt' ? h('p', {}, x.hinweis) : null)),
      F.map(f => { const b = h('button', { type: 'button', 'aria-label': f.name + ' entfernen' }, 'Entfernen'); b.onclick = () => { b.disabled = true; b.textContent = '…'; reihe(async () => { try { dateien = (await api('dateiweg', { id: f.id })).dateien; zeichneDateien(); } catch (e) { b.disabled = false; b.textContent = 'Entfernen'; b.closest('.m-datei').after(meldung(fehlerText(e))); } }); }; return h('div.m-datei', {}, h('span', {}, f.name, h('small', {}, groesse(f.groesse))), b); }),
      A.map(a => { const weg = h('button', { type: 'button' }, 'Verwerfen'); weg.onclick = () => { laeuft = laeuft.filter(y => y !== a); zeichneDateien(); }; const neu = h('button', { type: 'button' }, 'Noch einmal'); neu.onclick = () => { a.fehler = ''; a.anteil = 0; reihe(() => lade(a)); zeichneDateien(); }; a.balken = h('i'); a.balken.style.setProperty('width', Math.round(a.anteil * 100) + '%');
        return h('div.m-datei' + (a.fehler ? '.schief' : ''), {}, h('span', {}, a.f.name, a.fehler ? h('small', { role: 'alert' }, a.fehler) : h('small', {}, 'Wird hochgeladen'), a.fehler ? null : h('div.m-lauf', {}, a.balken)), a.fehler && !a.endgueltig ? neu : null, a.fehler ? weg : null); }),
      s === 'liegt' ? null : h('label.btn.m-plus', {}, wahl, F.length ? 'Weitere Seite oder Datei' : 'Foto oder PDF hinzufügen'));
  };
  zeichneDateien = () => { if (!box.isConnected && box.childNodes.length) return; const fokus = document.activeElement?.closest?.('.m-dok')?.dataset.key; box.replaceChildren(...[...D.liste, WEITERES].map(fach)); if (fokus) box.querySelector(`[data-key="${CSS.escape(fokus)}"] input`)?.focus({ preventScroll: true }); box.dispatchEvent(new Event('stand')); };
  zeichneDateien(); return box;
}

// ---------------------------------------------------------------- Fragen
function feld(f, neu) {
  const id = 'f-' + f.k, fehler = h('small.m-fehl', { id: id + '-e' }), stern = f.pflicht ? null : h('em.m-frei', {}, ' freiwillig');
  const set = w => { d[f.k] = w; merken(); zeig(); }, zeig = () => { if (!el.classList.contains('fehler')) return; const t = pruefe(f, d); fehler.textContent = t; el.classList.toggle('fehler', !!t); };
  let el;
  if (f.typ === 'jn' || f.typ === 'karten') {
    const opt = f.typ === 'jn' ? [['ja', 'Ja'], ['nein', 'Nein']] : f.opt;
    el = h('fieldset.f.breit', { 'data-k': f.k }, h('legend', {}, f.l), h('div.jn' + (f.typ === 'karten' ? '.m-karten' : ''), {}, opt.map(([w, t]) => h('label', {}, h('input', { type: 'radio', name: f.k, value: w, checked: d[f.k] === w, onchange: () => { set(w); neu(); } }), t))), fehler);
  } else {
    const e = f.typ === 'wahl' ? h('select', { id, onchange: x => set(x.target.value) }, h('option', { value: '' }, 'Bitte wählen'), f.opt.map(o => h('option', { value: o, selected: d[f.k] === o }, o)))
      : h('input', { id, type: { datum: 'date', tel: 'tel', email: 'email' }[f.typ] || 'text', inputMode: f.im || { zahl: 'numeric', euro: 'decimal' }[f.typ] || null, value: d[f.k] || '', placeholder: f.ph || '', autocomplete: f.ac || 'off', oninput: x => set(x.target.value) });
    e.setAttribute('aria-describedby', id + '-e');
    el = h('label.f' + (f.breit ? '.breit' : ''), { 'data-k': f.k, for: id }, h('span', {}, f.l, stern), f.typ === 'euro' ? h('div.m-euro', {}, e, h('b', { 'aria-hidden': 'true' }, '€')) : e, fehler);
  }
  return el;
}
function formular(s) {
  const alle = []; const neu = () => alle.forEach(([x, el]) => { el.hidden = !sichtbar(x, d); });
  const box = h('div', {}, s.hinweis ? h('p.muted', {}, s.hinweis) : null, s.gruppen.map(g => { const r = h('div.raster', {}, g.felder.map(f => { const el = feld(f, neu); alle.push([f, el]); return el; })), el = h('div.m-gr', {}, g.titel ? h('h3', {}, g.titel) : null, g.hinweis ? h('p.muted.klein', {}, g.hinweis) : null, r); alle.push([g, el]); return el; }));
  neu(); return box;
}
const zeigFehler = L => { for (const [f, t] of L) { const el = document.querySelector(`[data-k="${f.k}"]`); if (!el) continue; el.classList.add('fehler'); el.querySelector('.m-fehl').textContent = t; } const e = document.querySelector('.f.fehler'); e?.scrollIntoView({ behavior: 'smooth', block: 'center' }); e?.querySelector('input,select')?.focus({ preventScroll: true }); };

// ---------------------------------------------------------------- Ablauf
const kopfzeile = () => [h('p.ueber', {}, 'Finanzierungsmappe'), D.objekt?.titel ? h('p.muted', {}, [D.objekt.titel, D.objekt.adresse].filter(Boolean).join(', ')) : null, vorschau ? h('p.m-vor', {}, 'Vorschau. Hier wird nichts gespeichert.') : null];
function gehe(n, merk = true) { schritt = Math.max(0, Math.min(NAMEN.length - 1, n)); if (merk) history.pushState({ m: schritt }, ''); if (!fertig) merken(); zeige(); }
window.addEventListener('popstate', e => { if (!D) return; if (fertig && !(e.state && 'm' in e.state)) return danke(false); if (e.state && 'm' in e.state) { schritt = e.state.m; zeige(); } });
function zeige() {
  const s = SCHRITTE[schritt], letzte = schritt === NAMEN.length - 1, inhalt = s ? formular(s) : letzte ? pruefen() : unterlagen();
  const vor = letzte ? null : h('button.btn.haupt', { type: 'submit' }, 'Weiter'), zurueck = schritt ? h('button.btn', { type: 'button', onclick: () => gehe(schritt - 1) }, 'Zurück') : null;
  const form = h('form.m-form', { novalidate: true, onsubmit: e => { e.preventDefault(); if (letzte) return; if (s) { const F = offen(s, d); if (F.length) return zeigFehler(F); } gehe(schritt + 1); } }, inhalt, letzte ? null : h('div.m-fuss', {}, zurueck, vor));
  setze(kopfzeile(), h('div.m-weg', { role: 'img', 'aria-label': `Schritt ${schritt + 1} von ${NAMEN.length}` }, NAMEN.map((_, i) => h('i' + (i <= schritt ? '.an' : '')))), h('p.m-nr', {}, `Schritt ${schritt + 1} von ${NAMEN.length}`), h('h1', { tabIndex: -1 }, NAMEN[schritt]),
    schritt === 0 ? h('p.m-ein', {}, 'Etwa 5 Minuten für die Fragen, dann die Unterlagen. Sie können jederzeit unterbrechen. Ihre Eingaben bleiben bis zum Absenden auf diesem Gerät.') : null, form,
    schritt === 0 ? h('details.m-ds', {}, h('summary', {}, 'Was mit Ihren Daten passiert'), DATENSCHUTZ(firma).map(t => h('p', {}, t)), h('p', {}, h('a', { href: '/#datenschutz', target: '_blank', rel: 'noopener' }, 'Datenschutzerklärung')), h('button.m-link', { type: 'button', onclick: () => { vergessen(); location.reload(); } }, 'Eingaben auf diesem Gerät löschen')) : null, schritt === 0 ? kontaktKarte(D) : null);
}
const unterlagen = () => h('div', {}, h('p.muted', {}, 'Ein Foto vom Handy reicht, wenn alles gut lesbar ist. Was gerade fehlt, reichen Sie später über denselben Link nach. Weitergegeben wird erst etwas, wenn Sie am Ende zustimmen.'), dokListe());
function pruefen() {
  const hin = h('div'), zwei = d.zweite === 'ja', haken = (k, t) => { const e = h('input', { type: 'checkbox', onchange: () => { if (e.checked) { el.classList.remove('fehler'); hin.replaceChildren(); } } }), el = h('label.haken-zeile', { 'data-h': k }, e, h('span', {}, t)); return { e, el }; }, text = EINWILLIGUNG(firma, zwei), a = haken('richtig', RICHTIG(zwei)), b = haken('einwilligung', text);
  const nach = h('textarea', { rows: 3, id: 'm-nach', oninput: e => { d.nachricht = e.target.value; merken(); } }, d.nachricht || ''), senden = h('button.btn.haupt', { type: 'button' }, 'Angaben senden'), z = zaehle(D.liste, dateien);
  senden.onclick = async () => {
    hin.replaceChildren(); for (const x of [a, b]) x.el.classList.toggle('fehler', !x.e.checked);
    for (let i = 0; i < SCHRITTE.length; i++) { const F = offen(SCHRITTE[i], d); if (F.length) { gehe(i); zeigFehler(F); return; } }
    if (!a.e.checked || !b.e.checked) { hin.append(meldung('Bitte bestätigen Sie beide Erklärungen.')); return; }
    if (arbeitet()) { hin.append(meldung('Es wird noch eine Datei hochgeladen. Bitte einen Moment warten.')); return; }
    if (vorschau) { hin.append(meldung('In der Vorschau wird nichts gespeichert.')); return; }
    senden.disabled = true; senden.textContent = 'Wird gesendet …';
    const daten = { ...sauber(d), ...(String(d.nachricht || '').trim() ? { nachricht: d.nachricht.trim() } : {}), richtig: true, einwilligung: true, einwilligungText: text };
    try { const r = await api('mappe', { daten }); D.antwort = daten; D.eingereicht = r.eingereicht; vergessen(); history.pushState(null, ''); danke(true); }
    catch (e) { senden.disabled = false; senden.textContent = 'Angaben senden'; hin.append(meldung(fehlerText(e))); }
  };
  return h('div', {}, SCHRITTE.map((s, i) => h('section.m-blick', {}, h('div', {}, h('h3', {}, s.titel), h('button.m-link', { type: 'button', onclick: () => gehe(i), 'aria-label': s.titel + ' ändern' }, 'Ändern')),
      h('dl', {}, FELDER.filter(f => s.gruppen.some(g => sichtbar(g, d) && g.felder.includes(f)) && sichtbar(f, d) && wert(f, d)).flatMap(f => [h('dt', {}, label(f)), h('dd', {}, wert(f, d))])))),
    h('section.m-blick', {}, h('div', {}, h('h3', {}, 'Unterlagen'), h('button.m-link', { type: 'button', onclick: () => gehe(3) }, 'Ändern')), h('p.muted', {}, z.fehlend.length ? `${z.da} von ${z.von} sind da. Den Rest können Sie später nachreichen.` : 'Alles da.')),
    h('label.f.m-nach', { for: 'm-nach' }, h('span', {}, 'Möchten Sie uns noch etwas sagen?', h('em.m-frei', {}, ' freiwillig')), nach), a.el, b.el, hin, h('div.m-fuss', {}, h('button.btn', { type: 'button', onclick: () => gehe(3) }, 'Zurück'), senden), h('p.muted.klein', {}, KEINE_BERATUNG));
}
async function alsPdf(knopf) {
  const alt = knopf.textContent; knopf.disabled = true; knopf.textContent = 'PDF wird erstellt …';
  try {
    if (!window.jspdf) await new Promise((ok, nein) => { const s = document.createElement('script'); s.src = '/crm/vendor/jspdf.umd.min.js'; s.onload = ok; s.onerror = () => nein(new Error('Das PDF konnte nicht erstellt werden.')); document.head.append(s); });
    const S = { da: 'hochgeladen', liegt: 'liegt vor' }; pdf(window.jspdf.jsPDF, D.antwort, { objekt: D.objekt, absender: D.absender, eingereicht: D.eingereicht, unterlagen: D.liste.map(x => ({ name: x.name, status: S[docStand(x, dateien)] || 'fehlt noch' })) }).save(pdfName(D.antwort));
  } catch (e) { knopf.after(meldung(e.message)); }
  knopf.disabled = false; knopf.textContent = alt;
}
function danke(neu) {
  fertig = true; const stand = h('p', { 'aria-live': 'polite' }), L = dokListe(), zeig = () => { const n = zaehle(D.liste, dateien).fehlend.length; stand.textContent = n ? `Es ${n === 1 ? 'fehlt noch 1 Unterlage' : `fehlen noch ${n} Unterlagen`}. Sie können ${n === 1 ? 'sie' : 'alles'} jederzeit hier nachreichen. Neue Dateien sind sofort bei uns.` : 'Ihre Unterlagen sind vollständig. Wir melden uns bei Ihnen.'; }; L.addEventListener('stand', zeig); zeig();
  const p = h('button.btn', { type: 'button' }, 'Meine Angaben als PDF'); p.onclick = () => alsPdf(p);
  setze(kopfzeile(), h('h1', {}, neu ? 'Vielen Dank!' : 'Ihre Mappe'), h('div.karte', {}, h('div.ok-kopf', {}, h('span.haken', { 'aria-hidden': 'true' }, '✓'), h('div', {}, h('h2', {}, 'Ihre Angaben sind angekommen'), h('p.muted', {}, 'Gesendet am ' + new Date(D.eingereicht).toLocaleDateString('de-DE')))), h('div.m-stand', {}, stand), h('div.reihe', {}, p, h('button.btn', { type: 'button', onclick: () => gehe(0) }, 'Angaben ändern'))),
    h('h2.m-h2', {}, 'Ihre Unterlagen'), L, h('p.muted.klein.m-wid', {}, 'Sie möchten Ihre Einwilligung widerrufen oder alles löschen lassen? Eine kurze Nachricht an uns genügt.'), kontaktKarte(D));
}
export function mappe(daten) {
  D = { ...daten, liste: Array.isArray(daten.liste) ? daten.liste : [] }; dateien = D.dateien || []; firma = D.absender?.firma || 'Keuerleber Immobilien';
  const v = D.vorgabe || {}, teile = String(v.name || '').trim().split(/\s+/).filter(x => !/^(herr|frau|firma)$/i.test(x)), s = p => D.liste.find(x => x.person === p && x.situ)?.situ || '';
  const start = { vorname: teile.length > 1 ? teile.slice(0, -1).join(' ') : '', nachname: teile[teile.length - 1] || '', email: v.email || '', tel: v.tel || '', situ: s(1), ...(s(2) ? { zweite: 'ja', situ2: s(2) } : {}) };
  let e = {}; if (!vorschau) try { e = JSON.parse(localStorage.getItem(ENTWURF) || '{}') || {}; } catch { /* kein Entwurf */ }
  const { richtig, einwilligung, einwilligungText, ...antwort } = D.antwort || {}; void [richtig, einwilligung, einwilligungText];
  d = { ...start, ...antwort, ...(e.d || {}) }; if (D.eingereicht) return danke(false);
  schritt = Math.max(0, Math.min(NAMEN.length - 1, Number(e.schritt) || 0)); history.replaceState({ m: schritt }, ''); zeige();
}
