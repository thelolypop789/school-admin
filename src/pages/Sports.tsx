import { lazy, useEffect, useState } from "react";
import { ChevronRight, Plus, Trophy } from "lucide-react";
import { errText, supabase } from "../lib/supabase";
import { navigate, usePath } from "../lib/router";
import { useMe } from "../lib/me";
import { fmtDateTime } from "../lib/time";
import { ModuleHero, Empty, Field, Modal } from "../components/ui";
import type { DrawRow } from "../lib/useSportDraw";
import { SportCourts } from "./SportCourts";
import { drawDone, entered, groupsOf, isSportTeam, newState, normalize, podium, teamName } from "../lib/sportDraw";

const SportDraw = lazy(() => import("./SportDraw"));
const SportPrint = lazy(() => import("./SportPrint"));
const SportSheets = lazy(() => import("./SportSheets"));
const SportCheckin = lazy(() => import("./SportCheckin"));



/** /sports = รายการจับสลาก · /sports/<id> = จับสลาก/ผล/สาย · /sports/<id>/print = พิมพ์ · /sports/<id>/sheets|sheet/<คู่> = ใบบันทึกคะแนน · /sports/<id>/checkin = แบบรายงานตัว */
export default function Sports() {
  const path = usePath();
  const sh = path.match(/^\/sports\/(\d+)\/(?:sheets|sheet\/([a-z0-9]{1,4}))\/?$/);
  if (sh) return <SportSheets id={Number(sh[1])} match={sh[2]} />;
  const ck = path.match(/^\/sports\/(\d+)\/checkin\/?$/);
  if (ck) return <SportCheckin id={Number(ck[1])} />;
  const m = path.match(/^\/sports\/(\d+)(\/print)?\/?$/);
  if (m) return m[2] ? <SportPrint id={Number(m[1])} /> : <SportDraw id={Number(m[1])} />;
  return <SportList />;
}

function SportList() {
  const me = useMe();
  const team = isSportTeam(me);
  const [rows, setRows] = useState<DrawRow[] | null>(null);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    supabase.from("sport_draws").select("id,title,state,version,updated_at").order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) setErr(errText(error));
        else setRows(((data ?? []) as DrawRow[]).map((r) => ({ ...r, state: normalize(r.state) })));
      });
  }, []);

  return (
    <div className="c-sport">
      <ModuleHero mod="c-sport" icon={Trophy} title="จับสลากกีฬา"
        desc="จับสลากแบ่งกลุ่ม บันทึกผล สายน็อกเอาต์ และกรอกคะแนนสดขึ้นป้ายคะแนนทีละโต๊ะ">
        {team && <button className="btn" onClick={() => setAdding(true)}><Plus size={16} />สร้างรายการแข่งขัน</button>}
      </ModuleHero>
      {err && <p className="error">{err}</p>}
      {!rows && !err && <div className="spinner" />}
      {rows && rows.length === 0 && <Empty>{team ? "ยังไม่มีรายการแข่งขัน กด สร้างรายการแข่งขัน เพื่อเริ่ม" : "ยังไม่มีรายการแข่งขัน"}</Empty>}
      <div className="sd-list">
        {rows?.map((r) => {
          const p = podium(r.state);
          const n = groupsOf(r.state).flat().length;
          const total = entered(r.state).length;
          return (
            <button key={r.id} className="card sd-item" onClick={() => navigate(`/sports/${r.id}`)}>
              <span className="gloss c-sport"><Trophy size={20} /></span>
              <span className="sd-item-text">
                <b>{r.title}</b>
                <small className="muted">
                  {p ? `ชนะเลิศ: ${teamName(r.state, p.gold)}` : drawDone(r.state) ? "จับสลากแล้ว · กำลังแข่งขัน" : n ? `จับแล้ว ${n}/${total} ทีม` : "ยังไม่ได้จับสลาก"}
                  {" · แก้ไขล่าสุด "}{fmtDateTime(r.updated_at)}
                </small>
              </span>
              <ChevronRight size={18} className="muted" />
            </button>
          );
        })}
      </div>
      <SportCourts team={team} />
      {adding && <NewDraw onClose={() => setAdding(false)} />}
    </div>
  );
}

function NewDraw({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("เทเบิลเทนนิส ประเภททีม");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const create = async () => {
    setBusy(true); setErr("");
    const { data, error } = await supabase.rpc("sport_draw_create", { p_title: title, p_state: newState() });
    setBusy(false);
    if (error) return setErr(errText(error));
    navigate(`/sports/${data}?tab=settings`);
  };
  return (
    <Modal title="สร้างรายการแข่งขัน" onClose={onClose}>
      <div className="form">
        <Field label="ชื่อรายการ" hint="เช่น เทเบิลเทนนิส ทีมชาย รุ่นอายุไม่เกิน 18 ปี">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </Field>
        <p className="muted small">รูปแบบ: 6 สหวิทยาเขต × 2 ทีม (ที่ 1/ที่ 2) = 12 ทีม แบ่ง 4 กลุ่ม กลุ่มละ 3 ทีม ที่ 1–2 เข้ารอบน็อกเอาต์ 8 ทีม — ขั้นถัดไปใส่ชื่อโรงเรียน และติ๊กทีมที่ไม่ส่งแข่ง (เช่น สหวิทยาเขตที่ไม่มีที่ 2) ก่อนจับ</p>
        {err && <p className="error">{err}</p>}
        <button className="btn primary big" disabled={busy || !title.trim()} onClick={create}>{busy ? "กำลังสร้าง…" : "สร้าง"}</button>
      </div>
    </Modal>
  );
}
