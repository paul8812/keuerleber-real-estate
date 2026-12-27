// Keuerleber CRM – Kundenseite (Supabase Edge Function „kunde“).
//
// Öffentliche Gegenstelle für Links, die aus dem CRM verschickt werden (keuerleber-immobilien.de/k/#<Link>).
// Der Link selbst ist der Schlüssel: ein langer Zufallswert, der im CRM als Datensatz der Sammlung „links“ liegt.
//   POST { t, a: "hole", g?, v? }                        → Inhalt der Seite (Objekt + Unterlagen | freie Termine | Selbstauskunft)
//   POST { t, a: "datei", id }                           → { ok, url }   kurzlebige Download-Adresse einer freigegebenen Unterlage
//   POST { t, a: "buche", g?, slot, name, tel, email, nachricht } → { ok, termin }   Besichtigungstermin buchen (legt den Termin im Kalender an)
//   POST { t, a: "storno", g }                           → { ok }        eigenen Termin absagen
//   POST { t, a: "auskunft", daten }                     → { ok }        ausgefüllte Selbstauskunft speichern
//   POST { t, a: "wunsch", art, p?, text?, tel?, email?, weg? } → { ok }  Reservierungsanfrage, Merken oder Frage (unverbindlich; landet in „wuensche“)
//   POST { t, a: "hochladen", key, name, typ, groesse }  → { ok, id, url } Finanzierungsmappe: einmalige Adresse zum Hochladen (PUT)
//   POST { t, a: "hochgeladen", id } · { a: "dateiweg", id } → { ok, dateien }  Datei bestätigen / wieder entfernen
//   POST { t, a: "mappe", daten, fertig? }               → { ok }        Angaben der Finanzierungsmappe speichern
// Geschrieben wird nur in „linkstatus“ (Aufrufe, Antworten), „wuensche“ (Anfragen des Kunden) und „events“ (gebuchte Termine) – nie in den Link selbst.
// Keine Inhalte in Logs.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || (() => {
  try { return Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>)[0] ?? ""; } catch { return ""; }
})();
const BUCKET = "unterlagen";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, authorization, apikey, x-client-info", "access-control-allow-methods": "POST, OPTIONS" };
const H = { apikey: SB_KEY, authorization: `Bearer ${SB_KEY}`, "content-type": "application/json" };
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;

const antwort = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });
async function rest(method: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
  const r = await fetch(SB_URL + pfad, { method, headers: { ...H, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) { let m = t; try { const j = JSON.parse(t); m = j.message || j.error || t; } catch { /* Text */ } const e = new Error(m) as Error & { status?: number }; e.status = r.status; throw e; }
  return t ? JSON.parse(t) : null;
}
const text = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const heute = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
const jetztUhr = () => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

async function status(token: string, uid: string): Promise<J> {
  const r = await rest("GET", `/rest/v1/records?select=data&id=eq.${token}:s&collection=eq.linkstatus&user_id=eq.${uid}&limit=1`) ?? [];
  return r[0]?.data ?? { id: `${token}:s`, linkId: token };
}
async function statusSpeichern(token: string, uid: string, s: J) {
  const jetzt = new Date().toISOString();
  await rest("POST", "/rest/v1/records?on_conflict=id", [{ id: `${token}:s`, collection: "linkstatus", data: { ...s, id: `${token}:s`, linkId: token, updated: jetzt }, user_id: uid, updated_at: jetzt }], { Prefer: "resolution=merge-duplicates,return=minimal" });
}
/** gebuchte Termine dieses Links */
async function termine(token: string, uid: string): Promise<J[]> {
  const r = await rest("GET", `/rest/v1/records?select=id,data&collection=eq.events&user_id=eq.${uid}&data->>linkId=eq.${token}&limit=500`) ?? [];
  // deno-lint-ignore no-explicit-any
  return r.map((x: any) => x.data);
}
const frei = (L: J, gebucht: J[]) => {
  const t = heute(), u = jetztUhr(), belegt = new Set(gebucht.map(e => e.slot));
  return (Array.isArray(L.slots) ? L.slots : []).filter((s: J) => s && s.id && s.datum && s.start && !belegt.has(s.id) && (s.datum > t || (s.datum === t && s.start > u)))
    .sort((a: J, b: J) => (a.datum + a.start).localeCompare(b.datum + b.start)).map((s: J) => ({ id: s.id, datum: s.datum, start: s.start, ende: s.ende || "" }));
};

// ---------- Wünsche des Kunden (Reservierung anfragen, merken, Frage) ----------
/** Objekte, zu denen dieser Link gehört */
const objekteVon = (L: J): string[] => [...new Set([L.propertyId, ...(Array.isArray(L.objekte) ? L.objekte.map((o: J) => o?.propertyId) : [])].filter((x) => typeof x === "string" && /^[\w.:-]{1,80}$/.test(x)))] as string[];
/** Verfügbarkeit heute: frei | reserviert | vergeben (mehr erfährt der Kunde nicht) */
async function verfuegbar(ids: string[], uid: string): Promise<J> {
  if (!ids.length) return {};
  const r = await rest("GET", `/rest/v1/records?select=id,status:data->>status&user_id=eq.${uid}&collection=eq.properties&id=in.(${ids.map((x) => `"${x}"`).join(",")})`) ?? [];
  const o: J = {}; for (const id of ids) { const x = r.find((y: J) => y.id === id); o[id] = !x || ["Verkauft / Vermietet", "Archiv"].includes(x.status) ? "vergeben" : ["Reserviert", "Notartermin"].includes(x.status) ? "reserviert" : "frei"; }
  return o;
}
async function wuensche(token: string, uid: string): Promise<J[]> {
  const r = await rest("GET", `/rest/v1/records?select=data&user_id=eq.${uid}&collection=eq.wuensche&data->>linkId=eq.${token}&limit=200`) ?? [];
  return r.map((x: J) => x.data);
}
/** Bekannte Kontaktdaten nur angedeutet: Der Link kann weitergeleitet werden */
const bekannt = (L: J) => ({ tel: L.tel ? "•••• " + String(L.tel).replace(/\D/g, "").slice(-3) : "", email: /@/.test(L.email ?? "") ? String(L.email).slice(0, 1) + "•••@" + String(L.email).split("@")[1] : "" });
const meine = (W: J[]) => W.filter((w) => w.status !== "zurueck").map((w) => ({ art: w.art, p: w.propertyId, zeit: w.created, status: w.art === "reservierung" ? (w.status === "bestaetigt" || w.status === "abgelehnt" ? w.status : "neu") : undefined, warteliste: w.art === "reservierung" ? !!w.warteliste : undefined }));
async function wunschAnlegen(L: J, token: string, uid: string, w: J) {
  const jetzt = new Date().toISOString(), id = `w-${token.slice(0, 14)}-${w.art}-${w.art === "frage" ? jetzt.replace(/\D/g, "").slice(0, 14) : String(w.propertyId || "").replace(/[^\w]/g, "").slice(0, 24)}`;
  const data = { id, linkId: token, contactId: L.contactId ?? "", name: L.name ?? "", tel: L.tel ?? "", email: L.email ?? "", titel: L.titel ?? "", status: "neu", ...w, created: jetzt, updated: jetzt };
  await rest("POST", "/rest/v1/records?on_conflict=id", [{ id, collection: "wuensche", data, user_id: uid, updated_at: jetzt }], { Prefer: "resolution=merge-duplicates,return=minimal" });
}
// ---------- Finanzierungsmappe: Dateien ----------
const TYPEN: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heic", "image/webp": "webp" };
const MAX_DATEI = 20 * 1024 * 1024, MAX_ANZAHL = 40;
const dateiListe = (S: J) => (Array.isArray(S.dateien) ? S.dateien : []).filter((d: J) => d.da).map((d: J) => ({ id: d.id, key: d.key, name: d.name, groesse: d.groesse, zeit: d.zeit }));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return antwort({ ok: false, fehler: "nur POST" }, 405);
  let b: J;
  try { const roh = await req.text(); if (roh.length > 60000) return antwort({ ok: false, fehler: "zu groß" }, 413); b = JSON.parse(roh); } catch { return antwort({ ok: false, fehler: "kein JSON" }, 400); }
  try {
    const token = String(b.t ?? "");
    if (!/^[a-z0-9]{20,48}$/.test(token)) return antwort({ ok: false, fehler: "unbekannt" }, 404);
    const rows = await rest("GET", `/rest/v1/records?select=data,user_id&id=eq.${token}&collection=eq.links&limit=1`) ?? [];
    if (!rows.length) return antwort({ ok: false, fehler: "unbekannt" }, 404);
    const L: J = rows[0].data ?? {}, uid: string = rows[0].user_id;
    if (L.aktiv === false || (L.gueltigBis && String(L.gueltigBis) < heute())) return antwort({ ok: false, fehler: "abgelaufen", absender: L.absender ?? null }, 410);
    if (L.typ === "finanzierung") {   // nur mit Freigabe im CRM (§ 34i GewO)
      const s = await rest("GET", `/rest/v1/records?select=an:data->>mappe34i&id=eq.main&collection=eq.settings&user_id=eq.${uid}&limit=1`) ?? [];
      if (s[0]?.an !== "true") return antwort({ ok: false, fehler: "abgelaufen", absender: L.absender ?? null }, 410);
    }
    const a = String(b.a ?? "hole"), g = /^[a-z0-9]{4,16}$/.test(String(b.g ?? "")) ? String(b.g) : "";
    const gast: J | null = g && L.gaeste && typeof L.gaeste === "object" ? L.gaeste[g] ?? null : null;
    const kopf = { typ: L.typ, titel: L.titel ?? "", adresse: L.adresse ?? "", bild: L.bild ?? "", absender: L.absender ?? {}, name: gast?.name ?? L.name ?? "", text: L.text ?? "" };

    if (a === "hole") {
      const S = await status(token, uid);
      if (!b.v) {   // Aufruf zählen (nicht bei der Vorschau aus dem CRM)
        const jetzt = new Date().toISOString();
        S.aufrufe = (Number(S.aufrufe) || 0) + 1; S.erster ||= jetzt; S.letzter = jetzt;
        if (g) { S.gaeste ||= {}; const x = S.gaeste[g] ?? {}; S.gaeste[g] = { ...x, n: (Number(x.n) || 0) + 1, erster: x.erster || jetzt, letzter: jetzt }; }
        await statusSpeichern(token, uid, S).catch(() => {});
      }
      if (L.typ === "objekt") {
        // deno-lint-ignore no-explicit-any
        return antwort({ ok: true, ...kopf, unterlagen: (Array.isArray(L.unterlagen) ? L.unterlagen : []).map((u: any) => ({ id: u.id, name: u.name, kategorie: u.kategorie ?? "", groesse: u.groesse ?? 0 })),
          p: L.propertyId ?? "", rechnung: L.rechnung ?? null, anfragbar: L.anfragbar === true, bekannt: bekannt(L), stand: (await verfuegbar(objekteVon(L), uid))[L.propertyId] ?? "", wuensche: meine(await wuensche(token, uid)) });
      }
      if (L.typ === "vergleich") {
        const ids = objekteVon(L);
        return antwort({ ok: true, ...kopf, objekte: Array.isArray(L.objekte) ? L.objekte : [], annahmen: L.annahmen ?? {}, anfragbar: L.anfragbar === true, bekannt: bekannt(L), stand: await verfuegbar(ids, uid), wuensche: meine(await wuensche(token, uid)) });
      }
      if (L.typ === "finanzierung") return antwort({ ok: true, ...kopf, objekt: L.objekt ?? null, vorgabe: { name: L.name ?? "", email: L.email ?? "", tel: L.tel ?? "" }, liste: Array.isArray(L.liste) ? L.liste : [], eingereicht: S.eingereicht ?? "", antwort: S.antwort ?? null, dateien: dateiListe(S) });
      if (L.typ === "termin") {
        const E = await termine(token, uid), mein = g ? E.find(e => e.gast === g) : null;
        return antwort({ ok: true, ...kopf, ort: L.ort ?? "", hinweis: L.hinweis ?? "", slots: frei(L, E), gast: gast ? { name: gast.name ?? "", email: gast.email ?? "", tel: gast.tel ?? "" } : null,
          mein: mein ? { datum: mein.datum, start: mein.start, ende: mein.ende ?? "" } : null });
      }
      if (L.typ === "auskunft") return antwort({ ok: true, ...kopf, vorgabe: { name: L.name ?? "", email: L.email ?? "", tel: L.tel ?? "" }, eingereicht: S.eingereicht ?? "", antwort: S.antwort ?? null });
      return antwort({ ok: false, fehler: "unbekannt" }, 404);
    }

    if (a === "datei" && L.typ === "objekt") {
      // deno-lint-ignore no-explicit-any
      const u = (Array.isArray(L.unterlagen) ? L.unterlagen : []).find((x: any) => x.id === b.id);
      if (!u || !u.pfad || !String(u.pfad).startsWith(uid + "/")) return antwort({ ok: false, fehler: "Datei nicht freigegeben" }, 404);
      const j = await rest("POST", `/storage/v1/object/sign/${BUCKET}/${String(u.pfad).split("/").map(encodeURIComponent).join("/")}`, { expiresIn: 900 });
      const url = `${SB_URL}/storage/v1${j.signedURL}${b.laden ? `&download=${encodeURIComponent(u.name || "Unterlage")}` : ""}`;
      if (!b.v) {
        const S = await status(token, uid), jetzt = new Date().toISOString();
        S.downloads = [...(Array.isArray(S.downloads) ? S.downloads : []), { id: u.id, name: u.name, zeit: jetzt }].slice(-200); S.letzter = jetzt;
        await statusSpeichern(token, uid, S).catch(() => {});
      }
      return antwort({ ok: true, url });
    }

    if (a === "buche" && L.typ === "termin") {
      const name = text(b.name ?? gast?.name, 120), tel = text(b.tel ?? gast?.tel, 60), email = text(b.email ?? gast?.email, 160), nachricht = text(b.nachricht, 800);
      if (name.length < 2) return antwort({ ok: false, fehler: "Bitte Ihren Namen angeben." }, 400);
      if (!tel && !email) return antwort({ ok: false, fehler: "Bitte Telefon oder E-Mail angeben." }, 400);
      const E = await termine(token, uid), slot = frei(L, E).find((s: J) => s.id === b.slot);
      if (!slot) return antwort({ ok: false, fehler: "Dieser Termin ist leider nicht mehr frei.", slots: frei(L, E) }, 409);
      const jetzt = new Date().toISOString(), id = `ev-${token.slice(0, 12)}-${String(slot.id).replace(/[^\w-]/g, "")}`;
      const ev = { id, titel: `Besichtigung: ${name}`, art: "Besichtigung", datum: slot.datum, start: slot.start, ende: slot.ende, ort: L.ort ?? L.adresse ?? "",
        contactId: gast?.contactId ?? "", propertyId: L.propertyId ?? "", anfrageId: gast?.anfrageId ?? "", notiz: [tel, email, nachricht].filter(Boolean).join(" · "),
        quelle: "online", linkId: token, slot: slot.id, gast: g, gastName: name, gastTel: tel, gastEmail: email, created: jetzt, updated: jetzt };
      try { await rest("POST", "/rest/v1/records", [{ id, collection: "events", data: ev, user_id: uid, updated_at: jetzt }], { Prefer: "return=minimal" }); }
      catch (e) { if ((e as { status?: number }).status === 409) return antwort({ ok: false, fehler: "Dieser Termin wurde gerade vergeben.", slots: frei(L, await termine(token, uid)) }, 409); throw e; }
      // Umbuchung: früheren Termin desselben Gasts freigeben
      const alt = g ? E.filter(e => e.gast === g && e.id !== id).map(e => e.id) : [];
      if (alt.length) await rest("DELETE", `/rest/v1/records?user_id=eq.${uid}&collection=eq.events&id=in.(${alt.map(x => `"${x}"`).join(",")})`, undefined, { Prefer: "return=minimal" }).catch(() => {});
      return antwort({ ok: true, termin: { datum: slot.datum, start: slot.start, ende: slot.ende }, ort: L.ort ?? "" });
    }

    if (a === "storno" && L.typ === "termin" && g) {
      const E = (await termine(token, uid)).filter(e => e.gast === g);
      if (E.length) await rest("DELETE", `/rest/v1/records?user_id=eq.${uid}&collection=eq.events&id=in.(${E.map(e => `"${e.id}"`).join(",")})`, undefined, { Prefer: "return=minimal" });
      const S = await status(token, uid); S.storno = [...(Array.isArray(S.storno) ? S.storno : []), { gast: g, name: gast?.name ?? "", zeit: new Date().toISOString(), termin: E[0] ? `${E[0].datum} ${E[0].start}` : "" }].slice(-50);
      await statusSpeichern(token, uid, S).catch(() => {});
      return antwort({ ok: true, n: E.length });
    }

    if (a === "auskunft" && L.typ === "auskunft") {
      const d = b.daten;
      if (!d || typeof d !== "object" || Array.isArray(d)) return antwort({ ok: false, fehler: "keine Angaben" }, 400);
      const sauber: J = {};
      for (const [k, v] of Object.entries(d).slice(0, 120)) if (/^[\w.-]{1,40}$/.test(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) sauber[k] = typeof v === "string" ? text(v, 1500) : v;
      if (!text(sauber.nachname, 80) || !sauber.richtig) return antwort({ ok: false, fehler: "Bitte Name angeben und die Richtigkeit bestätigen." }, 400);
      const S = await status(token, uid), jetzt = new Date().toISOString();
      S.antwort = sauber; S.erstEingereicht ||= jetzt; S.eingereicht = jetzt; S.letzter = jetzt;
      await statusSpeichern(token, uid, S);
      return antwort({ ok: true, eingereicht: jetzt });
    }

    if (a === "wunsch" && (L.typ === "objekt" || L.typ === "vergleich")) {
      const art = String(b.art ?? ""), ids = objekteVon(L), pid = String(b.p ?? L.propertyId ?? "");
      if (!["reservierung", "merken", "frage"].includes(art)) return antwort({ ok: false, fehler: "unbekannte Aktion" }, 400);
      if (art !== "frage" && !ids.includes(pid)) return antwort({ ok: false, fehler: "Dieses Objekt gehört nicht zu Ihrem Link." }, 400);
      if (b.v) return antwort({ ok: true, wuensche: [], vorschau: true });
      const W = await wuensche(token, uid);
      if (W.length >= 40) return antwort({ ok: false, fehler: "Bitte melden Sie sich direkt bei uns." }, 429);
      if (b.weg) {   // Anfrage zurückziehen / Merker entfernen
        for (const w of W.filter((x) => x.art === art && x.propertyId === pid && x.status !== "zurueck")) await rest("POST", "/rest/v1/records?on_conflict=id", [{ id: w.id, collection: "wuensche", data: { ...w, status: "zurueck", zurueckAm: new Date().toISOString(), updated: new Date().toISOString() }, user_id: uid, updated_at: new Date().toISOString() }], { Prefer: "resolution=merge-duplicates,return=minimal" });
        return antwort({ ok: true, wuensche: meine(await wuensche(token, uid)) });
      }
      const txt = text(b.text, 1000), tel = text(b.tel, 60) || L.tel || "", email = text(b.email, 160) || L.email || "", name = text(b.name, 120) || L.name || "";
      if (art === "frage" && txt.length < 3) return antwort({ ok: false, fehler: "Bitte schreiben Sie kurz Ihre Frage." }, 400);
      if (art === "reservierung") {
        if (L.anfragbar !== true) return antwort({ ok: false, fehler: "unbekannte Aktion" }, 400);
        if (!tel && !email) return antwort({ ok: false, fehler: "Bitte Telefon oder E-Mail angeben, damit wir Sie erreichen." }, 400);
        const st = (await verfuegbar([pid], uid))[pid];
        if (st === "vergeben") return antwort({ ok: false, fehler: "Diese Wohnung ist leider nicht mehr verfügbar." }, 409);
        if (!W.some((w) => w.art === art && w.propertyId === pid && w.status !== "zurueck")) await wunschAnlegen(L, token, uid, { art, propertyId: pid, text: txt, tel, email, name, warteliste: st === "reserviert" });
      } else if (art === "merken") { if (!W.some((w) => w.art === art && w.propertyId === pid && w.status !== "zurueck")) await wunschAnlegen(L, token, uid, { art, propertyId: pid }); }
      else await wunschAnlegen(L, token, uid, { art, propertyId: ids.includes(pid) ? pid : "", text: txt, tel, email, name });
      return antwort({ ok: true, wuensche: meine(await wuensche(token, uid)) });
    }

    if (L.typ === "finanzierung" && ["hochladen", "hochgeladen", "dateiweg", "mappe"].includes(a)) {
      if (b.v) return antwort({ ok: false, fehler: "In der Vorschau wird nichts gespeichert." }, 400);
      const S = await status(token, uid), jetzt = new Date().toISOString(); S.dateien = Array.isArray(S.dateien) ? S.dateien : [];
      if (a === "hochladen") {
        const typ = String(b.typ ?? ""), end = TYPEN[typ], groesse = Number(b.groesse) || 0, key = text(b.key, 40).replace(/[^\w-]/g, "");
        if (!end) return antwort({ ok: false, fehler: "Bitte nur PDF oder Fotos hochladen." }, 400);
        if (!groesse || groesse > MAX_DATEI) return antwort({ ok: false, fehler: "Die Datei ist zu groß (höchstens 20 MB)." }, 400);
        S.dateien = S.dateien.filter((d: J) => d.da || Date.now() - Date.parse(d.zeit) < 3600_000);
        if (S.dateien.length >= MAX_ANZAHL) return antwort({ ok: false, fehler: "Es sind schon sehr viele Dateien. Bitte entfernen Sie eine oder melden Sie sich bei uns." }, 400);
        const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16), pfad = `${uid}/mappen/${token.slice(0, 16)}/${id}.${end}`;
        const j = await rest("POST", `/storage/v1/object/upload/sign/${BUCKET}/${pfad.split("/").map(encodeURIComponent).join("/")}`, {});
        S.dateien.push({ id, key, name: text(b.name, 160) || `Datei.${end}`, typ, groesse, pfad, zeit: jetzt, da: false }); await statusSpeichern(token, uid, S);
        return antwort({ ok: true, id, url: `${SB_URL}/storage/v1${j.url}` });
      }
      if (a === "hochgeladen") {
        const d = S.dateien.find((x: J) => x.id === b.id); if (!d) return antwort({ ok: false, fehler: "Datei nicht gefunden." }, 404);
        const ordner = d.pfad.slice(0, d.pfad.lastIndexOf("/")), f = (await rest("POST", `/storage/v1/object/list/${BUCKET}`, { prefix: ordner, limit: 200 }) ?? []).find((x: J) => ordner + "/" + x.name === d.pfad);
        if (!f) return antwort({ ok: false, fehler: "Das Hochladen hat nicht geklappt. Bitte noch einmal versuchen." }, 400);
        if (Number(f.metadata?.size) > MAX_DATEI) { await rest("DELETE", `/storage/v1/object/${BUCKET}`, { prefixes: [d.pfad] }).catch(() => {}); S.dateien = S.dateien.filter((x: J) => x !== d); await statusSpeichern(token, uid, S); return antwort({ ok: false, fehler: "Die Datei ist zu groß (höchstens 20 MB)." }, 400); }
        d.da = true; d.groesse = Number(f.metadata?.size) || d.groesse; S.letzter = jetzt; await statusSpeichern(token, uid, S); return antwort({ ok: true, dateien: dateiListe(S) });
      }
      if (a === "dateiweg") {
        const d = S.dateien.find((x: J) => x.id === b.id);
        if (d) { await rest("DELETE", `/storage/v1/object/${BUCKET}`, { prefixes: [d.pfad] }).catch(() => {}); S.dateien = S.dateien.filter((x: J) => x !== d); await statusSpeichern(token, uid, S); }
        return antwort({ ok: true, dateien: dateiListe(S) });
      }
      const d = b.daten; if (!d || typeof d !== "object" || Array.isArray(d)) return antwort({ ok: false, fehler: "keine Angaben" }, 400);
      const sauber: J = {}; for (const [k, v] of Object.entries(d).slice(0, 160)) if (/^[\w.-]{1,40}$/.test(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) sauber[k] = typeof v === "string" ? text(v, 1500) : v;
      if (!text(sauber.nachname, 80) || sauber.richtig !== true || sauber.einwilligung !== true) return antwort({ ok: false, fehler: "Bitte Name angeben und beide Erklärungen bestätigen." }, 400);
      const erst = !S.eingereicht; S.antwort = sauber; S.erstEingereicht ||= jetzt; S.eingereicht = jetzt; S.letzter = jetzt; await statusSpeichern(token, uid, S);
      if (erst) await wunschAnlegen(L, token, uid, { art: "mappe", propertyId: L.propertyId ?? "" }).catch(() => {});
      return antwort({ ok: true, eingereicht: jetzt });
    }
    return antwort({ ok: false, fehler: "unbekannte Aktion" }, 400);
  } catch (_e) {
    return antwort({ ok: false, fehler: "Das hat gerade nicht geklappt – bitte später noch einmal versuchen." }, 500);
  }
});
