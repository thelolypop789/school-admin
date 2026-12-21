import { SCHOOL_NAME } from "../lib/brand";
import { normalizeSheet, sheetGames, type Sheet } from "../lib/score";
import { bestOfFor, groupLabel, need, resultOf, teamName, type DrawState, type Match } from "../lib/sportDraw";

/**
 * ใบบันทึกคะแนนเทเบิลเทนนิส 1 คู่ (A4) ตามแบบฟอร์มของโรงเรียน
 * มีผลจากกรอกคะแนนสด = ขีดแต้มทุกเกม เวลาเริ่ม/จบ โต๊ะ ผู้เสิร์ฟก่อน · ผลใส่มือ = เฉพาะผลเกม · ยังไม่แข่ง = ใบเปล่า (มีชื่อทีม)
 * ชื่อผู้เล่น/ลายเซ็น เว้นว่างให้เขียนมือ
 */
const KINDS = ["ชายเดี่ยว", "หญิงเดี่ยว", "ชายคู่", "หญิงคู่", "คู่ผสม"];
const COLS = 20;
const TZ = "Asia/Bangkok";
const dDate = (t?: number) => (t ? new Date(t).toLocaleDateString("th-TH", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" }) : "");
const dTime = (t?: number) => (t ? `${new Date(t).toLocaleTimeString("th-TH", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })} น.` : "");

/** รอบของคู่ จากรหัสคู่ (g0m1 = รอบแบ่งกลุ่ม กลุ่ม A) */
const roundOf = (m: Match) => {
  const g = /^g(\d)m/.exec(m.id);
  if (g) return `รอบแบ่งกลุ่ม ${groupLabel(Number(g[1]))}`;
  return m.label.replace(/\s*คู่ที่\s*\d+$/, "");
};
/** เลขคู่ในช่อง "คู่ที่" (มุมขวาบน) */
const pairNo = (m: Match) => {
  const g = /^g(\d)m(\d)$/.exec(m.id);
  if (g) return `${"ABCD"[Number(g[1])] ?? ""}${g[2]}`;
  return ({ f: "ชิง", "3p": "ที่ 3" } as Record<string, string>)[m.id] ?? m.id.toUpperCase();
};

export function ScoreSheet({ s, title, event, m, live }: {
  s: DrawState; title: string; event?: string; m: Match;
  /** ใช้แทนข้อมูลใน DB (หน้ากรรมการ: เพิ่งจบคู่ ยังไม่โหลดผลใหม่) */
  live?: { sheet: Sheet; sa: number; sb: number };
}) {
  const r = resultOf(s, m);
  const stored = s.results[m.id];
  // ผลเก็บรหัสทีมตามที่บันทึก ถ้าคู่ในสายสลับข้าง ใบยังใช้ A/B ตามคู่ในสาย → สลับแต้มให้ตรง
  const flip = !!stored && stored.a === m.b;
  const base = live ?? (r ? { sheet: normalizeSheet(stored?.sheet), sa: stored!.sa, sb: stored!.sb } : null);
  const sheet = base?.sheet ?? null;
  const bo = bestOfFor(s, m.id);
  let games = base ? sheetGames(sheet, bo, base.sa, base.sb) : null;
  let first = games ? sheet?.first : undefined;
  if (flip && !live) {
    games = games?.map(([x, y]) => [y, x]) ?? null;
    first = first === "a" ? "b" : first === "b" ? "a" : undefined;
  }
  const sa = live ? live.sa : r?.sa, sb = live ? live.sb : r?.sb;
  const an = m.a ? teamName(s, m.a) : "", bn = m.b ? teamName(s, m.b) : "";
  const winner = sa == null || sb == null ? "" : sa > sb ? an : bn;
  const kind = KINDS.find((k) => title.includes(k));
  const n = need(bo);
  const blocks = bo <= 5 ? bo : Math.max(5, games?.length ?? 0);
  const t0 = games ? sheet?.t0 : undefined, t1 = games ? sheet?.t1 : undefined;

  const box = (on: boolean) => <span className={`ss-box ${on ? "on" : ""}`}>{on ? "✓" : ""}</span>;
  const opt = (on: boolean, label: string) => <span className="ss-opt">{box(on)}{label}</span>;
  const line = (v?: string) => <span className="ss-line">{v}</span>;
  const team = (side: "A" | "B", name: string) => (
    <div className="ss-team">
      <div className="ss-team-head"><b>ฝ่าย {side}</b><span>สี/โรงเรียน <u>{name || "……………………"}</u></span></div>
      <div className="ss-team-body">
        <p>ผู้เล่น 1 {line()}</p>
        <p>ผู้เล่น 2 {line()}</p>
        <small>* ประเภทเดี่ยวกรอกเฉพาะผู้เล่น 1</small>
      </div>
    </div>
  );
  const row = (side: "A" | "B", pts: number | undefined, cols: number) => (
    <tr>
      <th>ฝ่าย{side}</th>
      {Array.from({ length: cols }, (_, i) => (
        <td key={i}><small>{i + 1}</small>{pts != null && i < pts && <i>/</i>}</td>
      ))}
      <td className="ss-sum">{pts != null ? <b>{pts}</b> : <small>รวม</small>}</td>
    </tr>
  );

  return (
    <div className={`print-doc ss-sheet${blocks > 3 ? " ss-tight" : ""}`}>
      <div className="ss-top">
        <div>
          <h2>ใบบันทึกคะแนน กีฬาเทเบิลเทนนิส</h2>
          <p className="ss-sub">{event ? `${event} · ` : ""}{SCHOOL_NAME}</p>
        </div>
        <div className="ss-pair"><small>คู่ที่</small><b>{pairNo(m)}</b></div>
      </div>

      <div className="ss-info">
        <p className="ss-kinds"><b>ประเภท:</b>
          {KINDS.map((k) => <span key={k}>{opt(kind === k, k)}</span>)}
          <span>{opt(!kind, "อื่น ๆ")} {!kind ? <u>{title}</u> : "…………"}</span>
        </p>
        <div className="ss-grid3">
          <p>รุ่น/ระดับชั้น {line()}</p>
          <p>รอบ {line(roundOf(m))}</p>
          <p>โต๊ะที่ {line(games ? sheet?.court?.replace(/^โต๊ะ\s*/, "") : "")}</p>
          <p>วันที่ {line(dDate(t1))}</p>
          <p>เวลาเริ่ม {line(dTime(t0))}</p>
          <p>เวลาจบ {line(dTime(t1))}</p>
        </div>
      </div>

      <div className="ss-teams">{team("A", an)}{team("B", bn)}</div>

      <div className="ss-toss">
        <p><b>เสี่ยงสิทธิ์:</b> ฝ่ายที่ได้เสิร์ฟก่อน {opt(first === "a", "A")} {opt(first === "b", "B")}
          <span className="ss-gap" />ฝ่ายที่เลือกแดน {opt(false, "A")} {opt(false, "B")}</p>
        <div className="ss-grid2"><p>ประเภทคู่ — ผู้เสิร์ฟคนแรก {line()}</p><p>ผู้รับคนแรก {line()}</p></div>
      </div>

      <p className="ss-rule">ขีด / ลงในช่องทุกครั้งที่ได้แต้ม · เกมละ 11 แต้ม หากเสมอ 10–10 ต้องนำ 2 แต้ม · แข่ง ชนะ {n} ใน {bo} เกม · เปลี่ยนเสิร์ฟทุก 2 แต้ม (หลัง 10–10 เปลี่ยนทุกแต้ม)</p>

      {Array.from({ length: blocks }, (_, gi) => {
        const g = games?.[gi];
        const cols = Math.max(COLS, g ? Math.max(g[0], g[1]) : 0);
        return (
          <table key={gi} className="ss-game">
            <colgroup><col className="ss-c-side" />{Array.from({ length: cols }, (_, i) => <col key={i} />)}<col className="ss-c-sum" /></colgroup>
            <thead><tr><th colSpan={cols + 2}>
              <span>เกมที่ {gi + 1}</span>
              <span>ผู้ชนะเกม {opt(!!g && g[0] > g[1], "A")} {opt(!!g && g[1] > g[0], "B")}</span>
            </th></tr></thead>
            <tbody>{row("A", g?.[0], cols)}{row("B", g?.[1], cols)}</tbody>
          </table>
        );
      })}

      <div className="ss-bottom">
        <div className="ss-result">
          <h4>ผลการแข่งขัน</h4>
          <p>ผลเกม <span className="ss-num">{sa ?? ""}</span> : <span className="ss-num">{sb ?? ""}</span> <small>(A : B)</small></p>
          <p>ผู้ชนะ {line(winner)}</p>
        </div>
        <div className="ss-notes">
          <h4>ขอเวลานอก / ใบเตือน</h4>
          <p>เวลานอก (ฝ่ายละ 1 ครั้ง) {opt(false, "A")} {opt(false, "B")}</p>
          <p>ใบเหลือง/แดง {line()}</p>
          <p>หมายเหตุ {line()}</p>
        </div>
      </div>

      <div className="ss-sign">
        {["ผู้ตัดสิน", "ผู้เล่น/ผู้ควบคุมทีม ฝ่าย A", "ผู้เล่น/ผู้ควบคุมทีม ฝ่าย B"].map((x) => (
          <div key={x}><span className="ss-sigline" /><p>( ...................................... )</p><b>{x}</b></div>
        ))}
      </div>
    </div>
  );
}
