// Kontakte einlesen: CSV (Excel, Google, Outlook) oder vCard (.vcf vom iPhone) – mit Vorschau und Abgleich gegen Vorhandenes.
import * as db from '../db.js';
import { html, modal, toast, parseCSV, fullName, sel, inp } from '../util.js';
import { KONTAKT_ARTEN } from '../consts.js';
import { finde, telKern, mailKern } from '../abgleich.js';
import { vcards, nameTeile, istMobil } from './zerlegen.js';
import { anlegen, aendern, ergaenzung, nummern, emailsVon } from './daten.js';

const SPALTEN = { vorname: ['vorname', 'first name', 'given name', 'rufname'], nachname: ['nachname', 'last name', 'family name', 'familienname', 'zuname'], name: ['name', 'kontakt', 'full name', 'display name', 'anzeigename'], firma: ['firma', 'company', 'organization', 'organisation', 'organization name', 'unternehmen'], anrede: ['anrede'],
  email: ['email', 'e-mail', 'mail', 'e-mail-adresse', 'e-mail address', 'e-mail 1 - value'], email2: ['e-mail 2 - value', 'e-mail 2 address', 'email 2', 'email2', 'weitere e-mails'], tel: ['tel', 'telefon', 'telefonnummer', 'festnetz', 'phone', 'home phone', 'business phone', 'telefon geschäftlich', 'telefon privat', 'phone 1 - value'], mobil: ['mobil', 'handy', 'mobiltelefon', 'mobile', 'mobile phone', 'mobilnummer', 'phone 2 - value'], tel3: ['phone 3 - value', 'weitere nummern'],
  strasse: ['strasse', 'straße', 'adresse', 'street', 'home street', 'address 1 - street'], plz: ['plz', 'postleitzahl', 'zip', 'postal code', 'home postal code', 'address 1 - postal code'], ort: ['ort', 'stadt', 'city', 'home city', 'address 1 - city', 'wohnort'], kategorie: ['kategorie', 'art'], quelle: ['quelle'], tags: ['tags', 'schlagworte', 'labels'], notiz: ['notiz', 'notizen', 'notes', 'bemerkung', 'kommentar'], geburtstag: ['geburtstag', 'birthday'] };
function ausCSV(text) {
  return parseCSV(text).map(z => {
    const g = k => { for (const s of SPALTEN[k]) if (z[s]) return z[s]; return ''; }, r = Object.fromEntries(Object.keys(SPALTEN).map(k => [k, g(k)]));
    if (!r.vorname && !r.nachname && r.name) { const t = nameTeile(r.name); Object.assign(r, { vorname: t.vorname, nachname: t.nachname, firma: r.firma || t.firma, anrede: r.anrede || t.anrede }); }
    const T = [r.mobil, r.tel, r.tel3].flatMap(x => x.split(/\s*:::\s*|[;\n]/)).map(x => x.trim()).filter(x => telKern(x)), M = [r.email, r.email2].flatMap(x => x.split(/\s*:::\s*|[;\s]+/)).filter(x => /@/.test(x));
    r.mobil = T.find(istMobil) || ''; r.tel = T.find(x => !istMobil(x)) || ''; r.telefone = T.filter(x => x !== r.mobil && x !== r.tel); r.email = M[0] || ''; r.emails = M.slice(1);
    const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(r.geburtstag); r.geburtstag = d ? `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}` : /^\d{4}-\d\d-\d\d$/.test(r.geburtstag) ? r.geburtstag : '';
    for (const k of ['name', 'email2', 'tel3']) delete r[k]; return r;
  });
}
/** Zeilen einordnen: neu · schon da (gleiche Nummer/E-Mail) · doppelt in der Datei · ohne Name */
function pruefen(L) {
  const M = new Map(), out = { neu: [], da: [], doppelt: 0, leer: 0, name: 0 };
  for (const r of L) {
    if (!r.vorname && !r.nachname && !r.firma) { if (!r.email && !nummern(r).length) { out.leer++; continue; } r.nachname = r.email || nummern(r)[0]; }
    const K = [...emailsVon(r).map(mailKern), ...nummern(r).map(telKern)].filter(Boolean); if (K.some(k => M.has(k))) { out.doppelt++; continue; } K.forEach(k => M.set(k, r));
    let t = []; for (const m of emailsVon(r)) t = t.concat(finde({ email: m })); for (const n of nummern(r)) t = t.concat(finde({ tel: n })); const s = t.find(x => x.sicher);
    if (s) out.da.push({ r, c: s.c }); else { if (finde({ name: fullName(r) }).length) { out.name++; r._name = true; } out.neu.push(r); }
  }
  return out;
}
export function importDialog(danach) {
  let P = null; const { el } = modal('Kontakte einlesen', html`<div class="full kx-imp"><p class="muted">CSV aus Excel, Google oder Outlook, oder eine vCard-Datei (.vcf) vom iPhone. Spalten wie Name, Telefon, E-Mail und Ort werden erkannt.</p>
    <label class="btn kx-datei">Datei wählen<input type="file" accept=".csv,.vcf,text/csv,text/vcard,text/x-vcard"></label><div data-kx-vor></div></div>`, {
    wide: true, saveLabel: 'Einlesen', onSave: async v => {
      if (!P) { toast('Bitte zuerst eine Datei wählen', 'err'); return false; } if (!P.neu.length && !(P.da.length && v.da === 'erg')) { toast('Nichts zu übernehmen', 'err'); return false; }
      const zur = []; let erg = 0; const tag = v.tag.trim(), knopf = el.querySelector('footer .primary'); knopf.disabled = true;
      for (const { _name, ...r } of P.neu) { const e = await anlegen({ ...r, kategorie: KONTAKT_ARTEN.includes(r.kategorie) ? r.kategorie : v.kategorie, tags: [r.tags, tag].filter(Boolean).join(', '), importiert: new Date().toISOString() }, { text: 'Kontakt eingelesen (Import)' }); zur.push(e.zurueck); }
      if (v.da === 'erg') for (const { r, c } of P.da) { const g = ergaenzung(db.get('contacts', c.id), { ...r, tags: [r.tags, tag].filter(Boolean).join(', ') }), a = await aendern(c.id, g.patch); if (a) { erg++; zur.push(a.zurueck); } }
      toast(`✓ ${P.neu.length} neu${erg ? `, ${erg} ergänzt` : ''}`, '', { label: 'Rückgängig', fn: async () => { for (const z of zur) await z(); toast('Import zurückgenommen'); } }); danach && danach();
    },
  });
  el.querySelector('[type=file]').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; const vor = el.querySelector('[data-kx-vor]');
    try {
      const buf = await f.arrayBuffer(); let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('windows-1252').decode(buf); }   // Excel speichert CSV oft in alter Kodierung
      P = pruefen(/BEGIN:VCARD/i.test(t) ? vcards(t) : ausCSV(t));
    } catch (x) { P = null; vor.innerHTML = html`<p class="warn">Datei nicht lesbar: ${x.message}</p>`.s; return; }
    vor.innerHTML = html`<div class="kx-zahl"><div><b>${P.neu.length}</b>neu</div><div><b>${P.da.length}</b>schon da</div><div><b>${P.doppelt + P.leer}</b>übersprungen</div></div>
      ${P.name ? html`<p class="muted">${P.name} der neuen heißen wie ein vorhandener Kontakt, haben aber andere Nummern. Danach unter „Dubletten“ prüfen.</p>` : ''}
      <div class="grid">${sel('kategorie', 'Art, wenn in der Datei keine steht', KONTAKT_ARTEN, 'Sonstige')}${inp('tag', 'Tag für alle (optional)', '', { ph: 'z. B. Messe Hof 2026' })}${P.da.length ? sel('da', 'Schon vorhandene', [['erg', 'fehlende Angaben ergänzen'], ['nix', 'nicht anfassen']], 'erg', { cls: 'full' }) : ''}</div>
      <ul class="kx-il">${P.neu.slice(0, 6).map(r => html`<li><b>${fullName(r)}</b> <span class="muted">${[nummern(r)[0], r.email, r.ort].filter(Boolean).join(' · ')}</span></li>`)}${P.da.slice(0, 4).map(({ r, c }) => html`<li class="da"><b>${fullName(r)}</b> <span class="muted">→ ${fullName(c)}: ${ergaenzung(c, r).neu.join(', ') || 'nichts Neues'}</span></li>`)}</ul>`.s;
    el.querySelector('footer .primary').textContent = P.neu.length ? `${P.neu.length} einlesen` : 'Ergänzen';
  };
}
