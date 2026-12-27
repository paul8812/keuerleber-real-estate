// Ein Satz genügt: „Hat angerufen, will Samstag 14 Uhr besichtigen, Montag nachfassen“ → Eintrag im Verlauf, Termin, Aufgabe,
// Telefonnummer/Budget und Stufe. Läuft ohne KI und ohne Netz. Vor dem Speichern zeigt die Vorschau, was passiert; alles hat ein „Rückgängig“.
// Verschickt wird nie etwas.
import * as db from './db.js';
import { html, raw, today, addDays, fmtDate, fullName, toast } from './util.js';
import { PIPELINES, sl } from './consts.js';
import * as boards from './boards.js';
import { datumZeit, findeKontakt, findeObjekte } from './termine/sprache.js';
import { hhmm, minuten, dauerFuer, tagKurz, uhr } from './termine/zeit.js';
import { sicher, telKern } from './abgleich.js';
import { parseAnfrage, schnellerfassung } from './schnellerfassung.js';
import { verschieben } from './board/logik.js';
import { anlegen, wahl } from './kontakte/daten.js';
import { kontaktSpeichern, wegLabel, wegIcon } from './kontakt.js';
import { besichtigt } from './automation.js';
import { adresse } from './ui.js';

const TERMIN = [['Besichtigung', /besichtig\w*|anschauen|ansehen|wohnung zeigen/i], ['Notartermin', /notar\w*/i], ['Beratungsgespräch', /beratung\w*|erstgespräch|kennenlern\w*/i], ['Übergabe', /übergabe/i], ['Telefonat', /telefontermin|telefonat|telefonieren/i], ['Sonstiges', /termin|treffen(?! war)|vorbeikommen|kommt vorbei/i]];
const TUN = /\b(an|zurück)?rufen|\banruf(?=\s*(am|um|$))|nachfass\w*|nachhaken|nachfrag\w*|zuschick\w*|schicken|senden|erinner\w*|melden|rückruf\w*|vorbereiten|klären|besorgen|prüfen|bestellen|fragen/i;
const WARTET = /(?<!\p{L})(meldet sich|melden sich|sagt bescheid|gibt bescheid|gibt rückmeldung|entscheidet|überlegt|schickt|bringt|reicht .* nach|spricht mit)(?!\p{L})/iu;
const NICHT_DA = /nicht erreicht|niemand erreicht|geht nicht (ran|dran)|ging nicht (ran|dran)|mailbox|besetzt/i, KEIN = /kein(e)? interesse|sagt ab\b|hat abgesagt|springt ab|abgesprungen|hat sich erledigt|nimmt (sie|die wohnung|es) nicht/i;
const VORBEI = /\b(war|waren|hatte|hatten|hat|habe|haben|gesprochen|telefoniert|wurde|gestern|vorhin|eben|gerade)\b/i;
const ARTEN = [['anruf', /telefoniert|angerufen|am telefon|hat angerufen|rief an|gesprochen/i], ['whatsapp', /whats ?app|geschrieben/i], ['besichtigung', /besichtigt|besichtigung (war|ist gut|lief)|hat sich .* angeschaut/i], ['meeting', /getroffen|treffen war|war (da|hier|im büro)/i], ['email', /e-?mail|gemailt/i]];
const gross = s => s ? s[0].toUpperCase() + s.slice(1) : '';
const sauber = s => s.replace(/^[\s,;:.–-]+|[\s,;:.–-]+$/g, '').replace(/^(und|dann|danach|bitte|er|sie|ich|wir)\s+/i, '').replace(/^(will|möchte|muss|soll|sollen|müssen)\s+/i, '').trim();

/** Satz in Sinn-Teile zerlegen; an „und“/Komma nur, wenn dahinter etwas Eigenes mit Zeitangabe oder Tätigkeit steht */
function teile(t) {
  const L = []; const eigen = s => { const z = datumZeit(s); return !!(z.datum || z.start) || WARTET.test(s) || KEIN.test(s) || NICHT_DA.test(s); }, tut = s => eigen(s) || TUN.test(s) || VORBEI.test(s);
  for (const satz of t.split(/(?<!\b(?:Hr|Fr|Dr|Nr|Str|str|ca|z|B|bzw|Tel))(?<!\d)[.!?](?=\s|$)|[;\n]+/)) {
    let rest = ''; for (const s of satz.split(/(,\s+|\s+und\s+|\s+dann\s+)/i)) {
      if (/^(,\s+|\s+und\s+|\s+dann\s+)$/i.test(s)) { rest += s; continue; }
      const vor = rest.replace(/(,\s+|\s+und\s+|\s+dann\s+)$/i, '');
      if (vor && (eigen(s) || TUN.test(s)) && tut(vor)) { L.push(vor); rest = s; } else rest += s;
    } if (rest.trim()) L.push(rest);
  }
  return L.map(s => s.trim()).filter(Boolean);
}

/** Was steckt in dem Satz? kontakt: bekannte Person (sonst wird sie im Text gesucht) */
export function deute(text, kontakt = null) {
  const roh = String(text || '').trim(), r = { text: roh, kontakt, moeglich: [], neu: null, plan: [] }; if (!roh) return r;
  const a = parseAnfrage(roh); let t = roh;
  if (a.email) t = t.split(a.email).join(' '); if (a.tel) t = t.split(a.tel).join(' ');
  t = t.replace(/\b(tel(efon)?(nummer)?|nummer|handy(nummer)?|mobil(nummer)?|e-?mail(-?adresse)?)\s*(ist|lautet|:)?\s*(?=[,.;]|\s*$)/gi, ' ').replace(/[ \t]{2,}/g, ' ').trim();
  if (!r.kontakt) {
    r.kontakt = sicher({ email: a.email, tel: a.tel }) || null;
    if (!r.kontakt) { const f = findeKontakt(t); if (f.kontakt) r.kontakt = f.kontakt; else r.moeglich = f.moeglich; }
    if (!r.kontakt && !r.moeglich.length) {
      let v = a.vorname, n = a.nachname; const m = !a.email && !n || !/\s/.test(`${v} ${n}`.trim()) ? t.match(/^(?:(?:Herrn?|Frau)\s+)?([A-ZÄÖÜ][a-zäöüß-]+)(?:\s+([A-ZÄÖÜ][a-zäöüß-]+))?/) : null;
      if (m && m[2] && !/^(Besichtigung|Termin|Aufgabe|Notiz|Morgen|Heute|Anruf|Exposé|Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Neue[rs]?|Bitte)$/.test(m[1])) { v = m[1]; n = m[2]; }
      if (n && (a.tel || a.email || a.anrede || (v && /\b(will|möchte|sucht|interessiert|hat|ruft|rief)\b/i.test(t)))) r.neu = { anrede: a.anrede, vorname: v, nachname: n, mobil: /^1[5-7]/.test(telKern(a.tel)) ? a.tel : '', tel: a.tel && !/^1[5-7]/.test(telKern(a.tel)) ? a.tel : '', email: a.email, kategorie: a.kategorie, quelle: '' };
    }
  }
  const c = r.kontakt, name = c ? fullName(c) : r.neu ? fullName(r.neu) : '';
  // Angaben zur Person
  const f = {}; if (c && a.tel && ![c.mobil, c.tel, ...(c.telefone || [])].some(x => telKern(x) === telKern(a.tel))) { const k = /^1[5-7]/.test(telKern(a.tel)) ? 'mobil' : 'tel'; if (!c[k]) f[k] = a.tel; else f.telefone = [...(c.telefone || []), a.tel]; }
  if (c && a.email && ![c.email, ...(c.emails || [])].some(x => (x || '').toLowerCase() === a.email.toLowerCase())) { if (!c.email) f.email = a.email; else f.emails = [...(c.emails || []), a.email]; }
  for (const [k, w] of [['ek', 'inv_ek'], ['netto', 'inv_netto'], ['brutto', 'inv_brutto']]) if (a.inv?.[k] && a.inv[k] !== c?.[w]) f[w] = a.inv[k];
  const L = { mobil: 'Handynummer', tel: 'Telefon', telefone: 'weitere Nummer', email: 'E-Mail', emails: 'weitere E-Mail', inv_ek: 'Eigenkapital', inv_netto: 'Netto', inv_brutto: 'Brutto' };
  if (Object.keys(f).length && (c || r.neu)) r.plan.push({ k: 'felder', ic: '☺', l: Object.entries(f).map(([k, v]) => `${L[k]} ${Array.isArray(v) ? v[v.length - 1] : v}`).join(', '), f });
  // Teile einordnen
  const objs = findeObjekte(t, c), deals = c ? db.all('deals').filter(d => d.contactId === c.id && boards.istOffen(d)) : [], pid = objs.length === 1 ? objs[0].id : deals.length === 1 ? deals[0].propertyId || '' : '';
  const kein = KEIN.test(t), P = teile(t); let offen = 0, terminArt = '';
  for (const s of P) {
    const z = datumZeit(s), wann = z.datum || z.start, vergangen = z.datum && z.datum < today(), T = TERMIN.find(([, re]) => re.test(z.rest));
    const tun = TUN.test(z.rest) && !/\b(hat|habe|haben) .*(geschickt|angerufen|gesendet)/i.test(z.rest), wartet = WARTET.test(z.rest);
    if (T && wann && !vergangen && !(tun && !/besichtig/i.test(z.rest))) {
      let datum = z.datum || today(); if (!z.datum && z.start && z.start < uhr()) datum = addDays(today(), 1);
      const p = pid && db.get('properties', pid), d = z.dauer || dauerFuer(T[0]); terminArt = T[0];
      r.plan.push({ k: 'termin', ic: '▦', l: `${T[0] === 'Sonstiges' ? (name ? 'Termin' : gross(sauber(z.rest)) || 'Termin') : T[0]} ${tagKurz(datum)}${z.start ? ' ' + z.start : ' (ohne Uhrzeit)'}`, e: { titel: (T[0] === 'Sonstiges' && !name ? gross(sauber(z.rest)) || 'Termin' : [T[0] === 'Sonstiges' ? 'Termin' : T[0], p?.strasse].filter(Boolean).join(' ')) + (name ? ' – ' + name : ''), datum, start: z.start, ende: z.start ? hhmm(Math.min(1439, minuten(z.start) + d)) : '', art: T[0] === 'Telefonat' ? 'Sonstiges' : T[0], ort: T[0] === 'Telefonat' ? 'Telefon' : p ? adresse(p) : '', propertyId: pid } });
    } else if (!kein && !vergangen && ((tun && (wann || !VORBEI.test(z.rest))) || (wartet && wann))) {
      let faellig = z.datum || today(); if (!z.datum && z.start && z.start < uhr()) faellig = addDays(today(), 1);
      let titel = gross(sauber(z.rest)); if (wartet && !tun) titel = 'Nachhaken: ' + sauber(z.rest).replace(/\s+(bis|am|um)$/i, ''); else if (/^((an|zurück)?rufen|anruf|rückruf)$/i.test(titel)) titel = /rück/i.test(titel) ? 'Zurückrufen' : 'Anrufen';
      const nn = c?.nachname || r.neu?.nachname; if (name && !(nn && titel.toLowerCase().includes(nn.toLowerCase()))) titel += ': ' + name;
      r.plan.push({ k: 'aufgabe', ic: '✓', l: `${titel.replace(': ' + name, '')} ${tagKurz(faellig)}${z.start ? ' ' + z.start : ''}`, t: { titel, faellig, zeit: z.start, prio: 'normal', done: false, propertyId: pid } });
    } else offen++;
  }
  // Nicht erreicht → morgen noch einmal; Interesse/Überlegen → nachfassen, aber erst nach einer Besichtigung (Pauls Vorgabe)
  const hatAufgabe = () => r.plan.some(x => x.k === 'aufgabe' || x.k === 'termin'), auf = (titel, tage) => { const faellig = addDays(today(), tage); r.plan.push({ k: 'aufgabe', ic: '✓', l: `${titel} ${tagKurz(faellig)}`, t: { titel: titel + (name ? ': ' + name : ''), faellig, zeit: '', prio: 'normal', done: false, propertyId: pid } }); };
  if (!hatAufgabe() && c) { if (NICHT_DA.test(t)) auf('Erneut anrufen', 1); else if (!kein && besichtigt(c.id) && /interessiert|überlegt/i.test(t)) auf('Nachfassen', /überlegt/i.test(t) ? 7 : 3); }
  // Stufe: nur bei genau einer offenen Karte, und nur nach vorn (oder Absage)
  if (deals.length === 1) {
    const d = deals[0], B = PIPELINES[d.board], S = B?.stages || [], ix = S.indexOf(d.stage), ziel = kein ? B?.lost : terminArt === 'Besichtigung' ? S.find(x => /^Besichtigung/.test(x)) : /finanzierung (steht|ist durch|zugesagt|bestätigt)|bankzusage/i.test(t) ? S.find(x => /^Finanzierung/.test(x)) : '';
    if (ziel && ziel !== d.stage && (kein || S.indexOf(ziel) > ix)) r.plan.push({ k: 'stufe', ic: '↔', l: `Stufe: ${sl(ziel, d.board)}`, d: d.id, ziel });
  }
  const art = NICHT_DA.test(t) ? 'anruf' : (ARTEN.find(([, re]) => re.test(t)) || ['notiz'])[0];
  if ((c || r.neu) && (t.replace(/[^\p{L}]/gu, '').length > 2) && (offen || art !== 'notiz' || kein || !r.plan.length)) r.plan.unshift({ k: 'eintrag', ic: wegIcon(art), l: wegLabel(art), art });
  if (!c && !r.neu && !r.plan.length && !r.moeglich.length) r.plan.push({ k: 'aufgabe', ic: '✓', l: 'Als Aufgabe für heute', t: { titel: gross(t), faellig: today(), zeit: '', prio: 'normal', done: false } });
  if (r.neu) r.plan.unshift({ k: 'person', ic: '＋', l: `Neuer Kontakt: ${name}` });
  return r;
}

/** Plan ausführen. ohne = Menge abgewählter Punkte. Ein „Rückgängig“ nimmt alles zusammen zurück. */
export async function ausfuehren(r, { ohne = new Set(), art = '', still = false } = {}) {
  const zur = [], P = r.plan.filter((_, i) => !ohne.has(i)); let c = r.kontakt;
  if (r.neu && P.some(x => x.k === 'person')) { const n = await anlegen(r.neu, { board: r.neu.kategorie === 'Interessent (Miete)' ? 'miete' : 'vertrieb' }); c = n.rec; zur.push(n.zurueck); }
  const id = c?.id || '';
  for (const x of P) {
    if (x.k === 'felder' && c) { const vor = Object.fromEntries(Object.keys(x.f).map(k => [k, c[k] ?? (Array.isArray(x.f[k]) ? [] : '')])); await db.save('contacts', { ...db.get('contacts', id), ...x.f }); zur.push(async () => { const j = db.get('contacts', id); if (j) await db.save('contacts', { ...j, ...vor }); }); }
    if (x.k === 'eintrag' && c) {
      const a = art || x.art, vT = db.all('tasks').filter(t => t.contactId === id && !t.done).map(t => ({ ...t })), fu = db.get('contacts', id).followup;
      const [n] = await kontaktSpeichern({ ids: [id], art: a, tag: today(), text: r.text, erledigen: a !== 'notiz' }), erl = vT.filter(t => db.get('tasks', t.id)?.done);
      zur.push(async () => { await db.del('activities', n.id); for (const t of erl) await db.save('tasks', t); const j = db.get('contacts', id); if (j && fu && !j.followup) await db.save('contacts', { ...j, followup: fu }); });
    }
    if (x.k === 'termin') { const e = await db.save('events', { ...x.e, contactId: id, notiz: '' }); zur.push(() => db.del('events', e.id)); }
    if (x.k === 'aufgabe') { const t = await db.save('tasks', { ...x.t, contactId: id }); zur.push(() => db.del('tasks', t.id)); }
    if (x.k === 'stufe') { const z = await verschieben(x.d, x.ziel, { still: true }); if (z) zur.push(z); }
  }
  const zurueck = async () => { for (const f of zur.reverse()) await f(); };
  if (!still) toast(`✓ ${P.map(x => x.k === 'eintrag' ? 'Festgehalten' : x.l).join(' · ')}`, '', { label: 'Rückgängig', fn: zurueck });
  return { kontakt: c, zurueck, anzahl: P.length };
}

// ---------- Eingabefeld (＋-Menü, Kontaktseite, nach einem Anruf, „Kunden durchgehen“) ----------
export const KURZ = [['Nicht erreicht', '📵 Nicht erreicht'], ['Ist interessiert', '👍 Interessiert'], ['Überlegt noch', '🤔 Überlegt noch'], ['Hat kein Interesse', '👎 Kein Interesse']];
export const feld = ({ platz = 'z. B. „will Samstag 14 Uhr besichtigen, Montag anrufen“', kurz = false, wert = '' } = {}) => html`<div class="sz" data-sz><div class="sz-f"><textarea rows="1" data-sz-t enterkeyhint="send" aria-label="Was ist passiert?" placeholder="${platz}">${wert}</textarea><button type="button" class="btn primary" data-sz-ok aria-label="Festhalten">➤</button></div>
  <div class="sz-p" data-sz-p aria-live="polite"></div>${kurz ? html`<div class="sz-k" data-sz-k>${KURZ.map(([s, l]) => html`<button type="button" data-sz-kurz="${s}">${l}</button>`)}</div>` : ''}</div>`;
/** el enthält das Feld. contactId = feste Person. vorher(): läuft direkt vor dem Speichern, fertig(kontakt): danach */
export function binden(el, { contactId = '', fertig, vorher, merken } = {}) {
  const box = el.querySelector('[data-sz]'), ta = box.querySelector('[data-sz-t]'), pv = box.querySelector('[data-sz-p]'), kz = box.querySelector('[data-sz-k]'); let r = null, ohne = new Set(), wer = contactId, art = '';
  const hoch = () => { ta.style.height = 'auto'; ta.style.height = Math.min(200, ta.scrollHeight + 2) + 'px'; }, person = () => wer ? db.get('contacts', wer) : null;
  const zeig = () => {
    r = deute(ta.value, person()); if (kz) kz.hidden = !!ta.value.trim();
    const block = !contactId && /\n/.test(ta.value.trim()) && ta.value.trim().length > 60;
    pv.innerHTML = !ta.value.trim() ? '' : html`${!contactId && r.kontakt ? html`<span class="sz-w">☺ ${fullName(r.kontakt)}</span>` : ''}${r.moeglich.map(c => html`<button type="button" class="sz-m" data-sz-wer="${c.id}">${fullName(c)}?</button>`)}
      ${r.plan.map((x, i) => html`<button type="button" class="${ohne.has(i) ? 'aus' : ''}" data-sz-i="${i}" aria-pressed="${ohne.has(i) ? 'false' : 'true'}" title="Antippen zum Weglassen">${x.k === 'eintrag' && art ? html`${wegIcon(art)} ${wegLabel(art)}` : html`${x.ic} ${x.l}`}</button>`)}${block ? html`<button type="button" class="sz-m" data-sz-anf>📋 Als Anfrage prüfen</button>` : ''}`.s;
  };
  const los = async (satz = '') => {
    if (satz) { ta.value = satz; ohne = new Set(); } if (!ta.value.trim()) { ta.focus(); return; } zeig();
    if (!r.plan.some((_, i) => !ohne.has(i))) { toast(r.moeglich.length ? 'Bitte erst die Person antippen' : 'Nichts ausgewählt', 'err'); return; }
    const plan = r, o = ohne, x = art; ta.value = ''; ohne = new Set(); art = ''; if (!contactId) wer = ''; merken?.(''); zeig(); hoch(); await vorher?.(); const e = await ausfuehren(plan, { ohne: o, art: x }); fertig?.(e.kontakt, e);
  };
  ta.addEventListener('input', () => { ohne = new Set(); merken?.(ta.value); zeig(); hoch(); });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopPropagation(); los(); } });
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; e.preventDefault(); e.stopPropagation(); const d = b.dataset;
    if ('szOk' in d) return void los(); if (d.szKurz) return void los(d.szKurz); if (d.szWer) { wer = d.szWer; ohne = new Set(); zeig(); return; }
    if ('szAnf' in d) { const t = ta.value; fertig?.(null); return void setTimeout(() => schnellerfassung(t), 0); }
    if (d.szI) { ohne.has(+d.szI) ? ohne.delete(+d.szI) : ohne.add(+d.szI); zeig(); } });
  if (ta.value) { zeig(); requestAnimationFrame(hoch); }
  return { art: a => { art = a === 'auto' ? '' : a; zeig(); }, los, ta };
}
