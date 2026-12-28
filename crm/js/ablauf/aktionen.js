// Was man an einem Schritt tun kann: genau eine Haupt-Aktion (öffnet, was es im CRM schon gibt), dazu Erledigt, Erinnern, Entfällt.
// Jede Änderung lässt sich mit einem Tipp zurücknehmen. Aufgaben entstehen nur über „Erinnern“.
import * as db from '../db.js';
import { html, raw, modal, toast, today, addDays, fmtDate, daysBetween, fullName, inp, sel, eur } from '../util.js';
import { PIPELINES } from '../consts.js';
import { verschieben } from '../board/logik.js';
import * as V from '../objekte/vertrieb.js';
import { grestSatz } from '../anlage.js';
import { einheiten, hausKey } from '../objekte/felder.js';
import { eventForm, propertyForm, dealForm } from '../forms.js';
import { terminVorschau, wieWars } from '../termine/vorschau.js';
import * as KL from '../kundenlinks.js';
import * as mail from '../mail.js';
import * as PO from '../portal.js';
import * as MO from '../mappe/objekt.js';
import { adresse } from '../ui.js';
import { ausstehend } from '../website.js';
import * as L from './logik.js';
import { entwurf, notarDaten } from './texte.js';
import { werName } from './vorlagen.js';

const kopie = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
/** Datensatz mit neuem „ablauf“ sichern. Ein Objekt, das schon online und aktuell ist, gilt dadurch nicht als geändert (sonst käme „Website aktualisieren“). */
async function sichern(col, id, ablauf) {
  const r = db.get(col, id); if (!r) return; const neu = { ...r }, live = col === 'properties' && r.webLive && !ausstehend(r);
  if (ablauf && Object.keys(ablauf).length) neu.ablauf = ablauf; else delete neu.ablauf;
  if (live) neu.webPublished = new Date(Date.now() + 1500).toISOString(); return db.save(col, neu);
}
/** Einträge setzen (undefined = entfernen); gibt die Rückgängig-Funktion zurück */
export async function setze(v, patch) {
  const alt = Object.fromEntries(Object.keys(patch).map(k => [k, kopie(db.get(v.col, v.id)?.ablauf?.[k])]));
  const schreib = p => { const a = { ...(db.get(v.col, v.id)?.ablauf || {}) }; for (const [k, w] of Object.entries(p)) if (w === undefined) delete a[k]; else a[k] = w; return sichern(v.col, v.id, a); };
  await schreib(patch); return () => schreib(alt);
}
const eintrag = (v, key) => kopie(db.get(v.col, v.id)?.ablauf?.[key]) || {};
const mitObjekt = (v, e) => v.col === 'deals' && v.rec.propertyId ? { ...e, p: v.rec.propertyId } : e;
/** Schritt erledigt; eine offene Erinnerung dazu ist damit auch erledigt */
export async function erledigt(v, s, am = today(), mehr = {}) {
  const { aus, spaeter, ...alt } = eintrag(v, s.key), zurueck = await setze(v, { [s.key]: mitObjekt(v, { ...alt, ...mehr, am }) }), t = L.erinnerung(v.id, s.key), vor = t && { ...t };
  if (t) await db.save('tasks', { ...t, done: true, doneAt: new Date().toISOString() });
  toast(`✓ ${s.name}`, '', { label: 'Rückgängig', fn: async () => { await zurueck(); if (vor) await db.save('tasks', vor); } });
}
async function entfaellt(v, s) { const z = await setze(v, { [s.key]: mitObjekt(v, { aus: today() }) }); toast(`${s.name}: entfällt`, '', { label: 'Rückgängig', fn: z }); }
async function wiederOffen(v, s) { const z = await setze(v, { [s.key]: undefined }); toast(`${s.name}: wieder offen`, '', { label: 'Rückgängig', fn: z }); }
async function datum(v, s, am) { if (!am) return; const z = await setze(v, { [s.key]: mitObjekt(v, { ...eintrag(v, s.key), am }) }); toast(`${s.name}: ${fmtDate(am)}`, '', { label: 'Rückgängig', fn: z }); }
/** Aus einem Schritt eine Aufgabe machen – nur auf Tipp, je Schritt höchstens eine offene */
async function erinnern(v, s) {
  if (L.erinnerung(v.id, s.key)) return toast('Dafür gibt es schon eine Erinnerung');
  const morgen = addDays(today(), 1), faellig = s.bis && s.bis > today() ? s.bis : morgen, id = L.erinnerungId(v.id, s.key), da = db.get('tasks', id), vor = da && { ...da };
  const titel = `${s.zug === 'ich' ? s.name : `Stand erfragen, ${s.name}`}: ${v.name}`;
  await db.save('tasks', { ...(da || {}), id, titel, faellig, prio: 'normal', done: false, doneAt: '', ablauf: v.id + ':' + s.key, contactId: v.art === 'neu' ? '' : v.c?.id || '', propertyId: v.p?.id || '', ...(v.col === 'deals' ? { dealId: v.id } : {}) });
  toast(`⏰ Erinnerung am ${fmtDate(faellig)}`, '', { label: 'Rückgängig', fn: () => vor ? db.save('tasks', vor) : db.del('tasks', id) });
}
export async function verfolgen(v, an) { const z = await setze(v, an ? { ende: undefined, an: today() } : { ende: today() }); toast(an ? 'Wird wieder verfolgt' : 'Wird nicht mehr verfolgt', '', { label: 'Rückgängig', fn: z }); }

// ---------- Nachricht als Entwurf ----------
const tel = c => String(c?.mobil || c?.tel || '').replace(/[^\d+]/g, ''), waNr = t => t.replace(/^\+/, '').replace(/^00/, '').replace(/^0/, '49');
function nachricht(v, s, e, { nach = null } = {}) {
  const c = e.an, n = tel(c), fest = async (art, wie) => {   // gemerkt wird nur, dass der Entwurf geöffnet wurde; von da an ruht die Frist kurz
    const z = nach ? await nach() : e.frage && s.st === 'offen' ? await setze(v, { [s.key]: mitObjekt(v, { ...eintrag(v, s.key), gefragt: today() }) }) : null, a = art && c ? await db.log(art, `${wie}: ${e.betreff}`, { contactId: c.id, propertyId: v.p?.id || '' }) : null;
    toast('Entwurf geöffnet. Senden machst du selbst.', '', z || a ? { label: 'Rückgängig', fn: async () => { if (z) await z(); if (a) await db.del('activities', a.id); } } : null);
  };
  const { el, close } = modal(c ? `Nachricht an ${fullName(c)}` : `Nachricht: ${e.rolle}`, html`
    ${!c ? html`<p class="full ab-hin">${e.rolle} ist noch nicht hinterlegt. Du kannst den Text kopieren${e.feld && v.p ? html` oder <button type="button" class="ab-tl" data-eintragen>jetzt eintragen</button>` : ''}.</p>` : ''}
    ${e.luecke?.length ? html`<p class="full ab-hin">Es fehlt noch: ${e.luecke.join(', ')}. Du kannst es hier ergänzen.</p>` : ''}
    <label class="f full"><span>Text, du kannst ihn ändern</span><textarea name="text" rows="${e.luecke ? 16 : 10}">${e.text}</textarea></label>
    <div class="full ab-wege">${n ? html`<a class="btn" href="tel:${n}">📞 Anrufen</a><button type="button" class="btn" data-wa>💬 WhatsApp</button>` : ''}<button type="button" class="btn" data-kopie>Text kopieren</button></div>`, {
    wide: true, saveLabel: c?.email ? '✉ E-Mail öffnen' : 'Text kopieren',
    onMount: m => {
      const text = () => m.querySelector('[name=text]').value;
      m.querySelector('[data-kopie]').onclick = () => kopiere(text());
      m.querySelector('[data-wa]')?.addEventListener('click', () => { window.open(`https://wa.me/${waNr(n)}?text=${encodeURIComponent(text())}`, '_blank', 'noopener'); fest('whatsapp', 'WhatsApp geöffnet'); close(); });
      m.querySelector('[data-eintragen]')?.addEventListener('click', () => { close(); propertyForm(v.p, null, { feld: e.feld }); });
    },
    onSave: async r => {
      if (!c?.email) { await kopiere(r.text); if (nach || e.frage) await fest('', ''); return; }
      // Im CRM geschriebene Mails trägt das Mailfenster selbst in den Verlauf ein
      setTimeout(() => mail.oeffnen(`mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(e.betreff)}&body=${encodeURIComponent(r.text)}`, { contactId: c.id, propertyId: v.p?.id || '' }), 250);
      await fest(mail.verfuegbar() ? '' : 'email', 'E-Mail-Entwurf geöffnet');
    } });
  el.querySelector('.modal').classList.add('ab-modal');
}
async function kopiere(t) { try { await navigator.clipboard.writeText(t); toast('Text kopiert'); } catch { toast('Bitte den Text von Hand markieren und kopieren', 'err'); } }

// ---------- kleine Dialoge ----------
function entwurfDlg(v, s) {
  const nt = v.f.notarAm, t0 = today(), zeig = am => { const f = L.fruehesterTermin(am); if (!am) return ''; const z = nt ? daysBetween(am, nt) : null;
    return `Frühester Notartermin: ${fmtDate(f)}.${nt ? z < 14 ? ` Eingetragen ist der ${fmtDate(nt)}, das sind nur ${Math.max(0, z)} Tage. Ob das geht, entscheidet der Notar.` : ` Der ${fmtDate(nt)} passt.` : ''}`; };
  modal('Entwurf ist beim Käufer', html`${inp('am', 'An welchem Tag hat der Käufer den Entwurf vom Notar bekommen?', s.am || t0, { type: 'date', cls: 'full', req: 1 })}<p class="full ab-hin" data-vor>${zeig(s.am || t0)}</p><p class="full muted small">Gerechnet mit 14 Tagen ab diesem Tag. Es zählt nur der Entwurf, den der Notar geschickt hat.</p>`, {
    onMount: m => { const i = m.querySelector('[name=am]'); i.max = t0; i.oninput = () => { m.querySelector('[data-vor]').textContent = zeig(i.value); }; },
    onSave: r => { if (!r.am || r.am > t0) { toast('Bitte einen Tag bis heute wählen', 'err'); return false; } return erledigt(v, s, r.am); } });
}
function vorkaufDlg(v, s) {
  const m0 = v.f.M('k_vorkauf')?.mitteilung || '', t0 = today(), zeig = d => d ? `Die Frist läuft bis ${fmtDate(L.monate(d, 2))} (zwei Kalendermonate). Das genaue Ende nennt der Notar.` : '';
  modal('Mitteilung an den Mieter', html`${inp('m', 'Wann hat der Mieter die Mitteilung bekommen?', m0 || t0, { type: 'date', cls: 'full', req: 1 })}<p class="full ab-hin" data-vor>${zeig(m0 || t0)}</p>`, {
    onMount: m => { const i = m.querySelector('[name=m]'); i.oninput = () => { m.querySelector('[data-vor]').textContent = zeig(i.value); }; },
    onSave: async r => { if (!r.m || r.m > t0) { toast('Bitte einen Tag bis heute wählen', 'err'); return false; } const z = await setze(v, { [s.key]: mitObjekt(v, { ...eintrag(v, s.key), mitteilung: r.m }) }); toast(`Frist läuft bis ${fmtDate(L.monate(r.m, 2))}`, '', { label: 'Rückgängig', fn: z }); } });
}
function beginnDlg(v) {
  modal('Mietbeginn', html`${inp('b', 'Ab wann läuft der Mietvertrag?', L.beginn(v.f) || today(), { type: 'date', cls: 'full', req: 1 })}`, {
    onSave: async r => { if (!r.b) return false; const z = await setze(v, { m_vertrag: mitObjekt(v, { ...eintrag(v, 'm_vertrag'), beginn: r.b }) }); toast(`Mietbeginn ${fmtDate(r.b)}`, '', { label: 'Rückgängig', fn: z }); } });
}
const ARTEN = ['Personalausweis', 'Reisepass', 'Registerauszug und Ausweis des Vertreters'];
/** Prüfung nach dem Geldwäschegesetz: nur Datum, Ausweisart und Ergebnis. Keine Kopie im CRM. */
export function ausweisDlg(v) {
  const neu = v.art === 'neu', p = v.p, ve = p?.eigentuemerId && db.get('contacts', p.eigentuemerId), schon = L.verkaeuferGeprueft(p?.eigentuemerId), e = neu ? { verkaeufer: eintrag(v, 'n_verkaeufer_id') } : eintrag(v, 'k_ausweis'), t0 = today();
  const teil = (k, titel, w, x) => html`<fieldset class="full ab-pruef"><legend>${titel}<small>${w}</small></legend><div class="grid">${inp(k + '_am', 'Geprüft am', x?.am || t0, { type: 'date' })}${sel(k + '_art', 'Womit', ARTEN, x?.art || (k === 'v' && ve?.firma ? ARTEN[2] : ARTEN[0]))}
    <div class="f full"><span>Original gesehen und geprüft?</span><div class="ab-jn" role="radiogroup" aria-label="${titel} geprüft">${[['ja', 'Ja'], ['', 'Noch nicht']].map(([w2, l]) => html`<label><input type="radio" name="${k}_ok" value="${w2}" ${(x?.ok ? 'ja' : '') === w2 ? raw('checked') : ''}><span>${l}</span></label>`)}</div></div></div></fieldset>`;
  modal('Ausweise prüfen', html`${neu ? '' : teil('k', 'Käufer', v.name, e.kaeufer)}${teil('v', 'Verkäufer', ve ? fullName(ve) : 'noch nicht hinterlegt', e.verkaeufer?.ok ? e.verkaeufer : schon || e.verkaeufer)}
    <p class="full muted small">Lade hier keine Ausweiskopie hoch. Bewahre die Nachweise getrennt und sicher auf, in der Regel fünf Jahre ab Ende des Jahres. <a class="lnk" href="https://www.stmi.bayern.de/media/a-z/geldwaesche/Basismerkblatt-gwg.pdf" target="_blank" rel="noopener">Merkblatt Bayern</a></p>`, {
    onSave: async r => {
      const x = k => ({ am: r[k + '_am'] || t0, art: r[k + '_art'], ok: r[k + '_ok'] === 'ja' }); if ([r.k_am, r.v_am].some(d => d > t0)) { toast('Das Datum liegt in der Zukunft', 'err'); return false; }
      const vk = x('v'), gleich = schon && !e.verkaeufer?.ok && vk.ok && vk.am === schon.am && vk.art === schon.art;   // Prüfung aus einem anderen Vorgang gilt weiter, nicht doppelt speichern
      const key = neu ? 'n_verkaeufer_id' : 'k_ausweis', wert = neu ? vk : { kaeufer: x('k'), ...(gleich ? {} : { verkaeufer: vk, vId: p?.eigentuemerId || '' }) };
      if (neu && !vk.ok) delete wert.am;
      const z = await setze(v, { [key]: wert }), fertig = neu ? vk.ok : wert.kaeufer.ok && vk.ok; toast(fertig ? '✓ Ausweise geprüft' : 'Gespeichert, noch nicht vollständig', '', { label: 'Rückgängig', fn: z });
    } });
}
/** Drei Ja/Nein-Fragen zur Wohnung; Verwalter und Sanierung gelten auf Wunsch fürs ganze Haus */
export function fragenDlg(p0) {
  const p = db.get('properties', p0.id), a = L.antworten(p), haus = p.haus ? einheiten(hausKey(p.haus)).filter(x => x.id !== p.id && L.fragenOffen(x)) : [];
  const { el } = modal('Drei Fragen zur Wohnung', html`<p class="full muted">${p.titel}</p>${L.FRAGEN.map(([k, t]) => html`<div class="full ab-frage"><b>${t}</b><div class="ab-jn" role="radiogroup" aria-label="${t}">${[['ja', 'Ja'], ['nein', 'Nein']].map(([w, l]) => html`<label><input type="radio" name="${k}" value="${w}" ${a[k] === w ? raw('checked') : ''}><span>${l}</span></label>`)}</div></div>`)}
    ${haus.length ? html`<label class="f chk full"><input type="checkbox" name="haus" checked><span>Verwalter und Sanierung auch für ${haus.length === 1 ? 'die andere Wohnung' : `die ${haus.length} anderen Wohnungen`} im Haus übernehmen</span></label>` : ''}
    <details class="full ab-warum"><summary>Wo finde ich das?</summary><p>Ob der Verwalter zustimmen muss, steht in der Teilungserklärung. Das Datum der Aufteilung steht dort auch, den Einzug nennt der Mietvertrag. Unsicher? Frag den Notar.</p></details>`, {
    onSave: async r => {
      const W = {}; for (const [k] of L.FRAGEN) if (r[k]) W[k] = r[k]; if (!Object.keys(W).length) { toast('Bitte mindestens eine Frage beantworten', 'err'); return false; }
      const voll = L.FRAGEN.every(([k]) => W[k]), v = { col: 'properties', id: p.id }, Z = [await setze(v, { n_rechtscheck: { ...W, ...(voll ? { am: today() } : {}) } })];
      if (r.haus) for (const x of haus) { const b = { ...L.antworten(x) }; for (const k of ['verwalter', 'saniert']) if (W[k] && !b[k]) b[k] = W[k]; if (L.FRAGEN.every(([k]) => b[k])) b.am = today(); Z.push(await setze({ col: 'properties', id: x.id }, { n_rechtscheck: b })); }
      toast('✓ Gespeichert', '', { label: 'Rückgängig', fn: async () => { for (const z of Z) await z(); } });
    } });
  el.querySelector('.modal').classList.add('ab-modal');
}
async function loeschListe(v) {
  const ids = L.abgelehnte(v.f), L2 = ids.map(id => db.get('contacts', id)).filter(Boolean); if (!L2.length) return toast('Keine abgelehnten Bewerber mehr gespeichert');
  modal('Abgelehnte Bewerber', html`<p class="full muted">Nur Bewerber ohne weiteren offenen Vorgang. Wer noch andere Wohnungen angeboten haben möchte, bleibt: Haken entfernen.</p><div class="full ab-loesch">${L2.map(c => html`<label class="f chk"><input type="checkbox" name="c_${c.id}" checked><span>${fullName(c)}</span></label>`)}</div>`, {
    saveLabel: 'Weiter', onSave: async r => { const W = ids.filter(id => r['c_' + id]); if (!W.length) return false; const { loeschenDialog } = await import('../kontakte/dialoge.js'); setTimeout(() => loeschenDialog(W), 0); } });
}

// ---------- Haupt-Aktion je Schritt ----------
const ohneObjekt = v => ['Wohnung zuordnen', () => dealForm(v.rec)];
const P = v => db.get('properties', v.p.id), D = v => db.get('deals', v.id);
const zeig = id => () => { location.hash = '#/objekte/' + id; };
const unterlagen = p => () => { location.hash = '#/objekte/' + p.id; setTimeout(() => document.getElementById('unt')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 450); };
/** Kundenlink mit den Unterlagen der Objektmappe, Kontakt schon gewählt */
const linkSenden = v => MO.geben ? MO.geben(P(v), v.c?.id || '') : KL.objektLinkDlg(P(v));
const hatLinkUnterlagen = p => (db.all('unterlagen') || []).some(u => u.propertyId === p.id && !u.intern);
const zusage = (v, s) => v.f.meins ? V.finanzierung(P(v)) : erledigt(v, v.E.k_zusage_bank || s);
const uebergabe = (v, s) => { const e = L.ueber(v.f); if (e && e.datum > today()) return ['Termin ansehen', () => terminVorschau(e.id)]; return e ? ['Ist übergeben', () => erledigt(v, s, e.datum)] : ['Übergabe planen', () => eventForm({ titel: `Übergabe ${v.name}`, art: 'Übergabe', contactId: v.c?.id || '', propertyId: v.p?.id || '', dealId: v.id, ...(v.p ? { ort: adresse(v.p) } : {}) })]; };
const gruppe = v => PO.gruppen().find(g => g.haupt.contactId === v.c?.id && (!v.p || !PO.objektFuer(g.haupt) || PO.objektFuer(g.haupt) === v.p.id));
/** [Beschriftung, Funktion] – was an diesem Schritt am meisten hilft. fertig: Aktion erledigt den Schritt selbst */
export function haupt(v, s) {
  const ok = l => [l, () => erledigt(v, s), 'fertig'], frag = l => [l, () => fragen(v, s)], p = v.p, kauf = v.art === 'kauf', nt = v.f.notarAm;
  if (v.vergebenAn) return p ? ['Wohnung ansehen', zeig(p.id)] : null;
  const N = { ohne: () => !p && v.col === 'deals' };
  const A = {
    k_besichtigung: () => v.f.besVorbei ? ['Wie war es?', () => wieWars(v.f.besVorbei.id)] : ok('Ist festgehalten'), k_nachfassen: () => frag('Nachfragen'),
    k_entscheidung: () => s.ueber ? frag('Nachfragen') : ['Möchte kaufen', () => PIPELINES.vertrieb.stages.includes('Finanzierung / Prüfung') ? verschieben(D(v), 'Finanzierung / Prüfung') : erledigt(v, s), 'fertig'],
    k_objektmappe: () => N.ohne() ? ohneObjekt(v) : hatLinkUnterlagen(p) ? ['Link senden', () => linkSenden(v)] : ['Unterlagen ergänzen', () => { location.hash = '#/mappen/' + p.id; }],
    k_bankpruefung: () => s.ueber ? frag('Stand erfragen') : ['Zusage ist da', () => zusage(v, s), 'fertig'], k_zusage_bank: () => ['Zusage ist da', () => zusage(v, s), 'fertig'],
    k_reservierung: () => N.ohne() ? ohneObjekt(v) : ['Reservieren', () => V.reservierenDlg(P(v), v.c?.id)], k_ausweis: () => ['Prüfung eintragen', () => ausweisDlg(v)],
    k_res_ablauf: () => p?.status !== 'Reserviert' ? null : ['7 Tage verlängern', () => V.verlaengern(P(v))], k_notardaten: () => N.ohne() ? ohneObjekt(v) : ['Daten zusammenstellen', () => nachricht(v, s, notarDaten(v), { nach: () => setze(v, { [s.key]: mitObjekt(v, { am: today() }) }) })],
    k_notartermin: () => N.ohne() ? ohneObjekt(v) : ['Termin eintragen', () => { const q = P(v), r = V.reservierung(q); V.notarDlg(r ? q : { ...q, reserviertFuer: v.c?.id || '', status: 'Reserviert' }); }],
    k_entwurf: () => s.ueber ? frag('Beim Notar nachfragen') : ['Eingangstag eintragen', () => entwurfDlg(v, s), 'fertig'],
    k_beurkundung: () => nt && nt > today() ? v.f.notarEv ? ['Termin ansehen', () => terminVorschau(v.f.notarEv.id)] : null : N.ohne() ? ok('Ist beurkundet') : ['Ist beurkundet', () => V.abschlussDlg(P(v), v.c?.id), 'fertig'],
    k_provision: () => ['Rechnung schreiben', async () => { const { rechnungForm } = await import('../views/finanzen.js'), F = await import('../finanzen.js'); rechnungForm({ dealId: v.id, typ: 'vertrieb', leistungsdatum: v.f.beurk || today(), contactId: p?.eigentuemerId, kaeuferId: v.rec.contactId, propertyId: v.rec.propertyId, betrag: Number(v.rec.verguetung) || Number(p?.verguetung) || F.standardVerguetung() }); }],
    k_provision_eingang: () => !v.f.re ? ok('Ist bezahlt') : ['Rechnung öffnen', async () => { const { rechnungDetail } = await import('../views/finanzen.js'); rechnungDetail(v.f.re); }],
    k_vorkauf: () => v.f.M('k_vorkauf')?.mitteilung ? ok('Ist geklärt') : ['Mitteilung eintragen', () => vorkaufDlg(v, s)],
    k_uebergabe: () => uebergabe(v, s), k_mieter_info: () => frag('Mieter informieren'), k_nachbetreuung: () => frag('Melden'), k_jahrestag: () => frag('Melden'),
    m_besichtigung: () => A.k_besichtigung(), m_nachfassen: () => frag('Nachfragen'),
    m_selbstauskunft: () => { if (s.zug !== 'ich') return s.ueber ? frag('Nachfragen') : ok('Ist ausgefüllt'); const g = gruppe(v); return g ? ['Selbstauskunft senden', () => KL.auskunftSenden(g, PO.inserate().find(i => i.k === PO.ordnerK(g.haupt)))] : ok('Ist ausgefüllt'); },
    m_zusage: () => N.ohne() ? ohneObjekt(v) : s.ueber ? frag('Beim Vermieter nachfragen') : ['Zusage eintragen', () => V.reservierenDlg(P(v), v.c?.id)], m_nachweise: () => ok('Habe ich gesehen'),
    m_vertrag: () => N.ohne() ? ok('Ist unterschrieben') : ['Ist unterschrieben', () => V.abschlussDlg(P(v), v.c?.id), 'fertig'], m_kaution: () => L.beginn(v.f) ? ok('Ist bezahlt') : ['Mietbeginn eintragen', () => beginnDlg(v)],
    m_uebergabe: () => uebergabe(v, s), m_wohnungsgeber: () => frag('Bestätigung vorbereiten'), m_anmelden: () => frag('Meldung vorbereiten'), m_loeschen: () => ['Liste ansehen', () => loeschListe(v)],
    n_vereinbarung: () => ['Ist unterschrieben', () => erledigt(v, s), 'fertig'], n_verkaeufer_id: () => ['Prüfung eintragen', () => ausweisDlg(v)], n_objektdaten: () => ['Daten ergänzen', () => propertyForm(P(v), null, {})],
    n_unterlagen: () => ['Beim Verkäufer anfordern'.replace('Verkäufer', werName('Verkäufer', 'neu', v.miete)), () => fragen(v, s)], n_energie: () => ['Werte eintragen', () => propertyForm(P(v), null, { reiter: 'energie' })],
    n_rechtscheck: () => ['Fragen beantworten', () => fragenDlg(v.p)], n_kalkulation: () => ['Zahlen ansehen', () => propertyForm(P(v), null, { reiter: 'zahlen' })], n_fotos: () => ['Bilder hochladen', unterlagen(p)], n_expose: () => s.ueber ? frag('Freigabe erfragen') : ok('Ist freigegeben'),
    n_online: () => ['Auf „Aktiv“ setzen', () => V.statusSetzen(P(v), 'Aktiv'), 'fertig'], n_pflege: () => ok('Stimmt alles'),
  };
  if (A[s.key]) return A[s.key]();
  return s.ueber && entwurf(v, s) ? frag('Nachfragen') : ok(s.zug === 'ich' ? 'Erledigt' : 'Ist da');
}
export const fragen = (v, s) => { const e = entwurf(v, s); if (e) nachricht(v, s, e); };
/** Kleine Zusatzaktionen: [Schlüssel, Beschriftung] */
export function neben(v, s, kompakt = false) {
  const h = haupt(v, s), N = []; if (v.vergebenAn) return N;
  if (!h?.[2] && !['k_ausweis', 'n_verkaeufer_id', 'n_rechtscheck', 'k_reservierung', 'k_res_ablauf', 'k_provision', 'k_provision_eingang', 'n_objektdaten', 'n_energie', 'k_notartermin', 'k_vorkauf', 'm_kaution'].includes(s.key) && (s.key !== 'k_beurkundung')) N.push(['ok', { k_entwurf: 'Eingangstag eintragen', k_bankpruefung: 'Zusage ist da', k_entscheidung: 'Möchte kaufen' }[s.key] || 'Erledigt']);
  if (s.key === 'k_res_ablauf' && v.p?.status === 'Reserviert') N.push(['frei', 'Freigeben']);
  if (h && !/nachfragen|erfragen|Nachfragen|informieren|Melden|vorbereiten|anfordern/.test(h[0]) && s.key !== 'k_notardaten' && entwurf(v, s)) N.push(['frag', 'Nachricht']);
  if (!L.erinnerung(v.id, s.key)) N.push(['erinnern', 'Erinnern']);
  if (!kompakt) N.push(['aus', 'Entfällt']);
  return N;
}
/** Hinweis zum offenen Schritt aus vorhandenen Daten */
export function lage(v, s) {
  const f = v.f, p = v.p, nt = f.notarAm, d = fmtDate, preis = Number(v.rec.wert) || Number(p?.preis) || 0, bl = db.settings().bundesland || 'Bayern', dt = nt ? daysBetween(today(), nt) : 0, wann = nt ? dt > 1 ? `Notartermin in ${dt} Tagen, am ${d(nt)}.` : dt === 1 ? 'Notartermin ist morgen.' : dt === 0 ? 'Notartermin ist heute.' : `Notartermin war am ${d(nt)}.` : '';
  const T = {
    k_objektmappe: () => { const x = !p ? [] : MO.stand ? MO.stand(p).fehlt.map(t => t.name) : L.fehlendeUnterlagen(p, true); return !x.length ? '' : `In der Objektmappe ${x.length === 1 ? 'fehlt' : 'fehlen'} noch: ${x.slice(0, 3).join(', ')}${x.length > 3 ? ` und ${x.length - 3} weitere` : ''}.`; },
    k_bankpruefung: () => f.finSagt === 'abgelehnt' ? 'Beim Kontakt steht: abgelehnt.' : '',
    k_reservierung: () => v.E.k_zusage_bank?.st === 'offen' ? 'Geht auch schon, während die Bank noch prüft.' : '', k_res_ablauf: () => { const t = p && V.fristText(V.reservierung(p)); return t ? t[0].toUpperCase() + t.slice(1) + '.' : ''; },
    k_ausweis: () => { const e = f.d.ablauf?.k_ausweis, k = e?.kaeufer?.ok, vk = e?.verkaeufer?.ok || L.verkaeuferGeprueft(p?.eigentuemerId); return k ? 'Käufer ist geprüft, Verkäufer fehlt noch.' : vk ? 'Verkäufer ist geprüft, Käufer fehlt noch.' : ''; },
    k_notartermin: () => { const e = v.E.k_entwurf; return e?.am ? `Frühester Notartermin: ${d(L.fruehesterTermin(e.am))}.` : ''; }, k_entwurf: () => wann,
    k_beurkundung: () => { const e = v.E.k_entwurf?.am; return [wann, e && nt && daysBetween(e, nt) < 14 ? `Zwischen Entwurf und Termin liegen nur ${daysBetween(e, nt)} Tage. Ob das geht, entscheidet der Notar.` : ''].filter(Boolean).join(' '); },
    k_provision_eingang: () => f.re ? `${f.re.nr || 'Rechnung'}, fällig am ${d(f.re.faellig)}.` : '', k_grunderwerb: () => preis ? `${String(grestSatz(bl)).replace('.', ',')} % von ${eur(preis)} sind etwa ${eur(preis * grestSatz(bl) / 100)}.` : '',
    k_vorkauf: () => { const m = f.M('k_vorkauf')?.mitteilung; return m ? `Mitteilung am ${d(m)}. Frist bis ${d(L.monate(m, 2))}.` : 'Noch keine Mitteilung an den Mieter eingetragen.'; }, k_faelligkeit: () => L.antworten(p).saniert === 'nein' ? 'Die Sanierung ist noch offen. Ob in Raten gezahlt wird, steht im Vertrag.' : '',
    k_uebergabe: () => { const e = L.ueber(f); return e ? `Übergabe am ${d(e.datum)}${e.start ? ' um ' + e.start : ''}.` : ''; }, m_kaution: () => { const m = Number(p?.preis); return [m ? `Höchstens ${eur(m * 3)}, also bis zu drei Raten mit je ${eur(m)}.` : '', L.beginn(f) ? `Mietbeginn ${d(L.beginn(f))}.` : ''].filter(Boolean).join(' '); },
    m_loeschen: () => { const n = L.abgelehnte(f).length; return n ? `${n} Bewerber gespeichert.` : ''; },
    n_unterlagen: () => { const x = L.fehlendeUnterlagen(p); return x.length > 3 ? `Es fehlen ${x.length}: ${x.slice(0, 3).join(', ')} und weitere.` : x.length ? `Es fehlt: ${x.join(', ')}.` : ''; }, n_objektdaten: () => { const x = L.datenLuecken(p); return x.length ? `Es fehlt: ${x.slice(0, 5).join(', ')}.` : ''; }, n_energie: () => { const x = L.energieLuecken(p); return x.includes('abgelaufen') ? 'Der Ausweis ist abgelaufen.' : x.length ? `Es fehlt: ${x.join(', ')}.` : ''; },
  };
  T.m_uebergabe = T.k_uebergabe; return T[s.key]?.() || '';
}
/** Ein Tipp in der Karte oder Übersicht */
export async function tippe(v, key, was, wert) {
  const s = v.schritte.find(x => x.key === key); if (!s) return;
  if (was === 'haupt') return haupt(v, s)?.[1]();
  if (was === 'ok' && key === 'k_entscheidung' && PIPELINES.vertrieb.stages.includes('Finanzierung / Prüfung')) return verschieben(D(v), 'Finanzierung / Prüfung');
  if (was === 'ok') return key === 'k_entwurf' ? entwurfDlg(v, s) : ['k_bankpruefung', 'k_zusage_bank'].includes(key) ? zusage(v, s) : erledigt(v, s);
  if (was === 'frag') return fragen(v, s); if (was === 'erinnern') return erinnern(v, s); if (was === 'aus') return entfaellt(v, s); if (was === 'offen') return wiederOffen(v, s);
  if (was === 'datum') return datum(v, s, wert); if (was === 'frei') return V.aufloesenDlg(P(v));
}
