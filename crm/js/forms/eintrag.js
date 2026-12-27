import * as db from '../db.js';
import { html, area, modal, toast, today, addDays, fullName, fmtDate } from '../util.js';
import { AKTIVITAET_ARTEN } from '../consts.js';
import { kontaktFeld, objektFeld } from '../auswahl.js';

const ARTEN = AKTIVITAET_ARTEN.filter(a => a[0] !== 'system'), WV = [['', 'Keine'], ['1', 'Morgen'], ['3', 'In 3 Tagen'], ['7', '1 Woche'], ['30', '1 Monat']];
export function activityForm(refs = {}, done) {
  const st = { art: ARTEN.some(a => a[0] === refs.art) ? refs.art : 'notiz' };
  const { el } = modal('Eintrag hinzufügen', html`
    <div class="full kchips" role="group" aria-label="Art">${ARTEN.map(([k, l, ic]) => html`<button type="button" class="kchip ${k === st.art ? 'on' : ''}" data-kx-ea="${k}" aria-pressed="${k === st.art ? 'true' : 'false'}">${ic} ${l}</button>`)}</div>
    ${area('text', 'Inhalt', refs.text || '', { rows: 4, cls: 'full' })}
    ${kontaktFeld('contactId', 'Kontakt', refs.contactId)}${objektFeld('propertyId', 'Objekt', refs.propertyId)}
    <div class="full kfeld"><span class="klabel">Wiedervorlage (optional)</span><div class="kchips">${WV.map(([v, l]) => html`<button type="button" class="kchip ${v ? '' : 'on'}" data-kx-wv="${v}">${l}</button>`)}<input type="date" class="kdatum" name="followup" min="${today()}" aria-label="Datum der Wiedervorlage"></div></div>`,
    {
      onSave: async v => {
        if (!v.text) { toast('Bitte Text eingeben', 'err'); return false; }
        const ref = { contactId: v.contactId, propertyId: v.propertyId }; await db.log(st.art, v.text, ref);
        if (v.followup) {
          const c = v.contactId && db.get('contacts', v.contactId), p = v.propertyId && db.get('properties', v.propertyId);
          if (c) await db.save('contacts', { ...c, followup: v.followup });
          await db.save('tasks', { titel: 'Nachfassen: ' + (c ? fullName(c) : p ? p.titel : v.text.slice(0, 60)), faellig: v.followup, prio: 'normal', ...ref, done: false });
        }
        toast(v.followup ? `Eintrag gespeichert · Wiedervorlage ${fmtDate(v.followup)}` : 'Eintrag gespeichert'); done && done();
      },
    });
  const wv = el.querySelector('[name=followup]'), an = (attr, b) => el.querySelectorAll(`[${attr}]`).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
  el.querySelectorAll('[data-kx-ea]').forEach(b => b.onclick = () => { st.art = b.dataset.kxEa; an('data-kx-ea', b); });
  el.querySelectorAll('[data-kx-wv]').forEach(b => b.onclick = () => { wv.value = b.dataset.kxWv ? addDays(today(), Number(b.dataset.kxWv)) : ''; an('data-kx-wv', b); });
  wv.addEventListener('change', () => an('data-kx-wv', null));
  if (matchMedia('(hover:hover)').matches) el.querySelector('[name=text]').focus();
}
