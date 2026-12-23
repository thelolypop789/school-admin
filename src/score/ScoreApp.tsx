import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Check, ClipboardList, Printer, Repeat, ChevronLeft, RotateCcw, Trophy } from "lucide-react";
import { SCHOOL_NAME } from "../lib/brand";
import Board from "./Board";
import { bestOfFor, displayName, normalize, playableMatches, type DrawState } from "../lib/sportDraw";
import "./referee.css";
import { DEFAULT_EVENT, awaitingEnds, confirmEnds, need, addPoint, derive, finalScore, hasMatch, normalizeLive, sheetOf, undo, type Live, type Side } from "../lib/score";
import { ScoreSheet } from "../components/ScoreSheet";
import { ApiError, call, forgetToken, saveCode, saveToken, savedCode, savedToken } from "./api";

/** กรอกคะแนนสด /score/<token> และป้ายคะแนนจอเดี่ยว /board/<โต๊ะ> — ไม่ต้องล็อกอิน คุยกับ edge function sport-score */
export default function ScoreApp() {
  const path = window.location.pathname;
  const token = path.match(/^\/score\/([0-9a-f]{32})\/?$/)?.[1];
  const court = Number(path.match(/^\/board\/(\d{1,2})\/?$/)?.[1]);
  if (token) return <Entry token={token} />;
  if (court >= 1) return <Board court={court} />;
  if (/^\/score\/?$/.test(path)) return <Courts mode="score" />;
  if (/^\/board\/?$/.test(path)) return <Courts mode="board" />;
  return (
    <div className="sc-app sc-msg">
      <Trophy size={40} />
      <p>ลิงก์ไม่ถูกต้อง</p>
      <a className="sc-btn primary" href="/score">ไปหน้าเลือกโต๊ะ</a>
    </div>
  );
}

// ============================================================ การ์ดเลือกโต๊ะ (/score = กรรมการ, /board = ป้ายคะแนน)
type CourtCard = { id: number; label: string; live: unknown };

function Courts({ mode }: { mode: "score" | "board" }) {
  const [courts, setCourts] = useState<CourtCard[] | null>(null);
  const [err, setErr] = useState("");
  const [ask, setAsk] = useState<CourtCard | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [codeErr, setCodeErr] = useState("");

  useEffect(() => {
    document.title = `${mode === "score" ? "กรอกคะแนน" : "ป้ายคะแนน"} · ${SCHOOL_NAME}`;
    let off = false;
    const get = () => call<{ courts: CourtCard[] }>({ action: "courts" })
      .then((d) => { if (!off) { setCourts(d.courts); setErr(""); } }, (e) => { if (!off) setErr((e as Error).message); });
    get();
    const t = setInterval(get, 10000);
    return () => { off = true; clearInterval(t); };
  }, [mode]);

  const login = async (c: CourtCard, k: string) => {
    setBusy(true); setCodeErr("");
    try {
      const r = await call<{ token: string }>({ action: "login", court: c.id, code: k });
      saveCode(k); saveToken(c.id, r.token);
      window.location.assign(`/score/${r.token}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "bad_code") saveCode(null);
      setCodeErr((e as Error).message); setAsk(c); setBusy(false);
    }
  };

  const open = (c: CourtCard) => {
    if (mode === "board") { window.location.assign(`/board/${c.id}`); return; }
    const t = savedToken(c.id);
    if (t) { window.location.assign(`/score/${t}`); return; }
    const k = savedCode();
    if (k) { login(c, k); return; }
    setCode(""); setCodeErr(""); setAsk(c);
  };

  // เจ้าหน้าที่กด "กรอกคะแนน" ของโต๊ะใน /sports → /score?court=<n> เปิดโต๊ะนั้นให้เลย (รหัสถูกจำไว้ก่อนมาแล้ว)
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !courts || mode !== "score") return;
    autoOpened.current = true;
    const want = Number(new URLSearchParams(window.location.search).get("court"));
    const c = courts.find((x) => x.id === want);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- เปิดโต๊ะครั้งเดียวตามลิงก์จากหน้าเจ้าหน้าที่
    if (c) open(c);
  });

  return (
    <div className="sc-app sc-entry sc-courts-pick">
      <div className="sc-entry-top"><b>{mode === "score" ? "กรอกคะแนน · เลือกโต๊ะ" : "ป้ายคะแนน · เลือกโต๊ะ"}</b></div>
      {err && <p className="sc-warn">{err}</p>}
      {!courts && !err && <p className="muted">กำลังโหลด…</p>}
      {courts && courts.length === 0 && <p className="muted">ยังไม่มีโต๊ะ</p>}
      <div className="sc-cards">
        {courts?.map((c) => {
          const l = normalizeLive(c.live);
          const d = hasMatch(l) ? derive(l) : null;
          return (
            <button key={c.id} className={`sc-card${d && !d.finished ? " on" : ""}`} disabled={busy} onClick={() => open(c)}>
              <b>{c.label}</b>
              {d ? (
                <>
                  <small>{l.title} · {l.label}</small>
                  <span className="sc-card-vs">{l.an} <em>{d.won[0]}–{d.won[1]} เกม</em> {l.bn}</span>
                  <small>{d.finished ? (l.saved ? "บันทึกผลแล้ว" : "รอยืนยันผล") : `เกม ${d.gameNo} · ${d.cur[0]}–${d.cur[1]}`}</small>
                </>
              ) : <small>ว่าง · พร้อมเลือกคู่</small>}
            </button>
          );
        })}
      </div>
      {mode === "score"
        ? <p className="muted sc-foot">แตะโต๊ะที่คุณเป็นกรรมการ ใส่รหัสกรรมการ 6 หลักครั้งแรกครั้งเดียว เครื่องนี้จะจำไว้ · <a href="/board">เปิดป้ายคะแนน</a></p>
        : <p className="muted sc-foot">แตะโต๊ะเพื่อเปิดป้ายคะแนนเต็มจอ · <a href="/score">กรอกคะแนน (กรรมการ)</a></p>}
      {ask && (
        <div className="sc-modal" onClick={() => !busy && setAsk(null)}>
          <form className="sc-code" onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); if (!busy && /^\d{6}$/.test(code)) login(ask, code); }}>
            <b>{ask.label}</b>
            <label htmlFor="ref-code">รหัสกรรมการ 6 หลัก</label>
            <input id="ref-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
            {codeErr && <p className="sc-warn">{codeErr}</p>}
            <div className="sc-acts">
              <button type="button" className="sc-btn" disabled={busy} onClick={() => setAsk(null)}>ยกเลิก</button>
              <button className="sc-btn primary" disabled={busy || code.length !== 6}>{busy ? "กำลังเข้า…" : "เข้ากรอกคะแนน"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ============================================================ กรอกคะแนน
type CourtData = { court: { id: number; label: string; live: unknown; version: number }; draws: { id: number; title: string; state: unknown }[] };
type Sync = "ok" | "sending" | "error";
const store = (token: string) => `score-${token}`;
const readLocal = (token: string): Live | null => {
  try { const x = localStorage.getItem(store(token)); return x ? normalizeLive(JSON.parse(x)) : null; } catch { return null; }
};

function Entry({ token }: { token: string }) {
  const [data, setData] = useState<CourtData | null>(null);
  const [err, setErr] = useState("");
  const [draft, setDraft] = useState<Live | null>(null);
  const [live, setLive] = useState<Live>({});
  const [sync, setSync] = useState<Sync>("ok");
  const [syncErr, setSyncErr] = useState("");
  /** หน้าพิมพ์ใบบันทึกคะแนนของคู่ที่เพิ่งจบ (เก็บ live ไว้ เพราะกดคู่ถัดไปแล้ว live จะว่าง) */
  const [sheetLive, setSheetLive] = useState<Live | null>(null);
  const pending = useRef<Live | null>(null);
  const sending = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await call<CourtData>({ action: "court", token });
      setData(d);
      setErr("");
      return d;
    } catch (e) { setErr((e as Error).message); return null; }
  }, [token]);

  useEffect(() => { document.title = `กรอกคะแนน${data ? ` ${data.court.label}` : ""} · ${SCHOOL_NAME}`; }, [data]);

  const flush = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    while (pending.current) {
      const l = pending.current;
      pending.current = null;
      setSync("sending");
      try {
        await call({ action: "live", token, live: l });
        setSyncErr("");
      } catch (e) {
        if (!pending.current) pending.current = l; // ส่งไม่ได้ → เก็บไว้ส่งใหม่ (ถ้ายังไม่มีอันใหม่กว่า)
        setSync("error"); setSyncErr((e as Error).message);
        if (e instanceof ApiError && e.code === "not_found") { pending.current = null; forgetToken(token); break; }
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
    }
    sending.current = false;
    setSync((s) => (s === "sending" ? "ok" : s));
  }, [token]);

  const push = useCallback((l: Live) => {
    setLive(l);
    try { localStorage.setItem(store(token), JSON.stringify(l)); } catch { /* storage blocked */ }
    pending.current = l;
    flush();
  }, [token, flush]);

  // โหลดครั้งแรก: ใช้สถานะที่ใหม่กว่าระหว่างเครื่องนี้กับเซิร์ฟเวอร์ (เน็ตหลุดระหว่างแข่งแล้วเปิดใหม่ คะแนนไม่หาย)
  useEffect(() => {
    let off = false;
    call<CourtData>({ action: "court", token }).then((d) => {
      if (off) return;
      setData(d);
      const server = normalizeLive(d.court.live);
      const local = readLocal(token);
      const pick = local && (local.at ?? 0) > (server.at ?? 0) ? local : server;
      setLive(pick);
      if (pick === local) push(pick);
    }, (e) => {
      if (e instanceof ApiError && e.code === "not_found") forgetToken(token);
      if (!off) setErr((e as Error).message);
    });
    return () => { off = true; };
  }, [token, push]);
  const draws = useMemo(() => (data?.draws ?? []).map((d) => ({ ...d, state: normalize(d.state) })), [data]);

  if (err && !data) return (
    <div className="sc-app sc-msg">
      <Trophy size={40} /><p>{err}</p>
      <a className="sc-btn primary" href="/score">กลับไปเลือกโต๊ะ</a>
    </div>
  );
  if (!data) return <div className="sc-app sc-msg"><p>กำลังโหลด…</p></div>;

  const head = (
    <div className="sc-entry-top">
      <a className="sc-back" href="/score"><ChevronLeft size={18} />กลับ</a>
      <b>{data.court.label}</b>
      <a className="sc-back" target="_blank" rel="noreferrer" href={`/board/${data.court.id}`}>เปิดจอ</a>
      <span className={`sc-sync ${sync}`}>{sync === "ok" ? (hasMatch(live) ? "ส่งคะแนนแล้ว" : "พร้อม") : sync === "sending" ? "กำลังส่ง…" : "รอส่งอีกครั้ง"}</span>
    </div>
  );

  if (sheetLive) {
    const dr = draws.find((x) => x.id === sheetLive.draw);
    const f = finalScore(sheetLive);
    return (
      <div className="sc-print">
        <div className="no-print ss-print-bar sc-print-bar">
          <button className="sc-btn" onClick={() => setSheetLive(null)}><ChevronLeft size={18} />กลับ</button>
          <button className="sc-btn primary" onClick={() => window.print()}><Printer size={18} />พิมพ์</button>
        </div>
        {dr && f && sheetLive.match && sheetLive.a && sheetLive.b
          ? <ScoreSheet s={dr.state} title={dr.title} event={localStorage.getItem("ss-event")?.trim() || DEFAULT_EVENT}
              m={{ id: sheetLive.match, a: sheetLive.a, b: sheetLive.b, label: sheetLive.label ?? "" }}
              live={{ sheet: { ...sheetOf(sheetLive), court: data.court.label, t1: sheetLive.at }, sa: f.sa, sb: f.sb }} />
          : <p className="sc-warn">ไม่พบข้อมูลคู่นี้</p>}
      </div>
    );
  }

  return (
    <div className="sc-app sc-entry ref-entry">
      {head}
      {sync === "error" && syncErr && <p className="sc-warn">{syncErr}</p>}
      {hasMatch(live)
        ? <Scoring live={live} push={push} token={token} synced={sync === "ok"} reload={load} onSheet={() => setSheetLive(live)} />
        : <Pick draws={draws} draft={draft} cancel={() => setDraft(null)} start={(l) => { setDraft(null); push(l); }} onPick={(d, id, label, a, b) => setDraft({
            draw: d.id, match: id, title: d.title, label, a, b, an: displayName(d.state, a), bn: displayName(d.state, b),
            bestOf: bestOfFor(d.state, id), log: "", at: Date.now(),
          })} />}
    </div>
  );
}

type DrawItem = { id: number; title: string; state: DrawState };

function Pick({ draws, onPick, draft, cancel, start }: { draft: Live | null; cancel: () => void; start: (l: Live) => void; draws: DrawItem[]; onPick: (d: DrawItem, match: string, label: string, a: string, b: string) => void }) {
  const [sel, setSel] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  if (draft) return <Setup live={draft} start={start} cancel={cancel} />;
  const d = draws.find((x) => x.id === sel);
  if (!d) {
    return (
      <div className="sc-pick">
        <h2>1 · เลือกรายการ</h2>
        {draws.length === 0 && <p className="muted">ยังไม่มีรายการแข่งขัน</p>}
        {draws.map((x) => {
          const ms = playableMatches(x.state);
          const left = ms.filter((m) => !m.done).length;
          return (
            <button key={x.id} className="sc-item" disabled={!left} onClick={() => { setSel(x.id); setQuery(""); }}>
              <b>{x.title}</b><small>{ms.length ? `รอแข่ง ${left} คู่` : "ยังไม่มีคู่ที่แข่งได้"}</small>
            </button>
          );
        })}
      </div>
    );
  }
  const ms = playableMatches(d.state);
  const matches = ms.filter(({ m }) => [m.label, displayName(d.state, m.a!), displayName(d.state, m.b!)]
    .some(name => name.toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a,b) => Number(a.done) - Number(b.done));
  return (
    <div className="sc-pick">
      <button className="sc-back" onClick={() => setSel(null)}><ChevronLeft size={18} />{d.title}</button>
      <h2>2 · เลือกคู่แข่งขัน</h2>
      {ms.length === 0 && <p className="muted">ยังไม่มีคู่ที่รู้ทั้งสองฝ่าย (รอผลรอบก่อน)</p>}
      {!!ms.length && <input type="search" className="ref-search" placeholder="ค้นหาชื่อทีม หรือรอบแข่งขัน" aria-label="ค้นหาคู่แข่งขัน" value={query} onChange={e => setQuery(e.target.value)} />}
      {!!ms.length && !matches.length && <p>ไม่พบคู่ที่ค้นหา</p>}
      {matches.map(({ m, done }) => (
        <button key={m.id} className={`sc-item ${done ? "done" : ""}`} disabled={done} onClick={() => onPick(d, m.id, m.label, m.a!, m.b!)}>
          <small>{m.label}{done ? " · มีผลแล้ว" : ""}</small>
          <b>{displayName(d.state, m.a!)} <span className="muted">พบ</span> {displayName(d.state, m.b!)}</b>
        </button>
      ))}
      <p className="muted small">รอบแบ่งกลุ่มเลือกได้ทุกคู่ · รอบรอง/ชิงขึ้นเมื่อรู้ผลรอบก่อน · คู่ที่มีผลแล้วเจ้าหน้าที่แก้ได้ในหน้า /sports</p>
    </div>
  );
}

const order = (swap?: boolean): Side[] => swap ? ["b", "a"] : ["a", "b"];
const team = (l: Live, s: Side) => s === "a" ? l.an || l.a : l.bn || l.b;

function Setup({ live, start, cancel }: { live: Live; start: (l: Live) => void; cancel: () => void }) {
  const [swap, setSwap] = useState(!!live.swap);
  const [first, setFirst] = useState<Side | "skip">();
  return (
    <div className="sc-pick">
      <button className="sc-back" onClick={cancel}><ChevronLeft size={18} />เลือกคู่อื่น</button>
      <h2>3 · จัดฝั่งแล้วแตะทีมที่เสิร์ฟก่อน</h2>
      <div>{live.title} · {live.label} · ชนะ {need(live.bestOf ?? 5)} ใน {live.bestOf ?? 5} เกม</div>
      <div className="ref-pair">
        {order(swap).map((s, i) => (
          <button key={s} className={`ref-side ${s}`} aria-pressed={first === s} onClick={() => setFirst(s)}>
            <span>{i ? "ขวา" : "ซ้าย"}</span><strong>{team(live, s)}</strong>
            <span>{first === s ? "● เสิร์ฟก่อน" : "เลือกเสิร์ฟ"}</span>
          </button>
        ))}
      </div>
      <button className="sc-btn" onClick={() => setSwap(!swap)}><ArrowLeftRight size={18}/>สลับฝั่ง</button>
      <label className="ref-skip"><input type="checkbox" checked={first === "skip"} onChange={e => setFirst(e.target.checked ? "skip" : undefined)} /> ไม่แสดงผู้เสิร์ฟ</label>
      <button className="sc-btn primary" disabled={!first} onClick={() => start({
        ...live, swap, first: first === "skip" ? undefined : first, noServe: first === "skip", at: Date.now(),
      })}>เริ่มการแข่งขัน</button>
    </div>
  );
}

function Scoring({ live, push, token, synced, reload, onSheet }: {
  live: Live; push: (l: Live) => void; token: string; synced: boolean; reload: () => Promise<unknown>; onSheet: () => void;
}) {
  const d = derive(live);
  const [confirmNew, setConfirmNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const sides = order(live.swap);
  const deuce = Math.min(...d.cur) >= 10;
  const change = awaitingEnds(live);
  const reset = () => push({ at: Date.now() });
  const back = () => { setErr(""); push(undo(live)); };
  const results = d.games.map(g => live.swap ? `${g[1]}–${g[0]}` : g.join("–"));
  const finish = async () => {
    const f = finalScore(live);
    if (!synced || saving || live.saved || !f || !live.draw || !live.match || !live.a || !live.b) return;
    setSaving(true);
    setErr("");
    try {
      await call({ action: "finish", token, draw: live.draw, match: live.match, a: live.a, b: live.b, sa: f.sa, sb: f.sb, sheet: sheetOf(live) });
      push({ ...live, saved: true, at: Date.now() });
      await reload();
    } catch (e) { setErr((e as Error).message); }
    setSaving(false);
  };

  if (!live.first && !live.noServe && !live.log) return <Setup live={live} start={push} cancel={reset} />;

  if (d.winner) return (
    <div className="sc-pick ref-result">
      <small>{live.title} · {live.label}</small>
      <h2><Trophy size={22}/> {team(live, d.winner)} ชนะ {Math.max(...d.won)}–{Math.min(...d.won)} เกม</h2>
      <table>
        <thead><tr><th>เกม</th>{sides.map(s => <th key={s}>{team(live,s)}</th>)}</tr></thead>
        <tbody>{d.games.map((g, i) => (
          <tr key={i}><td>{i+1}</td>{sides.map(s => {
            const x = s === "a" ? 0 : 1;
            return <td key={s}>{g[x] > g[1-x] ? <strong>{g[x]}</strong> : g[x]}</td>;
          })}</tr>
        ))}</tbody>
      </table>
      {live.saved ? <>
        <b><Check size={18}/> บันทึกผลเข้าตารางแล้ว</b>
        <button className="sc-btn" onClick={onSheet}><ClipboardList size={18}/>พิมพ์ใบบันทึกคะแนน</button>
        <button className="sc-btn primary" disabled={saving || !synced} onClick={reset}>เลือกคู่ถัดไป</button>
      </> : <>
        <small>ตรวจคะแนนก่อนยืนยัน หลังบันทึกแล้วต้องให้เจ้าหน้าที่แก้ไขผล</small>
        <button className="sc-btn primary" disabled={!synced || saving} onClick={finish}>
          {saving ? "กำลังบันทึก…" : synced ? "ยืนยันผลเข้าตาราง" : "รอส่งคะแนนให้ครบก่อนยืนยัน"}
        </button>
        <button className="sc-btn" disabled={saving} onClick={back}><RotateCcw size={18}/>ย้อนแต้มสุดท้าย</button>
        {err && <p role="alert" className="sc-warn">{err}</p>}
      </>}
    </div>
  );

  const phase = d.matchPoint ? "แมตช์พอยต์" : d.gamePoint ? "เกมพอยต์" : deuce ? "ดิวซ์" : `ชนะ ${need(live.bestOf ?? 5)} เกมก่อน`;
  return (
    <div className="ref-play">
      <div className="ref-meta"><span>{live.title} · {live.label}</span><b>เกม {d.gameNo} · {phase}</b></div>
      <div className="ref-pair">
        {sides.map(s => {
          const i = s === "a" ? 0 : 1;
          return (
            <button key={s} className={`ref-side ${s}`} disabled={change || confirmNew}
              aria-label={`เพิ่มแต้ม ${team(live,s)}`} onClick={() => push(addPoint(live,s))}>
              <strong>{team(live,s)}</strong>
              <span className="ref-serve">{!live.noServe && d.server === s && (deuce ? "● เสิร์ฟ" : `● เสิร์ฟ ${(d.cur[0]+d.cur[1])%2+1}/2`)}</span>
              <b>{d.cur[i]}</b>
              <span>ชนะ {d.won[i]} เกม</span>
              <span className="ref-plus">+1</span>
            </button>
          );
        })}
      </div>
      <div className="ref-tools" inert={change || confirmNew}>
        <button className="sc-btn" disabled={!live.log} onClick={back}><RotateCcw size={17}/>ย้อนแต้ม</button>
        <button className="sc-btn" onClick={() => push({ ...live, swap: !live.swap, at: Date.now() })}><ArrowLeftRight size={17}/>สลับฝั่ง</button>
        <button className="sc-btn" onClick={() => push({ ...live, first: live.first === "a" ? "b" : "a", noServe: false, at: Date.now() })}>
          <Repeat size={17}/>{live.noServe ? "เปิดผู้เสิร์ฟ" : "สลับผู้เสิร์ฟ"}
        </button>
        <button className="sc-btn" onClick={() => setConfirmNew(true)}>เปลี่ยนคู่</button>
      </div>
      {(change || confirmNew) && (
        <div className="sc-modal">
          <div className="sc-code" role="dialog" aria-modal="true" aria-label={change ? "เปลี่ยนแดน" : "เปลี่ยนคู่"}>
            {change ? <>
              <b>{Math.max(...d.cur) === 5 ? "เกมตัดสิน · ถึง 5 แต้ม" : `จบเกม ${d.games.length} · ${results.at(-1)}`}</b>
              <span>ให้นักกีฬาเปลี่ยนแดน แล้วตรวจฝั่งใหม่</span>
              <strong>ซ้าย · {team(live,sides[1])}<br/>ขวา · {team(live,sides[0])}</strong>
              <button className="sc-btn primary" onClick={() => push(confirmEnds(live))}>เปลี่ยนแดนแล้ว · สลับฝั่งบนจอ</button>
              <button className="sc-btn" onClick={back}>ย้อนแต้มล่าสุด</button>
            </> : <>
              <b>เปลี่ยนคู่แข่งขัน?</b>
              <span>คะแนนคู่นี้จะถูกล้างและไม่บันทึกเข้าตาราง</span>
              <button className="sc-btn primary" onClick={() => setConfirmNew(false)}>กลับไปแข่งต่อ</button>
              <button className="sc-btn danger" onClick={reset}>ล้างคะแนนและเลือกคู่ใหม่</button>
            </>}
          </div>
        </div>
      )}
    </div>
  );
}
