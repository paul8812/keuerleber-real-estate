// Kundenseite: Termin bestätigen oder Bescheid geben, dass es nicht klappt. Gezeigt wird immer der aktuelle Stand aus dem Kalender.
import { h, api, setze, meldung, tagText, kontaktKarte, ics, vorschau } from './basis.js';

const ANLASS = { 'Besichtigung': 'Besichtigung', 'Beratungsgespräch': 'Beratungsgespräch', 'Notartermin': 'Notartermin', 'Übergabe': 'Übergabe', 'Bewertungstermin': 'Bewertungstermin' };
const vorOrt = o => o && !['Telefon', 'Video'].includes(o);
const zeile = (k, ...w) => h('div.tb-z', {}, h('dt', {}, k), h('dd', {}, ...w));

export function bestaetigung(D) {
  const anlass = ANLASS[D.art] || 'Termin', t = D.termin, A = D.antwort;
  if (D.weg || !t) return setze(h('h1', {}, 'Dieser Termin findet nicht statt'), h('div.karte', {}, h('p', {}, 'Melden Sie sich gerne bei uns, dann finden wir einen neuen.')), kontaktKarte(D));
  const von = D.absender?.name || 'Wir', lang = t.ende && t.ende !== t.start && (Number(t.ende.slice(0, 2)) * 60 + Number(t.ende.slice(3)) - Number(t.start.slice(0, 2)) * 60 - Number(t.start.slice(3))) >= 90;
  const daten = h('dl.tb-dl', {},
    zeile('Wann', h('b', {}, tagText(t.datum)), h('b', {}, t.start ? `${t.start}${lang ? ' bis ' + t.ende : ''} Uhr` : '')),
    t.ort ? zeile('Wo', t.ort === 'Telefon' ? 'Am Telefon' : t.ort === 'Video' ? 'Per Video' : t.ort) : null,
    D.titel ? zeile(/ und /.test(D.titel) ? 'Objekte' : 'Objekt', D.titel) : null);
  const extras = () => h('div.reihe', {},
    t.start ? h('button.btn', { type: 'button', onclick: () => ics({ ...D, ort: t.ort, anlass: `${anlass} mit ${D.absender?.firma || 'Keuerleber Immobilien'}` }, t) }, 'In meinen Kalender') : null,
    vorOrt(t.ort) ? h('a.btn', { href: 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(t.ort), target: '_blank', rel: 'noopener' }, 'Route öffnen') : null);
  const senden = async (ja, text, knopf, ort) => {
    const alt = knopf.textContent; knopf.disabled = true; knopf.textContent = 'Einen Moment …'; ort.querySelectorAll('.meldung').forEach(x => x.remove());
    try { const r = await api('terminantwort', { ja, text, gilt: D.gilt }); bestaetigung({ ...D, antwort: r.antwort, frisch: true }); }
    catch (x) {
      if (x.daten?.neu) { try { bestaetigung({ ...(await api('hole')), hinweis: x.message }); return; } catch { /* unten melden */ } }
      knopf.disabled = false; knopf.textContent = alt; ort.append(meldung(x.message));
    }
  };
  // „Ich kann nicht“: kurzer Text, was besser passt
  const absage = h('div.tb-absage', { hidden: true }), wann = h('textarea', { rows: 3, maxLength: 500, 'aria-label': 'Wann passt es Ihnen besser?' }), los = h('button.btn.haupt', { type: 'button' }, 'Absenden');
  los.onclick = () => senden(false, wann.value.trim(), los, absage);
  absage.append(h('label.f', {}, h('span', {}, 'Wann passt es Ihnen besser? (optional)'), wann), h('div.reihe', {}, los));
  const kannNicht = l => h('button.btn', { type: 'button', onclick: e => { e.target.hidden = true; absage.hidden = false; wann.focus(); } }, l);

  const karte = h('div.karte', {});
  if (A?.ja) karte.append(h('div.ok-kopf', {}, h('span.haken', { 'aria-hidden': 'true' }, '✓'), h('div', {}, h('h2', {}, 'Der Termin ist bestätigt'), h('p', {}, `${D.absender?.name ? D.absender.name + ' freut' : 'Wir freuen'} sich auf Sie.`.replace('Wir freuen sich', 'Wir freuen uns')))), daten, extras(), h('div.reihe', {}, kannNicht('Mir ist etwas dazwischengekommen')), absage);
  else if (A) {
    const b = h('button.btn.haupt', { type: 'button', onclick: () => senden(true, '', b, karte) }, 'Ich kann doch kommen');
    karte.append(h('h2', {}, 'Danke für Ihre Nachricht'), h('p', {}, `Sie können zu diesem Termin nicht. ${D.absender?.name || 'Keuerleber Immobilien'} meldet sich bei Ihnen.`), A.text ? h('p.tb-text', {}, A.text) : null, daten, h('div.reihe', {}, b));
  } else {
    const b = h('button.btn.haupt.breit', { type: 'button', onclick: () => senden(true, '', b, karte) }, 'Termin bestätigen');
    karte.append(...[D.hinweis ? meldung(D.hinweis + ' Bitte prüfen Sie die neuen Angaben.') : null, daten, h('div.reihe', {}, b, kannNicht('Ich kann zu diesem Termin nicht')), absage].filter(Boolean));
  }
  setze(vorschau ? h('p.m-vor', {}, 'Vorschau. Hier wird nichts gespeichert.') : null, h('h1', {}, A ? 'Ihr Termin' : 'Bitte bestätigen Sie Ihren Termin'),
    D.name && !A ? h('p', {}, `Guten Tag ${D.name}, passt dieser Termin für Sie?`) : null, karte, !A && t.start ? extras() : null, kontaktKarte(D));
}
