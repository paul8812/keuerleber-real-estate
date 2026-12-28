// Gemeinsames Werkzeug der Mappen: Dateien laden, ZIP und PDF bauen, speichern, Nachricht als Entwurf öffnen.
import * as db from '../db.js';
import { html, modal, toast, fullName } from '../util.js';
import * as U from '../unterlagen.js';
import * as KL from '../kundenlinks.js';
import { haptik } from '../haptik.js';

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
/** ZIP ohne Kompression (PDFs und Fotos sind schon komprimiert): [{ name, bytes }] → Blob */
export function zip(dateien) {
  const enc = new TextEncoder(), teile = [], verz = []; let pos = 0;
  for (const d of dateien) {
    const n = enc.encode(d.name), crc = crc32(d.bytes), len = d.bytes.length, l = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); l.setUint16(12, 33, true); l.setUint32(14, crc, true); l.setUint32(18, len, true); l.setUint32(22, len, true); l.setUint16(26, n.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(14, 33, true); c.setUint32(16, crc, true); c.setUint32(20, len, true); c.setUint32(24, len, true); c.setUint16(28, n.length, true); c.setUint32(42, pos, true);
    teile.push(l.buffer, n, d.bytes); verz.push(c.buffer, n); pos += 30 + n.length + len;
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, dateien.length, true); e.setUint16(10, dateien.length, true); e.setUint32(12, verz.reduce((s, x) => s + (x.byteLength ?? x.length), 0), true); e.setUint32(16, pos, true);
  return new Blob([...teile, ...verz, e.buffer], { type: 'application/zip' });
}
let jspdfP = null;
export const jsPDF = () => jspdfP ||= new Promise((ok, nein) => { if (window.jspdf) return ok(window.jspdf.jsPDF); const s = document.createElement('script'); s.src = new URL('../../vendor/jspdf.umd.min.js', import.meta.url).href; s.onload = () => ok(window.jspdf.jsPDF); s.onerror = () => { jspdfP = null; nein(new Error('Das PDF konnte nicht erstellt werden')); }; document.head.append(s); });
export const sauberName = s => String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Datei';
export const endung = f => (/\.([a-z0-9]{2,5})$/i.exec(f.pfad || '') || /\.([a-z0-9]{2,5})$/i.exec(f.name || '') || [, 'pdf'])[1].toLowerCase();
export const groesse = b => !b ? '' : b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB';
export async function oeffnen(f) { const w = window.open('', '_blank'); try { const url = await U.adresse(f); if (w) w.location = url; else location.href = url; } catch (e) { w?.close(); toast(e.message, 'err'); } }
export async function laden(f) { try { location.href = await U.adresse(f, 600, true); } catch (e) { toast(e.message, 'err'); } }

/** gruppen: [{ name, dateien: [Datei mit pfad] }] → nummerierte Namen „01 Grundbuchauszug.pdf“, bei mehreren „… Teil 2“ */
export const benenne = (gruppen, ordner = '', ab = 1) => gruppen.flatMap((g, i) => g.dateien.map((f, j) => ({ f, name: `${ordner}${String(ab + i).padStart(2, '0')} ${sauberName(g.name)}${g.dateien.length > 1 ? ' Teil ' + (j + 1) : ''}.${endung(f)}` })));
/** Dateien holen, mit dem PDF vorne zusammenpacken. liste aus benenne(); pdfDatei: { name, doc } */
export async function packe(liste, pdfDatei, melde = () => {}) {
  const out = [{ name: pdfDatei.name, bytes: new Uint8Array(pdfDatei.doc.output('arraybuffer')) }]; let i = 0;
  for (const { f, name } of liste) {
    melde(`Lädt ${++i} von ${liste.length} …`); let r;
    try { r = await fetch(await U.adresse(f)); } catch { r = null; }
    if (!r?.ok) throw new Error(`„${f.name}“ konnte nicht geladen werden. Es wurde nichts gespeichert.`);
    out.push({ name, bytes: new Uint8Array(await r.arrayBuffer()) });
  }
  return zip(out);
}
/** Datei speichern oder am Handy direkt teilen (eigener Tipp, sonst blockt iOS) */
export function fertigDlg(blob, name) {
  const datei = new File([blob], name, { type: blob.type }), teilbar = !!navigator.canShare?.({ files: [datei] }) && matchMedia('(pointer:coarse)').matches, url = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(url), 600000);
  modal('Mappe ist fertig', html`<p class="full"><b>${name}</b><br><span class="muted">${groesse(blob.size)}</span></p><div class="full mp-kn"><a class="btn primary" href="${url}" download="${name}">Speichern</a>${teilbar ? html`<button type="button" class="btn" data-mp-teil>Teilen …</button>` : ''}</div>`, {
    onMount: m => { m.querySelector('footer [data-close]').textContent = 'Schließen'; m.querySelector('[data-mp-teil]')?.addEventListener('click', () => navigator.share({ files: [datei] }).catch(() => {})); } });
  haptik('erfolg');
}
export const anrede = c => c ? (c.nachname && ['Herr', 'Frau'].includes(c.anrede) ? `${c.anrede} ${c.nachname}` : fullName(c)) : '';
export const gruss = () => { const S = db.settings(); return `\n\nMit freundlichen Grüßen\n${S.inhaber || ''}\n${S.firma || ''}${S.tel ? '\nTel. ' + S.tel : ''}`; };
/** Nachricht ohne Link: derselbe Dialog wie beim Verschicken von Links, nur ohne die Link-Knöpfe */
export function entwurf(titel, { an = {}, betreff, text, protokoll }) {
  KL.teilen({ id: '' }, { an, betreff, text, protokoll });
  const m = document.getElementById('modal-root').lastElementChild; m.querySelector('header h3').textContent = titel;
  m.querySelector('[data-nurlink]')?.remove(); m.querySelector('.kl-wege a')?.remove(); m.querySelector('form p.muted.small')?.remove();
}
