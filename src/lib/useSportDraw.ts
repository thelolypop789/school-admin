import { useCallback, useEffect, useRef, useState } from "react";
import { errText, supabase } from "./supabase";
import { normalize, type DrawState } from "./sportDraw";

export type DrawRow = { id: number; title: string; state: DrawState; version: number; updated_at: string };

/**
 * โหลด/บันทึกรายการจับสลากหนึ่งรายการ: บันทึกทั้งก้อนพร้อม version (sport_draw_save)
 * ถ้ามีเครื่องอื่นบันทึกก่อน → โหลดใหม่และแจ้ง · poll ทุก 8 วิ ให้จอที่เปิดดูอย่างเดียวตามทัน
 */
export function useSportDraw(id: number, { poll = true }: { poll?: boolean } = {}) {
  const [row, setRow] = useState<DrawRow | null>(null);
  const [err, setErr] = useState("");
  const busy = useRef(false);
  const ver = useRef(0);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("sport_draws").select("id,title,state,version,updated_at").eq("id", id).maybeSingle();
    if (error) return setErr(errText(error));
    if (!data) return setErr("ไม่พบรายการนี้ (อาจถูกลบไปแล้ว)");
    const r = data as DrawRow;
    if (r.version === ver.current) return;
    ver.current = r.version;
    setRow({ ...r, state: normalize(r.state) });
  }, [id]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!poll) return;
    const t = setInterval(() => { if (!busy.current && document.visibilityState === "visible") load(); }, 8000);
    return () => clearInterval(t);
  }, [load, poll]);

  /** บันทึก → คืนข้อความผิดพลาด (ว่าง = สำเร็จ) */
  const save = useCallback(async (state: DrawState, title?: string): Promise<string> => {
    if (!row) return "ยังโหลดไม่เสร็จ";
    busy.current = true;
    const { data, error } = await supabase.rpc("sport_draw_save", { p_id: row.id, p_version: row.version, p_title: title ?? row.title, p_state: state });
    busy.current = false;
    if (error) { ver.current = 0; await load(); return errText(error); }
    ver.current = data as number;
    setRow({ ...row, title: title ?? row.title, state, version: data as number, updated_at: new Date().toISOString() });
    return "";
  }, [row, load]);

  const holdPoll = useCallback((b: boolean) => { busy.current = b; }, []);
  return { row, err, save, reload: load, holdPoll };
}
