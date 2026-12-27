// Haus mit mehreren Wohnungen: Einheiten in einem Rutsch anlegen/duplizieren, Aufteilungsliste, gemeinsame Angaben für alle ändern.
import * as db from '../db.js';
import { html, raw, inp, sel, modal, toast, eur, num, toCSV, download } from '../util.js';
import { OBJEKT_ARTEN, OBJEKT_STATUS, STATUS_FARBE } from '../consts.js';
import { cLink, empty } from '../ui.js';
import { feld, einlesen } from '../forms/objekt.js';
import { FELDER, einheiten, gemeinsames, hausKey, hausLink, mehrfach, kennzahlen, kurz, miete, istKauf, pruefe, eingabe, titelVorschlag, HAUS_FELDER, NEU, p1, e0, e2, fehlt, haeuser, verguetung } from './felder.js';
import { ed } from './inline.js';
import { statusSetzen, reservierung, offeneKarten, fristText } from './vertrieb.js';

const SP = [['einheit', 'Nr.', 'WE 1'], ['etage', 'Lage', '1. OG links'], ['zimmer', 'Zimmer', ''], ['flaeche', 'm²', ''], ['preis', 'Preis €', ''], ['kalkMiete', 'Miete €', '']];
const naechste = (L, i) => { const n = L.reduce((m, p) => Math.max(m, Number((String(p.einheit || '').match(/(\d+)\s*$/) || [])[1]) || 0), 0); return 'WE ' + (n + i + 1); };

/** Neue Einheiten: mit Vorlage (= duplizieren) oder ganz neu mit gemeinsamer Adresse. Aus Excel/Numbers kopierte Zellen lassen sich einfügen. */
export function einheitenDlg(v0 = {}, { vorlage = null, leer = false, anzahl = vorlage ? 1 : 6 } = {}) {
  const kopf = vorlage ? { ...gemeinsames(vorlage), haus: vorlage.haus || vorlage.strasse || vorlage.titel } : { ...NEU(), ...v0 }, L = vorlage?.haus ? einheiten(hausKey(vorlage.haus)) : vorlage ? [vorlage] : [];
  const kauf = (vorlage || kopf).vermarktung !== 'Miete', S = kauf ? SP : SP.filter(s => s[0] !== 'kalkMiete').map(s => s[0] === 'preis' ? ['preis', 'Kaltmiete €', ''] : s);
  const zeileNeu = i => ({ einheit: naechste(L, i), ...(vorlage && !leer ? { zimmer: vorlage.zimmer, flaeche: vorlage.flaeche, preis: vorlage.preis, kalkMiete: vorlage.kalkMiete, etage: anzahl === 1 ? vorlage.etage : '' } : {}) });
  modal(leer ? 'Einheiten hinzufügen' : vorlage ? 'Einheit duplizieren' : 'Mehrere Wohnungen anlegen', html`
    ${vorlage ? html`<p class="full muted">${leer ? '' : `Vorlage: ${vorlage.titel}. `}Adresse, Baujahr, Energie, Verkäufer und Vergütung werden übernommen${vorlage.haus ? '' : '; beide stehen danach unter demselben Haus'}. Bilder, Käufer und Status nicht.</p>${inp('haus', 'Haus / Projekt', kopf.haus, { cls: 'full', req: 1 })}`
      : html`${sel('vermarktung', 'Kauf oder Miete', ['Kauf', 'Miete'], kopf.vermarktung)}${sel('art', 'Objektart', OBJEKT_ARTEN, kopf.art)}${feld('strasse', kopf)}<div class="ob-ort">${feld('plz', kopf)}${feld('ort', kopf)}</div>${feld('haus', kopf, { ph: 'leer = Straße' })}${feld('baujahr', kopf)}${feld('eigentuemerId', kopf, { cls: 'full' })}`}
    ${sel('status', 'Status der neuen Wohnungen', OBJEKT_STATUS.slice(0, 3), kopf.status && OBJEKT_STATUS.indexOf(kopf.status) < 3 ? kopf.status : vorlage && vorlage.status === 'Aktiv' ? 'Aktiv' : 'Vorbereitung')}
    <div class="f"><span>Anzahl Wohnungen</span><div class="ob-zaehler"><button type="button" class="btn" data-n="-1" aria-label="Eine weniger">−</button><b data-anz></b><button type="button" class="btn" data-n="1" aria-label="Eine mehr">+</button></div></div>
    <div class="full ob-ztab" data-ztab></div><p class="full muted small">Tipp: Zellen aus Excel oder Numbers kopieren und in das erste passende Feld einfügen.</p>`, {
    wide: true, saveLabel: 'Anlegen',
    onMount: el => {
      const box = el.querySelector('[data-ztab]'); let n = 0;
      const zeile = i => { const z = zeileNeu(i), d = document.createElement('div'); d.className = 'ob-zeile'; d.innerHTML = html`${S.map(([k, l, ph]) => html`<label><span>${l}</span><input data-z="${k}" autocomplete="off" ${FELDER[k].t === 'zahl' ? raw('inputmode="decimal"') : ''} placeholder="${ph}" value="${eingabe(k, z[k])}"></label>`)}`.s; return d; };
      const setze = m => { m = Math.max(1, Math.min(60, m)); while (n < m) box.appendChild(zeile(n++)); while (n > m) { box.lastElementChild.remove(); n--; } el.querySelector('[data-anz]').textContent = n; el.querySelector('footer .primary').textContent = n === 1 ? '1 Wohnung anlegen' : n + ' Wohnungen anlegen'; };
      setze(anzahl); el.querySelectorAll('[data-n]').forEach(b => b.onclick = () => setze(n + Number(b.dataset.n)));
      box.addEventListener('paste', e => {
        const t = e.clipboardData?.getData('text/plain') || ''; if (!/[\t\n]/.test(t.trim())) return; e.preventDefault();
        const R = t.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map(x => x.split('\t')), Z = [...box.children], y = Z.indexOf(e.target.closest('.ob-zeile')), x = [...e.target.closest('.ob-zeile').querySelectorAll('input')].indexOf(e.target);
        setze(Math.max(n, y + R.length)); R.forEach((r, i) => r.forEach((w, j) => { const f = box.children[y + i]?.querySelectorAll('input')[x + j]; if (f) f.value = w.trim(); }));
      });
    },
    onSave: async (roh, _, form) => {
      const g = einlesen(roh, form); if (!g) return false;
      const gem = vorlage ? { ...NEU(), ...gemeinsames(vorlage), status: g.status, haus: g.haus } : { ...NEU(), ...g, haus: g.haus || g.strasse };
      if (!gem.haus) { toast('Bitte Straße oder Hausname angeben', 'err'); return false; }
      const h = haeuser().find(x => x.key === hausKey(gem.haus)); if (h) gem.haus = h.name;
      const Z = []; for (const z of form.querySelectorAll('.ob-zeile')) { const r = {}; for (const i of z.querySelectorAll('input')) { const x = pruefe(i.dataset.z, i.value); if (!x.ok) { i.focus(); toast(`${FELDER[i.dataset.z].l}: bitte eine Zahl eingeben`, 'err'); return false; } r[i.dataset.z] = x.v; } Z.push(r); }
      const ids = []; for (const z of Z) { const o = { ...gem, ...z }; const r = await db.save('properties', { ...o, titel: titelVorschlag(o), nr: db.nextNr('OBJ-', 'properties') }); ids.push(r.id); }
      const altHaus = vorlage && !vorlage.haus; if (altHaus) await db.save('properties', { ...db.get('properties', vorlage.id), haus: gem.haus });
      for (const id of ids) await db.log('system', vorlage ? `Angelegt nach Vorlage ${vorlage.titel}` : 'Objekt angelegt', { propertyId: id });
      toast(ids.length === 1 ? 'Wohnung angelegt' : ids.length + ' Wohnungen angelegt', '', { label: 'Rückgängig', fn: async () => { for (const id of ids) { for (const a of db.all('activities').filter(a => a.propertyId === id)) await db.del('activities', a.id); await db.del('properties', id); } if (altHaus) await db.save('properties', { ...db.get('properties', vorlage.id), haus: '' }); } });
      location.hash = hausLink(gem);
    },
  });
}

/** gemeinsame Angaben: nur was geändert wird, gilt danach für alle Einheiten */
function fuerAlle(h) {
  const wert = Object.fromEntries(HAUS_FELDER.map(k => { const s = new Set(h.L.map(p => String(p[k] ?? ''))); return [k, s.size === 1 ? h.L[0][k] : '']; })), gemischt = k => new Set(h.L.map(p => String(p[k] ?? ''))).size > 1;
  const F = HAUS_FELDER.filter(k => FELDER[k].t !== 'janein');
  modal('Angaben für alle Einheiten', html`<p class="full muted">Nur Felder, die du hier änderst, werden bei allen ${h.L.length} Einheiten überschrieben.</p>${inp('haus', 'Haus / Projekt', h.name, { cls: 'full', req: 1 })}
    ${F.map(k => feld(k, wert, gemischt(k) ? { l: FELDER[k].l + ' (verschieden)' } : {}))}`, {
    wide: true, saveLabel: 'Für alle speichern',
    onSave: async (roh, _, form) => {
      const v = einlesen(roh, form); if (!v) return false; const neu = {}; for (const k of F) if (String(v[k] ?? '') !== String(wert[k] ?? '')) neu[k] = v[k];
      if (v.haus !== h.name) neu.haus = v.haus; const K = Object.keys(neu); if (!K.length) return;
      const alt = h.L.map(p => [p.id, Object.fromEntries(K.map(k => [k, p[k]]))]); for (const [id] of alt) await db.save('properties', { ...db.get('properties', id), ...neu });
      toast(`Bei ${alt.length} Einheiten geändert`, '', { label: 'Rückgängig', fn: async () => { for (const [id, a] of alt) await db.save('properties', { ...db.get('properties', id), ...a }); if (neu.haus) location.hash = hausLink({ haus: h.name }); } });
      if (neu.haus) location.hash = hausLink(neu);
    },
  });
}
export async function zusammenfassen(name, L) {
  for (const p of L) await db.save('properties', { ...db.get('properties', p.id), haus: name });
  toast(`${L.length} Objekte unter „${name}“`, '', { label: 'Rückgängig', fn: async () => { for (const p of L) await db.save('properties', { ...db.get('properties', p.id), haus: '' }); } });
}

export const statusWahl = p => html`<select class="ob-st" data-status="${p.id}" style="--c:${STATUS_FARBE[p.status] || '#777'}" aria-label="Status von ${p.titel}">${[...new Set([p.status || 'Vorbereitung', ...OBJEKT_STATUS])].map(s => html`<option ${s === p.status ? raw('selected') : ''}>${s}</option>`)}</select>`;
export function statusBinden(el) { el.querySelectorAll('[data-status]').forEach(s => { s.onclick = e => e.stopPropagation(); s.onchange = () => { const p = db.get('properties', s.dataset.status), neu = s.value; s.value = p.status; s.blur(); statusSetzen(p, neu); }; }); }
/** Käufer bzw. wie viele Interessenten */
export function werZelle(p) {
  const r = reservierung(p), n = offeneKarten(p).length;
  return r?.contactId && db.get('contacts', r.contactId) ? html`${cLink(r.contactId)}${p.status === 'Reserviert' && r.tage !== null ? html`<small class="${r.tage <= 3 ? 'bad' : ''}">${fristText(r)}</small>` : ''}` : n ? html`<span class="muted">${n === 1 && offeneKarten(p)[0].contactId ? html`${cLink(offeneKarten(p)[0].contactId)}` : n + ' Interessenten'}</span>` : '';
}
export const stand = L => ({ frei: L.filter(p => ['Aktiv', 'Vorbereitung', 'Akquise'].includes(p.status)).length, res: L.filter(p => ['Reserviert', 'Notartermin'].includes(p.status)).length, weg: L.filter(p => p.status === 'Verkauft / Vermietet').length });
export const balken = L => { const s = stand(L); return html`<div class="ob-balken" role="img" aria-label="${s.frei} frei, ${s.res} reserviert, ${s.weg} vergeben"><i class="weg" style="flex:${s.weg}"></i><i class="res" style="flex:${s.res}"></i><i class="frei" style="flex:${s.frei}"></i></div>`; };

export function hausSeite(el, key) {
  const h = haeuser().find(x => x.key === key); if (!h) { el.innerHTML = html`<a href="#/objekte" class="back">← Objekte</a>${empty('Haus nicht gefunden')}`.s; return; }
  const alle = h.L, L = alle.filter(p => p.status !== 'Archiv'), whg = L.filter(p => !mehrfach(p)), Z = whg.length ? whg : L, s = stand(Z), sum = (f, X = Z) => X.reduce((x, p) => x + (Number(f(p)) || 0), 0), kaufL = Z.filter(istKauf), offen = kaufL.filter(p => p.status !== 'Verkauft / Vermietet');
  const mitM2 = kaufL.filter(p => kennzahlen(p).m2), fl = sum(p => p.flaeche), mm = Z.filter(p => miete(p)), adr = [...new Set(L.map(p => [p.strasse, [p.plz, p.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')).filter(Boolean))];
  const personen = ['eigentuemerId', 'verwalterId', 'notarId'].map(k => [FELDER[k].l, [...new Set(L.map(p => p[k]).filter(id => id && db.get('contacts', id)))]]).filter(x => x[1].length);
  el.innerHTML = html`<a href="#/objekte" class="back">← Objekte</a><div class="head"><div><h1>${h.name}</h1><p class="muted">${adr.length === 1 ? adr[0] : adr.length + ' Adressen'} · ${Z.length} ${Z.length === 1 ? 'Einheit' : 'Einheiten'}${Z.length < L.length ? ' (das ganze Haus als eigenes Objekt zählt in den Summen nicht mit)' : ''}</p></div></div>
    <div class="ob-akt"><button class="btn primary" data-neu>+ Einheiten</button><button class="btn" data-alle>Für alle ändern</button><button class="btn" data-csv>Liste exportieren</button></div>
    ${balken(Z)}
    <div class="ob-zahlen"><div><b>${s.frei}</b><span>frei</span></div><div><b>${s.res}</b><span>reserviert</span></div><div><b>${s.weg}</b><span>vergeben</span></div>${kaufL.length ? html`<div><b>${offen.some(p => p.preis) ? eur(sum(p => p.preis, offen)) : '–'}</b><span>Volumen offen</span></div><div><b>${mitM2.length ? eur(sum(p => p.preis, mitM2) / sum(p => p.flaeche, mitM2)) : '–'}</b><span>Ø Preis je m²</span></div>` : ''}<div><b>${mm.length ? eur(sum(miete, mm)) : '–'}</b><span>Miete / Monat${mm.length && mm.length < Z.length ? ` (${mm.length} von ${Z.length})` : ''}</span></div></div>
    <section class="card flush ob-liste"><table class="ob-tbl haus"><thead><tr><th>Einheit</th><th class="z">Zimmer</th><th class="z">m²</th><th class="z">Preis</th><th class="z">€/m²</th><th class="z">Miete</th><th class="z">Rendite</th><th>Status</th><th>Käufer / Interessent</th><th></th></tr></thead><tbody>
      ${L.map(p => { const k = kennzahlen(p), f = fehlt(p).length; return html`<tr data-id="${p.id}"><td class="t"><a href="#/objekte/${p.id}"><b>${kurz(p)}</b><small>${p.nr}${f ? ` · ${f} offen` : ''}</small></a></td>
        <td class="z" data-l="Zimmer">${ed(p, 'zimmer', { leer: '–' })}</td><td class="z" data-l="m²">${ed(p, 'flaeche', { text: p.flaeche ? num(p.flaeche, 2) : '', leer: '–' })}</td><td class="z" data-l="${istKauf(p) ? 'Preis' : 'Kaltmiete'}">${ed(p, 'preis', { leer: '–' })}</td><td class="z" data-l="€/m²">${e0(istKauf(p) ? k.m2 : null)}</td>
        <td class="z" data-l="Miete">${istKauf(p) ? ed(p, 'kalkMiete', { text: k.miete ? e2(k.miete) : '', leer: '–' }) : e2(k.miete)}</td><td class="z" data-l="Rendite">${p1(k.brutto)}</td><td class="s">${statusWahl(p)}</td><td class="w">${werZelle(p)}</td>
        <td class="a"><button type="button" class="mini" data-dup="${p.id}" title="Einheit duplizieren" aria-label="${kurz(p)} duplizieren">⧉</button><button type="button" class="mini" data-akt="property:${p.id}" aria-label="Weitere Aktionen">⋯</button></td></tr>`; })}</tbody>
      <tfoot><tr><td>Summe</td><td></td><td class="z">${fl ? num(fl, 2) : '–'}</td><td class="z">${kaufL.some(p => p.preis) ? eur(sum(p => p.preis, kaufL)) : '–'}</td><td></td><td class="z">${mm.length ? e2(sum(miete, mm)) : '–'}</td><td colspan="4"></td></tr></tfoot></table></section>
    ${alle.length > L.length ? html`<p class="muted small">${alle.length - L.length} archivierte Einheit(en) ausgeblendet.</p>` : ''}
    ${personen.length ? html`<section class="card"><h2>Kontakte zum Haus</h2>${personen.map(([l, I]) => html`<div class="kv"><span>${l}</span><b>${I.map((id, i) => html`${i ? ', ' : ''}${cLink(id)}`)}</b></div>`)}<div class="kv"><span>Vergütung offen</span><b>${eur(sum(verguetung, offen))}</b></div></section>` : ''}`.s;
  statusBinden(el);
  el.querySelector('[data-neu]').onclick = () => einheitenDlg({}, { vorlage: Z[0] || alle[0], leer: true });
  el.querySelector('[data-alle]').onclick = () => fuerAlle(h);
  el.querySelectorAll('[data-dup]').forEach(b => b.onclick = () => einheitenDlg({}, { vorlage: db.get('properties', b.dataset.dup) }));
  // ohne Namen und Vergütung – die Liste lässt sich so auch weitergeben
  el.querySelector('[data-csv]').onclick = () => { const z = v => v == null || v === '' ? '' : String(Math.round(v * 100) / 100).replace('.', ','); download(`aufteilungsliste-${key.replace(/ /g, '-')}.csv`, toCSV(L, [['nr', 'Nr'], ['einheit', 'Einheit'], ['etage', 'Lage'], [p => z(p.zimmer), 'Zimmer'], [p => z(p.flaeche), 'Wohnfläche m²'], [p => z(p.preis), L.some(istKauf) ? 'Preis' : 'Kaltmiete'], [p => z(istKauf(p) ? kennzahlen(p).m2 : null), 'Preis je m²'], [p => z(miete(p)), 'Miete mtl.'], ['status', 'Status']]), 'text/csv'); };
}
