import { useState } from "react";
import { DEFAULT_EVENT } from "../lib/score";
import { ArrowLeft, Printer } from "lucide-react";
import { navigate } from "../lib/router";
import { useSportDraw } from "../lib/useSportDraw";
import { playableMatches, resultOf } from "../lib/sportDraw";
import { ScoreSheet } from "../components/ScoreSheet";

const EVENT_KEY = "ss-event";

/** /sports/<id>/sheets = ใบบันทึกคะแนนทุกคู่ · /sports/<id>/sheet/<คู่> = คู่เดียว (A4 หน้าละคู่) */
export default function SportSheets({ id, match }: { id: number; match?: string }) {
  const { row, err } = useSportDraw(id, { poll: false });
  const [event, setEvent] = useState(() => localStorage.getItem(EVENT_KEY) ?? DEFAULT_EVENT);
  const [blank, setBlank] = useState(false);
  if (err) return <p className="error">{err}</p>;
  if (!row) return <div className="spinner" />;
  const s = row.state;
  const all = playableMatches(s).map((x) => x.m);
  const list = match ? all.filter((m) => m.id === match) : all.filter((m) => blank || resultOf(s, m));

  return (
    <>
      <div className="no-print ss-print-bar">
        <button className="btn" onClick={() => navigate(`/sports/${id}`)}><ArrowLeft size={16} />กลับ</button>
        <label>ชื่อการแข่งขัน
          <input type="text" value={event} placeholder={DEFAULT_EVENT}
            onChange={(e) => { setEvent(e.target.value); localStorage.setItem(EVENT_KEY, e.target.value); }} />
        </label>
        {!match && <label><input type="checkbox" checked={blank} onChange={(e) => setBlank(e.target.checked)} />รวมคู่ที่ยังไม่แข่ง (ใบเปล่า)</label>}
        <button className="btn primary" disabled={!list.length} onClick={() => window.print()}><Printer size={16} />พิมพ์ {list.length} ใบ</button>
      </div>
      {!list.length && <p className="muted no-print">{match ? "ไม่พบคู่นี้ (ยังไม่รู้ทีม หรือเป็นบาย)" : "ยังไม่มีคู่ที่แข่งจบ — ติ๊ก \"รวมคู่ที่ยังไม่แข่ง\" เพื่อพิมพ์ใบเปล่า"}</p>}
      {list.map((m) => <ScoreSheet key={m.id} s={s} title={row.title} event={event.trim()} m={m} />)}
    </>
  );
}
