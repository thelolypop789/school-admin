import { useState } from "react";
import { DEFAULT_EVENT } from "../lib/score";
import { ArrowLeft, Printer } from "lucide-react";
import { navigate } from "../lib/router";
import { useSportDraw } from "../lib/useSportDraw";
import { SCHOOL_NAME } from "../lib/brand";
import { drawDone, entered, groupLabel, isAbsent, groupsOf, schoolOf, shortCollege, collegeOf, rankOf, type DrawState } from "../lib/sportDraw";

const EVENT_KEY = "ss-event";

/** แถวรายงานตัว: จับสลากครบ = เรียงตามกลุ่ม (ลำดับที่จับได้) · ยังไม่ครบ = เรียงตามสหวิทยาเขต ไม่มีกลุ่ม */
function rowsOf(s: DrawState): { group: string; team: string }[] {
  if (!drawDone(s)) return entered(s).sort((x, y) => collegeOf(x) - collegeOf(y) || rankOf(x) - rankOf(y)).map((team) => ({ group: "", team }));
  return groupsOf(s).flatMap((g, gi) => g.filter((t) => !isAbsent(s, t)).map((team) => ({ group: groupLabel(gi).replace("กลุ่ม ", ""), team })));
}

/** /sports/<id>/checkin = แบบรายงานตัวนักกีฬา (A4 ใบรวมทุกทีม เรียงตามกลุ่ม) */
export default function SportCheckin({ id }: { id: number }) {
  const { row, err } = useSportDraw(id, { poll: false });
  const [event, setEvent] = useState(() => localStorage.getItem(EVENT_KEY) ?? DEFAULT_EVENT);
  if (err) return <p className="error">{err}</p>;
  if (!row) return <div className="spinner" />;
  return (
    <>
      <div className="no-print ss-print-bar">
        <button className="btn" onClick={() => navigate(`/sports/${id}`)}><ArrowLeft size={16} />กลับ</button>
        <label>ชื่อการแข่งขัน
          <input type="text" value={event} placeholder={DEFAULT_EVENT}
            onChange={(e) => { setEvent(e.target.value); localStorage.setItem(EVENT_KEY, e.target.value); }} />
        </label>
        <button className="btn primary" onClick={() => window.print()}><Printer size={16} />พิมพ์</button>
      </div>
      <CheckinSheet s={row.state} title={row.title} event={event.trim()} />
    </>
  );
}

/** ใบรายงานตัว (แยกจากหน้าเพื่อเรนเดอร์ได้โดยไม่ต้องโหลดข้อมูล) */
export function CheckinSheet({ s, title, event }: { s: DrawState; title: string; event: string }) {
  const rows = rowsOf(s);
  return (
  <div className="print-doc ck-sheet">
    <h2>แบบรายงานตัวนักกีฬา กีฬาเทเบิลเทนนิส</h2>
    <p className="ck-sub">{event ? `${event} · ` : ""}{SCHOOL_NAME}</p>
    <div className="ck-info">
      <p>ประเภท <u>{title}</u></p>
      <p>วันที่ <span className="ss-line" /></p>
      <p>สถานที่ <span className="ss-line" /></p>
    </div>
    {!drawDone(s) && <p className="ck-warn">ยังจับสลากไม่ครบ — เรียงตามสหวิทยาเขต</p>}
    <table className="ck-table">
      <thead>
        <tr>
          <th className="n">ที่</th>
          {drawDone(s) && <th className="g">กลุ่ม</th>}
          <th>ทีม / โรงเรียน</th>
          <th className="p">ชื่อ–สกุล ผู้เล่น</th>
          <th className="c">ผู้ควบคุมทีม</th>
          <th className="t">เวลา</th>
          <th className="sg">ลายมือชื่อ</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.team} className={i > 0 && r.group !== rows[i - 1].group ? "ck-new" : ""}>
            <td className="n">{i + 1}</td>
            {drawDone(s) && <td className="g"><b>{r.group}</b></td>}
            <td>
              <b>{shortCollege(s.colleges[collegeOf(r.team)] ?? "")} ที่ {rankOf(r.team)}</b>
              <div className="ck-school">{schoolOf(s, r.team) || "โรงเรียน ..................."}</div>
            </td>
            <td className="p"><div>1. </div><div>2. </div></td>
            <td className="c" />
            <td className="t" />
            <td className="sg" />
          </tr>
        ))}
      </tbody>
    </table>
    <p className="ck-note">* ประเภทเดี่ยวกรอกเฉพาะผู้เล่น 1 · รายงานตัวก่อนเวลาแข่งอย่างน้อย 30 นาที · ทีมที่ไม่มารายงานตัวตามเวลาที่กำหนด ให้ถือว่าสละสิทธิ์</p>
    <div className="ck-sign">
      <div><span className="ss-sigline" /><p>( ...................................... )</p><b>เจ้าหน้าที่รับรายงานตัว</b></div>
      <div><span className="ss-sigline" /><p>( ...................................... )</p><b>ผู้ตัดสิน / กรรมการ</b></div>
    </div>
  </div>
  );
}
