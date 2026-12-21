// Edge function sport-score (deploy ด้วย verify_jwt = false)
// กรอกคะแนนสดที่โต๊ะ (/score/<token>) และป้ายคะแนนจอเดี่ยว (/board/<โต๊ะ>) — ไม่ต้องมีบัญชี
// anon แตะ DB ตรงไม่ได้ จึงผ่านฟังก์ชันนี้เท่านั้น (ใช้ service_role เรียก RPC sport_score_*)
//   { action: "court", token }                         โต๊ะ + รายการแข่งทั้งหมด (สำหรับเลือกคู่)
//   { action: "live", token, live }                    บันทึกสถานะคู่ที่กำลังแข่ง (ทุกแต้ม) → version
//   { action: "finish", token, draw, match, a, b, sa, sb, sheet? }  จบคู่ → ผลเข้าตารางกลุ่ม/สาย (+ แต้มทีละลูกสำหรับใบบันทึกคะแนน)
//   { action: "board", court }                         คะแนนสดของโต๊ะ (ป้ายคะแนน)
//   { action: "courts" }                               การ์ดโต๊ะทั้งหมด (หน้ากรรมการ /score และเลือกป้ายคะแนน /board)
//   { action: "login", court, code }                   รหัสกรรมการ 6 หลัก → token ของโต๊ะ (ผิดเกิน 10 ครั้ง/15 นาที/IP = rate_limited)
// token = รหัส 32 ตัวที่ผู้จัดการแข่งขันเปิดในหน้า /sports (หมดอายุได้ ปิดได้)
import { createClient } from "npm:@supabase/supabase-js@2";

const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sb = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE, { auth: { persistSession: false } });

const ORIGINS = new Set([
  "https://school-admin-fromauto.vercel.app",
  "http://localhost:5174",
  "http://localhost:4173",
  ...(Deno.env.get("APP_URL") ? [Deno.env.get("APP_URL")!.replace(/\/+$/, "")] : []),
]);
const KNOWN = ["not_found", "bad_request", "bad_score", "bad_code", "rate_limited"];

async function ipHash(req: Request): Promise<string> {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "unknown";
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${SERVICE.slice(-16)}:score:${ip}`)));
  return Array.from(h.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ORIGINS.has(origin) ? origin : "https://school-admin-fromauto.vercel.app",
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(origin) } });

const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const isToken = (v: string) => /^[0-9a-f]{32}$/.test(v);
const int = (v: unknown) => { const n = Number(v); return Number.isInteger(n) ? n : NaN; };

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "bad_request" }, 405, origin);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "bad_request" }, 400, origin); }

  const fail = (message: string) => {
    const known = KNOWN.find((k) => message.includes(k));
    if (!known) console.error("sport-score", message);
    return json({ error: known ?? "server_error" }, known ? 400 : 500, origin);
  };

  if (b.action === "board") {
    const court = int(b.court);
    if (!(court >= 1 && court <= 40)) return json({ error: "bad_request" }, 400, origin);
    const { data, error } = await sb.rpc("sport_score_board", { p_court: court });
    if (error) return fail(error.message);
    return data ? json(data, 200, origin) : json({ error: "not_found" }, 404, origin);
  }

  if (b.action === "courts") {
    const { data, error } = await sb.rpc("sport_score_courts");
    if (error) return fail(error.message);
    return json({ courts: data ?? [] }, 200, origin);
  }

  if (b.action === "login") {
    const court = int(b.court), code = str(b.code, 12);
    if (!(court >= 1 && court <= 40) || !/^\d{6}$/.test(code)) return json({ error: "bad_code" }, 400, origin);
    const { data, error } = await sb.rpc("sport_score_login", { p_court: court, p_code: code, p_ip_hash: await ipHash(req) });
    if (error) return fail(error.message);
    const r = data as { token?: string; error?: string };
    return r.token ? json({ token: r.token }, 200, origin) : json({ error: r.error ?? "server_error" }, r.error ? 400 : 500, origin);
  }

  const token = str(b.token, 64);
  if (!isToken(token)) return json({ error: "not_found" }, 404, origin);

  if (b.action === "court") {
    const { data, error } = await sb.rpc("sport_score_court", { p_token: token });
    if (error) return fail(error.message);
    return json(data, 200, origin);
  }

  if (b.action === "live") {
    const live = b.live;
    if (!live || typeof live !== "object" || Array.isArray(live) || JSON.stringify(live).length > 16000) {
      return json({ error: "bad_request" }, 400, origin);
    }
    const { data, error } = await sb.rpc("sport_score_live", { p_token: token, p_live: live });
    if (error) return fail(error.message);
    return json({ version: data }, 200, origin);
  }

  if (b.action === "finish") {
    const sh = b.sheet && typeof b.sheet === "object" ? b.sheet as Record<string, unknown> : null;
    const { error } = await sb.rpc("sport_score_finish", {
      p_token: token, p_draw: int(b.draw), p_match: str(b.match, 8), p_a: str(b.a, 8), p_b: str(b.b, 8),
      p_sa: int(b.sa), p_sb: int(b.sb),
      // ใบบันทึกคะแนน: ส่งเฉพาะช่องที่รู้จัก (DB ตรวจรูปแบบซ้ำ)
      ...(sh ? { p_sheet: { log: str(sh.log, 600), first: str(sh.first, 1), t0: typeof sh.t0 === "number" ? sh.t0 : null } } : {}),
    });
    if (error) return fail(error.message);
    return json({ ok: true }, 200, origin);
  }

  return json({ error: "bad_request" }, 400, origin);
});
