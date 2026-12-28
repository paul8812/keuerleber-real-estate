// Objektvergleich als Kundenlink: zwei bis drei Wohnungen antippen, Link verschicken. Dazu die Daten für Käufer-Links.
// WICHTIG: Was in einen Link kommt, steht hier Feld für Feld (kaufDaten). Nie ganze Objekte kopieren: Abgabepreis und Vergütung bleiben im CRM.
import * as db from './db.js';
import { html, raw, toast, modal, confirmDlg, fullName, fmtDate, today, addDays, eur, num } from './util.js';
import { contactOpts, matchesForContact } from './ui.js';
import { estGrundtarif } from './anlage.js';
import { bildVon } from './objekte/felder.js';
import { spanne } from './objekte/vertrieb.js';
import { objektWerte, vertriebsObjekte } from './views/angebote.js';
import * as KL from './kundenlinks.js';

const KAUF = /Interessent \(Kauf\)|Käufer|Investor/;
const zahl = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const ort = p => [p.strasse, [p.plz, p.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const kurz = p => p?.strasse || p?.titel || 'Wohnung';
const anrede = c => c ? [c.anrede, c.nachname].filter(Boolean).join(' ') || fullName(c) : '';

// ---------------------------------------------------------------- Daten für die Kundenseite
/** Eckdaten einer Wohnung für Käufer (Whitelist) */
export function kaufDaten(p) {
  const w = objektWerte(p);
  return { kp: w.kp, miete: w.miete, nu: w.nu, hg: w.hg, zins: w.zins, afa: w.afa, geb: w.geb, gut: !!w.gut, qm: w.qm, zi: w.zi, bj: String(w.bj || ''), e: w.e || '', verm: !!w.verm, stat: w.miete || w.verm ? w.stat || '' : '', en: w.en || '', pl: (w.pl || []).slice(0, 5), d: /provision|courtage|abgabepreis|einkaufspreis|aufschlag|vergütung/i.test(w.d || '') ? '' : w.d || '' };
}
/** Annahmen für den Kunden: aus seinem Investor-Profil geschätzt, sonst deine Angebots-Standardwerte. kp = teuerste Wohnung */
export function annahmenFuer(c, kp, zins) {
  const S = db.settings().angebot || {}, A = { ek: zahl(S.ek) ?? 20, zins: zins || zahl(S.zins) || 4.5, tilg: zahl(S.tilg) ?? 1, st: zahl(S.st) ?? 42, nk: zahl(S.nk) ?? 5.5 }, aus = [];
  const ek = spanne(c?.inv_ek), geld = ek ? (Number.isFinite(ek[1]) ? (ek[0] + ek[1]) / 2 : ek[0]) : 0;
  if (geld > 0 && kp > 0) { A.ek = Math.max(0, Math.min(40, Math.floor((geld / kp * 100) - A.nk))); aus.push('Eigenkapital ' + c.inv_ek + (/€|euro/i.test(c.inv_ek) ? '' : ' €')); }
  const br = spanne(c?.inv_brutto), b = br ? (Number.isFinite(br[1]) ? (br[0] + br[1]) / 2 : br[0]) : 0;
  if (b >= 1000 && b < 60000) { const zve = b * 12 * .82 - 1266; A.st = Math.max(0, Math.min(45, Math.round((estGrundtarif(zve + 1000) - estGrundtarif(zve)) / 10))); aus.push('Steuersatz grob aus dem Brutto geschätzt'); }   // Einzelveranlagung, pauschal 18 % Vorsorge
  return { ...A, aus };
}
const klein = quelle => new Promise(ok => {
  if (!quelle) return ok(''); const i = new Image(); if (/^https?:/.test(quelle)) i.crossOrigin = 'anonymous';
  i.onload = () => { for (const [b, q] of [[1000, .74], [900, .62], [720, .55], [560, .5]]) { const s = Math.min(1, b / i.naturalWidth), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * s); c.height = Math.round(i.naturalHeight * s); try { c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); const d = c.toDataURL('image/jpeg', q); if (d.length < 150000) return ok(d); } catch { return ok(''); } } ok(''); };
  i.onerror = () => ok(''); i.src = quelle;
});
/** Titelbild verkleinert (unter 150 KB), '' wenn keins da ist */
export const bildFuerLink = p => klein(bildVon(p));
/** rechnung:{…} für einen Objekt-Link; ohne Beispielrechnung nur die Eckdaten, die ohnehin im Inserat stehen */
export function rechnungFuerLink(p, { rechnen, contact = null } = {}) {
  const mietobjekt = (p.vermarktung || 'Kauf') !== 'Kauf', d = kaufDaten(p);
  if (mietobjekt) return { art: 'Miete', zeigen: false, kp: d.kp, qm: d.qm, zi: d.zi, bj: d.bj, e: d.e, en: d.en };
  if (!rechnen) return { art: 'Kauf', zeigen: false, kp: d.kp, qm: d.qm, zi: d.zi, bj: d.bj, e: d.e, en: d.en, d: d.d };
  const { ek, zins, tilg, st, nk } = annahmenFuer(contact, d.kp, d.zins);
  return { ...d, art: 'Kauf', zeigen: true, ek, zins, tilg, st, nk };
}

// ---------------------------------------------------------------- Dialog
export function vergleichDlg({ contactId = '', propertyIds = [] } = {}) {
  const alle = vertriebsObjekte(); let c = contactId ? db.get('contacts', contactId) : null;
  if (alle.filter(p => objektWerte(p).kp > 0).length < 2) { toast('Für einen Vergleich brauchst du zwei Wohnungen mit Kaufpreis im Vertrieb', 'err'); return; }
  const treffer = () => new Map(c ? matchesForContact(c).map(x => [x.p.id, x.m.score]) : []);
  const an = new Set(propertyIds.filter(id => alle.some(p => p.id === id && objektWerte(p).kp > 0)).slice(0, 3)), selbst = new Set(); let von = !!an.size;
  const FELD = [['ek', 'Eigenkapital %', 100], ['zins', 'Zins %', 15], ['tilg', 'Tilgung %', 10], ['st', 'Steuersatz %', 50]];
  modal(c ? `Vergleich für ${fullName(c)}` : 'Vergleich senden', html`
    ${c ? '' : html`<label class="f full"><span>Für wen?</span><select name="contactId"><option value="">– Kontakt wählen (oder Name unten eintragen) –</option>${contactOpts().map(([id, n]) => html`<option value="${id}">${n}</option>`)}</select></label>
      <label class="f" data-vgl-frei><span>Name (falls kein Kontakt)</span><input name="name" placeholder="z. B. Herr Weber"></label><label class="f" data-vgl-frei><span>E-Mail (falls kein Kontakt)</span><input name="email" type="email" placeholder="name@beispiel.de"></label>`}
    <div class="full"><p class="vgl-t">Tippe 2 oder 3 Wohnungen an</p><div class="vgl-wahl"></div></div>
    <details class="full vgl-ann"><summary>Annahmen <span></span></summary><div class="vgl-felder">${FELD.map(([k, l]) => html`<label class="f"><span>${l}</span><input name="a_${k}" inputmode="decimal"></label>`)}</div><p class="muted small" data-vgl-aus></p></details>`, {
    wide: true, saveLabel: 'Link erstellen',
    onMount: m => {
      const los = m.querySelector('footer .primary'), F = k => m.querySelector(`[name=a_${k}]`);
      const annahmen = () => {
        const P = alle.filter(p => an.has(p.id)).map(objektWerte), A = annahmenFuer(c, Math.max(0, ...P.map(w => w.kp)), P[0]?.zins);
        for (const [k] of FELD) if (!selbst.has(k)) F(k).value = num(A[k], 2);
        m.querySelector('[data-vgl-aus]').textContent = A.aus.length ? `Aus dem Kontakt: ${A.aus.join(' · ')}. Der Kunde kann alles selbst verstellen.` : 'Deine Standardwerte. Der Kunde kann alles selbst verstellen.';
        m.querySelector('.vgl-ann summary span').textContent = FELD.map(([k, l]) => `${l.replace(' %', '')} ${F(k).value} %`).join(' · ');
        los.disabled = an.size < 2; los.textContent = an.size < 2 ? (an.size ? 'Noch eine Wohnung' : 'Wohnungen wählen') : `Link mit ${an.size} Wohnungen erstellen`;
      };
      const zeichne = () => {
        const T = treffer(), P = [...alle].sort((a, b) => (T.get(b.id) || 0) - (T.get(a.id) || 0) || (b.status === 'Aktiv') - (a.status === 'Aktiv'));
        if (!von) { an.clear(); P.filter(p => { const w = objektWerte(p); return T.get(p.id) && p.status !== 'Akquise' && w.kp > 0 && w.miete > 0; }).slice(0, 3).forEach(p => an.add(p.id)); }   // passende Wohnungen sind schon angetippt
        m.querySelector('.vgl-wahl').innerHTML = String(html`${P.map(p => { const w = objektWerte(p), b = bildVon(p); return html`<button type="button" class="vgl-o" data-vgl="${p.id}" aria-pressed="${an.has(p.id)}" ${w.kp > 0 ? '' : raw('disabled')}>
          <span class="vgl-b">${b ? html`<img src="${b}" alt="" loading="lazy">` : raw('<i aria-hidden="true">⌂</i>')}</span><b>${kurz(p)}${w.e ? ', ' + w.e : ''}</b><small>${w.kp > 0 ? eur(w.kp) : 'Kaufpreis fehlt'}${w.qm ? ` · ${num(w.qm, 1)} m²` : ''}</small>
          ${w.kp > 0 && !w.miete ? html`<em class="warn">Miete fehlt</em>` : T.get(p.id) ? html`<em>passt zu ${T.get(p.id)} %</em>` : p.status !== 'Aktiv' ? html`<em class="grau">${p.status}</em>` : ''}</button>`; })}`);
        m.querySelectorAll('[data-vgl]').forEach(k => k.onclick = () => { const id = k.dataset.vgl; von = true; if (an.has(id)) an.delete(id); else if (an.size >= 3) { toast('Höchstens drei Wohnungen, sonst wird es am Handy unübersichtlich'); return; } else an.add(id); k.setAttribute('aria-pressed', String(an.has(id))); annahmen(); });
        annahmen();
      };
      FELD.forEach(([k]) => { F(k).oninput = () => { selbst.add(k); m.querySelector('.vgl-ann summary span').textContent = FELD.map(([x, l]) => `${l.replace(' %', '')} ${F(x).value} %`).join(' · '); }; });
      const s = m.querySelector('[name=contactId]'); if (s) s.onchange = () => { c = s.value ? db.get('contacts', s.value) : null; m.querySelectorAll('[data-vgl-frei]').forEach(x => { x.hidden = !!c; }); zeichne(); };
      zeichne();
    },
    onSave: async v => {
      const P = alle.filter(p => an.has(p.id)).slice(0, 3); if (P.length < 2) { toast('Bitte zwei Wohnungen antippen', 'err'); return false; }
      const A = {}; for (const [k, l, max] of FELD) { const n = zahl(v['a_' + k]); if (n === null || n < 0 || n > max) { toast(`${l.replace(' %', '')}: bitte 0 bis ${max} eintragen`, 'err'); return false; } A[k] = n; }
      const name = c ? anrede(c) : (v.name || '').trim(), email = (c?.email || v.email || '').trim(), tel = c?.mobil || c?.tel || '';
      const objekte = await Promise.all(P.map(async p => ({ propertyId: p.id, titel: p.titel || kurz(p), adresse: ort(p), bild: await bildFuerLink(p), ...kaufDaten(p) })));
      const l = await KL.anlegen('vergleich', { contactId: c?.id || '', name, email, tel, titel: `Vergleich: ${P.map(kurz).join(' · ')}`, objekte, annahmen: { ...A, nk: annahmenFuer(null, 0).nk }, anfragbar: true, gueltigBis: addDays(today(), 30) });
      const S = db.settings(), n = P.length === 2 ? 'zwei' : 'drei';
      setTimeout(() => KL.teilen(l, { an: { name, email, tel }, betreff: `${n[0].toUpperCase() + n.slice(1)} Wohnungen im Vergleich`,
        text: `Guten Tag${name ? ' ' + name : ''},\n\nich habe Ihnen ${n} Wohnungen nebeneinandergestellt:\n\n{link}\n\nEigenkapital, Zins und Steuersatz können Sie dort selbst einstellen. Alle Zahlen sind Beispielrechnungen. Gefällt Ihnen eine Wohnung, können Sie auf der Seite eine Reservierung anfragen. Das ist unverbindlich und kostenlos.\n\nDer Link ist bis ${fmtDate(l.gueltigBis)} gültig.\n\nMit freundlichen Grüßen\n${[S.inhaber, S.firma, S.tel ? 'Tel. ' + S.tel : ''].filter(Boolean).join('\n')}`,
        protokoll: { text: `Vergleich verschickt${email ? ' an ' + email : name ? ' an ' + name : ''}: ${P.map(kurz).join(', ')}`, contactId: c?.id || '', propertyId: '' } }), 250);
    },
  });
}

// ---------------------------------------------------------------- Karte auf der Kontaktseite
export function kontakt(c) {
  const L = (db.all('links') || []).filter(l => l.typ === 'vergleich' && l.contactId === c.id).sort((a, b) => (b.gesendet || '').localeCompare(a.gesendet || '')).slice(0, 3), kauf = KAUF.test(c.kategorie || '') && c.status !== 'Archiv' && vertriebsObjekte().length > 1;
  if (!L.length && !kauf) return '';
  const W = db.all('wuensche') || [];
  return html`<section class="card vgl-karte ${L.length ? '' : 'leer'}"><div class="vgl-k"><span>${L.length ? 'Vergleich' : 'Wohnungen nebeneinander zeigen'}</span>${kauf ? html`<button type="button" class="btn" data-vgl-neu>Vergleich senden</button>` : ''}</div>
    ${L.length ? html`<ul class="kl-liste">${L.map(l => { const S = KL.stand(l), aus = KL.abgelaufen(l), w = W.filter(x => x.linkId === l.id && x.status !== 'zurueck'), was = art => [...new Set(w.filter(x => x.art === art).map(x => { const o = (l.objekte || []).find(y => y.propertyId === x.propertyId); return o ? String(o.adresse || o.titel).split(',')[0] : ''; }).filter(Boolean))].join(', '), an = was('reservierung'), me = was('merken'), fr = w.filter(x => x.art === 'frage').length;
      return html`<li class="${aus ? 'aus' : S.aufrufe ? 'offen' : ''}" data-vgl-l="${l.id}"><span class="kl-pkt" aria-hidden="true"></span><div><b>${(l.objekte || []).map(o => String(o.adresse || o.titel).split(',')[0]).join(' · ')}</b>
        <small class="muted">${fmtDate((l.gesendet || '').slice(0, 10))} · ${aus ? 'abgelaufen' : KL.oeffnungen(l)}</small>
        ${an || me || fr ? html`<span class="vgl-w">${an ? html`<em class="an">Angefragt: ${an}</em>` : ''}${me ? html`<em>♥ ${me}</em>` : ''}${fr ? html`<em>${fr === 1 ? 'Eine Frage' : fr + ' Fragen'}</em>` : ''}</span>` : ''}</div>
        <span class="kl-akt">${aus ? '' : html`<button type="button" class="mini" data-vgl-kopie>Kopieren</button>`}<button type="button" class="mini" data-vgl-weg aria-label="Vergleich entfernen">×</button></span></li>`; })}</ul>` : ''}</section>`;
}
export function binden(ortName, el, c) {
  if (ortName !== 'kontakt') return;
  el.querySelector('[data-vgl-neu]')?.addEventListener('click', () => vergleichDlg({ contactId: c.id }));
  el.querySelectorAll('[data-vgl-l]').forEach(li => {
    const l = db.get('links', li.dataset.vglL);
    li.querySelector('[data-vgl-kopie]')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(KL.adresse(l)); toast('Link kopiert'); } catch { toast(KL.adresse(l)); } });
    li.querySelector('[data-vgl-weg]').onclick = async () => { if (await confirmDlg('Vergleich entfernen?\n\nDie Seite ist danach nicht mehr erreichbar.')) { await KL.loeschen(l); toast('Vergleich entfernt'); } };
  });
}
