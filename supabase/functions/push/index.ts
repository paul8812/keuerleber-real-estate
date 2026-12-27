// Keuerleber CRM – Mitteilungen aufs Handy (Supabase Edge Function „push“).
//
// Verschickt, was in privat.push_queue steht (Termine, E-Mails, Anfragen, Aufgaben, Tagesüberblick), per Web Push an alle
// angemeldeten Geräte. Aufgerufen von der Datenbank (pg_cron jede Minute bzw. sofort bei neuer Anfrage/E-Mail) mit dem
// Zufallswert im Kopf „x-push“. Ohne ihn passiert nichts.
// Die Schlüssel (VAPID) erzeugt diese Funktion beim ersten Lauf selbst; der private Teil liegt nur in privat.push (service_role).
// Inhalte sind nach RFC 8291 Ende-zu-Ende verschlüsselt: Apple/Google sehen nur, dass etwas zugestellt wird. Nichts davon steht in Logs.

const env = (n: string) => Deno.env.get(n) ?? "";
const SB_URL = env("SUPABASE_URL");
const erster = (name: string) => { try { return Object.values(JSON.parse(env(name) || "{}") as Record<string, string>)[0] ?? ""; } catch { return ""; } };
const SERVICE = env("SUPABASE_SERVICE_ROLE_KEY") || erster("SUPABASE_SECRET_KEYS");
const antwort = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const te = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ub64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const zusammen = (...t: Uint8Array[]) => { const o = new Uint8Array(t.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of t) { o.set(x, i); i += x.length; } return o; };

export async function schluesselErzeugen() {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  return { oeffentlich: b64u(await crypto.subtle.exportKey("raw", k.publicKey)), privat: JSON.stringify(await crypto.subtle.exportKey("jwk", k.privateKey)) };
}
async function vapidKopf(endpoint: string, oeffentlich: string, privat: string, kontakt: string) {
  const key = await crypto.subtle.importKey("jwk", JSON.parse(privat), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const kopf = b64u(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const inhalt = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: kontakt })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(`${kopf}.${inhalt}`));
  return `vapid t=${kopf}.${inhalt}.${b64u(sig)}, k=${oeffentlich}`;
}
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const k = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource }, k, bytes * 8));
}
/** Inhalt für genau dieses Gerät verschlüsseln (aes128gcm, RFC 8188/8291) */
export async function verschluesseln(text: string, p256dh: string, auth: string) {
  const geraet = ub64(p256dh), geheim = ub64(auth), salt = crypto.getRandomValues(new Uint8Array(16));
  const eigen = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const eigenRoh = new Uint8Array(await crypto.subtle.exportKey("raw", eigen.publicKey));
  const gKey = await crypto.subtle.importKey("raw", geraet, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const gemeinsam = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: gKey }, eigen.privateKey, 256));
  const ikm = await hkdf(geheim, gemeinsam, zusammen(te.encode("WebPush: info\0"), geraet, eigenRoh), 32);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const daten = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, zusammen(te.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  return zusammen(salt, rs, new Uint8Array([eigenRoh.length]), eigenRoh, daten);
}

type Geraet = { id: string; endpoint: string; p256dh: string; auth: string };
type Eintrag = { id: number; art: string; titel: string; text: string; url: string; tag: string; ttl: number };

async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, "content-type": "application/json" }, body: JSON.stringify(args) });
  const t = await r.text(); if (!r.ok) throw new Error(`${fn}: HTTP ${r.status}`);
  return t ? JSON.parse(t) : null;
}
/** gibt 'ok', 'weg' (Gerät abgemeldet) oder 'fehler' zurück */
export async function senden(g: Geraet, e: Eintrag, v: { oeffentlich: string; privat: string; kontakt: string }) {
  try {
    const inhalt = JSON.stringify({ titel: e.titel.slice(0, 120), text: e.text.slice(0, 400), url: e.url, tag: e.tag, art: e.art });
    const r = await fetch(g.endpoint, {
      method: "POST", signal: AbortSignal.timeout(12000),
      headers: { "content-type": "application/octet-stream", "content-encoding": "aes128gcm", ttl: String(Math.max(60, e.ttl || 3600)), urgency: "high", authorization: await vapidKopf(g.endpoint, v.oeffentlich, v.privat, v.kontakt) },
      body: await verschluesseln(inhalt, g.p256dh, g.auth),
    });
    await r.body?.cancel();
    return r.ok ? "ok" : r.status === 404 || r.status === 410 ? "weg" : "fehler";
  } catch { return "fehler"; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return antwort({ ok: false }, 405);
  const geheim = req.headers.get("x-push") ?? ""; if (!geheim) return antwort({ ok: false }, 401);
  try {
    let a = await rpc("push_holen", { p_geheim: geheim, p_neu: null });
    if (!a?.ok) return antwort({ ok: false }, 401);
    if (a.schluessel_fehlt) { const s = await schluesselErzeugen(); a = await rpc("push_holen", { p_geheim: geheim, p_neu: s }); }
    const geraete = (a.geraete ?? []) as Geraet[], liste = (a.eintraege ?? []) as Eintrag[];
    if (!liste.length) return antwort({ ok: true, gesendet: 0 });
    const weg = new Set<string>(), erfolg = new Set<string>(), fertig: number[] = [], nochmal: number[] = [];
    for (const e of liste) {
      const erg = await Promise.all(geraete.filter((g) => !weg.has(g.id)).map(async (g) => { const r = await senden(g, e, a.vapid); if (r === "weg") weg.add(g.id); if (r === "ok") erfolg.add(g.id); return r; }));
      (erg.includes("ok") || !erg.includes("fehler") ? fertig : nochmal).push(e.id);
    }
    await rpc("push_ende", { p_geheim: geheim, p_fertig: fertig, p_nochmal: nochmal, p_weg: [...weg], p_erfolg: [...erfolg] });
    return antwort({ ok: true, gesendet: fertig.length, offen: nochmal.length });
  } catch (x) { console.error("push", (x as Error).message); return antwort({ ok: false }, 500); }
});
