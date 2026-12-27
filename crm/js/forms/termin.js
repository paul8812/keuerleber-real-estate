import * as db from '../db.js';
import { html, raw, inp, area, sel, chk, modal, toast, today, uid, fullName } from '../util.js';
import { KONTAKT_ARTEN, QUELLEN, OBJEKT_ARTEN, OBJEKT_STATUS, ENERGIE_KLASSEN, HEIZUNG, PIPELINES, DEFAULT_PROB, TERMIN_ARTEN, PRIOS, WIEDERHOLUNG, AKTIVITAET_ARTEN, sl } from '../consts.js';
import { contactOpts, propOpts } from '../ui.js';
import { kontaktFeld, objektFeld } from '../auswahl.js';

export function taskForm(t = {}, done) {
  const isNew = !t.id;
  modal(isNew ? 'Neue Aufgabe' : 'Aufgabe bearbeiten', html`
    ${inp('titel', 'Aufgabe', t.titel, { req: 1, cls: 'full' })}
    ${inp('faellig', 'Fällig am', t.faellig ?? today(), { type: 'date' })}${sel('prio', 'Priorität', PRIOS, t.prio || 'normal')}
    ${sel('wiederholung', 'Wiederholung', WIEDERHOLUNG, t.wiederholung || '')}${chk('done', 'Erledigt', t.done)}
    ${kontaktFeld('contactId', 'Kontakt', t.contactId)}${objektFeld('propertyId', 'Objekt', t.propertyId)}
    ${area('notiz', 'Notiz', t.notiz)}`,
    {
      onSave: async v => { await db.save('tasks', { ...t, ...v }); toast('Aufgabe gespeichert'); done && done(); },
      danger: isNew ? null : { label: 'Löschen', confirm: 'Aufgabe löschen?', fn: async () => { await db.del('tasks', t.id); } },
    });
}

const toM = t => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); }, fromM = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export function eventForm(e = {}, done) {
  const isNew = !e.id;
  modal(isNew ? 'Neuer Termin' : 'Termin bearbeiten', html`
    ${inp('titel', 'Titel', e.titel, { req: 1, cls: 'full' })}
    ${sel('art', 'Art', TERMIN_ARTEN, e.art || 'Besichtigung')}${inp('datum', 'Datum', e.datum ?? today(), { type: 'date', req: 1 })}
    ${inp('start', 'Beginn', e.start ?? '10:00', { type: 'time' })}${inp('ende', 'Ende', e.ende ?? '11:00', { type: 'time' })}
    ${inp('ort', 'Ort', e.ort, { cls: 'full' })}
    ${kontaktFeld('contactId', 'Kontakt', e.contactId)}${objektFeld('propertyId', 'Objekt', e.propertyId)}
    ${area('notiz', 'Notiz', e.notiz)}`,
    {
      onMount: el => { const st = el.querySelector('[name=start]'), en = el.querySelector('[name=ende]'); let dauer = (e.start && e.ende) ? Math.max(15, toM(e.ende) - toM(e.start)) : 60;
        en.addEventListener('change', () => { if (st.value && en.value) dauer = Math.max(15, toM(en.value) - toM(st.value)); });
        st.addEventListener('change', () => { if (st.value) en.value = fromM(toM(st.value) + dauer); }); },
      onSave: async v => { const rec = await db.save('events', { ...e, ...v }); if (isNew && v.contactId) await db.log(v.art === 'Besichtigung' ? 'besichtigung' : 'meeting', `${v.art} geplant am ${v.datum} ${v.start}`, { contactId: v.contactId, propertyId: v.propertyId }); toast('Termin gespeichert'); done && done(rec); },
      danger: isNew ? null : { label: 'Löschen', confirm: 'Termin löschen?', fn: async () => { await db.del('events', e.id); } },
    });
}

