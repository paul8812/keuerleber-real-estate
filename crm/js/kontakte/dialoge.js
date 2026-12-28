// Dialoge rund um einen Kontakt: Löschen/Archivieren, Zusammenführen, Beziehung, Karte anlegen.
import * as db from '../db.js';
import { html, modal, toast, fullName, fmtDate, eur } from '../util.js';
import { kontaktFeld } from '../auswahl.js';
import { adresse } from '../ui.js';
import { sheet } from '../mobil.js';
import { mailKern, telKern } from '../abgleich.js';
import { haptik } from '../haptik.js';
import { artName, tabellen } from './schnell.js';
import { alleVerweise, wichtigeVerweise, zaehle, doppel, doppelZu, bleibt, ausMail, zusammenfuehren, alsVerschiedenMerken, BEZIEHUNGEN, karteAnlegen, nummern, emailsVon } from './daten.js';

const wegVon = id => { if (location.hash.endsWith(id)) location.hash = '#/kontakte'; };
export async function archivieren(ids, an = true) {
  const vor = ids.map(id => db.get('contacts', id)).filter(Boolean).map(c => [c.id, c.status || 'Aktiv']);
  for (const [id] of vor) await db.save('contacts', { ...db.get('contacts', id), status: an ? 'Archiv' : 'Aktiv' });
  toast(vor.length === 1 ? `${an ? '📦 Archiviert' : 'Wieder aktiv'}: ${fullName(db.get('contacts', vor[0][0]))}` : `${vor.length} Kontakte ${an ? 'archiviert' : 'wieder aktiv'}`, '', { label: 'Rückgängig', fn: async () => { for (const [id, s] of vor) { const c = db.get('contacts', id); if (c) await db.save('contacts', { ...c, status: s }); } } });
}
const MIT = ['deals', 'tasks', 'events', 'activities'];
/** Kontakte löschen – vorher zeigen, was daran hängt; Archivieren ist der sichere Weg */
export function loeschenDialog(ids, danach) {
  ids = ids.filter(id => db.get('contacts', id)); if (!ids.length) return;
  const n = ids.length, wer = n === 1 ? fullName(db.get('contacts', ids[0])) : `${n} Kontakte`, vw = ids.flatMap(wichtigeVerweise), alleV = ids.flatMap(alleVerweise);
  const { el, close } = modal(`${wer} löschen?`, html`<div class="full kx-loesch">
    ${vw.length ? html`<p>Daran hängen noch: <b>${zaehle(vw).join(', ')}</b>.</p><p class="muted">Im Archiv bleibt alles erhalten und verschwindet nur aus den Listen. Das passt fast immer.</p>
      <label class="f chk"><input type="checkbox" data-kx-mit><span>Beim Löschen auch Verlauf, Aufgaben, Termine, Karten, Kundenlinks, Anfragen und hochgeladene Dateien entfernen (z. B. bei einem DSGVO-Löschwunsch). Links, Anfragen und Dateien lassen sich nicht zurückholen.</span></label>` : html`<p>Es hängt nichts an ${n === 1 ? 'diesem Kontakt' : 'diesen Kontakten'}: keine Karten, Aufgaben, Termine oder Nachrichten.</p>`}
    <div class="kx-lakt"><button type="button" class="btn ${vw.length ? 'primary' : ''}" data-kx-arch>📦 Ins Archiv</button><button type="button" class="btn danger" data-kx-weg>Endgültig löschen</button></div></div>`);
  el.querySelector('[data-kx-arch]').onclick = async () => { close(); await archivieren(ids); danach && danach(); };
  el.querySelector('[data-kx-weg]').onclick = async e => {
    e.currentTarget.disabled = true; const mit = !!el.querySelector('[data-kx-mit]')?.checked, sich = ids.map(id => ['contacts', { ...db.get('contacts', id) }]);
    const set = new Set(ids); for (const v of alleV) { const r = db.get(v.col, v.id); if (r && !sich.some(x => x[1].id === r.id) && MIT.includes(v.col) && (mit || r.zusammen)) sich.push([v.col, { ...r }]); }
    if (mit) try {
      for (const l of [...db.all('links')].filter(l => set.has(l.contactId))) await (await import(l.typ === 'finanzierung' ? '../mappe/kunde.js' : '../kundenlinks.js')).loeschen(l);
      for (const w of [...db.all('wuensche')].filter(w => set.has(w.contactId))) await db.del('wuensche', w.id);
    } catch (f) { toast(f.message, 'err'); e.target.disabled = false; return; }
    haptik('warnung'); close();
    const proCol = {}; for (const [col, r] of sich) (proCol[col] ||= []).push(r.id); for (const [col, L] of Object.entries(proCol)) { if (L.length > 20) await db.delMany(col, L); else for (const id of L) await db.del(col, id); }
    if (n === 1) wegVon([...set][0]);
    toast(`🗑 ${wer} gelöscht`, '', { label: 'Rückgängig', fn: async () => { for (const [col, r] of sich) await db.save(col, r); } }); danach && danach();
  };
}

// ---------------------------------------------------------------- Zusammenführen
const betrag = v => v && (isNaN(v) ? v : eur(v));
const FELDER = [['name', 'Name', c => fullName(c)], ['firma', 'Firma'], ['kategorie', 'Art', c => artName(c.kategorie)], ['email', 'Haupt-E-Mail'], ['mobil', 'Mobil'], ['tel', 'Telefon'], ['adresse', 'Adresse', c => adresse(c)], ['quelle', 'Quelle'], ['geburtstag', 'Geburtstag', c => c.geburtstag && fmtDate(c.geburtstag)], ['followup', 'Wiedervorlage', c => c.followup && fmtDate(c.followup)], ['status', 'Status'], ['sp_budgetMax', 'Budget max.', c => c.sp_budgetMax && eur(c.sp_budgetMax)], ['inv_brutto', 'Bruttoeinkommen', c => betrag(c.inv_brutto)], ['inv_netto', 'Nettoeinkommen', c => betrag(c.inv_netto)], ['inv_ek', 'Eigenkapital', c => betrag(c.inv_ek)], ['notiz', 'Notiz']];
const TEILE = { name: ['anrede', 'vorname', 'nachname'], adresse: ['strasse', 'plz', 'ort'] };
/** Assistent: links/rechts wählen, Rest wird zusammengelegt. */
export function zusammenDialog(x, y, danach) {
  x = db.get('contacts', x.id || x); y = db.get('contacts', y.id || y); if (!x || !y) return toast('Kontakt nicht gefunden', 'err');
  const a = bleibt(x, y), b = a === x ? y : x, W = {}, txt = (c, F) => String((F[2] ? F[2](c) : c[F[0]]) || '');
  const zeilen = FELDER.map(F => ({ F, l: txt(a, F), r: txt(b, F) })).filter(z => z.l || z.r);
  const ungleich = zeilen.filter(z => z.l && z.r && (z.F[0] === 'email' ? mailKern(z.l) !== mailKern(z.r) : ['mobil', 'tel'].includes(z.F[0]) ? telKern(z.l) !== telKern(z.r) : z.l !== z.r)), auto = zeilen.filter(z => !ungleich.includes(z));
  for (const z of ungleich) W[z.F[0]] = z.F[0] === 'notiz' ? 'beide' : 'a'; if (W.status) W.status = a.status === 'Aktiv' ? 'a' : 'b';
  const vb = alleVerweise(b.id), beideFest = ausMail(a) && ausMail(b);
  const { el } = modal('Kontakte zusammenführen', html`<div class="full kx-merge">
    <p class="muted">Aus zwei Einträgen wird einer. Tippe an, welche Angabe die Hauptangabe sein soll. Weitere Nummern und E-Mails bleiben als Zusatz erhalten.</p>
    <div class="kx-mk"><span></span><b>${fullName(a)}<small>${zaehle(alleVerweise(a.id)).join(', ') || 'ohne Verknüpfungen'}</small></b><b>${fullName(b)}<small>${zaehle(vb).join(', ') || 'ohne Verknüpfungen'}</small></b></div>
    ${ungleich.map(z => html`<div class="kx-mz" role="radiogroup" aria-label="${z.F[1]}"><span>${z.F[1]}</span>${[['a', z.l], ['b', z.r]].map(([s, t]) => html`<button type="button" role="radio" data-kx-w="${z.F[0]}" data-s="${s}" aria-checked="false">${t}</button>`)}${z.F[0] === 'notiz' ? html`<button type="button" class="kx-beide" role="radio" data-kx-w="notiz" data-s="beide" aria-checked="false">Beide Notizen behalten</button>` : ''}</div>`)}
    ${auto.length ? html`<p class="kx-mauto"><b>${ungleich.length ? 'Wird übernommen:' : 'Nichts widerspricht sich:'}</b> ${auto.map(z => z.l || z.r).map(t => t.length > 60 ? t.slice(0, 58) + '…' : t).join(' · ')}</p>` : ''}
    ${vb.length ? html`<p class="kx-mauto">Umgehängt werden: <b>${zaehle(vb).join(', ')}</b></p>` : ''}
    ${beideFest ? html`<p class="muted small">Beide sind aus E-Mails entstanden. Die zweite Adresse bleibt gespeichert, damit der Mail-Abgleich kein neues Doppel anlegt.</p>` : ''}</div>`, {
    wide: true, saveLabel: 'Zusammenführen',
    onSave: async () => {
      const felder = {};
      for (const [k, s] of Object.entries(W)) { if (k === 'notiz') { felder.notiz = s === 'beide' ? [a.notiz, b.notiz].join('\n\n') : (s === 'a' ? a : b).notiz; continue; } const c = s === 'a' ? a : b; for (const t of TEILE[k] || [k]) felder[t] = c[t] ?? ''; }
      if (!W.name) { const c = [a.vorname, a.nachname].filter(Boolean).length ? a : b; for (const t of TEILE.name) felder[t] = c[t] || (t === 'anrede' ? a.anrede || b.anrede || '' : ''); }
      try { const r = await zusammenfuehren(a, b, felder); toast(`✓ Zusammengeführt: ${fullName(r.rec)}`, '', { label: 'Rückgängig', fn: r.zurueck }); if (danach) danach(r.rec); else if (location.hash.includes(b.id)) location.hash = '#/kontakte/' + a.id; }
      catch (e) { toast('Nicht zusammengeführt: ' + e.message, 'err'); return false; }
    },
  });
  const zeig = () => el.querySelectorAll('[data-kx-w]').forEach(k => { const an = W[k.dataset.kxW] === k.dataset.s; k.classList.toggle('on', an); k.setAttribute('aria-checked', an ? 'true' : 'false'); }); zeig();
  el.addEventListener('click', e => { const k = e.target.closest('[data-kx-w]'); if (k) { W[k.dataset.kxW] = k.dataset.s; zeig(); } });
}
const kurz = c => [artName(c.kategorie), nummern(c)[0], emailsVon(c)[0], c.ort].filter(Boolean).join(' · ');
export function doppelDialog(danach) {
  const { el, close } = modal('Doppelte Kontakte', html`<div class="full" data-kx-dl></div>`, { wide: true });
  const zeig = () => { const L = doppel(); el.querySelector('[data-kx-dl]').innerHTML = (L.length ? html`<p class="muted kx-dinfo">${L.length} ${L.length === 1 ? 'mögliches Doppel' : 'mögliche Doppel'}. Gleiche Nummer oder E-Mail ist ziemlich sicher, gleicher Name nur ein Hinweis.</p>${L.slice(0, 60).map(p => html`<div class="kx-paar ${p.sicher ? 'sicher' : ''}"><div class="grow">${[p.a, p.b].map(c => html`<a class="kx-pk" href="#/kontakte/${c.id}"><b>${fullName(c)}</b><small>${kurz(c)}</small></a>`)}<span class="kx-grund">${p.gruende.join(', ')}</span></div>
      <div class="kx-da"><button type="button" class="btn primary" data-kx-zus="${p.a.id}|${p.b.id}">Zusammenführen</button><button type="button" class="btn" data-kx-versch="${p.a.id}|${p.b.id}">Zwei Personen</button></div></div>`)}` : html`<p class="kx-dinfo">Keine Doppel gefunden 👍</p>`).s; };
  zeig();
  el.addEventListener('click', async e => {
    if (e.target.closest('.kx-pk')) return close();
    const z = e.target.closest('[data-kx-zus]'), v = e.target.closest('[data-kx-versch]');
    if (z) { const [a, b] = z.dataset.kxZus.split('|'); zusammenDialog(a, b, () => { zeig(); danach && danach(); }); }
    if (v) { const [a, b] = v.dataset.kxVersch.split('|').map(id => db.get('contacts', id)); await alsVerschiedenMerken(a, b); toast('Gemerkt: zwei verschiedene Personen'); zeig(); }
  });
}
/** Zusammenführen von einem Kontakt aus: Vorschläge + freie Suche */
export function zusammenMit(c) {
  const V = doppelZu(c);
  const { el, close } = modal(`${fullName(c)} zusammenführen mit …`, html`<div class="full">${V.map(t => html`<div class="kx-paar ${t.sicher ? 'sicher' : ''}"><div class="grow"><b>${fullName(t.c)}</b><small>${kurz(t.c)}</small></div><button type="button" class="btn primary" data-kx-mit="${t.c.id}">Wählen</button></div>`)}${kontaktFeld('contactId', V.length ? 'oder anderen Kontakt suchen' : 'Zweiten Kontakt suchen', '')}<div class="kx-platz"></div></div>`);
  const los = id => { if (!id) return; if (id === c.id) return toast('Das ist derselbe Kontakt', 'err'); close(); zusammenDialog(c, id); };
  el.addEventListener('click', e => { const b = e.target.closest('[data-kx-mit]'); if (b) los(b.dataset.kxMit); });
  el.querySelector('[name=contactId]').addEventListener('change', e => los(e.target.value));
}

// ---------------------------------------------------------------- Beziehung & Karte
export function beziehungDialog(c) {
  const st = { art: BEZIEHUNGEN[0][0] };
  const { el } = modal('Verbindung hinzufügen', html`<div class="full kerf">${kontaktFeld('andere', 'Person', '')}<div class="kfeld"><span class="klabel">ist für ${fullName(c)} …</span><div class="kchips">${[...new Set(BEZIEHUNGEN.map(b => b[0]))].map(a => html`<button type="button" class="kchip ${a === st.art ? 'on' : ''}" data-kx-bz="${a}">${a}</button>`)}</div></div></div>`, {
    saveLabel: 'Verbinden', onSave: async v => {
      if (!v.andere) { toast('Bitte eine Person wählen', 'err'); return false; } if (v.andere === c.id) { toast('Bitte eine andere Person wählen', 'err'); return false; }
      const k = db.get('contacts', c.id); await db.save('contacts', { ...k, beziehungen: [...(k.beziehungen || []).filter(x => x.id !== v.andere), { id: v.andere, art: st.art }] });
      toast(`✓ ${fullName(db.get('contacts', v.andere))} verbunden`);
    } });
  el.addEventListener('click', e => { const b = e.target.closest('[data-kx-bz]'); if (b) { st.art = b.dataset.kxBz; el.querySelectorAll('[data-kx-bz]').forEach(x => x.classList.toggle('on', x === b)); } });
}
/** Tabelle wählen (ein Tipp) → Karte liegt in der ersten Stufe */
export function inTabelle(ids, danach) {
  const L = ids.map(id => db.get('contacts', id)).filter(Boolean); if (!L.length) return;
  sheet(tabellen().map(([k, n]) => ['▤ ' + n, async () => {
    const neu = []; let da = 0; for (const c of L) { if (L.length > 1 && db.all('deals').some(d => d.contactId === c.id && d.board === k)) { da++; continue; } neu.push(await karteAnlegen(c, k)); }
    toast(`✓ ${neu.length === 1 ? 'Karte' : neu.length + ' Karten'} in „${n}“ angelegt${da ? ` · ${da} lagen schon dort` : ''}`, '', neu.length ? { label: 'Rückgängig', fn: async () => { for (const x of neu) await x.zurueck(); } } : null); danach && danach();
  }]), L.length === 1 ? `${fullName(L[0])} in welche Tabelle?` : `${L.length} Kontakte in welche Tabelle?`);
}
