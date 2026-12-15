// เรียก edge function sport-score จากหน้ากรอกคะแนน/ป้ายคะแนน (ไม่มีบัญชี — anon แตะ DB ตรงไม่ได้)
const URL_ = import.meta.env.VITE_SUPABASE_URL || "https://placeholder.supabase.co";
const KEY = import.meta.env.VITE_SUPABASE_KEY || "placeholder";

export const ERR: Record<string, string> = {
  not_found: "สิทธิ์กรอกคะแนนโต๊ะนี้หมดอายุหรือเจ้าหน้าที่เปลี่ยนรหัสแล้ว กลับไปเลือกโต๊ะแล้วใส่รหัสกรรมการใหม่",
  bad_request: "ข้อมูลไม่ถูกต้อง",
  bad_score: "ผลยังไม่ครบตามจำนวนเกมที่ต้องชนะ",
  server_error: "ระบบขัดข้อง ลองใหม่อีกครั้ง",
  offline: "ส่งไม่ได้ ตรวจสอบอินเทอร์เน็ต",
  bad_code: "รหัสกรรมการไม่ถูกต้อง",
  rate_limited: "ใส่รหัสผิดหลายครั้ง รอ 15 นาทีแล้วลองใหม่",
};

export class ApiError extends Error {
  code: string;
  constructor(code: string) { super(ERR[code] ?? ERR.server_error); this.code = code; }
}

export async function call<T>(body: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${URL_}/functions/v1/sport-score`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
      body: JSON.stringify(body),
    });
  } catch { throw new ApiError("offline"); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(j.error ?? "server_error");
  return j as T;
}

/** จำในเครื่องกรรมการ: รหัสกรรมการ + token ของแต่ละโต๊ะ (localStorage อาจถูกปิด — ไม่พัง) */
const CODE = "score-code";
const tokKey = (court: number) => `score-tok-${court}`;
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked */ } };
export const savedCode = () => get(CODE);
export const saveCode = (c: string | null) => set(CODE, c);
export const savedToken = (court: number) => get(tokKey(court));
export const saveToken = (court: number, t: string | null) => set(tokKey(court), t);
/** token ใช้ไม่ได้แล้ว → ลบออกจากทุกโต๊ะที่จำไว้ */
export function forgetToken(token: string) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith("score-tok-") && localStorage.getItem(k) === token) localStorage.removeItem(k);
    }
  } catch { /* storage blocked */ }
}
