// Objekt anlegen (kurz: das Nötigste auf einer Seite) und bearbeiten (gegliedert in Reiter).
import * as db from '../db.js';
import { html, raw, inp, area, sel, chk, modal, toast } from '../util.js';
import { OBJEKT_ARTEN, OBJEKT_STATUS } from '../consts.js';
import { kontaktFeld } from '../auswahl.js';
import { FELDER, REITER, reiterVon, label, eingabe, pruefe, titelVorschlag, gleicheAdresse, gemeinsames, haeuser, NEU, WEB_AN, hausKey } from '../objekte/felder.js';
import { waehle } from '../objekte/bild.js';

/** ein Formularfeld nach Feldbeschreibung */
export function feld(k, p, o = {}) {
  const f = FELDER[k], l = o.l || label(k, p), v = p[k];
  if (f.t === 'wahl') return sel(k, l, f.o, v, { blank: f.pflicht ? 0 : 1, cls: o.cls });
  if (f.t === 'datum') return inp(k, l, v, { type: 'date', cls: o.cls });
  if (f.t === 'janein') return chk(k, l, v, { cls: o.cls });
  if (f.t === 'lang') return area(k, l, v, { rows: f.z });
  if (f.t === 'kontakt') return kontaktFeld(k, l, v, { kategorie: f.kat, cls: o.cls });
  return html`<label class="f ${o.cls || ''}"><span>${l}</span><span class="ob-ein"><input name="${k}" type="text" autocomplete="off" ${f.t === 'zahl' ? raw('inputmode="decimal"') : f.im ? raw(`inputmode="${f.im}"`) : ''} ${o.list ? raw(`list="${o.list}"`) : ''} value="${eingabe(k, v)}" placeholder="${o.ph ?? f.ph ?? ''}">${f.e ? html`<i>${f.e}</i>` : ''}</span></label>`;
}
/** Eingaben in Zahlen wandeln; meldet das erste Feld, das keine Zahl ist */
export function einlesen(v, form, zeigeReiter) {
  const out = { ...v };
  for (const k of Object.keys(v)) {
    if (!FELDER[k]) continue; const r = pruefe(k, v[k]);
    if (!r.ok) { zeigeReiter?.(reiterVon(k)); form.querySelector(`[name="${k}"]`)?.focus(); toast(`${FELDER[k].l}: bitte eine Zahl eingeben, z. B. 185.000 oder 70,6`, 'err'); return null; }
    out[k] = r.v;
  }
  return out;
}

export const propertyForm = (p = {}, done, opt = {}) => p.id ? bearbeiten(p, done, opt) : neu(p, done);

function neu(p0, done) {
  const p = { ...NEU(), ...p0 }; let vorlage = null;
  modal('Neues Objekt', html`
    ${sel('vermarktung', 'Kauf oder Miete', ['Kauf', 'Miete'], p.vermarktung)}${sel('art', 'Objektart', OBJEKT_ARTEN, p.art)}
    ${feld('strasse', p)}<div class="ob-ort">${feld('plz', p)}${feld('ort', p)}</div>
    <div class="full ob-haus" hidden></div>
    ${feld('zimmer', p)}${feld('flaeche', p)}
    ${feld('preis', p, { l: 'Preis' })}${feld('etage', p)}
    ${inp('titel', 'Titel (leer = Vorschlag)', p.titel, { cls: 'full' })}
    ${sel('status', 'Status', OBJEKT_STATUS.slice(0, 4), p.status)}${kontaktFeld('eigentuemerId', 'Verkäufer / Bauträger', p.eigentuemerId, { kategorie: 'Bauträger / Verkäufer' })}
    <p class="full muted small">Alles Weitere (Miete, Energie, Beschreibung …) trägst du später auf der Objektseite ein. <button type="button" class="ob-link" data-mehrere>Mehrere Wohnungen in einem Haus anlegen</button></p>`, {
    wide: true, saveLabel: 'Anlegen',
    onMount: (el, close) => {
      const f = el.querySelector('form'), g = n => f.elements[n], box = el.querySelector('.ob-haus');
      const neuRechnen = () => {
        const v = { art: g('art').value, ort: g('ort').value.trim(), etage: g('etage').value.trim(), zimmer: pruefe('zimmer', g('zimmer').value).v };
        g('titel').placeholder = titelVorschlag(v);
        g('preis').closest('label').querySelector('span').textContent = g('vermarktung').value === 'Miete' ? 'Kaltmiete / Monat' : 'Kaufpreis';
        const L = gleicheAdresse({ strasse: g('strasse').value, ort: g('ort').value }, ''); vorlage = L[0] || null; if (box.dataset.id !== (L[0]?.id || '')) { box.dataset.id = L[0]?.id || ''; box.dataset.an = '1'; }
        box.hidden = !L.length; box.innerHTML = L.length ? html`<label class="f chk"><input type="checkbox" data-uebernehmen ${box.dataset.an === '1' ? raw('checked') : ''}><span>Gehört zu ${L[0].haus || L[0].strasse} (${L.length} ${L.length === 1 ? 'Objekt' : 'Objekte'} dort): als Haus zusammenfassen und Baujahr, Energie, Verkäufer usw. übernehmen</span></label>`.s : '';
      };
      f.addEventListener('input', neuRechnen); f.addEventListener('change', e => { if (e.target.matches('[data-uebernehmen]')) box.dataset.an = e.target.checked ? '1' : ''; else neuRechnen(); }); neuRechnen();
      el.querySelector('[data-mehrere]').onclick = async () => { const { einheitenDlg } = await import('../objekte/einheiten.js'); const v = Object.fromEntries(['vermarktung', 'art', 'strasse', 'plz', 'ort', 'status', 'eigentuemerId'].map(k => [k, g(k).value])); close(); einheitenDlg(v); };
    },
    onSave: async (roh, _, form) => {
      const v = einlesen(roh, form); if (!v) return false;
      if (!v.titel && !v.strasse) { toast('Bitte Straße oder Titel angeben', 'err'); form.elements.strasse.focus(); return false; }
      const mit = vorlage && form.querySelector('[data-uebernehmen]')?.checked, gem = mit ? gemeinsames(vorlage) : {}, haus = mit ? vorlage.haus || vorlage.strasse : p.haus || '';
      for (const k of Object.keys(v)) if (v[k] === '' && gem[k] !== undefined) delete v[k];
      const rec = await db.save('properties', { ...p, ...gem, ...v, haus, titel: v.titel || titelVorschlag({ ...gem, ...v }), nr: db.nextNr('OBJ-', 'properties') });
      if (mit && !vorlage.haus) for (const x of gleicheAdresse(rec)) if (!x.haus) await db.save('properties', { ...x, haus });
      await db.log('system', 'Objekt angelegt', { propertyId: rec.id }); toast('Objekt angelegt'); done && done(rec);
    },
  });
}

function bearbeiten(p, done, { feld: ziel = '', reiter = '' } = {}) {
  p = db.get('properties', p.id) || p; let bild = p.bildIntern || '';
  const R = [...REITER.map(([k, n]) => [k, n]), ...(WEB_AN() ? [['website', 'Website']] : [])], start = ziel ? reiterVon(ziel === 'bild' ? 'bilder' : ziel) : reiter || 'basis';
  const breit = { titel: 1, eigentuemerId: 1 }, H = haeuser();
  const inhalt = { energie: [html`<h4 class="full">Energieausweis & Heizung</h4>`], texte: [html`<div class="full ob-bildw"><div class="ob-bild" data-bild></div><div><button type="button" class="btn" data-bildneu>Titelbild wählen</button><button type="button" class="btn ghost" data-bildweg>Entfernen</button><p class="muted small">Wird im CRM, in Angeboten und auf Kundenlinks gezeigt.</p></div></div>`] };
  const web = () => html`${chk('webOnline', 'Auf der Website zeigen', p.webOnline)}${chk('webTeaser', 'Teaser: Preis, Adresse & Zahlen nur auf Anfrage', p.webTeaser ?? true)}
    ${sel('webBadge', 'Hinweis auf der Karte', [['', 'automatisch (Neu / Reserviert)'], ['badge_neu', 'Neu'], ['badge_exklusiv', 'Exklusiv'], ['badge_reduziert', 'Reserviert']], p.webBadge)}${inp('webTeaserBilder', 'Öffentliche Fotos im Teaser', p.webTeaserBilder ?? 4, { type: 'number' })}
    ${inp('webFotosMehr', 'Weitere Fotos auf Anfrage (Anzahl)', p.webFotosMehr, { type: 'number' })}${inp('webPos', 'Reihenfolge auf der Website', p.webPos, { type: 'number' })}${inp('mailId', 'Kennung für Info-Mail (optional)', p.mailId, { cls: 'full' })}
    ${area('webBeschreibungTeaser', 'Teaser-Beschreibung (ohne Preis/Adresse) – leer = Objektbeschreibung', p.webBeschreibungTeaser)}${area('webLageTeaser', 'Teaser-Lage (ohne genaue Adresse)', p.webLageTeaser, { rows: 2 })}`;
  const seite = k => k === 'website' ? web() : html`${inhalt[k] || ''}${REITER.find(r => r[0] === k)[2].filter(x => !(k === 'zahlen' && p.vermarktung === 'Miete' && x !== 'preis' && x !== 'hausgeld' && x !== 'kalkHg')).map(x => feld(x, p, { cls: breit[x] ? 'full' : '', ...(x === 'haus' ? { list: 'ob-haeuser' } : x === 'verguetung' ? { ph: String(db.settings().verguetung || 8000) + ' (Standard)' } : x === 'titel' ? { ph: titelVorschlag(p) } : {}) }))}`;
  modal('Objekt bearbeiten', html`<div class="full ob-reiter" role="tablist">${R.map(([k, n]) => html`<button type="button" role="tab" data-r="${k}">${n}</button>`)}</div>
    <datalist id="ob-haeuser">${H.map(h => html`<option value="${h.name}"></option>`)}</datalist>
    ${R.map(([k]) => html`<div class="full ob-seite" data-s="${k}" role="tabpanel"><div class="grid">${seite(k)}</div></div>`)}`, {
    wide: true,
    onMount: el => {
      zeigeR(el, start);
      el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => zeigeR(el, b.dataset.r));
      const male = () => { el.querySelector('[data-bild]').style.backgroundImage = bild ? `url('${bild.replace(/['")\\]/g, '')}')` : ''; el.querySelector('[data-bildweg]').hidden = !bild; }; male();
      el.querySelector('[data-bildneu]').onclick = () => waehle(d => { bild = d; male(); }); el.querySelector('[data-bildweg]').onclick = () => { bild = ''; male(); };
      if (ziel && ziel !== 'bild') setTimeout(() => { const n = el.querySelector(`[name="${ziel}"]`), e = n?.type === 'hidden' ? n.closest('.aw')?.querySelector('.aw-q') : n; if (e) { e.focus(); e.scrollIntoView({ block: 'center' }); e.closest('.f')?.classList.add('ob-ziel'); } }, 60);
    },
    onSave: async (roh, _, form) => {
      const v = einlesen(roh, form, k => zeigeR(form, k)); if (!v) return false;
      const alt = db.get('properties', p.id) || p; if (!v.titel) v.titel = titelVorschlag({ ...alt, ...v });
      if (v.haus) v.haus = H.find(h => h.key === hausKey(v.haus))?.name || v.haus;   // gleiche Schreibweise wie das vorhandene Haus
      const rec = await db.save('properties', { ...alt, ...v, bildIntern: bild, nr: alt.nr || db.nextNr('OBJ-', 'properties') });
      if (alt.status !== v.status) await db.log('system', `Status: ${alt.status} → ${v.status}`, { propertyId: rec.id });
      toast('Objekt gespeichert'); done && done(rec);
    },
    danger: { label: 'Löschen', confirm: `Objekt „${p.titel}“ wirklich löschen?${(n => n ? ` ${n} Karte${n === 1 ? '' : 'n'} in der Pipeline bleiben ohne Objekt bestehen.` : '')(db.all('deals').filter(d => d.propertyId === p.id).length)}`, fn: async () => { await db.del('properties', p.id); location.hash = '#/objekte'; } },
  });
}
function zeigeR(el, k) { el.querySelectorAll('[data-s]').forEach(s => { s.hidden = s.dataset.s !== k; }); el.querySelectorAll('[data-r]').forEach(b => { const an = b.dataset.r === k; b.classList.toggle('on', an); b.setAttribute('aria-selected', an); if (an) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }); }
