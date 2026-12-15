// เรียก edge function sport-score จากหน้ากรอกคะแนน/ป้ายคะแนน (ไม่มีบัญชี — anon แตะ DB ตรงไม่ได้)
const URL_ = import.meta.env.VITE_SUPABASE_URL || "https://placeholder.supabase.co";
const KEY = import.meta.env.VITE_SUPABASE_KEY || "placeholder";

export const ERR: Record<string, string> = {
  not_found: "ลิงก์กรอกคะแนนนี้ใช้ไม่ได้แล้ว (หมดอายุหรือถูกปิด) ขอลิงก์ใหม่จากเจ้าหน้าที่",
  bad_request: "ข้อมูลไม่ถูกต้อง",
  bad_score: "ผลยังไม่ครบตามจำนวนเกมที่ต้องชนะ",
  server_error: "ระบบขัดข้อง ลองใหม่อีกครั้ง",
  offline: "ส่งไม่ได้ ตรวจสอบอินเทอร์เน็ต",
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
