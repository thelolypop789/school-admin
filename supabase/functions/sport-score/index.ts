// Edge function sport-score (deploy ด้วย verify_jwt = false)
// กรอกคะแนนสดที่โต๊ะ (/score/<token>) และป้ายคะแนนจอเดี่ยว (/board/<โต๊ะ>) — ไม่ต้องมีบัญชี
// anon แตะ DB ตรงไม่ได้ จึงผ่านฟังก์ชันนี้เท่านั้น (ใช้ service_role เรียก RPC sport_score_*)
//   { action: "court", token }                         โต๊ะ + รายการแข่งทั้งหมด (สำหรับเลือกคู่)
//   { action: "live", token, live }                    บันทึกสถานะคู่ที่กำลังแข่ง (ทุกแต้ม) → version
//   { action: "finish", token, draw, match, a, b, sa, sb }  จบคู่ → ผลเข้าตารางกลุ่ม/สาย
//   { action: "board", court }                         คะแนนสดของโต๊ะ (ป้ายคะแนน)
// token = รหัส 32 ตัวที่ผู้จัดการแข่งขันเปิดในหน้า /sports (หมดอายุได้ ปิดได้)
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const ORIGINS = new Set([
  "https://school-admin-fromauto.vercel.app",
  "http://localhost:5174",
  "http://localhost:4173",
  ...(Deno.env.get("APP_URL") ? [Deno.env.get("APP_URL")!.replace(/\/+$/, "")] : []),
]);
const KNOWN = ["not_found", "bad_request", "bad_score"];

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
    const { error } = await sb.rpc("sport_score_finish", {
      p_token: token, p_draw: int(b.draw), p_match: str(b.match, 8), p_a: str(b.a, 8), p_b: str(b.b, 8),
      p_sa: int(b.sa), p_sb: int(b.sb),
    });
    if (error) return fail(error.message);
    return json({ ok: true }, 200, origin);
  }

  return json({ error: "bad_request" }, 400, origin);
});
