// E-Mail-Signatur für Mails aus dem CRM – dieselbe wie die Outlook-Signatur von keuerleber-immobilien.de/signatur/
// (Logo, Kontaktzeilen, Symbole). Instagram/LinkedIn, Mobilnummer und Zusatzzeile sind in den CRM-Einstellungen hinterlegt.
import * as db from './db.js';

const LIVE = 'https://keuerleber-immobilien.de';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const daten = () => { const S = db.settings(); return { an: true, tel: '+49 151 67692176', ig: '', li: '', extra: '', name: S.inhaber || 'Paul Keuerleber', titel: 'Immobilienkaufmann (IHK)', email: 'info@keuerleber-immobilien.de', ...(S.signatur || {}) }; };
export const speichern = patch => db.saveSettings({ ...db.settings(), signatur: { ...(db.settings().signatur || {}), ...patch } });

export function html(d = daten()) {
  const ig = String(d.ig || '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '');
  let li = String(d.li || '').trim(); if (li && !/^https?:\/\//i.test(li)) li = 'https://' + li;
  const tel = String(d.tel || '').trim() || '+49 151 67692176', telh = tel.replace(/[^\d+]/g, ''), wa = telh.replace(/^\+/, '').replace(/^0/, '49'), extra = String(d.extra || '').trim();
  const G = '#9c7f4d', D = '#1a1a1a', M = '#6b6459', F = 'font-family:Arial,Helvetica,sans-serif;', A = `style="color:${G};text-decoration:none;"`;
  const icons = [];
  if (ig) icons.push(['https://www.instagram.com/' + ig + '/', 'icon-instagram.png', 'Instagram']);
  if (li) icons.push([li, 'icon-linkedin.png', 'LinkedIn']);
  icons.push(['https://wa.me/' + wa, 'icon-whatsapp.png', 'WhatsApp'], [LIVE + '/', 'icon-web.png', 'Website'], ['mailto:' + d.email, 'icon-mail.png', 'E-Mail']);
  const iconRow = icons.map(i => `<td style="padding:0 8px 0 0;"><a href="${esc(i[0])}" target="_blank"><img src="${LIVE}/signatur/${i[1]}" width="28" height="28" alt="${i[2]}" style="display:block;border:0;width:28px;height:28px;"></a></td>`).join('');
  const titel = String(d.titel || '').replace(/\s*·\s*Vertrieb Kapitalanlagen\s*$/i, '') || 'Immobilienkaufmann (IHK)';
  const lab = `style="${F}font-size:11px;color:${G};font-weight:bold;letter-spacing:1px;text-transform:uppercase;padding:3px 12px 3px 0;white-space:nowrap;" valign="top"`, val = `style="${F}font-size:13px;color:${D};padding:2px 0;" valign="top"`;
  return `<table cellpadding="0" cellspacing="0" border="0" width="560" style="${F}width:560px;font-size:14px;color:${D};line-height:1.45;border-collapse:collapse;">` +
    `<tr><td style="${F}font-size:14px;color:${D};padding:0 0 16px 0;">Mit freundlichen Grüßen</td></tr>` +
    `<tr><td style="padding:0;"><table cellpadding="0" cellspacing="0" border="0"><tr>` +
    `<td valign="middle" style="padding:4px 22px 4px 0;"><a href="${LIVE}/" target="_blank"><img src="${LIVE}/signatur/logo-signatur.png" width="190" alt="Keuerleber Immobilien" style="display:block;border:0;width:190px;height:auto;"></a></td>` +
    `<td valign="top" style="padding:2px 0 2px 22px;border-left:2px solid #c9a96e;"><table cellpadding="0" cellspacing="0" border="0">` +
    `<tr><td colspan="2" style="${F}font-size:19px;font-weight:bold;color:${D};line-height:1.2;padding:0 0 3px 0;">${esc(d.name)}</td></tr>` +
    `<tr><td colspan="2" style="${F}font-size:11px;font-weight:bold;color:${G};letter-spacing:2px;text-transform:uppercase;padding:0 0 2px 0;">Immobilien &amp; Investment</td></tr>` +
    `<tr><td colspan="2" style="${F}font-size:12px;color:${M};padding:0 0 10px 0;">${esc(titel).replace(/·/g, '&middot;')}</td></tr>` +
    `<tr><td ${lab}>Tel</td><td ${val}><a href="tel:${telh}" style="color:${D};text-decoration:none;">${esc(tel)}</a></td></tr>` +
    `<tr><td ${lab}>Mail</td><td ${val}><a href="mailto:${esc(d.email)}" style="color:${D};text-decoration:none;">${esc(d.email)}</a></td></tr>` +
    `<tr><td ${lab}>Web</td><td ${val}><a href="${LIVE}/" ${A}>keuerleber-immobilien.de</a></td></tr>` +
    `</table></td></tr></table></td></tr>` +
    `<tr><td style="padding:16px 0 12px 0;"><table cellpadding="0" cellspacing="0" border="0"><tr>${iconRow}</tr></table></td></tr>` +
    `<tr><td style="${F}font-size:12px;color:${M};padding:10px 0 ${extra ? '2' : '10'}px 0;border-top:1px solid #c9a96e;"><span style="color:${G};font-weight:bold;">Immobilien als Investment</span> &middot; Kapitalanlage &middot; Vermögensaufbau &middot; Altersvorsorge</td></tr>` +
    (extra ? `<tr><td style="${F}font-size:12px;color:${M};padding:0 0 10px 0;">${esc(extra)}</td></tr>` : '') +
    `<tr><td style="${F}font-size:11px;color:#8a8378;line-height:1.5;padding:0;">Keuerleber Immobilien &middot; Inhaber: Paul Keuerleber &middot; Hauptstraße 12 &middot; 95145 Oberkotzau<br>Erlaubnis nach § 34c Abs. 1 Satz 1 Nr. 1 GewO &middot; Aufsichtsbehörde: IHK für München und Oberbayern, Max-Joseph-Straße 2, 80333 München<br><a href="${LIVE}/#impressum" style="color:#8a8378;text-decoration:underline;">Impressum</a> &middot; <a href="${LIVE}/#datenschutz" style="color:#8a8378;text-decoration:underline;">Datenschutz</a>: Informationen zur Verarbeitung Ihrer Daten finden Sie in meiner Datenschutzerklärung.<br>Diese E-Mail kann vertrauliche Informationen enthalten. Wenn Sie nicht der richtige Adressat sind, informieren Sie mich bitte und löschen Sie die Nachricht.</td></tr>` +
    `</table>`;
}
/** Dieselbe Signatur als reiner Text (für Mail-Programme ohne HTML-Anzeige) */
export function text(d = daten()) {
  const titel = String(d.titel || '').replace(/\s*·\s*Vertrieb Kapitalanlagen\s*$/i, '') || 'Immobilienkaufmann (IHK)';
  return ['Mit freundlichen Grüßen', '', d.name, 'Immobilien & Investment', titel, '', 'Tel ' + (d.tel || '+49 151 67692176'), 'Mail ' + d.email, 'Web keuerleber-immobilien.de', '',
    'Immobilien als Investment · Kapitalanlage · Vermögensaufbau · Altersvorsorge', ...(d.extra ? [d.extra] : []), '', 'Keuerleber Immobilien · Inhaber: Paul Keuerleber · Hauptstraße 12 · 95145 Oberkotzau', 'Erlaubnis nach § 34c Abs. 1 Satz 1 Nr. 1 GewO · Aufsichtsbehörde: IHK für München und Oberbayern, Max-Joseph-Straße 2, 80333 München', 'Impressum: keuerleber-immobilien.de/#impressum · Datenschutz: keuerleber-immobilien.de/#datenschutz'].join('\n');
}
/** Grußformel am Ende entfernen (die Signatur bringt ihre eigene mit) – nur wenn danach höchstens ein paar kurze Zeilen stehen */
export function ohneGruss(t) {
  const s = String(t || '').replace(/\s+$/, ''), m = /(^|\n)[ \t]*(Mit freundlichen Grüßen|Mit freundlichem Gruß|Freundliche Grüße|Viele Grüße|Beste Grüße|Herzliche Grüße)[ \t,]*(\n|$)/i.exec(s);
  if (!m) return s;
  const rest = s.slice(m.index + m[0].length).split('\n').filter(x => x.trim());
  return rest.length <= 5 && rest.every(x => x.length < 60) ? s.slice(0, m.index).replace(/\s+$/, '') : s;
}
/** Nachricht (Text) als HTML: Zeilenumbrüche, anklickbare Links, darunter die Signatur */
export function nachrichtHtml(t, sig = html()) {
  const body = esc(t).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, '<a href="$1" style="color:#9c7f4d;">$1</a>').replace(/\n/g, '<br>');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1a1a;line-height:1.5;">${body}</div><br>${sig}`;
}
/** Einen Link in der HTML-Mail als Knopf zeigen (die Textfassung behält die volle Adresse) */
export const knopf = (h, { url, text }) => h.replace(new RegExp(`<a href="${esc(url).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>[^<]*</a>`), () => `<a href="${esc(url)}" style="display:inline-block;margin:8px 0;padding:13px 26px;background:#c9a96e;color:#16120a;font-weight:bold;text-decoration:none;border-radius:8px;">${esc(text)}</a>`);
/** { text, html } einer fertigen Mail mit Signatur */
export function anhaengen(t, d = daten()) { const kern = ohneGruss(t); return { text: kern + '\n\n' + text(d), html: nachrichtHtml(kern, html(d)) }; }
