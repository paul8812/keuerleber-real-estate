// Schnellanlage: ein Fenster, das Nötigste zuerst. Eingefügter Text (Signatur, WhatsApp-Kontakt, Notiz) wird zerlegt,
// beim Tippen wird laufend geprüft, ob es die Person schon gibt.
import * as db from '../db.js';
import { html, raw, inp, area, sel, chk, modal, toast, fullName, debounce } from '../util.js';
import { KONTAKT_ARTEN, QUELLEN, PIPELINES } from '../consts.js';
import * as boards from '../boards.js';
import { finde, telKern } from '../abgleich.js';
import { zerlege, istBlock, nameTeile, istMobil } from './zerlegen.js';
import { anlegen, aendern, ergaenzung, karteAnlegen, schrittAnlegen, SCHRITTE, alleTags } from './daten.js';

const ARTEN = [['Interessent (Kauf)', 'Kapitalanleger'], ['Interessent (Miete)', 'Mietinteressent'], ['Investor', 'Investor'], ['Bauträger / Verkäufer', 'Verkäufer / Bauträger'], ['Partner / Dienstleister', 'Partner']];
export const artName = k => ARTEN.find(a => a[0] === k)?.[1] || k;
const chips = (L, an, attr) => L.map(([v, l]) => html`<button type="button" class="kchip ${v === an ? 'on' : ''}" data-${raw(attr)}="${v}" aria-pressed="${v === an ? 'true' : 'false'}">${l}</button>`);
export const tabellen = () => boards.liste().filter(k => !PIPELINES[k].alt).map(k => [k, PIPELINES[k].name]);

/** kontaktSchnell({ name|vorname, nachname, tel|mobil, email, kategorie, quelle, notiz, text }, done(rec)) */
export function kontaktSchnell(vorgabe = {}, done) {
  let v = { ...vorgabe }; const text = v.text || ''; delete v.text;
  if (v.name && !v.vorname && !v.nachname) v = { ...v, ...Object.fromEntries(Object.entries(nameTeile(v.name)).filter(([, x]) => x)) }; delete v.name;
  const st = { art: v.kategorie || 'Interessent (Kauf)', artFest: !!v.kategorie, board: '', schritt: '', trotzdem: false, zus: { telefone: [v.mobil && v.tel ? v.tel : '', ...(v.telefone || [])].filter(Boolean), emails: v.emails || [] } };
  const arten = () => ARTEN.some(a => a[0] === st.art) ? ARTEN : [[st.art, st.art], ...ARTEN];
  const { el, close } = modal('Neuer Kontakt', html`<div class="full kx-schnell">
      <div class="kx-paste"><button type="button" class="btn" data-kx-paste>📋 Text einfügen</button><span class="muted small">Signatur, WhatsApp-Kontakt oder Notiz – wird automatisch aufgeteilt</span>
        <textarea data-kx-block rows="4" hidden placeholder="Hier einfügen …" aria-label="Text zum Aufteilen"></textarea></div>
      <label class="f"><span>Name oder Firma</span><input type="text" data-kx-name autocomplete="off" autocapitalize="words" enterkeyhint="next" placeholder="z. B. Anna Schuster" value="${[v.vorname, v.nachname].filter(Boolean).join(' ') || v.firma || ''}"></label>
      <div class="kx-zwei"><label class="f"><span>Telefon</span><input type="tel" data-kx-tel autocomplete="off" enterkeyhint="next" value="${v.mobil || v.tel || ''}"></label>
      <label class="f"><span>E-Mail</span><input type="email" name="email" autocomplete="off" enterkeyhint="done" value="${v.email || ''}"></label></div>
      <div class="kx-doppel" data-kx-doppel role="status" hidden></div>
      <div class="kfeld"><span class="klabel" id="kx-l1">Art</span><div class="kchips" role="group" aria-labelledby="kx-l1" data-kx-arten></div></div>
      <div class="kx-zwei">${sel('quelle', 'Quelle', QUELLEN.includes(v.quelle) || !v.quelle ? QUELLEN : [v.quelle, ...QUELLEN], v.quelle, { blank: 1 })}${area('notiz', 'Kurze Notiz', v.notiz, { rows: 1, cls: 'kx-n' })}</div>
      <div class="kfeld"><span class="klabel" id="kx-l2">Gleich in eine Tabelle legen</span><div class="kchips" role="group" aria-labelledby="kx-l2">${chips([['', 'Nein'], ...tabellen()], '', 'kx-board')}</div></div>
      <div class="kfeld"><span class="klabel" id="kx-l3">Nächster Schritt</span><div class="kchips" role="group" aria-labelledby="kx-l3">${chips(SCHRITTE, '', 'kx-schritt')}</div></div>
      <details class="kx-mehr"><summary>Mehr Angaben</summary><div class="grid">
        ${sel('anrede', 'Anrede', ['Frau', 'Herr', 'Divers', 'Firma'], v.anrede, { blank: 1 })}${inp('firma', 'Firma', v.firma)}
        ${inp('vorname', 'Vorname', v.vorname)}${inp('nachname', 'Nachname', v.nachname)}
        ${inp('strasse', 'Straße / Nr.', v.strasse)}${inp('plz', 'PLZ', v.plz)}${inp('ort', 'Ort', v.ort)}${inp('tags', 'Tags (Komma)', v.tags, { list: 'kx-tags' })}
        ${inp('geburtstag', 'Geburtstag', v.geburtstag, { type: 'date' })}${inp('followup', 'Wiedervorlage', v.followup, { type: 'date' })}
        ${chk('dsgvo', 'Einwilligung zur Datenverarbeitung (DSGVO) liegt vor', v.dsgvo, { cls: 'full' })}</div><datalist id="kx-tags">${alleTags().slice(0, 60).map(t => html`<option value="${t}">`)}</datalist></details>
    </div>`, {
    saveLabel: 'Anlegen',
    onSave: async () => {
      const n = werte(); if (!n.vorname && !n.nachname && !n.firma) { toast('Bitte einen Namen eingeben', 'err'); $('[data-kx-name]').focus(); return false; }
      if (sicher() && !st.trotzdem) { st.trotzdem = true; pruefe(); $('[data-kx-doppel]').scrollIntoView({ block: 'center' }); toast('Diese Person gibt es schon – bitte kurz prüfen', 'err'); return false; }
      const e = await anlegen(n, { board: st.board, schritt: st.schritt });
      toast(`✓ ${fullName(e.rec)} angelegt`, '', done ? { label: 'Rückgängig', fn: async () => { await e.zurueck(); if (location.hash.endsWith(e.rec.id)) location.hash = '#/kontakte'; } } : { label: 'Öffnen', fn: () => { location.hash = '#/kontakte/' + e.rec.id; } });
      done && done(e.rec);
    },
  });
  el.querySelector('.modal').classList.add('kx-modal');
  const $ = s => el.querySelector(s), f = el.querySelector('form'), nameF = $('[data-kx-name]'), telF = $('[data-kx-tel]'), knopf = $('footer .primary');
  const artenZeigen = () => { $('[data-kx-arten]').innerHTML = html`${chips(arten(), st.art, 'kx-art')}<select class="kchip kx-artmehr" aria-label="Andere Art"><option value="">Andere …</option>${KONTAKT_ARTEN.filter(a => !arten().some(x => x[0] === a)).map(a => html`<option>${a}</option>`)}</select>`.s; };
  artenZeigen();
  const werte = () => {
    const t = telF.value.trim(), o = { ...v, kategorie: st.art, quelle: f.quelle.value, notiz: f.notiz.value.trim(), email: f.email.value.trim() };
    for (const k of ['anrede', 'firma', 'vorname', 'nachname', 'strasse', 'plz', 'ort', 'tags', 'geburtstag', 'followup']) o[k] = f[k].value.trim();
    o.dsgvo = f.dsgvo.checked; o.mobil = o.tel = ''; if (t) o[istMobil(t) ? 'mobil' : 'tel'] = t;
    o.telefone = []; for (const x of st.zus.telefone) { const k = telKern(x); if (!k || [t, o.mobil, o.tel, ...o.telefone].some(y => telKern(y) === k)) continue; const f1 = istMobil(x) ? 'mobil' : 'tel'; if (!o[f1]) o[f1] = x; else o.telefone.push(x); }
    o.emails = st.zus.emails.filter(m => m.toLowerCase() !== o.email.toLowerCase()); return o;
  };
  const treffer = () => { const n = werte(); return finde({ email: n.email, tel: n.tel, mobil: n.mobil, name: [n.vorname, n.nachname].filter(Boolean).join(' ') }).slice(0, 3); };
  const sicher = () => treffer().some(t => t.sicher);
  const pruefe = () => {
    const L = treffer(), b = $('[data-kx-doppel]'), n = werte(); b.hidden = !L.length; b.classList.toggle('sicher', L.some(t => t.sicher));
    knopf.textContent = L.some(t => t.sicher) && st.trotzdem ? 'Trotzdem neu anlegen' : 'Anlegen';
    b.innerHTML = L.length ? html`<b>${L[0].sicher ? 'Schon im CRM:' : 'Meinst du vielleicht:'}</b>${L.map(t => { const e = ergaenzung(t.c, n); return html`<div class="kx-dz"><div class="grow"><span class="ttl">${fullName(t.c)}</span><small>${[t.grund === 'Name' ? 'gleicher Name' : 'gleiche ' + (t.grund === 'Telefon' ? 'Nummer' : 'E-Mail'), artName(t.c.kategorie), t.c.ort, t.c.mobil || t.c.tel || t.c.email, t.c.status === 'Archiv' ? 'im Archiv' : ''].filter(Boolean).join(' · ')}</small></div>
      <div class="kx-da"><button type="button" class="btn" data-kx-auf="${t.c.id}">Öffnen</button><button type="button" class="btn primary" data-kx-erg="${t.c.id}" title="${e.neu.length ? 'Neu: ' + e.neu.join(', ') : ''}">${e.neu.length ? 'Angaben ergänzen' : 'Diesen nehmen'}</button></div></div>`; })}`.s : '';
  };
  const pruefeBald = debounce(() => { if (el.isConnected) pruefe(); }, 140);
  const nameTeilen = () => { const t = nameTeile(nameF.value); f.vorname.value = t.vorname; f.nachname.value = t.nachname; if (t.firma || !f.firma.dataset.hand) f.firma.value = t.firma || (f.firma.dataset.hand ? f.firma.value : v.firma && (t.vorname || t.nachname) ? v.firma : ''); if (t.anrede) f.anrede.value = t.anrede; };
  const uebernehmen = t => {
    const z = zerlege(t); let n = 0; const setz = (x, w) => { if (w) { x.value = w; n++; } };
    setz(nameF, [z.vorname, z.nachname].filter(Boolean).join(' ') || z.firma); setz(telF, z.mobil || z.tel); setz(f.email, z.email);
    for (const k of ['anrede', 'vorname', 'nachname', 'firma', 'strasse', 'plz', 'ort', 'geburtstag']) if (z[k]) f[k].value = z[k];
    if (z.firma) f.firma.dataset.hand = '1';
    st.zus.telefone = [z.mobil ? z.tel : '', ...z.telefone].filter(Boolean); st.zus.emails = z.emails;
    if (z.quelle && !f.quelle.value) f.quelle.value = z.quelle; if (z.notiz && !f.notiz.value.includes(z.notiz)) { f.notiz.value = [f.notiz.value.trim(), z.notiz].filter(Boolean).join('\n'); f.notiz.rows = 3; }
    if (z.kategorie && !st.artFest) { st.art = z.kategorie; artenZeigen(); }
    if (z.strasse || z.ort || (z.firma && z.nachname)) $('.kx-mehr').open = true;
    st.trotzdem = false; pruefe(); toast(n ? '✓ Text aufgeteilt – bitte kurz prüfen' : 'Keine Kontaktdaten im Text erkannt', n ? '' : 'err'); return n;
  };
  // Einfügen: per Knopf (Zwischenablage) oder einfach in das Namensfeld einfügen
  const block = $('[data-kx-block]');
  $('[data-kx-paste]').onclick = async () => {
    let t = ''; try { t = await navigator.clipboard.readText(); } catch { /* nicht erlaubt → Feld zeigen */ }
    if (t.trim()) { if (!uebernehmen(t)) { block.hidden = false; block.value = t; } } else { block.hidden = false; block.focus(); }
  };
  block.addEventListener('input', debounce(() => { if (el.isConnected && block.value.trim().length > 5 && uebernehmen(block.value)) block.hidden = true; }, 350));
  for (const x of [nameF, telF, f.email]) x.addEventListener('paste', e => { const t = e.clipboardData?.getData('text') || ''; if (istBlock(t)) { e.preventDefault(); uebernehmen(t); } });
  if (text) uebernehmen(text);
  f.firma.addEventListener('input', () => { f.firma.dataset.hand = '1'; });
  nameF.addEventListener('input', nameTeilen);
  for (const x of [f.vorname, f.nachname]) x.addEventListener('input', () => { nameF.value = [f.vorname.value, f.nachname.value].filter(Boolean).join(' '); });
  f.addEventListener('input', () => { st.trotzdem = false; pruefeBald(); });
  f.notiz.addEventListener('focus', () => { f.notiz.rows = 3; });
  nameF.addEventListener('keydown', e => { if (e.key === 'Enter' && !telF.value) { e.preventDefault(); telF.focus(); } });
  telF.addEventListener('keydown', e => { if (e.key === 'Enter' && !f.email.value) { e.preventDefault(); f.email.focus(); } });
  const waehle = (attr, key) => { el.querySelectorAll(`[data-${attr}]`).forEach(b => { const an = b.getAttribute('data-' + attr) === st[key]; b.classList.toggle('on', an); b.setAttribute('aria-pressed', an ? 'true' : 'false'); }); };
  el.addEventListener('change', e => { if (e.target.matches('.kx-artmehr') && e.target.value) { st.art = e.target.value; st.artFest = true; artenZeigen(); } });
  el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('kxArt' in d) { st.art = d.kxArt; st.artFest = true; waehle('kx-art', 'art'); }
    else if ('kxBoard' in d) { st.board = d.kxBoard; waehle('kx-board', 'board'); }
    else if ('kxSchritt' in d) { st.schritt = d.kxSchritt; waehle('kx-schritt', 'schritt'); }
    else if (d.kxAuf) { document.querySelectorAll('#modal-root .modal-bg [data-close].x').forEach(x => x.click()); location.hash = '#/kontakte/' + d.kxAuf; }
    else if (d.kxErg) {
      b.disabled = true; const c = db.get('contacts', d.kxErg), g = ergaenzung(c, werte()), zur = [], a = await aendern(c.id, g.patch); if (a) zur.push(a.zurueck);
      const rec = db.get('contacts', c.id); if (st.board && !db.all('deals').some(x => x.contactId === c.id && x.board === st.board && boards.istOffen(x))) zur.push((await karteAnlegen(rec, st.board)).zurueck);
      const s = SCHRITTE.find(x => x[0] === st.schritt); if (s && s[2] !== null) { const t = await schrittAnlegen(rec, s[2]); zur.push(() => db.del('tasks', t.id)); }
      toast(g.neu.length ? `✓ Bei ${fullName(rec)} ergänzt: ${g.neu.map(x => x.length > 28 ? x.slice(0, 26) + '…' : x).join(', ')}` : `✓ ${fullName(rec)} übernommen`, '', zur.length ? { label: 'Rückgängig', fn: async () => { for (const z of zur) await z(); } } : null);
      done && done(rec); close();
    }
  });
  pruefe();
  if (matchMedia('(hover:hover)').matches) setTimeout(() => nameF.focus(), 0);
  return { el, close };
}
