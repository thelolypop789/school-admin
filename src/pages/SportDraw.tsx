import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowLeft, ArrowUp, Check, ClipboardCheck, ClipboardList, Maximize2, Minimize2, Printer, Shuffle, Trophy, X } from "lucide-react";
import { navigate } from "../lib/router";
import { useMe } from "../lib/me";
import { supabase, errText } from "../lib/supabase";
import { useSportDraw } from "../lib/useSportDraw";
import { Field, Modal, ModuleHero } from "../components/ui";
import {
  allTeams, bestOfFor, collegeClass, formatText, currentPot, drawDone, drawNext, entered, GROUPS, groupLabel, groupMatches, groupsOf, isAbsent, isBye, isSportTeam,
  knockout, koWinner, need, needsRedraw, PER_GROUP, podium, presentGroupsOf, rankOf, teamId, reasonText, remainingInPot, resultOf, sameCollegeMatch, staleResult,
  KO_FORMATS, standings, teamName, validScore, type DrawState, type KoFormat, type DrawStep, type KoMatch, type Match,
} from "../lib/sportDraw";

type Tab = "draw" | "groups" | "bracket" | "settings";
const TABS: { id: Tab; label: string; team?: boolean }[] = [
  { id: "draw", label: "จับสลาก" }, { id: "groups", label: "รอบแบ่งกลุ่ม" }, { id: "bracket", label: "สายน็อกเอาต์" }, { id: "settings", label: "ตั้งค่า", team: true },
];
/** ไปหน้าพิมพ์ใบบันทึกคะแนนของคู่ (หน้านี้อยู่ที่ /sports/<id>) */
const openSheet = (m: Match) => navigate(`${location.pathname.replace(/\/+$/, "")}/sheet/${m.id}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function SportDraw({ id }: { id: number }) {
  const me = useMe();
  const team = isSportTeam(me);
  const { row, err, save, reload, holdPoll } = useSportDraw(id);
  const [tab, setTabState] = useState<Tab>(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as Tab | null;
    return t && TABS.some((x) => x.id === t) ? t : "draw";
  });
  const setTab = (t: Tab) => { setTabState(t); window.history.replaceState(null, "", `/sports/${id}${t === "draw" ? "" : `?tab=${t}`}`); };

  if (err) return <div className="c-sport"><button className="link" onClick={() => navigate("/sports")}><ArrowLeft size={14} /> รายการทั้งหมด</button><p className="error">{err}</p></div>;
  if (!row) return <div className="spinner" />;
  const s = row.state;
  const ko = knockout(s);
  const allMatches = [...Array.from({ length: GROUPS }, (_, g) => groupMatches(s, g)).flat(), ...ko];
  const played = allMatches.filter((m) => resultOf(s, m)).length;
  const champ = podium(s);

  return (
    <div className="c-sport">
      <button className="link back-link" onClick={() => navigate("/sports")}><ArrowLeft size={14} /> รายการทั้งหมด</button>
      <ModuleHero mod="c-sport" icon={Trophy} title={row.title}
        desc={`${entered(s).length} ทีม จาก ${s.colleges.length} สหวิทยาเขต · ${GROUPS} กลุ่ม${entered(s).length === GROUPS * PER_GROUP ? ` กลุ่มละ ${PER_GROUP}` : ""} · ${s.ko === "sf" ? "ที่ 1 เข้ารอบรองชนะเลิศ" : "ที่ 1–2 เข้ารอบ 8 ทีม"} · ${formatText(s)}`}
        stats={[
          { n: `${s.steps.filter((x) => !isAbsent(s, x.team)).length}/${entered(s).length}`, label: "จับสลากแล้ว" },
          { n: `${played}/${allMatches.length}`, label: "คู่ที่แข่งแล้ว" },
          { n: champ ? teamName(s, champ.gold, true) : "–", label: "ชนะเลิศ" },
        ]}>
        <div className="mh-tabs" role="tablist">
          {TABS.filter((t) => !t.team || team).map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        <button className="btn" onClick={() => navigate(`/sports/${id}/print`)}><Printer size={16} />พิมพ์</button>
        <button className="btn" onClick={() => navigate(`/sports/${id}/sheets`)}><ClipboardList size={16} />ใบบันทึกคะแนน</button>
        <button className="btn" onClick={() => navigate(`/sports/${id}/checkin`)}><ClipboardCheck size={16} />แบบรายงานตัว</button>
      </ModuleHero>

      {tab === "draw" && <DrawPanel s={s} title={row.title} canEdit={team} save={save} holdPoll={holdPoll} />}
      {tab === "groups" && <GroupsPanel s={s} canEdit={team} save={save} />}
      {tab === "bracket" && <BracketPanel s={s} ko={ko} canEdit={team} save={save} />}
      {tab === "settings" && team && <SettingsPanel s={s} title={row.title} id={row.id} save={save} reload={reload} />}
    </div>
  );
}

type Save = (s: DrawState, title?: string) => Promise<string>;

// ============================================================ จับสลาก
type Anim = { step: DrawStep; phase: "reveal" | "check" | "place"; i: number };

function DrawPanel({ s, title, canEdit, save, holdPoll }: { s: DrawState; title: string; canEdit: boolean; save: Save; holdPoll: (b: boolean) => void }) {
  const [stage, setStage] = useState(false);
  const [rolling, setRolling] = useState<string[] | null>(null);
  const [rollIdx, setRollIdx] = useState(0);
  const [anim, setAnim] = useState<Anim | null>(null);
  const [err, setErr] = useState("");
  const seen = useRef<number | null>(null);
  const fast = reduced();

  // ลูกใหม่ (จากเครื่องนี้หรือเครื่องอื่น) → เล่นขั้นเปิดผล/ตรวจกลุ่ม/ลงกลุ่ม
  const len = s.steps.length;
  useEffect(() => {
    if (rolling) return;
    if (seen.current !== null && len === seen.current + 1) setAnim({ step: s.steps[len - 1], phase: "reveal", i: 0 });
    seen.current = len;
  }, [len, rolling, s.steps]);

  useEffect(() => { holdPoll(!!anim || !!rolling); }, [anim, rolling, holdPoll]);
  useEffect(() => {
    if (!anim) return;
    const k = fast ? 0.35 : 1;
    const nSkip = anim.step.skipped.length;
    const next = (): Anim | null => {
      if (anim.phase === "reveal") return nSkip ? { ...anim, phase: "check", i: 0 } : { ...anim, phase: "place", i: nSkip };
      if (anim.phase === "check") return anim.i + 1 < nSkip ? { ...anim, i: anim.i + 1 } : { ...anim, phase: "place", i: nSkip };
      return null;
    };
    const t = setTimeout(() => setAnim(next()), (anim.phase === "reveal" ? 1300 : anim.phase === "check" ? 1700 : 1600) * k);
    return () => clearTimeout(t);
  }, [anim, fast]);

  useEffect(() => {
    if (!rolling) return;
    const t = setInterval(() => setRollIdx((i) => i + 1), 70);
    return () => clearInterval(t);
  }, [rolling]);

  const busy = !!rolling || !!anim;
  const p = currentPot(s);
  const doDraw = async () => {
    if (busy || !p) return;
    setErr("");
    const step = drawNext(s);
    if (!step) return;
    setRolling(remainingInPot(s, p));
    const [e] = await Promise.all([save({ ...s, steps: [...s.steps, step] }), sleep(fast ? 300 : 1800)]);
    if (e) { seen.current = null; setErr(`ยังไม่ได้จับลูกนี้: ${e}`); }
    setRolling(null);
  };

  // ระหว่างเล่น ยังไม่แสดงลูกล่าสุดในกลุ่มจนถึงขั้นลงกลุ่ม
  const shownSteps = anim && anim.phase !== "place" ? s.steps.slice(0, -1) : s.steps;
  const groups = groupsOf({ steps: shownSteps });
  const checking = anim?.phase === "check" ? anim.step.skipped[anim.i] : null;
  const shownSkips = anim ? anim.step.skipped.slice(0, anim.phase === "check" ? anim.i + 1 : anim.step.skipped.length) : [];

  useEffect(() => {
    if (!stage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStage(false);
      if ((e.key === " " || e.key === "Enter") && canEdit && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); doDraw(); }
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  });
  const toggleStage = () => {
    const next = !stage;
    setStage(next);
    if (next) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  };

  const body = (
    <div className={`sd-draw ${stage ? "sd-stage" : ""}`}>
      {stage && (
        <div className="sd-stage-head">
          <Trophy size={28} /><h2>{title}</h2>
          <button className="btn" onClick={toggleStage}><Minimize2 size={16} />ออกจากจอใหญ่</button>
        </div>
      )}

      <div className="sd-top">
        {/* โถ */}
        <div className="sd-pots">
          {([1, 2] as const).map((n) => (
            <div key={n} className={`sd-pot ${p === n ? "on" : ""}`}>
              <h3>โถ {n} · ทีมที่ {n} <small>ของแต่ละสหวิทยาเขต{p === n ? " · กำลังจับ" : ""}</small></h3>
              <div className="sd-balls">
                {s.colleges.map((_, ci) => {
                  const t = teamId(ci, n);
                  const st = shownSteps.find((x) => x.team === t);
                  if (isAbsent(s, t)) return <span key={t} className={`sd-ball ${collegeClass(t)} no`} title="ไม่ส่งแข่ง">{teamName(s, t, true)}<em>ไม่ส่งแข่ง</em></span>;
                  return (
                    <span key={t} className={`sd-ball ${collegeClass(t)} ${st ? "out" : ""}`}>
                      {teamName(s, t, true)}{st && <em>{groupLabel(st.group)}</em>}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* จอเปิดผล */}
        <div className="sd-reveal" aria-live="polite">
          {rolling ? (
            <div className="sd-rolling">
              <small>กำลังจับจากโถ {p} (ทีมที่ {p})…</small>
              <b className={collegeClass(rolling[rollIdx % rolling.length])}>{teamName(s, rolling[rollIdx % rolling.length])}</b>
            </div>
          ) : anim ? (
            <div className="sd-result">
              <small>ลูกที่ {s.steps.indexOf(anim.step) + 1} · โถ {rankOf(anim.step.team)} (ทีมที่ {rankOf(anim.step.team)})</small>
              <b className={`sd-team-big ${collegeClass(anim.step.team)}`}>{teamName(s, anim.step.team)}</b>
              <ul className="sd-why">
                {shownSkips.map((k) => (
                  <li key={k.group} className="bad"><X size={18} />ข้าม{reasonText(s, k)}</li>
                ))}
                {anim.phase === "place" && <li className="ok"><Check size={18} />ลง {groupLabel(anim.step.group)}</li>}
              </ul>
            </div>
          ) : drawDone(s) ? (
            <div className="sd-idle"><b>จับสลากครบ {entered(s).length} ทีมแล้ว</b><small>ดูตารางแข่งในแท็บ รอบแบ่งกลุ่ม</small></div>
          ) : (
            <div className="sd-idle">
              <small>ลูกที่ {s.steps.length + 1} จาก {s.steps.filter((x) => isAbsent(s, x.team)).length + entered(s).length} · โถ {p} (ทีมที่ {p}) เหลือ {p ? remainingInPot(s, p).length : 0} ลูก</small>
              {canEdit
                ? <button className="btn primary sd-go" onClick={doDraw}><Shuffle size={22} />จับสลาก</button>
                : <b>รอเจ้าหน้าที่จับสลาก</b>}
              {stage && canEdit && <small>กด Space หรือ Enter เพื่อจับ</small>}
            </div>
          )}
          {err && <p className="error">{err}</p>}
        </div>
      </div>

      {/* กลุ่ม */}
      <div className="sd-groups">
        {groups.map((g, gi) => {
          const chk = checking?.group === gi ? "chk-bad" : anim?.phase === "place" && anim.step.group === gi ? "chk-ok" : "";
          return (
            <div key={gi} className={`sd-group ${chk}`}>
              <h3>{groupLabel(gi)}</h3>
              <ol>
                {Array.from({ length: PER_GROUP }, (_, k) => {
                  const t = g[k];
                  const isNew = t && anim?.phase === "place" && anim.step.team === t;
                  const clash = t && checking?.with === t;
                  const out = t && isAbsent(s, t);
                  return (
                    <li key={k} className={`${t ? collegeClass(t) : "empty"} ${isNew ? "new" : ""} ${clash ? "clash" : ""} ${out ? "absent" : ""}`}>
                      {t ? <><span className="sd-dot" /><span className="sd-name">{teamName(s, t, true)}</span>{out && <em>ไม่ส่งแข่ง</em>}</> : drawDone(s) ? "ว่าง" : "–"}
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>

      {needsRedraw(s) && <RedrawNote s={s} />}
      {s.source ? (
        <p className="sd-rule">{s.source} · สีเดียวกัน = สหวิทยาเขตเดียวกัน</p>
      ) : (
        <p className="sd-rule">
          กติกา: สหวิทยาเขตเดียวกันไม่อยู่กลุ่มเดียวกัน · ทีมที่จับได้ลงกลุ่มที่มีทีมน้อยที่สุดก่อน (เท่ากันเรียง A B C D) ถ้ากลุ่มนั้นมีสหวิทยาเขตเดียวกันแล้วข้ามไปกลุ่มถัดไป
          · สีเดียวกัน = สหวิทยาเขตเดียวกัน
        </p>
      )}

      {!stage && (
        <div className="sd-bar">
          <button className="btn" onClick={toggleStage}><Maximize2 size={16} />จอใหญ่ (ขึ้นโปรเจกเตอร์)</button>
        </div>
      )}

      {!stage && s.steps.length > 0 && !s.source && (
        <details className="card sd-log">
          <summary>บันทึกการจับสลากทีละลูก ({s.steps.length})</summary>
          <ol>
            {s.steps.map((st, i) => (
              <li key={i}>
                <b>{teamName(s, st.team)}</b> → {groupLabel(st.group)}
                {st.skipped.length > 0 && <span className="muted"> (ข้าม{st.skipped.map((k) => reasonText(s, k)).join(" · ข้าม")})</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
  return stage ? createPortal(body, document.body) : body;
}

// ============================================================ รอบแบ่งกลุ่ม
function GroupsPanel({ s, canEdit, save }: { s: DrawState; canEdit: boolean; save: Save }) {
  const [edit, setEdit] = useState<Match | null>(null);
  if (!drawDone(s)) return <p className="empty">ยังจับสลากไม่ครบ ตารางแข่งจะขึ้นเมื่อจับครบทุกทีม</p>;
  return (
    <>
      {needsRedraw(s) && <RedrawNote s={s} />}
      <div className="sd-gcards">
        {Array.from({ length: GROUPS }, (_, g) => <GroupCard key={g} s={s} g={g} canEdit={canEdit} onEdit={setEdit} save={save} />)}
      </div>
      <p className="muted small">คะแนน: ชนะ 2 แพ้ 1 · เสมอ 2 ทีม ดูผลที่เจอกัน · เสมอ 3 ทีม ดูอัตราส่วนคู่ที่ชนะ/แพ้ ถ้ายังเท่ากันให้ดูเกม/แต้มแล้วกำหนดลำดับเอง · ลำดับคู่: ทีมลำดับ 2–3, 1–3, 1–2</p>
      {edit && <ScoreModal s={s} m={edit} save={save} onClose={() => setEdit(null)} />}
    </>
  );
}

function GroupCard({ s, g, canEdit, onEdit, save }: { s: DrawState; g: number; canEdit: boolean; onEdit: (m: Match) => void; save: Save }) {
  const st = standings(s, g);
  const ms = groupMatches(s, g);
  const size = presentGroupsOf(s)[g].length;
  return (
    <div className="card sd-gcard">
      <h3>{groupLabel(g)}{st.complete && !st.unresolved.length && <span className="chip ok">แข่งครบ</span>}</h3>
      <table className="sd-table">
        <thead><tr><th>#</th><th>ทีม</th><th title="แข่ง">แข่ง</th><th>ชนะ</th><th>แพ้</th><th title="คู่ได้–เสีย">คู่</th><th>คะแนน</th></tr></thead>
        <tbody>
          {st.rows.map((r) => (
            <tr key={r.team} className={st.complete && !st.unresolved.length && r.rank <= 2 ? "q" : ""}>
              <td>{st.complete && !st.unresolved.includes(r.team) ? r.rank : "–"}</td>
              <td><span className={`sd-tag ${collegeClass(r.team)}`}><span className="sd-dot" />{teamName(s, r.team, true)}</span></td>
              <td>{r.played}</td><td>{r.won}</td><td>{r.lost}</td><td>{r.mf}–{r.ma}</td><td><b>{r.pts}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
      {size === 2 && <p className="muted small">กลุ่มนี้ 2 ทีม เข้ารอบทั้งคู่ แข่งกันเพื่อจัดอันดับ 1–2</p>}
      {size < 2 && <p className="error small">กลุ่มนี้เหลือ {size} ทีม{size === 1 ? " (เข้ารอบเป็นที่ 1 อีกช่องเป็นบาย)" : ""}</p>}
      {st.note && <p className={`small ${st.unresolved.length ? "error" : "muted"}`}>{st.note}</p>}
      {st.unresolved.length > 0 && canEdit && <TieOrder s={s} g={g} teams={st.unresolved} save={save} />}
      <ul className="sd-matches">
        {ms.map((m, k) => <MatchRow key={m.id} s={s} m={m} n={k + 1} canEdit={canEdit} onEdit={onEdit} />)}
      </ul>
    </div>
  );
}

function TieOrder({ s, g, teams, save }: { s: DrawState; g: number; teams: string[]; save: Save }) {
  const [order, setOrder] = useState(teams);
  const [err, setErr] = useState("");
  const move = (i: number, d: number) => setOrder((o) => { const x = [...o]; [x[i], x[i + d]] = [x[i + d], x[i]]; return x; });
  const ok = async () => setErr(await save({ ...s, tieOrder: { ...s.tieOrder, [`g${g}`]: order } }));
  return (
    <div className="sd-tie">
      <b className="small">เรียงลำดับตามเกม/แต้มที่ได้</b>
      {order.map((t, i) => (
        <div key={t} className="sd-tie-row">
          <span>{i + 1}. {teamName(s, t, true)}</span>
          <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="ขึ้น"><ArrowUp size={16} /></button>
          <button className="icon-btn" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label="ลง"><ArrowDown size={16} /></button>
        </div>
      ))}
      <button className="btn primary" onClick={ok}>ยืนยันลำดับ</button>
      {err && <p className="error">{err}</p>}
    </div>
  );
}

function MatchRow({ s, m, n, canEdit, onEdit }: { s: DrawState; m: Match; n: number; canEdit: boolean; onEdit: (m: Match) => void }) {
  const r = resultOf(s, m);
  const can = canEdit && m.a && m.b;
  return (
    <li>
      <span className="muted small">คู่ {n}</span>
      <span className={r?.winner === m.a ? "win" : ""}>{m.a ? teamName(s, m.a, true) : "–"}</span>
      <button className={`sd-score ${r ? "" : "empty"}`} disabled={!can} onClick={() => onEdit(m)} aria-label={`บันทึกผล ${m.label}`}>
        {r ? `${r.sa} – ${r.sb}` : can ? "ใส่ผล" : "vs"}
      </button>
      <span className={r?.winner === m.b ? "win" : ""}>{m.b ? teamName(s, m.b, true) : "–"}</span>
      {staleResult(s, m) && <span className="chip bad">ผลเดิมคู่ไม่ตรง</span>}
      {m.a && m.b && <button className="icon-btn" onClick={() => openSheet(m)} aria-label={`ใบบันทึกคะแนน ${m.label}`} title="ใบบันทึกคะแนน"><ClipboardList size={16} /></button>}
    </li>
  );
}

function ScoreModal({ s, m, save, onClose }: { s: DrawState; m: Match; save: Save; onClose: () => void }) {
  const cur = resultOf(s, m);
  const [sa, setSa] = useState(cur?.sa ?? 0);
  const [sb, setSb] = useState(cur?.sb ?? 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const bo = bestOfFor(s, m.id);
  const n = need(bo);
  const quick: [number, number][] = [
    ...Array.from({ length: n }, (_, i) => [n, i] as [number, number]),
    ...Array.from({ length: n }, (_, i) => [n - 1 - i, n] as [number, number]),
  ];
  const put = async (results: DrawState["results"]) => {
    setBusy(true); setErr("");
    const e = await save({ ...s, results });
    setBusy(false);
    if (e) setErr(e); else onClose();
  };
  const ok = validScore(bo, sa, sb);
  const rest = { ...s.results }; delete rest[m.id];
  return (
    <Modal title={m.label} onClose={onClose}>
      <div className="form">
        <div className="sd-score-edit">
          <span className={collegeClass(m.a!)}><span className="sd-dot" />{teamName(s, m.a!)}</span>
          <input type="number" inputMode="numeric" min={0} max={n} value={sa} onChange={(e) => setSa(Number(e.target.value))} aria-label="คู่ที่ชนะ ทีมแรก" />
          <b>–</b>
          <input type="number" inputMode="numeric" min={0} max={n} value={sb} onChange={(e) => setSb(Number(e.target.value))} aria-label="คู่ที่ชนะ ทีมหลัง" />
          <span className={collegeClass(m.b!)}><span className="sd-dot" />{teamName(s, m.b!)}</span>
        </div>
        <div className="sd-quick">
          {quick.map(([a, b]) => (
            <button key={`${a}-${b}`} className={`chip filter ${sa === a && sb === b ? "ok" : ""}`} onClick={() => { setSa(a); setSb(b); }}>{a}–{b}</button>
          ))}
        </div>
        <p className="muted small">แข่ง {bo} เกม ชนะ {n} เกมก่อน = ชนะ (ชนะผ่าน/WO ใส่ {n}–0)</p>
        {sameCollegeMatch(m) && <p className="muted small">คู่นี้เป็นสหวิทยาเขตเดียวกัน</p>}
        {!ok && <p className="error small">สกอร์ต้องมีฝ่ายหนึ่งได้ {n} อีกฝ่ายน้อยกว่า {n}</p>}
        {err && <p className="error">{err}</p>}
        <button className="btn primary big" disabled={!ok || busy} onClick={() => put({ ...s.results, [m.id]: { a: m.a!, b: m.b!, sa, sb } })}>บันทึกผล</button>
        <button className="btn big" onClick={() => openSheet(m)}><ClipboardList size={16} />พิมพ์ใบบันทึกคะแนน</button>
        {s.results[m.id] && <button className="btn big danger" disabled={busy} onClick={() => put(rest)}>ลบผลคู่นี้</button>}
      </div>
    </Modal>
  );
}

// ============================================================ สายน็อกเอาต์
function BracketPanel({ s, ko, canEdit, save }: { s: DrawState; ko: KoMatch[]; canEdit: boolean; save: Save }) {
  const [edit, setEdit] = useState<Match | null>(null);
  const champ = podium(s);
  const col = (r: KoMatch["round"]) => ko.filter((m) => m.round === r);
  const rounds = (["qf", "sf", "f"] as const).filter((r) => col(r).length);
  return (
    <>
      <div className="card sd-bracket-wrap">
        <div className={`sd-bracket n${rounds.length + 1}`}>
          {rounds.map((r) => (
            <div key={r} className={`sd-col ${r}`}>
              <h4>{r === "qf" ? "รอบ 8 ทีม" : r === "sf" ? "รองชนะเลิศ" : "ชิงชนะเลิศ"}</h4>
              <div className="sd-col-body">
                {col(r).map((m) => <KoCard key={m.id} s={s} m={m} canEdit={canEdit} onEdit={setEdit} />)}
              </div>
            </div>
          ))}
          <div className="sd-col champ">
            <h4>ชนะเลิศ</h4>
            <div className="sd-col-body">
              <div className={`sd-champ ${champ ? collegeClass(champ.gold) : ""}`}>
                <Trophy size={30} />
                <b>{champ ? teamName(s, champ.gold) : "–"}</b>
              </div>
            </div>
          </div>
        </div>
      </div>
      {s.thirdPlace && (
        <div className="card"><h4>ชิงที่ 3</h4>{col("3p").map((m) => <KoCard key={m.id} s={s} m={m} canEdit={canEdit} onEdit={setEdit} />)}</div>
      )}
      {champ && (
        <div className="card sd-podium">
          <div><small>ชนะเลิศ</small><b>{teamName(s, champ.gold)}</b></div>
          <div><small>รองชนะเลิศ</small><b>{champ.silver ? teamName(s, champ.silver) : "–"}</b></div>
          <div><small>{s.thirdPlace ? "ที่ 3" : "ที่ 3 ร่วม"}</small><b>{champ.bronze.map((t) => teamName(s, t)).join(" · ") || "–"}</b></div>
        </div>
      )}
      <p className="muted small">{s.ko === "sf"
        ? "ที่ 1 ของแต่ละกลุ่มเข้ารอบรองชนะเลิศ: ที่ 1 กลุ่ม A พบ ที่ 1 กลุ่ม B · ที่ 1 กลุ่ม C พบ ที่ 1 กลุ่ม D"
        : "ไขว้สาย: ครึ่งบน A1–B2, C1–D2 · ครึ่งล่าง B1–A2, D1–C2 — ทีมกลุ่มเดียวกันอยู่คนละครึ่งสาย จะเจอกันอีกได้แค่รอบชิงชนะเลิศ"}{s.thirdPlace ? "" : " · ไม่มีชิงที่ 3 (ผู้แพ้รองฯ ได้ที่ 3 ร่วม)"}</p>
      {edit && <ScoreModal s={s} m={edit} save={save} onClose={() => setEdit(null)} />}
    </>
  );
}

function KoCard({ s, m, canEdit, onEdit }: { s: DrawState; m: KoMatch; canEdit: boolean; onEdit: (m: Match) => void }) {
  const r = resultOf(s, m);
  const bye = isBye(m.a) || isBye(m.b);
  const w = koWinner(s, m);
  const can = canEdit && m.a && m.b && !bye;
  const side = (t: string | null, label: string, sc?: number) => (
    <div className={`sd-ko-side ${t ? collegeClass(t) : "tbd"} ${w && w === t && !isBye(t) ? "win" : ""} ${w && t && w !== t ? "lose" : ""}`}>
      {t && isBye(t) ? <span className="muted">บาย (ไม่มีทีม)</span>
        : t ? <><span className="sd-dot" /><span>{teamName(s, t, true)}</span></> : <span className="muted">{label}</span>}
      <b>{bye && t && !isBye(t) ? "ผ่าน" : sc ?? ""}</b>
    </div>
  );
  return (
    <button className="sd-ko" disabled={!can} onClick={() => onEdit(m)} title={can ? "บันทึกผล" : m.label}>
      {side(m.a, m.from[0], r?.sa)}
      {side(m.b, m.from[1], r?.sb)}
      {staleResult(s, m) && <span className="chip bad">ผลเดิมคู่ไม่ตรง</span>}
      {sameCollegeMatch(m) && !r && <span className="sd-same">สหวิทยาเขตเดียวกัน</span>}
    </button>
  );
}

// ============================================================ ตั้งค่า
function SettingsPanel({ s, title, id, save, reload }: { s: DrawState; title: string; id: number; save: Save; reload: () => void }) {
  const [t, setT] = useState(title);
  const [cols, setCols] = useState(s.colleges);
  const [names, setNames] = useState<Record<string, string>>(s.names);
  const [absent, setAbsent] = useState<string[]>(s.absent);
  const [bestOf, setBestOf] = useState(s.bestOf);
  const [groupBestOf, setGroupBestOf] = useState(s.groupBestOf);
  const [third, setThird] = useState(s.thirdPlace);
  const [koFmt, setKoFmt] = useState<KoFormat>(s.ko);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState<"reset" | "delete" | null>(null);
  const hasResults = Object.keys(s.results).length > 0;
  const hasGroup = Object.keys(s.results).some((k) => /^g\d/.test(k));
  const hasKo = Object.keys(s.results).some((k) => !/^g\d/.test(k));
  const dup = useMemo(() => new Set(cols.map((c) => c.trim())).size !== cols.length, [cols]);

  const onSave = async () => {
    setMsg(""); setErr("");
    const e = await save({ ...s, colleges: cols.map((c) => c.trim()), bestOf, groupBestOf, thirdPlace: third, ko: koFmt, names: Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)), absent }, t.trim());
    if (e) setErr(e); else setMsg("บันทึกแล้ว");
  };
  const onReset = async () => {
    const e = await save({ ...s, steps: [], results: {}, tieOrder: {} });
    setConfirm(null);
    if (e) setErr(e); else setMsg("ล้างผลจับสลากแล้ว จับใหม่ได้ในแท็บ จับสลาก");
  };
  const onDelete = async () => {
    const { error } = await supabase.rpc("sport_draw_delete", { p_id: id });
    if (error) { setErr(errText(error)); setConfirm(null); reload(); return; }
    navigate("/sports");
  };

  return (
    <div className="card form sd-settings">
      <Field label="ชื่อรายการ"><input value={t} maxLength={120} onChange={(e) => setT(e.target.value)} /></Field>
      <fieldset>
        <legend>สหวิทยาเขต · ชื่อโรงเรียนของทีมที่ 1 / ที่ 2 · ติ๊กออกถ้าไม่ส่งแข่ง</legend>
        {cols.map((c, i) => (
          <div key={i} className="sd-col-block">
            <div className="sd-col-input">
              <span className={`sd-dot ${`col-${i}`}`} />
              <input value={c} maxLength={80} onChange={(e) => setCols((x) => x.map((y, j) => (j === i ? e.target.value : y)))} aria-label={`สหวิทยาเขตที่ ${i + 1}`} />
            </div>
            {([1, 2] as const).map((n) => {
              const id = teamId(i, n);
              const on = !absent.includes(id);
              return (
                <div key={n} className={`sd-team-input ${on ? "" : "off"}`}>
                  <label className="check"><input type="checkbox" checked={on} onChange={(e) => setAbsent((a) => (e.target.checked ? a.filter((x) => x !== id) : [...a, id]))} /> ที่ {n}</label>
                  <input value={names[id] ?? ""} maxLength={60} disabled={!on} placeholder={on ? "ชื่อโรงเรียน (ไม่ใส่ก็ได้)" : "ไม่ส่งแข่ง"}
                    onChange={(e) => setNames((x) => ({ ...x, [id]: e.target.value }))} aria-label={`ชื่อโรงเรียน ${c} ที่ ${n}`} />
                </div>
              );
            })}
          </div>
        ))}
        {koFmt === "qf" && allTeams({ colleges: cols }).filter((x) => !absent.includes(x)).length < GROUPS * 2 && <p className="error small">ทีมส่งแข่งน้อยกว่า 8 ทีม บางคู่ในรอบ 8 ทีมจะเป็นบาย</p>}
        {s.steps.some((x) => absent.includes(x.team)) && <p className="muted small">ทีมที่จับไปแล้วแต่ติ๊กไม่ส่งแข่ง จะเป็นช่องว่างในกลุ่ม (ไม่ต้องจับใหม่) ยกเว้นทำให้บางกลุ่มเหลือไม่ถึง 2 ทีม</p>}
        {dup && <p className="error small">ชื่อสหวิทยาเขตซ้ำกัน</p>}
      </fieldset>
      <Field label="รอบแบ่งกลุ่ม แข่งกี่เกม" hint={hasGroup ? "มีผลรอบแบ่งกลุ่มแล้ว เปลี่ยนไม่ได้" : undefined}>
        <select value={groupBestOf} disabled={hasGroup} onChange={(e) => setGroupBestOf(Number(e.target.value))}>
          {[3, 5, 7].map((n) => <option key={n} value={n}>ชนะ {need(n)} ใน {n} เกม</option>)}
        </select>
      </Field>
      <Field label="รอบน็อกเอาต์ แข่งกี่เกม" hint={hasKo ? "มีผลรอบน็อกเอาต์แล้ว เปลี่ยนไม่ได้" : undefined}>
        <select value={bestOf} disabled={hasKo} onChange={(e) => setBestOf(Number(e.target.value))}>
          {[3, 5, 7].map((n) => <option key={n} value={n}>ชนะ {need(n)} ใน {n} เกม</option>)}
        </select>
      </Field>
      <Field label="ผู้เข้ารอบน็อกเอาต์" hint={hasResults ? "มีผลการแข่งแล้ว เปลี่ยนไม่ได้" : undefined}>
        <select value={koFmt} disabled={hasResults} onChange={(e) => setKoFmt(e.target.value as KoFormat)}>
          {(Object.keys(KO_FORMATS) as KoFormat[]).map((k) => <option key={k} value={k}>{KO_FORMATS[k]}</option>)}
        </select>
      </Field>
      <label className="check"><input type="checkbox" checked={third} onChange={(e) => setThird(e.target.checked)} /> มีนัดชิงที่ 3 (ไม่ติ๊ก = ที่ 3 ร่วม)</label>
      <button className="btn primary big" disabled={!t.trim() || cols.some((c) => !c.trim()) || dup} onClick={onSave}>บันทึก</button>
      {msg && <p className="ok-line">{msg}</p>}
      {err && <p className="error">{err}</p>}

      <hr />
      <button className="btn danger" disabled={s.steps.length === 0} onClick={() => setConfirm("reset")}>ล้างผลจับสลาก แล้วจับใหม่</button>
      <button className="btn danger" onClick={() => setConfirm("delete")}>ลบรายการนี้</button>
      {confirm && (
        <Modal title={confirm === "reset" ? "ล้างผลจับสลาก?" : "ลบรายการนี้?"} onClose={() => setConfirm(null)}>
          <div className="form">
            <p>{confirm === "reset"
              ? `ผลจับสลาก ${s.steps.length} ลูก${hasResults ? " และผลการแข่งขันทั้งหมด" : ""} จะถูกล้าง ใช้เมื่อจับผิดพลาดและที่ประชุมตกลงให้จับใหม่เท่านั้น`
              : "ลบทั้งผลจับสลากและผลการแข่งขัน กู้คืนไม่ได้"}</p>
            <button className="btn big danger" onClick={confirm === "reset" ? onReset : onDelete}>{confirm === "reset" ? "ล้างและจับใหม่" : "ลบ"}</button>
            <button className="btn big" onClick={() => setConfirm(null)}>ยกเลิก</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** ผลจับเดิมมีกลุ่มที่เหลือทีมส่งแข่งไม่ถึง 2 ทีม → แนะนำล้างแล้วจับใหม่ (ทำในแท็บ ตั้งค่า) */
function RedrawNote({ s }: { s: DrawState }) {
  const g = presentGroupsOf(s).map((x, i) => ({ i, n: x.length })).filter((x) => x.n < 2);
  return (
    <div className="error sd-redraw">
      <b>ควรจับสลากใหม่</b> — {g.map((x) => `${groupLabel(x.i)} เหลือ ${x.n} ทีม`).join(", ")} เพราะมีทีมไม่ส่งแข่ง
      ใช้ปุ่ม "ล้างผลจับสลาก แล้วจับใหม่" ในแท็บ ตั้งค่า (จับใหม่เฉพาะทีมที่ส่งแข่ง กลุ่มจะได้อย่างน้อย 2 ทีม)
    </div>
  );
}
