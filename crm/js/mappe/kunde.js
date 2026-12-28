// Finanzierungsmappe des Kunden (nur wenn der Schalter in schalter.js an ist): anfordern, Stand, Angaben, Dokumente, Bankmappe, löschen.
// Die Antworten schreibt nur der Server in „linkstatus“; das CRM merkt sich eigene Haken in der Liste des Links.
import * as db from '../db.js';
import { html, raw, modal, toast, today, addDays, daysBetween, fmtDate, fmtDT, fullName, eur, confirmDlg } from '../util.js';
import { kontaktFeld, objektFeld } from '../auswahl.js';
import { empty } from '../ui.js';
import { aendern } from '../kontakte/daten.js';
import * as KL from '../kundenlinks.js';
import * as F from './fragen.js';
import * as O from './objekt.js';
import { an, alleMappen } from './schalter.js';
import { jsPDF, benenne, packe, fertigDlg, gruss, oeffnen, laden, groesse, sauberName } from './pack.js';

const st = l => KL.stand(l), dateien = l => (st(l).dateien || []).filter(d => d.da), zahl = l => F.zaehle(l.liste, dateien(l));
export const mappenVon = cid => alleMappen().filter(l => l.contactId === cid).sort((a, b) => (b.gesendet || '').localeCompare(a.gesendet || ''));
const letzte = l => [st(l).eingereicht, ...dateien(l).map(d => d.zeit)].filter(Boolean).sort().pop() || '';
export const istNeu = l => !!st(l).eingereicht && letzte(l) > (l.gesehen || '');
export const fertig = l => { const z = zahl(l); return !!st(l).eingereicht && !z.fehlend.length; };
const alt = l => daysBetween((letzte(l) || l.gesendet || today()).slice(0, 10), today()) >= 180;
const name = l => l.name || l.email || 'ohne Namen';
const standText = l => { const S = st(l), z = zahl(l), u = `${z.da} von ${z.von} Unterlagen`; return fertig(l) ? 'Vollständig' : S.eingereicht ? `Angaben da · ${u}` : dateien(l).length ? `${u} · noch nicht abgesendet` : S.aufrufe ? 'Geöffnet, noch nichts gekommen' : 'Verschickt, noch nicht geöffnet'; };

// ---------------------------------------------------------------- Anfordern
export function mappeDlg({ contactId = '', propertyId = '' } = {}) {
  if (!an()) { const p = propertyId && db.get('properties', propertyId); if (p) location.hash = '#/mappen/' + p.id; else toast('Das ist ausgeschaltet', 'err'); return; }
  const c0 = contactId && db.get('contacts', contactId); if (!propertyId && c0) propertyId = O.kaufobjekte(c0)[0]?.id || '';
  const da = c0 && mappenVon(contactId).find(l => !KL.abgelaufen(l)); let situ = 'angestellt', situ2 = '', L = F.vorschlag(situ);
  const chips = (feld, w) => F.SITUATIONEN.map(([k, t]) => html`<button type="button" class="chip ${k === w ? 'on' : ''}" aria-pressed="${k === w}" data-${raw(feld)}="${k}">${t}</button>`);
  modal('Finanzierungsmappe anfordern', html`
    ${da ? html`<p class="full mp-warn">Es gibt schon eine Mappe für diesen Kunden. <a class="lnk" href="#/mappen/${da.id}" data-mp-hin>Öffnen</a></p>` : ''}
    ${kontaktFeld('contactId', 'Kunde', contactId, { cls: 'full', kategorie: 'Interessent (Kauf)' })}${objektFeld('propertyId', 'Objekt (optional)', propertyId, { cls: 'full' })}
    <div class="full mp-situ" data-mp-situ></div><div class="full mp-wahl" data-mp-dok></div>`, {
    saveLabel: 'Link erstellen',
    onMount: (m, close) => {
      m.querySelector('[data-mp-hin]')?.addEventListener('click', close);
      const zeichne = () => {
        m.querySelector('[data-mp-situ]').innerHTML = html`<div class="chips">${chips('s1', situ)}</div><label class="f chk"><input type="checkbox" data-zwei ${situ2 ? raw('checked') : ''}><span>Eine zweite Person kauft mit</span></label>${situ2 ? html`<div class="chips">${chips('s2', situ2)}</div>` : ''}`.s;
        m.querySelector('[data-mp-dok]').innerHTML = html`${L.map((x, i) => html`<label><input type="checkbox" data-i="${i}" ${x.an ? raw('checked') : ''}><span>${x.name}${x.pflicht ? '' : html`<small>freiwillig</small>`}</span></label>`)}`.s;
        const neu = () => { const aus = new Map(L.map(x => [x.key, x.an])); L = F.vorschlag(situ, situ2).map(x => ({ ...x, an: aus.has(x.key) ? aus.get(x.key) : x.an })); zeichne(); };
        m.querySelectorAll('[data-s1]').forEach(b => b.onclick = () => { situ = b.dataset.s1; neu(); }); m.querySelectorAll('[data-s2]').forEach(b => b.onclick = () => { situ2 = b.dataset.s2; neu(); });
        m.querySelector('[data-zwei]').onchange = e => { situ2 = e.target.checked ? 'angestellt' : ''; neu(); }; m.querySelectorAll('[data-i]').forEach(b => b.onchange = () => { L[b.dataset.i].an = b.checked; });
      }; zeichne();
    },
    onSave: async v => {
      const c = v.contactId && db.get('contacts', v.contactId), p = v.propertyId && db.get('properties', v.propertyId), W = L.filter(x => x.an);
      if (!c) { toast('Bitte einen Kunden wählen', 'err'); return false; } if (!W.length) { toast('Bitte mindestens eine Unterlage wählen', 'err'); return false; }
      const l = await anlegen(c, p, W); if (l) setTimeout(() => senden(l, 'neu'), 250);
    },
  });
}
/** einzige Stelle, an der ein solcher Link entsteht; ohne Freigabe nicht möglich */
export async function anlegen(c, p, liste) {
  if (!an()) { toast('Das ist ausgeschaltet', 'err'); return null; }
  const o = p ? O.nachAussen(p) : null;
  return KL.anlegen('finanzierung', { contactId: c.id, propertyId: p?.id || '', name: fullName(c), tel: c.mobil || c.tel || '', email: c.email || '', titel: o?.titel || 'Finanzierungsmappe', objekt: o ? { titel: o.titel, adresse: o.adresse, kaufpreis: o.kaufpreis, wohnflaeche: o.wohnflaeche, zimmer: o.zimmer, baujahr: o.baujahr } : null,
    liste: liste.map(x => ({ key: x.key, name: x.name, hinweis: x.hinweis, pflicht: x.pflicht, person: x.person, ...(x.situ ? { situ: x.situ } : {}) })), gueltigBis: addDays(today(), 90) });
}
export async function senden(l, art) {
  if (!an()) return; l = db.get('links', l.id);
  if (l.aktiv === false || !l.gueltigBis || l.gueltigBis < addDays(today(), 21)) l = await db.save('links', { ...l, aktiv: true, gueltigBis: addDays(today(), 60) });
  const z = zahl(l), c = db.get('contacts', l.contactId), G = `Guten Tag ${c?.anrede && c.nachname && ['Herr', 'Frau'].includes(c.anrede) ? c.anrede + ' ' + c.nachname : name(l)},\n\n`;
  const T = art === 'fehlt' ? `vielen Dank für Ihre Unterlagen. Es fehlt noch:\n\n${z.fehlend.map(x => '• ' + x.name + (F.docStand(x, dateien(l)) === 'nochmal' ? ' (bitte noch einmal)' : '')).join('\n')}\n\nSie können alles über denselben Link nachreichen, auch als Foto vom Handy:\n\n{link}`
    : art === 'erinnern' ? 'hier ist noch einmal der Link zu Ihrer Finanzierungsmappe. Sie können jederzeit dort weitermachen, wo Sie aufgehört haben:\n\n{link}'
      : `über diesen Link können Sie Ihre Angaben und Unterlagen für die Finanzierungsanfrage ${l.objekt?.titel ? `zu „${l.objekt.titel}“ ` : ''}zusammenstellen. Das geht bequem am Handy, Fotos reichen aus. Sie können jederzeit unterbrechen und später ergänzen:\n\n{link}\n\nIhre Unterlagen gebe ich nur mit Ihrer Einwilligung weiter.`;
  KL.teilen(l, { an: { name: l.name, email: c?.email || l.email, tel: c?.mobil || c?.tel || l.tel }, betreff: 'Ihre Finanzierungsmappe', text: G + T + gruss(), protokoll: { text: art === 'fehlt' ? `Fehlende Unterlagen nachgefordert: ${z.fehlend.map(x => x.name).join(', ')}` : art === 'erinnern' ? 'An die Finanzierungsmappe erinnert' : 'Finanzierungsmappe angefordert', contactId: l.contactId, propertyId: l.propertyId } });
}
/** Mappe samt Dateien, Antworten und Hinweis endgültig löschen; erst die Dateien, damit nichts verwaist */
export async function loeschen(l) {
  const S = st(l), pfade = new Set((S.dateien || []).map(d => d.pfad).filter(Boolean)), sb = db.isCloud() && db.klient();
  if (sb) {
    const sp = sb.storage.from('unterlagen'), ordner = `${db.benutzer()}/mappen/${l.id.slice(0, 16)}`, r = await sp.list(ordner, { limit: 1000 });
    if (r.error) throw new Error('Dateien konnten nicht gelöscht werden: ' + r.error.message); for (const f of r.data || []) pfade.add(ordner + '/' + f.name);
    if (pfade.size) { const x = await sp.remove([...pfade]); if (x.error) throw new Error('Dateien konnten nicht gelöscht werden: ' + x.error.message); }
  } else if (pfade.size) throw new Error('Zum Löschen der Dateien bitte in der Cloud anmelden');
  for (const w of [...(db.all('wuensche') || [])]) if (w.linkId === l.id) await db.del('wuensche', w.id);
  await KL.loeschen(l);
}

// ---------------------------------------------------------------- Karten
export function kontaktHtml(c, kauf) {
  if (!an()) return ''; const L = mappenVon(c.id); if (!L.length && !kauf) return '';
  return html`<div class="mp-kd"><h3>Unterlagen des Käufers</h3>${L.map(l => { const z = zahl(l); return html`<div class="mp-obj"><div class="mp-obk"><a href="#/mappen/${l.id}"><b>${l.objekt?.titel || 'Finanzierungsmappe'}</b></a><span>${z.da} von ${z.von}</span></div>${O.balken(z.da, z.von)}<small>${standText(l)}</small><div class="mp-kn">${schritt(l)}<a class="btn" href="#/mappen/${l.id}">Öffnen</a></div></div>`; })}
    ${L.length ? '' : html`<button type="button" class="btn" data-mk-neu="${c.id}">Finanzierungsmappe anfordern</button>`}</div>`;
}
/** der eine nächste Schritt als Knopf */
const schritt = (l, haupt = '') => { const S = st(l); return !S.eingereicht ? html`<button type="button" class="btn ${haupt}" data-mk-send="erinnern" data-l="${l.id}">Erinnern</button>` : fertig(l) ? html`<button type="button" class="btn ${haupt}" data-mk-bank="${l.id}">Bankmappe erstellen</button>` : html`<button type="button" class="btn ${haupt}" data-mk-send="fehlt" data-l="${l.id}">Fehlendes nachfordern (${zahl(l).fehlend.length})</button>`; };
export function uebersichtHtml() {
  if (!an()) return ''; const L = alleMappen().filter(istNeu); if (!L.length) return '';
  return html`<section class="card mp-neu"><h2>Finanzierungsmappen</h2><ul class="mp-weg">${L.map(l => html`<li><a href="#/mappen/${l.id}"><b>${name(l)}</b><span class="muted">${standText(l)}</span></a></li>`)}</ul></section>`;
}
export function binden(el) {
  el.querySelectorAll('[data-mk-neu]').forEach(b => b.onclick = () => mappeDlg({ contactId: b.dataset.mkNeu }));
  el.querySelectorAll('[data-mk-send]').forEach(b => b.onclick = () => senden(db.get('links', b.dataset.l), b.dataset.mkSend));
  el.querySelectorAll('[data-mk-bank]').forEach(b => b.onclick = () => bankDlg(db.get('links', b.dataset.mkBank)));
}
export function listeHtml() {
  if (!an()) return ''; const L = alleMappen().sort((a, b) => istNeu(b) - istNeu(a) || (letzte(b) || b.gesendet || '').localeCompare(letzte(a) || a.gesendet || ''));
  return html`<section class="mp-kdl"><div class="mp-zw"><h2>Unterlagen von Käufern</h2><button type="button" class="btn" data-mk-neu="">Anfordern</button></div>${L.length ? html`<ul class="mp-objekte">${L.map(l => { const z = zahl(l); return html`<li><a href="#/mappen/${l.id}"><div><b>${name(l)}${istNeu(l) ? html` <em>neu</em>` : ''}</b><small>${l.objekt?.titel || 'ohne Objekt'}</small></div><div class="mp-r"><span>${z.da} von ${z.von}</span>${O.balken(z.da, z.von)}</div><small class="mp-f">${alt(l) ? 'Seit über 6 Monaten ruhig. Nicht mehr nötig? Dann löschen.' : standText(l)}</small></a></li>`; })}</ul>` : html`<p class="muted">Noch keine Mappe angefordert.</p>`}</section>`;
}

// ---------------------------------------------------------------- Bankmappe
const STAND = { da: 'liegt bei', liegt: 'liegt vor', fehlt: 'fehlt noch', nochmal: 'neu angefordert' };
export async function pdfDoc(l) { const S = st(l), D = dateien(l); return F.pdf(await jsPDF(), S.antwort, { objekt: l.objekt, absender: l.absender || KL.absender(), eingereicht: S.eingereicht, unterlagen: (l.liste || []).map(x => ({ name: x.name, status: STAND[F.docStand(x, D)] })) }); }
const gruppen = l => [...(l.liste || []), F.WEITERES].map(x => ({ x, name: x.name, dateien: dateien(l).filter(d => d.key === x.key) })).filter(g => g.dateien.length);
export function bankDlg(l) {
  const S = st(l); if (!an()) return; if (!S.antwort?.einwilligung) { toast('Die Einwilligung des Kunden fehlt noch', 'err'); return; }
  const G = gruppen(l), p = l.propertyId && db.get('properties', l.propertyId), OG = p ? O.stand(p).L.filter(t => t.dateien.length) : [];
  modal('Bankmappe erstellen', html`<p class="full mp-warn">Der Kunde hat der Weitergabe an die Bank oder den Finanzierer zugestimmt, die er dafür nennt. Gib die Mappe nur dorthin.</p>
    <div class="full mp-wahl"><h4>Vom Kunden</h4>${G.length ? G.map(g => g.dateien.map(d => html`<label><input type="checkbox" name="k_${d.id}" checked><span>${g.name}<small>${d.name}</small></span></label>`)) : html`<p class="muted">Noch keine Dateien.</p>`}
    ${OG.length ? html`<h4>Zum Objekt</h4>${OG.map(t => t.dateien.map(u => html`<label><input type="checkbox" name="o_${u.id}" ${!t.schwarz || u.geschwaerzt ? raw('checked') : ''}><span>${t.name}<small>${u.name}${t.schwarz && !u.geschwaerzt ? ' · vorher schwärzen' : ''}</small></span></label>`))}` : ''}</div>`, {
    saveLabel: 'Mappe erstellen',
    onSave: async (v, close, form) => {
      const k = form.querySelector('footer .primary'); k.disabled = true;
      try {
        const A = G.map(g => ({ name: g.name, dateien: g.dateien.filter(d => v['k_' + d.id]) })).filter(g => g.dateien.length), B = OG.map(t => ({ name: t.name, dateien: t.dateien.filter(u => v['o_' + u.id]) })).filter(g => g.dateien.length);
        const blob = await packe([...benenne(A, 'Kunde/'), ...benenne(B, 'Objekt/')], { name: '00 Zusammenfassung.pdf', doc: await pdfDoc(l) }, t => { k.textContent = t; }); setTimeout(() => fertigDlg(blob, `Bankmappe ${sauberName(name(l))}.zip`), 250);
      } catch (e) { toast(e.message, 'err'); k.disabled = false; k.textContent = 'Mappe erstellen'; return false; }
    } });
}

// ---------------------------------------------------------------- Werte in den Kontakt übernehmen
function werte(l, c) {
  const d = st(l).antwort || {}, n = (k, f) => { const b = F.betrag(d[f]); return b === null ? null : [k, b]; };
  const W = [['geburtstag', d.geburt], ['strasse', d.strasse], ['plz', d.plz], ['ort', d.ort], n('inv_netto', d.situ === 'selbst' ? 'nettoSelbst' : 'netto'), d.situ === 'angestellt' ? n('inv_brutto', 'brutto') : null, n('inv_ek', 'ek'), c.email ? null : ['email', d.email], c.mobil || c.tel ? null : ['tel', d.tel]].filter(x => x && x[1] !== '' && x[1] != null);
  return Object.fromEntries(W.filter(([k, v]) => String(c[k] ?? '') !== String(v)));
}
const WN = { geburtstag: 'Geburtstag', strasse: 'Straße', plz: 'PLZ', ort: 'Ort', inv_netto: 'Netto', inv_brutto: 'Brutto', inv_ek: 'Eigenkapital', email: 'E-Mail', tel: 'Telefon' };

// ---------------------------------------------------------------- Seite #/mappen/<linkId>
let neuAlt = { id: '', seit: '' };   // was beim Öffnen neu war, bleibt markiert, bis die Seite gewechselt wird
export function seite(el, l) {
  const S = st(l), d = S.antwort, D = dateien(l), z = zahl(l), c = db.get('contacts', l.contactId), H = d && F.haushalt(d), W = d && c ? werte(l, c) : {};
  if (neuAlt.id !== l.id) neuAlt = { id: l.id, seit: l.gesehen || '' };
  setTimeout(async () => { const j = db.get('links', l.id), t = j && letzte(j); if (j && t && t > (j.gesehen || '')) await db.save('links', { ...j, gesehen: t }); for (const w of [...(db.all('wuensche') || [])]) if (w.linkId === l.id && w.art === 'mappe' && w.status === 'neu') await db.save('wuensche', { ...w, status: 'erledigt' }); }, 0);
  const datei = f => html`<div class="mp-datei"><button type="button" class="mp-auf" data-mk-auf="${f.id}">${f.name}${neuAlt.seit && f.zeit > neuAlt.seit ? html` <em>neu</em>` : ''}</button><small>${groesse(f.groesse)}</small><button type="button" class="mp-klein" data-mk-lad="${f.id}" aria-label="${f.name} herunterladen">⬇</button></div>`;
  const zeile = x => { const s = F.docStand(x, D), FF = D.filter(f => f.key === x.key), ok = s === 'da' || s === 'liegt'; return html`<li class="${ok ? 'da' : x.pflicht || s === 'nochmal' ? 'fehlt' : 'egal'}" data-mk-x="${x.key}"><span class="mp-st" aria-hidden="true">${ok ? '✓' : ''}</span><div class="mp-mitte"><b>${x.name}</b>${FF.map(datei)}${ok && FF.length ? '' : html`<small>${s === 'liegt' ? 'Liegt dir vor' : s === 'nochmal' ? 'Neu angefordert' : x.pflicht ? 'Fehlt' : 'Freiwillig, nichts gekommen'}</small>`}</div>
    <span class="mp-ak">${s === 'liegt' || s === 'nochmal' ? html`<button type="button" class="mp-klein" data-mk-st="">Zurücknehmen</button>` : ok ? html`<button type="button" class="mp-klein" data-mk-st="nochmal">Neu anfordern</button>` : html`<button type="button" class="mp-klein" data-mk-st="liegt">Liegt vor</button>`}</span></li>`; };
  const extra = D.filter(f => !(l.liste || []).some(x => x.key === f.key)), geld = (L, s, n) => html`${L.map(([t, b]) => html`<div class="kv"><span>${t}</span><b>${F.euro(b)}</b></div>`)}<div class="kv strong"><span>${n}</span><b>${F.euro(s)}</b></div>`;
  el.innerHTML = html`<div class="mp"><a href="#/mappen" class="back">← Mappen</a>
    <header class="mp-kopf"><div><p class="mp-ue">Finanzierungsmappe</p><h1>${name(l)}</h1><p class="muted">${l.objekt?.titel || ''}${c ? html` · <a class="lnk" href="#/kontakte/${c.id}">Kontakt öffnen</a>` : ''}</p></div><div class="mp-zahl"><b>${z.da}<small> von ${z.von}</small></b>${O.balken(z.da, z.von)}<span>${standText(l)}</span></div></header>
    ${alt(l) ? html`<p class="mp-warn">Seit über 6 Monaten hat sich hier nichts getan. Nicht mehr nötig? Dann bitte löschen.</p>` : ''}
    <div class="mp-kn mp-haupt">${schritt(l, 'primary')}${S.eingereicht && !fertig(l) ? html`<button type="button" class="btn" data-mk-bank="${l.id}">Bankmappe erstellen</button>` : ''}${d ? html`<button type="button" class="btn" data-mk-pdf>PDF ansehen</button>` : ''}</div>
    ${Object.keys(W).length ? html`<p class="mp-ueb"><span>${Object.entries(W).map(([k, v]) => `${WN[k]} ${/^inv_/.test(k) ? eur(v) : k === 'geburtstag' ? fmtDate(v) : v}`).join(' · ')}</span><button type="button" class="btn" data-mk-ueb>In Kontakt übernehmen</button></p>` : ''}
    <div class="mp-zwei"><div><h2>Unterlagen</h2><ul class="mp-liste">${(l.liste || []).map(zeile)}${extra.length ? html`<li class="da"><span class="mp-st" aria-hidden="true">✓</span><div class="mp-mitte"><b>Weitere Unterlagen</b>${extra.map(datei)}</div></li>` : ''}</ul></div>
    <div>${H ? html`<h2>Haushalt im Monat</h2><section class="card mp-geld">${geld(H.ein, H.einSumme, 'Einnahmen')}${geld(H.aus, H.ausSumme, 'Ausgaben')}<div class="kv mp-frei"><span>Einnahmen minus Ausgaben</span><b>${F.euro(H.frei)}</b></div><div class="kv"><span>Eigenkapital</span><b>${F.euro(H.ek)}</b></div>${H.schulden ? html`<div class="kv"><span>Offene Darlehen</span><b>${F.euro(H.schulden)}</b></div>` : ''}<p class="muted small">${F.HAUSHALT_HINWEIS}</p></section>
      <h2>Angaben</h2><section class="card mp-ang">${F.SCHRITTE.map(s => { const X = F.FELDER.filter(f => s.gruppen.some(g => F.sichtbar(g, d) && g.felder.includes(f)) && F.sichtbar(f, d) && F.wert(f, d)); return X.length ? html`<h3>${s.titel.replace('Zu Ihrer Person', 'Person')}</h3><dl>${X.map(f => html`<dt>${F.label(f)}</dt><dd>${F.wert(f, d)}</dd>`)}</dl>` : ''; })}
      ${d.nachricht ? html`<h3>Nachricht an dich</h3><p>${d.nachricht}</p>` : ''}<p class="muted small">Gesendet ${fmtDT(S.eingereicht)}. Richtigkeit bestätigt, Einwilligung in die Weitergabe erteilt.</p></section>` : html`<h2>Angaben</h2><p class="muted">Der Kunde hat noch nichts abgesendet. Weitergeben darfst du die Unterlagen erst mit seiner Einwilligung am Ende des Formulars.</p>`}</div></div>
    <p class="mp-ende muted">Verschickt ${fmtDate((l.gesendet || '').slice(0, 10))} · ${KL.abgelaufen(l) ? 'Link abgelaufen' : 'Link gültig bis ' + fmtDate(l.gueltigBis)} · <button type="button" class="lnk" data-mk-weg>Mappe löschen</button></p></div>`.s;
  binden(el); const q = (s, f) => el.querySelectorAll(s).forEach(f), f = id => D.find(x => x.id === id);
  q('[data-mk-auf]', b => b.onclick = () => oeffnen(f(b.dataset.mkAuf))); q('[data-mk-lad]', b => b.onclick = () => laden(f(b.dataset.mkLad)));
  q('[data-mk-st]', b => b.onclick = async () => { const k = b.closest('[data-mk-x]').dataset.mkX, setze = w => { const j = db.get('links', l.id); return db.save('links', { ...j, liste: j.liste.map(x => x.key === k ? { ...x, ...w } : x) }); }, v = l.liste.find(x => x.key === k); await setze({ stand: b.dataset.mkSt, standAm: new Date().toISOString() }); toast('Gespeichert', '', { label: 'Rückgängig', fn: () => setze({ stand: v.stand || '', standAm: v.standAm || '' }) }); });
  el.querySelector('[data-mk-pdf]')?.addEventListener('click', async () => { const w = window.open('', '_blank'); try { const url = URL.createObjectURL((await pdfDoc(l)).output('blob')); if (w) w.location = url; else location.href = url; } catch (e) { w?.close(); toast(e.message, 'err'); } });
  el.querySelector('[data-mk-ueb]')?.addEventListener('click', async () => { const r = await aendern(c.id, W); if (r) toast('In den Kontakt übernommen', '', { label: 'Rückgängig', fn: r.zurueck }); });
  el.querySelector('[data-mk-weg]').onclick = async () => { if (!await confirmDlg(`Mappe von ${name(l)} mit allen Angaben und Dateien endgültig löschen? Der Link funktioniert dann nicht mehr.`)) return; try { await loeschen(l); toast('Mappe gelöscht'); location.hash = '#/mappen'; } catch (e) { toast(e.message, 'err'); } };
}
