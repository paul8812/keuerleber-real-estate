import * as db from '../db.js';
import { html, raw, inp, area, sel, chk, modal, toast, today, uid, fullName } from '../util.js';
import { KONTAKT_ARTEN, QUELLEN, OBJEKT_ARTEN, OBJEKT_STATUS, ENERGIE_KLASSEN, HEIZUNG, PIPELINES, DEFAULT_PROB, TERMIN_ARTEN, PRIOS, WIEDERHOLUNG, AKTIVITAET_ARTEN, sl } from '../consts.js';
import { contactOpts, propOpts } from '../ui.js';
import { kontaktFeld, objektFeld } from '../auswahl.js';

export function dealForm(d = {}, done) {
  const isNew = !d.id; const board = d.board || 'vertrieb';
  modal(isNew ? 'Neuer Vorgang' : 'Vorgang bearbeiten', html`
    ${inp('titel', 'Titel', d.titel, { req: 1, cls: 'full' })}
    ${sel('board', 'Pipeline', Object.entries(PIPELINES).filter(([k, v]) => !v.alt || k === board).map(([k, v]) => [k, v.name]), board)}
    ${sel('stage', 'Phase', PIPELINES[board].stages.map(x => [x, sl(x)]), d.stage || PIPELINES[board].stages[0])}
    ${kontaktFeld('contactId', 'Kontakt', d.contactId)}${objektFeld('propertyId', 'Objekt', d.propertyId)}
    ${inp('wert', 'Objektwert / Kaufpreis (€)', d.wert, { type: 'number' })}${inp('verguetung', 'Deine Vergütung (€ netto) – leer = Objekt/Standard', d.verguetung, { type: 'number', step: '100' })}
    ${inp('wahrscheinlichkeit', 'Wahrscheinlichkeit (%) – leer = automatisch', d.wahrscheinlichkeit, { type: 'number' })}${inp('naechsterSchritt', 'Nächster Schritt', d.naechsterSchritt)}
    ${inp('faellig', 'Fällig am', d.faellig, { type: 'date' })}${inp('verlustGrund', 'Verlustgrund (falls verloren)', d.verlustGrund)}
    ${area('notiz', 'Notiz', d.notiz)}`,
    {
      wide: true,
      onSave: async v => {
        const old = d.stage; const P = PIPELINES[v.board];
        if (!P.stages.includes(v.stage)) { toast('Phase passt nicht zur Pipeline', 'err'); return false; }
        const rec = { ...d, ...v };
        if (old !== v.stage) rec.stageAt = new Date().toISOString();
        if ((v.stage === P.won || v.stage === P.lost) && !rec.closedAt) rec.closedAt = today(); if (v.stage !== P.won && v.stage !== P.lost) rec.closedAt = '';
        await db.save('deals', rec); if (rec.anfrageId) (await import('../portal.js')).ausVorgang(rec).catch(() => {});
        if (isNew) await db.log('system', `Vorgang „${v.titel}“ angelegt (${sl(v.stage)})`, { contactId: v.contactId, propertyId: v.propertyId, dealId: rec.id });
        else if (old !== v.stage) await db.log('system', `Vorgang „${v.titel}“: ${sl(old)} → ${sl(v.stage)}`, { contactId: v.contactId, propertyId: v.propertyId, dealId: rec.id });
        toast('Vorgang gespeichert'); done && done(rec);
      },
      danger: isNew ? null : { label: 'Löschen', confirm: 'Vorgang löschen?', fn: async () => { await db.del('deals', d.id); } },
      onMount: el => { const b = el.querySelector('[name=board]'), s = el.querySelector('[name=stage]'); b.onchange = () => { s.innerHTML = PIPELINES[b.value].stages.map(x => `<option>${x}</option>`).join(''); [...s.options].forEach(o => { o.value = o.textContent; o.textContent = sl(o.value); }); s.value = PIPELINES[b.value].stages[0]; }; },
    });
}

