// Tabellen, Stufen und eigene Felder verwalten (alles, was nicht direkt am Board per Klick/Ziehen geht)
import * as db from '../db.js';
import * as boards from '../boards.js';
import { html, raw, modal, toast, confirmDlg, inp, sel, today } from '../util.js';
import { KONTAKT_ARTEN, PIPELINES } from '../consts.js';
import { FELDTYPEN, sichtbar, istZu, verschieben, inTabelle, artFuer } from './logik.js';

const kopie = o => JSON.parse(JSON.stringify(o));
const anzahl = (n, e = 'Karte', m = 'Karten') => `${n} ${n === 1 ? e : m}`;

/** Tabelle ändern: fn(b) verändert die Beschreibung; gibt eine Rückgängig-Funktion zurück */
export async function tabelleAendern(k, fn, meldung) {
  const vor = { ...kopie(boards.board(k)), versteckt: !sichtbar(k) }, b = kopie(vor); if (fn(b) === false) return null;
  await boards.speichern(b);
  const zurueck = () => boards.speichern(vor);
  if (meldung) toast(meldung, '', { label: 'Rückgängig', fn: zurueck });
  return zurueck;
}
/** Gewonnen/Verloren geändert → Abschlussdatum der Karten passend setzen */
async function abschluesse(k) {
  for (const d of boards.vorgaenge(k)) { const z = istZu(k, d.stage); if (z && !d.closedAt) await db.save('deals', { ...d, closedAt: (d.stageAt || '').slice(0, 10) || today() }); else if (!z && d.closedAt) await db.save('deals', { ...d, closedAt: '' }); }
}

// ---------- Stufen ----------
const nameFrei = (b, name, ausser) => !b.stages.some(s => s.key !== ausser && s.name.toLowerCase() === name.toLowerCase());
export async function stufeUmbenennen(k, stage, name) {
  name = name.trim(); const b = boards.board(k), s = b.stages.find(x => x.key === stage); if (!name || !s || s.name === name) return false;
  if (!nameFrei(b, name, stage)) { toast('Diese Stufe gibt es schon', 'err'); return false; }
  await tabelleAendern(k, x => { x.stages.find(y => y.key === stage).name = name; }, `Umbenannt in „${name}“`); return true;
}
/** neue Stufe – landet vor den Abschluss-Stufen am Ende */
export async function stufeNeu(k, name) {
  name = name.trim(); const b = boards.board(k); if (!name) return null;
  if (!nameFrei(b, name)) { toast('Diese Stufe gibt es schon', 'err'); return null; }
  let i = b.stages.length; while (i > 0 && istZu(k, b.stages[i - 1].key)) i--;
  const vorher = new Set(b.stages.map(s => s.key));
  await tabelleAendern(k, x => { x.stages.splice(i, 0, { name, farbe: '', prob: '' }); });
  toast(`Stufe „${name}“ angelegt`); return PIPELINES[k].stages.find(s => !vorher.has(s)) || null;
}
export function stufeVerschieben(k, stage, ziel) {   // ziel = neue Position
  return tabelleAendern(k, b => { const i = b.stages.findIndex(s => s.key === stage); if (i < 0 || ziel < 0 || ziel >= b.stages.length || i === ziel) return false; b.stages.splice(ziel, 0, b.stages.splice(i, 1)[0]); }, 'Reihenfolge geändert');
}
export const festGrund = (k, stage) => istZu(k, stage)
  ? 'An dieser Stufe erkennt das CRM, dass ein Vorgang abgeschlossen ist (Statistik, Rechnungen, Aufgaben). Name, Farbe und Platz kannst du frei ändern.'
  : 'In diese Stufe legt das CRM neue Anfragen automatisch bzw. gleicht sie mit den Mietanfragen ab. Name, Farbe und Platz kannst du frei ändern.';
export function stufeLoeschenDlg(k, stage) {
  const b = boards.board(k), s = b.stages.find(x => x.key === stage), P = PIPELINES[k], L = db.all('deals').filter(d => d.board === k && boards.stufeVon(d) === stage), rest = b.stages.filter(x => x.key !== stage);
  if (boards.istStandard(k) && s.fest) return modal('Stufe bleibt bestehen', html`<p class="full">„${s.name}“ lässt sich nicht löschen. ${festGrund(k, stage)}</p>`);
  if (!rest.length) return toast('Eine Tabelle braucht mindestens eine Stufe', 'err');
  const weg = async ziel => {
    if (stage === P.won || stage === P.lost) await tabelleAendern(k, x => { if (x.won === stage) x.won = ''; if (x.lost === stage) x.lost = ''; });
    for (const d of L) await verschieben(d, ziel, { still: true });
    await tabelleAendern(k, () => {}); await boards.stufeLoeschen(k, stage, ziel);
  };
  if (!L.length) { const vor = { ...kopie(b), versteckt: !sichtbar(k) }; return weg(rest[0].key).then(() => toast(`Stufe „${s.name}“ gelöscht`, '', { label: 'Rückgängig', fn: () => boards.speichern(vor) })); }
  const i = b.stages.findIndex(x => x.key === stage), nahe = (b.stages[i - 1] || b.stages[i + 1]).key;
  modal(`Stufe „${s.name}“ löschen`, html`<p class="full">Darin ${L.length === 1 ? 'liegt' : 'liegen'} ${anzahl(L.length)}. Wohin damit?</p>${sel('ziel', 'Karten verschieben nach', rest.map(x => [x.key, x.name]), nahe, { cls: 'full' })}`, {
    saveLabel: 'Verschieben & Stufe löschen', onSave: async v => { await weg(v.ziel); toast(`Stufe gelöscht, ${anzahl(L.length)} verschoben`); } });
}
const farbwahl = an => html`<div class="f full"><span>Farbe</span><div class="bfarben" role="radiogroup" aria-label="Farbe">${['', ...boards.FARBEN].map(f => html`<label style="--c:${f || 'transparent'}"><input type="radio" name="farbe" value="${f}" ${f === an ? raw('checked') : ''} aria-label="${f || 'ohne Farbe'}"><i>${f ? '' : '∅'}</i></label>`)}</div></div>`;
export function stufeForm(k, stage) {
  const b = boards.board(k), s = b.stages.find(x => x.key === stage), rolle = stage === b.won ? 'won' : stage === b.lost ? 'lost' : '';
  modal('Stufe bearbeiten', html`${inp('name', 'Name', s.name, { req: 1, cls: 'full' })}${farbwahl(s.farbe)}
    ${b.standard ? html`<p class="full muted">${s.fest ? festGrund(k, stage) : 'Gewonnen und verloren sind bei dieser Standard-Tabelle fest zugeordnet, weil Statistik und Rechnungen darauf aufbauen.'}</p>`
      : html`${sel('rolle', 'Bedeutung', [['', 'Laufend'], ['won', '✓ Gewonnen / erledigt'], ['lost', '✕ Verloren / abgesagt']], rolle)}`}
    ${rolle ? '' : inp('prob', 'Abschluss-Chance in % (leer = automatisch)', s.prob, { type: 'number', cls: b.standard ? 'full' : '' })}`, {
    onSave: async v => {
      if (!nameFrei(b, v.name, stage)) { toast('Diese Stufe gibt es schon', 'err'); return false; }
      await tabelleAendern(k, x => {
        Object.assign(x.stages.find(y => y.key === stage), { name: v.name, farbe: v.farbe || '', ...('prob' in v ? { prob: v.prob === '' ? '' : Math.max(0, Math.min(100, v.prob)) } : {}) });
        if (!b.standard) { if (x.won === stage) x.won = ''; if (x.lost === stage) x.lost = ''; if (v.rolle) x[v.rolle] = stage; }
      });
      if (!b.standard && v.rolle !== rolle) await abschluesse(k);
      toast('Stufe gespeichert');
    } });
}

// ---------- Tabellen ----------
const S = (name, farbe = '') => ({ name, farbe }), F = boards.FARBEN;
export const VORLAGEN = [
  { id: 'verkaeufer', name: 'Verkäufer', text: 'Eigentümer gewinnen, vom Erstkontakt bis zum Auftrag', kategorie: 'Verkäufer', won: 'Auftrag erhalten', lost: 'Kein Auftrag',
    stages: [S('Neuer Kontakt', F[1]), S('Gespräch geführt', F[3]), S('Objekt besichtigt', F[4]), S('Angebot gemacht', F[5]), S('Auftrag erhalten', F[6]), S('Kein Auftrag', F[0])],
    felder: [['Objektart', 'auswahl', ['Wohnung', 'Haus', 'Mehrfamilienhaus', 'Grundstück'], true], ['Preisvorstellung', 'zahl'], ['Verkauf bis', 'datum']] },
  { id: 'handwerker', name: 'Handwerker', text: 'Reparaturen und Sanierungen beauftragen und nachhalten', kategorie: 'Handwerker', won: 'Fertig', lost: 'Nicht beauftragt',
    stages: [S('Anfragen', F[1]), S('Angebot liegt vor', F[3]), S('Beauftragt', F[4]), S('In Arbeit', F[5]), S('Fertig', F[6]), S('Nicht beauftragt', F[0])],
    felder: [['Gewerk', 'auswahl', ['Maler', 'Sanitär', 'Elektro', 'Boden', 'Dach', 'Fenster', 'Sonstiges'], true], ['Fertig bis', 'datum', null, true], ['Rechnung bezahlt', 'janein']] },
  { id: 'partner', name: 'Partner', text: 'Tippgeber, Banken und Bauträger aufbauen und pflegen', kategorie: 'Partner / Dienstleister', won: 'Aktiver Partner', lost: 'Passt nicht',
    stages: [S('Idee', F[1]), S('Angesprochen', F[3]), S('Kennenlernen', F[4]), S('Vereinbarung', F[5]), S('Aktiver Partner', F[6]), S('Passt nicht', F[0])],
    felder: [['Art', 'auswahl', ['Tippgeber', 'Bank', 'Bauträger', 'Hausverwaltung', 'Steuerberater'], true], ['Konditionen', 'text']] },
  { id: 'leer', name: '', text: 'Drei einfache Stufen, alles selbst einrichten', kategorie: 'Sonstige', won: 'Erledigt', lost: '', stages: [S('Offen', F[1]), S('In Arbeit', F[4]), S('Erledigt', F[6])], felder: [] },
];
let feldNr = 0; const feldKey = () => 'f' + Date.now().toString(36) + (feldNr++).toString(36);   // nie wiederverwenden, sonst tauchen alte Werte im neuen Feld auf
const felderAus = L => L.map(([name, typ, optionen, karte], i) => ({ key: 'f' + (i + 1), name, typ, ...(optionen ? { optionen } : {}), karte: !!karte }));
export function neueTabelle(danach) {
  let getippt = false;
  modal('Neue Tabelle', html`<div class="full bvorl" role="radiogroup" aria-label="Vorlage">${VORLAGEN.map((v, i) => html`<label><input type="radio" name="vorlage" value="${v.id}" ${i ? '' : raw('checked')}><span><b>${v.name || 'Leer'}</b><small>${v.text}</small></span></label>`)}</div>
    ${inp('name', 'Name der Tabelle', VORLAGEN[0].name, { req: 1, cls: 'full', ph: 'z. B. Renovierung Jahnstraße' })}`, {
    saveLabel: 'Tabelle anlegen',
    onMount: el => { const n = el.querySelector('[name=name]'); n.addEventListener('input', () => { getippt = !!n.value; }); el.querySelectorAll('[name=vorlage]').forEach(r => { r.onchange = () => { if (!getippt) n.value = VORLAGEN.find(v => v.id === r.value).name; if (!n.value && !schmalTouch()) n.focus(); }; }); },
    onSave: async v => {
      const t = VORLAGEN.find(x => x.id === v.vorlage) || VORLAGEN[3];
      if (!nameOk(v.name)) return false;
      const rec = await boards.speichern({ name: v.name, stages: kopie(t.stages), won: t.won, lost: t.lost, felder: felderAus(t.felder), pos: Math.max(-1, ...boards.liste().map(k => PIPELINES[k].pos ?? 0)) + 1 });
      await db.save('boards', { ...rec, kategorie: t.kategorie }); toast(`Tabelle „${rec.name}“ angelegt`); danach && danach(rec.key);
    } });
}
const schmalTouch = () => matchMedia('(hover:none)').matches;
const nameOk = (name, ausser) => { if (!name.trim()) { toast('Bitte einen Namen eingeben', 'err'); return false; } if (boards.liste().some(k => k !== ausser && sichtbar(k) && PIPELINES[k].name.toLowerCase() === name.trim().toLowerCase())) { toast('So heißt schon eine Tabelle', 'err'); return false; } return true; };
export function tabelleForm(k) {
  const b = boards.board(k);
  modal('Tabelle bearbeiten', html`${inp('name', 'Name', b.name, { req: 1, cls: 'full' })}${b.standard ? '' : sel('kategorie', 'Neue Kontakte bekommen die Art', KONTAKT_ARTEN, artFuer(k), { cls: 'full' })}`, {
    onSave: async v => { if (!nameOk(v.name, k)) return false; await tabelleAendern(k, x => { x.name = v.name; }); if (v.kategorie) await db.save('boards', { ...db.get('boards', 'board-' + k), kategorie: v.kategorie }); toast('Tabelle gespeichert'); } });
}
export const ausblenden = k => tabelleAendern(k, b => { b.versteckt = true; }, `„${PIPELINES[k].name}“ ausgeblendet`);
export function tabelleLoeschenDlg(k, danach) {
  const b = boards.board(k), L = boards.vorgaenge(k), andere = boards.liste().filter(x => x !== k && sichtbar(x)), rec = { ...db.get('boards', 'board-' + k) };
  const weg = async () => { await boards.loeschen(k); danach && danach(); };
  if (!L.length) return confirmDlg(`Tabelle „${b.name}“ löschen?`).then(async ja => { if (ja) { await weg(); toast('Tabelle gelöscht', '', { label: 'Rückgängig', fn: async () => { await db.save('boards', rec); boards.anwenden(); } }); } });
  modal(`Tabelle „${b.name}“ löschen`, html`<p class="full">Darin ${L.length === 1 ? 'liegt' : 'liegen'} ${anzahl(L.length)}. Was soll damit passieren? Kontakte und Objekte bleiben in jedem Fall erhalten.</p>
    ${sel('ziel', 'Karten', [...andere.map(x => [x, 'verschieben nach „' + PIPELINES[x].name + '“']), ['-', 'endgültig löschen']], andere[0] || '-', { cls: 'full' })}`, {
    saveLabel: 'Tabelle löschen', onSave: async v => {
      if (v.ziel === '-') { if (!await confirmDlg(`${anzahl(L.length)} endgültig löschen?`)) return false; await db.delMany('deals', L.map(d => d.id)); }
      else for (const d of L) await inTabelle(d, v.ziel, true);
      await weg(); toast('Tabelle gelöscht');
    } });
}
/** Reihenfolge, Sichtbarkeit und Namen aller Tabellen */
export function tabellenVerwalten(danach) {
  const { el } = modal('Tabellen ordnen', html`<div class="full btabs"></div><button type="button" class="btn full" data-neu>＋ Neue Tabelle</button>`, { onMount: (m, close) => { m.querySelector('[data-neu]').onclick = () => { close(); neueTabelle(danach); }; } });
  el.querySelector('footer [data-close]').textContent = 'Fertig';
  const box = el.querySelector('.btabs');
  const zeichne = () => { const L = boards.liste(); box.innerHTML = html`${L.map((k, i) => { const b = boards.board(k), s = sichtbar(k), n = boards.vorgaenge(k).length; return html`<div class="btab ${s ? '' : 'aus'}" data-k="${k}">
      <span class="bauf"><button type="button" data-hoch aria-label="${b.name} nach vorn" ${i ? '' : raw('disabled')}>↑</button><button type="button" data-runter aria-label="${b.name} nach hinten" ${i < L.length - 1 ? '' : raw('disabled')}>↓</button></span>
      <span class="grow"><b>${b.name}</b><small>${anzahl(n)}${s ? '' : ' · ausgeblendet'}</small></span>
      <button type="button" class="mini" data-sicht>${s ? 'Ausblenden' : 'Einblenden'}</button><button type="button" class="mini" data-name aria-label="${b.name} bearbeiten">✎</button>${b.standard ? '' : html`<button type="button" class="mini rot" data-weg aria-label="${b.name} löschen">🗑</button>`}</div>`; })}`.s; };
  zeichne();
  const ab = db.onChange(() => { if (el.isConnected) zeichne(); else ab(); });
  box.onclick = async e => {
    const z = e.target.closest('[data-k]'), t = e.target.closest('button'); if (!z || !t) return; const k = z.dataset.k;
    if (t.matches('[data-hoch],[data-runter]')) {
      const L = boards.liste(), i = L.indexOf(k), j = i + (t.matches('[data-hoch]') ? -1 : 1); L.splice(j, 0, L.splice(i, 1)[0]);
      for (const [n, x] of L.entries()) if (PIPELINES[x].pos !== n) { const v = sichtbar(x); await boards.speichern({ ...boards.board(x), pos: n, versteckt: !v }); }
      box.querySelector(`[data-k="${CSS.escape(k)}"] [data-${j > i ? 'runter' : 'hoch'}]`)?.focus();
    }
    if (t.matches('[data-sicht]')) { if (sichtbar(k) && boards.liste().filter(sichtbar).length < 2) return toast('Eine Tabelle muss sichtbar bleiben', 'err'); const an = sichtbar(k); await tabelleAendern(k, b => { b.versteckt = an; }); }
    if (t.matches('[data-name]')) tabelleForm(k);
    if (t.matches('[data-weg]')) tabelleLoeschenDlg(k, danach);
  };
}

// ---------- eigene Felder je Tabelle ----------
export function felderForm(k) {
  let L = kopie(boards.board(k).felder);
  const zeile = (f, i) => html`<div class="bfeld" data-i="${i}">
    <input type="text" data-f="name" value="${f.name}" placeholder="Name des Feldes" aria-label="Name des Feldes"><select data-f="typ" aria-label="Art des Feldes">${FELDTYPEN.map(([v, t]) => html`<option value="${v}" ${v === f.typ ? raw('selected') : ''}>${t}</option>`)}</select>
    <button type="button" class="mini" data-hoch aria-label="Nach oben" ${i ? '' : raw('disabled')}>↑</button><button type="button" class="mini rot" data-weg aria-label="Feld entfernen">×</button>
    ${f.typ === 'auswahl' ? html`<input type="text" class="bopt" data-f="optionen" value="${(f.optionen || []).join(', ')}" placeholder="Möglichkeiten, mit Komma getrennt" aria-label="Möglichkeiten">` : ''}
    <label class="bzeig"><input type="checkbox" data-f="karte" ${f.karte ? raw('checked') : ''}><span>auf der Karte zeigen</span></label></div>`;
  modal(`Eigene Felder: ${PIPELINES[k].name}`, html`<p class="full muted">Diese Felder erscheinen bei jeder Karte der Tabelle.</p><div class="full bfelder"></div><button type="button" class="btn full" data-dazu>＋ Feld</button>`, {
    onMount: el => {
      const box = el.querySelector('.bfelder'), zeichne = () => { box.innerHTML = html`${L.length ? L.map(zeile) : html`<p class="muted">Noch keine eigenen Felder.</p>`}`.s; };
      const lies = () => box.querySelectorAll('[data-i]').forEach(z => { const f = L[+z.dataset.i]; z.querySelectorAll('[data-f]').forEach(x => { const n = x.dataset.f; f[n] = n === 'karte' ? x.checked : n === 'optionen' ? x.value.split(',').map(s => s.trim()).filter(Boolean) : x.value.trim(); }); });
      zeichne(); box.addEventListener('change', e => { lies(); if (e.target.dataset.f === 'typ') zeichne(); });
      box.onclick = e => { const b = e.target.closest('button'), i = +e.target.closest('[data-i]')?.dataset.i; if (!b) return; lies(); if (b.matches('[data-weg]')) L.splice(i, 1); else L.splice(i - 1, 0, L.splice(i, 1)[0]); zeichne(); };
      el.querySelector('[data-dazu]').onclick = () => { lies(); L.push({ key: feldKey(), name: '', typ: 'text', karte: false }); zeichne(); box.querySelector('[data-i]:last-child [data-f=name]')?.focus(); };
      el._lies = lies; if (!L.length) el.querySelector('[data-dazu]').click();
    },
    onSave: async (v, close, form) => {
      form.closest('.modal-bg')._lies(); L = L.filter(f => f.name);
      if (L.some(f => f.typ === 'auswahl' && !f.optionen?.length)) { toast('Bitte beim Auswahl-Feld die Möglichkeiten eintragen', 'err'); return false; }
      const weg = boards.board(k).felder.filter(f => !L.some(x => x.key === f.key) && boards.vorgaenge(k).some(d => ![undefined, '', false].includes(d.felder?.[f.key])));
      if (weg.length && !await confirmDlg(`„${weg.map(f => f.name).join('“, „')}“ enthält schon Angaben auf Karten. Feld trotzdem entfernen?`)) return false;
      await tabelleAendern(k, b => { b.felder = L; }); toast('Felder gespeichert');
    } });
}
