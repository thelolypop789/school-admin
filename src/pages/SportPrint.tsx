import { ArrowLeft, Printer } from "lucide-react";
import { navigate } from "../lib/router";
import { useSportDraw } from "../lib/useSportDraw";
import { fmtDateTime } from "../lib/time";
import { SCHOOL_NAME } from "../lib/brand";
import {
  drawDone, entered, GROUPS, isAbsent, isBye, groupLabel, groupMatches, groupsOf, knockout, need, podium, reasonText, resultOf, standings, teamName,
  type DrawState, type Match,
} from "../lib/sportDraw";

/** พิมพ์ผลจับสลาก ตารางแข่งรอบแบ่งกลุ่ม (มีช่องผลว่างให้กรอกมือ) และสายน็อกเอาต์ — A4 */
export default function SportPrint({ id }: { id: number }) {
  const { row, err } = useSportDraw(id, { poll: false });
  if (err) return <p className="error">{err}</p>;
  if (!row) return <div className="spinner" />;
  const s = row.state;
  const groups = groupsOf(s);
  const ko = knockout(s);
  const champ = podium(s);
  const score = (m: Match) => { if (isBye(m.a) || isBye(m.b)) return "ชนะผ่าน"; const r = resultOf(s, m); return r ? `${r.sa} – ${r.sb}` : "…… – ……"; };
  const name = (t: string | null, fb: string) => (t ? teamName(s, t) : fb);

  return (
    <>
      <div className="no-print sd-print-bar">
        <button className="btn" onClick={() => navigate(`/sports/${id}`)}><ArrowLeft size={16} />กลับ</button>
        <button className="btn primary" onClick={() => window.print()}><Printer size={16} />พิมพ์</button>
      </div>
      <div className="print-doc sd-print">
        <h2>ผลการจับสลากแบ่งสาย {row.title}</h2>
        <p className="sd-print-sub">{SCHOOL_NAME} · ข้อมูล ณ {fmtDateTime(row.updated_at)} · แข่ง {s.bestOf} คู่ ชนะ {need(s.bestOf)}</p>

        {!drawDone(s) && <p><b>ยังจับสลากไม่ครบ ({s.steps.length}/{entered(s).length})</b></p>}

        <h3>รอบแบ่งกลุ่ม</h3>
        <div className="sd-print-groups">
          {groups.map((g, gi) => {
            const st = standings(s, gi);
            return (
              <div key={gi}>
                <h4>{groupLabel(gi)}</h4>
                <ol>{g.map((t) => <li key={t} className={isAbsent(s, t) ? "sd-print-out" : ""}>{teamName(s, t)}{isAbsent(s, t) && " — ไม่ส่งแข่ง"}</li>)}</ol>
                {st.complete && !st.unresolved.length && (
                  <p className="small">อันดับ: {st.rows.map((r) => `${r.rank}. ${teamName(s, r.team)} (${r.pts} คะแนน)`).join("  ")}</p>
                )}
              </div>
            );
          })}
        </div>

        {drawDone(s) && (
          <>
            <h3>ตารางการแข่งขันรอบแบ่งกลุ่ม</h3>
            <table className="sd-print-table">
              <thead><tr><th>กลุ่ม</th><th>คู่</th><th>ทีม</th><th>ผล</th><th>ทีม</th></tr></thead>
              <tbody>
                {Array.from({ length: GROUPS }, (_, g) => groupMatches(s, g)).flat().map((m) => (
                  <tr key={m.id}>
                    <td>{groupLabel(Number(m.id[1]))}</td><td>{m.id.slice(-1)}</td>
                    <td>{name(m.a, "")}</td><td className="c">{score(m)}</td><td>{name(m.b, "")}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3>{s.ko === "sf" ? "รอบรองชนะเลิศและชิงชนะเลิศ" : "รอบน็อกเอาต์ (ไขว้สาย)"}</h3>
            <table className="sd-print-table">
              <thead><tr><th>รอบ</th><th>ทีม</th><th>ผล</th><th>ทีม</th></tr></thead>
              <tbody>
                {ko.map((m) => (
                  <tr key={m.id}>
                    <td>{m.label}</td>
                    <td>{name(m.a, m.from[0])}</td><td className="c">{score(m)}</td><td>{name(m.b, m.from[1])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {champ && (
              <p><b>ชนะเลิศ</b> {teamName(s, champ.gold)} · <b>รองชนะเลิศ</b> {teamName(s, champ.silver)} · <b>{s.thirdPlace ? "ที่ 3" : "ที่ 3 ร่วม"}</b> {champ.bronze.map((t) => teamName(s, t)).join(", ")}</p>
            )}
          </>
        )}

        {s.source ? <p className="muted">{s.source}</p> : s.steps.length > 0 && <StepLog s={s} />}

        <div className="sd-print-sign">
          <div>ลงชื่อ ........................................ ผู้จับสลาก</div>
          <div>ลงชื่อ ........................................ ผู้ควบคุมการจับสลาก</div>
        </div>
      </div>
    </>
  );
}

function StepLog({ s }: { s: DrawState }) {
  return (
    <>
      <h3>ลำดับการจับสลาก</h3>
      <ol className="sd-print-log">
        {s.steps.map((st, i) => (
          <li key={i}>
            {teamName(s, st.team)} → {groupLabel(st.group)}
            {st.skipped.length > 0 && <> (ข้าม{st.skipped.map((k) => reasonText(s, k)).join("; ข้าม")})</>}
          </li>
        ))}
      </ol>
    </>
  );
}
