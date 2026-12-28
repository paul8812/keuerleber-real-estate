// Objektmappe: Welche Verkaufsunterlagen liegen zu einem Kaufobjekt vor, welche fehlen? Fehlendes hochladen oder anfordern,
// Vorhandenes als Kundenlink oder als ZIP mit Deckblatt weitergeben. Dateien liegen in unterlagen.js, „nur intern“ bleibt immer draußen.
import * as db from '../db.js';
import { html, raw, modal, confirmDlg, toast, fmtDate, fullName } from '../util.js';
import { adresse, empty } from '../ui.js';
import { istOffen } from '../boards.js';
import { istKauf, vorbei } from '../objekte/felder.js';
import { reservierung } from '../objekte/vertrieb.js';
import * as U from '../unterlagen.js';
import * as KL from '../kundenlinks.js';
import { ohneWeb } from '../website.js';
import { blatt, objektZeilen } from './fragen.js';
import { jsPDF, benenne, packe, fertigDlg, entwurf, anrede, gruss, groesse, oeffnen, sauberName } from './pack.js';

const n = u => String(u.name || '').normalize('NFC').toLowerCase(), im = (u, ...k) => k.includes(u.kategorie);
/** von: v = Verkäufer, h = Hausverwaltung. passt() ordnet vorhandene Dateien zu, ein gesetztes u.mappe geht immer vor. */
export const TEILE = [
  { k: 'expose', name: 'Exposé', kat: 'Exposé', von: 'v', heikel: true, passt: u => im(u, 'Exposé') },
  { k: 'grundbuch', name: 'Grundbuchauszug', kat: 'Grundbuch', von: 'v', heikel: true, passt: u => im(u, 'Grundbuch') },
  { k: 'teilung', name: 'Teilungserklärung mit Aufteilungsplan', kat: 'Teilungserklärung', von: 'v', passt: u => im(u, 'Teilungserklärung') },
  { k: 'grundriss', name: 'Grundriss', kat: 'Grundrisse und Wohnfläche', von: 'v', passt: u => im(u, 'Grundrisse und Wohnfläche') && (/grundriss/.test(n(u)) || !/wohnfl/.test(n(u))) },
  { k: 'wohnflaeche', name: 'Wohnflächenberechnung', kat: 'Grundrisse und Wohnfläche', von: 'v', passt: u => im(u, 'Grundrisse und Wohnfläche') && /wohnfl/.test(n(u)) },
  { k: 'energie', name: 'Energieausweis', kat: 'Energieausweis', von: 'v', passt: u => im(u, 'Energieausweis') },
  { k: 'miet', name: 'Mietvertrag, geschwärzt', kat: 'Mietverträge', von: 'v', schwarz: true, passt: u => im(u, 'Mietverträge') },
  { k: 'protokolle', name: 'Protokolle der Eigentümerversammlungen', kat: 'WEG- und SEV-Verträge', von: 'h', passt: u => /protokoll|eigent(ü|ue)merversammlung/.test(n(u)) && !/(ü|ue)bergabe/.test(n(u)) },
  { k: 'wirtschaftsplan', name: 'Wirtschaftsplan', kat: 'Wirtschaftspläne', von: 'h', passt: u => /wirtschaftsplan/.test(n(u)) || (im(u, 'Wirtschaftspläne') && !/abrechnung|r(ü|ue)cklage/.test(n(u))) },
  { k: 'hausgeld', name: 'Hausgeldabrechnung', kat: 'Betriebskosten', von: 'h', passt: u => /hausgeld.*abrechn|jahresabrechn|weg.?abrechn/.test(n(u)) || (im(u, 'Wirtschaftspläne') && /abrechnung/.test(n(u))) },
  { k: 'ruecklage', name: 'Stand der Rücklage', kat: 'Wirtschaftspläne', von: 'h', passt: u => /r(ü|ue)cklage/.test(n(u)) },
];
const WER = { v: ['Verkäufer', 'eigentuemerId'], h: ['Hausverwaltung', 'verwalterId'] };
/** Stand der Mappe: { L: [{ ...teil, dateien, egal, da }], da, von, fehlt, frei } – frei = freigegebene Dateien ohne Zuordnung */
export function stand(p) {
  const J = U.liste(p.id), alle = J.filter(u => !u.intern), intern = J.filter(u => u.intern), egal = p.mappeEgal || [], weg = new Set();
  const L = TEILE.map(t => { const dateien = alle.filter(u => u.mappe ? u.mappe === t.k : t.passt(u)); dateien.forEach(u => weg.add(u.id)); const innen = dateien.length ? [] : intern.filter(u => u.mappe ? u.mappe === t.k : t.passt(u)); return { ...t, dateien, intern: innen, egal: egal.includes(t.k) && !dateien.length && !innen.length, da: !!(dateien.length || innen.length) }; });
  const zaehlt = L.filter(t => !t.egal), da = zaehlt.filter(t => t.da).length;
  return { L, da, von: zaehlt.length, fehlt: zaehlt.filter(t => !t.da), frei: alle.filter(u => !weg.has(u.id)) };
}
/** Kaufobjekte, für die sich ein Kontakt interessiert */
export function kaufobjekte(c) {
  const S = new Set(db.all('deals').filter(d => d.contactId === c.id && d.board === 'vertrieb' && d.propertyId && istOffen(d)).map(d => d.propertyId));
  for (const p of db.all('properties')) if (p.reserviertFuer === c.id) S.add(p.id);
  return [...S].map(id => db.get('properties', id)).filter(p => p && istKauf(p) && !vorbei(p));
}
export const balken = (da, von) => html`<span class="mp-bar" role="img" aria-label="${da} von ${von}"><i style="width:${von ? Math.round(da / von * 100) : 0}%"></i></span>`;
export const kundenLinks = (p, cid) => (db.all('links') || []).filter(l => l.typ === 'objekt' && l.propertyId === p.id && (!cid || l.contactId === cid) && !KL.abgelaufen(l)).sort((a, b) => (b.gesendet || '').localeCompare(a.gesendet || ''));

// ---------------------------------------------------------------- Aktionen
/** vorhandener Dialog „Kundenlink erstellen“, vorbelegt mit Kontakt und den Dateien der Mappe */
export async function geben(p, contactId = '') {
  await KL.objektLinkDlg(p); const m = document.getElementById('modal-root').lastElementChild, s = m?.querySelector('select[name=contactId]'); if (!s) return;
  if (contactId) s.value = contactId;
  const roh = []; for (const t of stand(p).L) for (const u of t.dateien) { const b = m.querySelector(`[name="u_${u.id}"]`); if (!b) continue; b.checked = !t.heikel && (!t.schwarz || !!u.geschwaerzt); if (!b.checked && t.schwarz) roh.push(u.name); }
  if (roh.length) s.closest('.f').insertAdjacentHTML('afterend', html`<p class="full mp-warn">Mietvertrag ist nicht ausgewählt. Bitte vorher Name, Kontakt und Bankdaten des Mieters schwärzen und in der Objektmappe abhaken.</p>`.s);
}
export async function hochladen(p, t, files) {
  files = [...files]; if (!files.length) return; const vor = new Set(U.liste(p.id).map(u => u.id));
  try {
    await U.hochladen(p.id, files, (i, von, name) => toast(`Lade ${i} von ${von}: ${name}`));
    if (t) for (const u of U.liste(p.id)) if (!vor.has(u.id)) await db.save('unterlagen', { ...u, kategorie: t.kat, mappe: t.k, ...(t.heikel ? { intern: true } : {}) });
    toast(`${files.length === 1 ? 'Datei' : files.length + ' Dateien'} gespeichert`);
  } catch (e) { toast(e.message, 'err'); }
}
function zuordnenDlg(p, t) {
  const L = stand(p).frei;
  modal(t.name, html`<p class="full muted">Welche vorhandene Datei ist das?</p><div class="full mp-wahl">${L.map(u => html`<label><input type="checkbox" name="z_${u.id}"><span>${u.name}<small>${u.kategorie || ''}</small></span></label>`)}</div>`, { saveLabel: 'Zuordnen',
    onSave: async v => { const W = L.filter(u => v['z_' + u.id]); if (!W.length) { toast('Bitte eine Datei wählen', 'err'); return false; } const alt = W.map(u => ({ ...u })); for (const u of W) await db.save('unterlagen', { ...u, mappe: t.k }); toast('Zugeordnet', '', { label: 'Rückgängig', fn: async () => { for (const a of alt) { const j = db.get('unterlagen', a.id); if (j) await db.save('unterlagen', { ...j, mappe: a.mappe || '' }); } } }); } });
}
export function anfordern(p, von) {
  const F = stand(p).fehlt.filter(t => t.von === von), c = db.get('contacts', p[WER[von][1]]) || null; if (!F.length) return;
  const wo = [p.titel, adresse(p)].filter(Boolean).join(', ');
  entwurf(`${c ? fullName(c) : WER[von][0]}: Unterlagen anfordern`, { an: { email: c?.email || '', tel: c?.mobil || c?.tel || '' }, betreff: 'Unterlagen: ' + (p.titel || adresse(p)),
    text: `Guten Tag${c ? ' ' + anrede(c) : ''},\n\nfür das Objekt „${wo}“ fehlen mir noch folgende Unterlagen:\n\n${F.map(t => `• ${t.k === 'protokolle' ? 'Protokolle der letzten 3 Eigentümerversammlungen' : t.k === 'miet' ? 'Mietvertrag (gern schon geschwärzt)' : t.name}`).join('\n')}\n\nKönnen Sie mir diese bitte zuschicken? Als PDF per E-Mail reicht völlig. Vielen Dank!${gruss()}`,
    protokoll: { text: `Objektunterlagen angefordert: ${F.map(t => t.name).join(', ')}`, contactId: c?.id || '', propertyId: p.id } });
}
/** nur diese Felder dürfen aus dem Objekt nach außen (nie Vergütung, nie Einkaufspreis) */
export const nachAussen = p => ({ titel: p.titel || '', adresse: adresse(p), kaufpreis: Number(p.preis) || '', wohnflaeche: Number(p.flaeche) || '', zimmer: Number(p.zimmer) || '', baujahr: p.baujahr || '', energie: p.eKlasse || '' });
export function deckblatt(J, p, liste) {
  const b = blatt(J, 'Objektmappe', p.titel || adresse(p), 'Stand ' + new Date().toLocaleDateString('de-DE'), KL.absender());
  b.kopf('Objekt'); objektZeilen(b, nachAussen(p)); b.kopf('Inhalt'); for (const x of liste) b.zeile(x.name.replace(/\.[a-z0-9]+$/i, ''), groesse(x.f.groesse) || 'Datei');
  return b.fertig();
}
export function zipDlg(p) {
  const S = stand(p), G = S.L.filter(t => t.dateien.length);
  if (!G.length) { toast('Es liegen noch keine Unterlagen vor', 'err'); return; }
  modal('Objektmappe herunterladen', html`<p class="full muted">Alles in einer ZIP-Datei, nummeriert und mit Deckblatt.</p><div class="full mp-wahl">${G.map(t => t.dateien.map(u => html`<label><input type="checkbox" name="d_${u.id}" ${!t.heikel && (!t.schwarz || u.geschwaerzt) ? raw('checked') : ''}><span>${t.name}<small>${u.name}${t.heikel ? ' · vorher prüfen: für Kunden gedacht?' : ''}${t.schwarz && !u.geschwaerzt ? ' · vorher schwärzen' : ''}</small></span></label>`))}</div>`, {
    saveLabel: 'Mappe erstellen',
    onSave: async (v, close, form) => {
      const W = G.map(t => ({ name: t.name, dateien: t.dateien.filter(u => v['d_' + u.id]) })).filter(g => g.dateien.length); if (!W.length) { toast('Bitte mindestens eine Datei wählen', 'err'); return false; }
      const k = form.querySelector('footer .primary'); k.disabled = true;
      try { const L = benenne(W), blob = await packe(L, { name: '00 Deckblatt.pdf', doc: deckblatt(await jsPDF(), p, L) }, t => { k.textContent = t; }); setTimeout(() => fertigDlg(blob, `Objektmappe ${sauberName(p.titel)}.zip`), 250); }
      catch (e) { toast(e.message, 'err'); k.disabled = false; k.textContent = 'Mappe erstellen'; return false; }
    } });
}

// ---------------------------------------------------------------- Seite #/mappen/<Objekt>
export function seite(el, p) {
  const S = stand(p), R = reservierung(p), I = db.all('deals').filter(d => d.propertyId === p.id && d.board === 'vertrieb' && istOffen(d) && d.contactId !== p.eigentuemerId).map(d => db.get('contacts', d.contactId)).filter((c, i, A) => c && A.indexOf(c) === i), links = kundenLinks(p).slice(0, 4);
  const anf = von => { const F = S.fehlt.filter(t => t.von === von); return F.length ? html`<button type="button" class="btn" data-mp-anf="${von}">${von === 'v' ? 'Beim Verkäufer' : 'Bei der Hausverwaltung'} anfordern (${F.length})</button>` : ''; };
  const zeile = t => html`<li class="${t.da ? 'da' : t.egal ? 'egal' : 'fehlt'}" data-mp-t="${t.k}"><span class="mp-st" aria-hidden="true">${t.da ? '✓' : t.egal ? '–' : ''}</span>
    <div class="mp-mitte"><b>${t.name}</b>${t.da ? t.dateien.map(u => html`<div class="mp-datei"><button type="button" class="mp-auf" data-mp-auf="${u.id}">${u.name}</button>${t.schwarz ? html`<label class="mp-schw"><input type="checkbox" data-mp-schw="${u.id}" ${u.geschwaerzt ? raw('checked') : ''}><span>Mieterdaten sind geschwärzt</span></label>` : ''}</div>`) : ''}${t.da ? t.intern.map(u => html`<div class="mp-datei"><button type="button" class="mp-auf" data-mp-auf="${u.id}">${u.name}</button><small>Nur intern, geht nicht an Kunden</small> <button type="button" class="mp-klein" data-mp-frei="${u.id}">Freigeben</button></div>`) : html`<small>${t.egal ? 'Für dieses Objekt nicht nötig' : t.schwarz ? 'Fehlt. Vor dem Weitergeben Mieterdaten schwärzen.' : 'Fehlt'}</small>`}</div>
    <span class="mp-ak">${t.egal ? html`<button type="button" class="mp-klein" data-mp-egal>Doch nötig</button>` : html`${t.da ? '' : html`<button type="button" class="mp-klein" data-mp-egal>Nicht nötig</button>${S.frei.length ? html`<button type="button" class="mp-klein" data-mp-zu>Ist schon da</button>` : ''}`}<label class="mp-klein ${t.da ? '' : 'gold'}">${t.da ? '＋' : 'Hochladen'}${t.da ? html`<span class="sr">Weitere Datei zu ${t.name}</span>` : ''}<input type="file" multiple hidden data-mp-file></label>`}</span></li>`;
  el.innerHTML = html`<div class="mp"><a href="#/mappen" class="back">← Objektmappen</a>
    <header class="mp-kopf"><div><p class="mp-ue">Objektmappe</p><h1>${p.titel || 'Objekt'}</h1><p class="muted">${[adresse(p), p.status].filter(Boolean).join(' · ')} · <a class="lnk" href="#/objekte/${p.id}">Objekt öffnen</a></p></div>
      <div class="mp-zahl"><b>${S.da}<small> von ${S.von}</small></b>${balken(S.da, S.von)}<span>${S.fehlt.length ? S.fehlt.length + (S.fehlt.length === 1 ? ' Unterlage fehlt' : ' Unterlagen fehlen') : 'Alles da'}</span></div></header>
    <div class="mp-kn mp-haupt"><button type="button" class="btn primary" data-mp-geben>An Kunden geben</button><button type="button" class="btn" data-mp-zip>Als ZIP herunterladen</button>${anf('v')}${anf('h')}</div>
    ${I.length ? html`<p class="mp-int"><span class="muted">Direkt an:</span>${I.slice(0, 6).map(c => html`<button type="button" class="chip" data-mp-an="${c.id}">${fullName(c)}${R?.contactId === c.id ? ' · reserviert' : ''}</button>`)}</p>` : ''}
    <ul class="mp-liste">${S.L.map(zeile)}</ul>
    ${links.length ? html`<h2>Schon weitergegeben</h2><ul class="mp-weg">${links.map(l => html`<li><b>${l.name || l.email || 'ohne Namen'}</b><span class="muted">${fmtDate((l.gesendet || '').slice(0, 10))} · ${(l.unterlagen || []).length} Dateien · ${KL.oeffnungen(l)}</span></li>`)}</ul>` : ''}</div>`.s;
  const q = (s, f) => el.querySelectorAll(s).forEach(f), teil = b => S.L.find(t => t.k === b.closest('[data-mp-t]').dataset.mpT), jetzt = () => db.get('properties', p.id);
  el.querySelector('[data-mp-geben]').onclick = () => geben(p, R?.contactId || (I.length === 1 ? I[0].id : '')); el.querySelector('[data-mp-zip]').onclick = () => zipDlg(p);
  q('[data-mp-an]', b => b.onclick = () => geben(p, b.dataset.mpAn)); q('[data-mp-anf]', b => b.onclick = () => anfordern(p, b.dataset.mpAnf));
  q('[data-mp-file]', b => b.onchange = () => hochladen(p, teil(b), b.files)); q('[data-mp-auf]', b => b.onclick = () => oeffnen(db.get('unterlagen', b.dataset.mpAuf)));
  q('[data-mp-frei]', b => b.onclick = async () => { if (await confirmDlg('Darf ein Kunde diese Datei sehen? Bitte prüfen, dass kein Abgabepreis und keine Vergütung darin steht.')) { await db.save('unterlagen', { ...db.get('unterlagen', b.dataset.mpFrei), intern: false }); toast('Freigegeben'); } });
  q('[data-mp-schw]', b => b.onchange = () => db.save('unterlagen', { ...db.get('unterlagen', b.dataset.mpSchw), geschwaerzt: b.checked })); q('[data-mp-zu]', b => b.onclick = () => zuordnenDlg(p, teil(b)));
  q('[data-mp-egal]', b => b.onclick = async () => { const t = teil(b), alt = jetzt().mappeEgal || [], neu = alt.includes(t.k) ? alt.filter(x => x !== t.k) : [...alt, t.k]; await db.save('properties', ohneWeb(jetzt(), { mappeEgal: neu })); toast(neu.includes(t.k) ? `${t.name}: nicht nötig` : `${t.name}: wieder nötig`, '', { label: 'Rückgängig', fn: () => db.save('properties', ohneWeb(jetzt(), { mappeEgal: alt })) }); });
}
export function listeHtml() {
  const L = db.all('properties').filter(p => istKauf(p) && !vorbei(p)).map(p => ({ p, S: stand(p) })).sort((a, b) => ['Reserviert', 'Notartermin'].includes(b.p.status) - ['Reserviert', 'Notartermin'].includes(a.p.status) || b.S.da / b.S.von - a.S.da / a.S.von || (a.p.titel || '').localeCompare(b.p.titel || '', 'de'));
  return L.length ? html`<ul class="mp-objekte">${L.map(({ p, S }) => html`<li><a href="#/mappen/${p.id}"><div><b>${p.titel || 'Objekt'}</b><small>${[p.ort, p.status].filter(Boolean).join(' · ')}</small></div><div class="mp-r"><span>${S.da} von ${S.von}</span>${balken(S.da, S.von)}</div><small class="mp-f">${!S.fehlt.length ? 'Alles da' : !S.da ? 'Noch nichts hochgeladen' : 'Fehlt: ' + S.fehlt.slice(0, 3).map(t => t.name.replace(/ (mit|der) .*|, .*/, '')).join(', ') + (S.fehlt.length > 3 ? ` und ${S.fehlt.length - 3} weitere` : '')}</small></a></li>`)}</ul>` : empty('Noch kein Objekt im Verkauf', 'Sobald du ein Kaufobjekt anlegst, erscheint hier seine Mappe.');
}
