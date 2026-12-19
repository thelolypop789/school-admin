import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Check, ClipboardList, Printer, Repeat, ChevronLeft, Maximize2, Minimize2, RotateCcw, Trophy, Wifi, WifiOff } from "lucide-react";
import { SCHOOL_NAME } from "../lib/brand";
import { supabase } from "../lib/supabase";
import { displayName, normalize, playableMatches, type DrawState } from "../lib/sportDraw";
import { addPoint, derive, finalScore, hasMatch, need, normalizeLive, sheetOf, undo, type Live, type Side } from "../lib/score";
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
                  <span className="sc-card-vs">{l.an} <em>{d.won[0]}–{d.won[1]}</em> {l.bn}</span>
                  <small>{d.finished ? "จบคู่แล้ว" : `เกม ${d.gameNo} · ${d.cur[0]}–${d.cur[1]}`}</small>
                </>
              ) : <small>ว่าง</small>}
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
            onSubmit={(e) => { e.preventDefault(); if (/^\d{6}$/.test(code)) login(ask, code); }}>
            <b>{ask.label}</b>
            <label>รหัสกรรมการ 6 หลัก</label>
            <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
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

// ============================================================ ป้ายคะแนน
type BoardData = { id: number; label: string; live: unknown; version: number; updated_at: string };

function Board({ court }: { court: number }) {
  const [data, setData] = useState<BoardData | null>(null);
  const [err, setErr] = useState("");
  const [rt, setRt] = useState(false);
  const [full, setFull] = useState(false);
  const busy = useRef(false);
  const again = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    do {
      again.current = false;
      try {
        const d = await call<BoardData>({ action: "board", court });
        setData((old) => (old && old.version > d.version ? old : d));
        setErr("");
      } catch (e) {
        setErr(e instanceof ApiError && e.code === "not_found" ? `ไม่พบโต๊ะ ${court}` : (e as Error).message);
      }
    } while (again.current);
    busy.current = false;
  }, [court]);

  // สัญญาณจาก Realtime (ไม่มีข้อมูลในสัญญาณ ดึงคะแนนจริงจากเซิร์ฟเวอร์) + ดึงซ้ำเป็นระยะกันพลาด
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ดึงคะแนนจากเซิร์ฟเวอร์ (setState หลัง await)
    load();
    const ch = supabase.channel(`sport-court-${court}`)
      .on("broadcast", { event: "live" }, () => load())
      .subscribe((st) => setRt(st === "SUBSCRIBED"));
    return () => { supabase.removeChannel(ch); };
  }, [court, load]);
  useEffect(() => {
    const t = setInterval(load, rt ? 15000 : 2500);
    return () => clearInterval(t);
  }, [rt, load]);
  useEffect(() => {
    document.title = `ป้ายคะแนน โต๊ะ ${court} · ${SCHOOL_NAME}`;
    // กันจอดับระหว่างแข่ง (ถ้าเบราว์เซอร์รองรับ)
    let lock: { release: () => Promise<void> } | null = null;
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    const get = () => wl?.request("screen").then((l) => { lock = l; }).catch(() => {});
    get();
    const vis = () => { if (document.visibilityState === "visible") get(); };
    document.addEventListener("visibilitychange", vis);
    const fs = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", fs);
    return () => { lock?.release().catch(() => {}); document.removeEventListener("visibilitychange", vis); document.removeEventListener("fullscreenchange", fs); };
  }, [court]);

  const live = data ? normalizeLive(data.live) : null;
  return (
    <div className="sc-app sc-board">
      <div className="sc-board-top">
        <b>{data?.label || `โต๊ะ ${court}`}</b>
        <span className={`sc-net ${rt ? "on" : ""}`} title={rt ? "เชื่อมต่อสด" : "ดึงคะแนนทุก 2–3 วินาที"}>{rt ? <Wifi size={18} /> : <WifiOff size={18} />}</span>
        <button className="sc-icon" onClick={() => (full ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.())?.catch(() => {})} aria-label={full ? "ออกจากเต็มจอ" : "เต็มจอ"}>
          {full ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
        </button>
      </div>
      {err && !data && <div className="sc-msg"><p>{err}</p></div>}
      {!data && !err && <div className="sc-msg"><p>กำลังโหลด…</p></div>}
      {live && (hasMatch(live) ? <Scoreboard live={live} /> : (
        <div className="sc-msg sc-idle"><Trophy size={56} /><p>รอคู่ถัดไป</p></div>
      ))}
      {err && data && <p className="sc-board-err">{err} · กำลังลองใหม่</p>}
    </div>
  );
}

/** ป้ายคะแนน (แท็บเล็ต/ทีวี): ฝั่งละแผ่น — ชื่อ · ผู้เสิร์ฟ · แต้มตัวใหญ่ · เกมที่ชนะ + แต้มเกมก่อนหน้า
 *  แนวนอน = ซ้าย/ขวา (ตามปุ่ม "สลับฝั่ง" ของกรรมการ), แนวตั้ง = บน/ล่าง; ตัวเลขปรับตามขนาดแผ่น (container query) */
export function Scoreboard({ live }: { live: Live }) {
  const d = derive(live);
  const deuce = d.cur[0] >= 10 && d.cur[1] >= 10;
  const serveNo = deuce ? 0 : ((d.cur[0] + d.cur[1]) % 2) + 1;
  const panel = (s: Side) => {
    const i = s === "a" ? 0 : 1;
    const win = d.winner === s;
    return (
      <div className={`sc-panel ${s}${win ? " win" : ""}${d.finished && !win ? " lose" : ""}`}>
        <div className="sc-pname">{(s === "a" ? live.an : live.bn) || "–"}</div>
        <div className="sc-pserve">
          {d.server === s && <span><i />เสิร์ฟ{serveNo ? ` ${serveNo}/2` : ""}</span>}
          {win && <span className="won"><Trophy size="1em" />ชนะ</span>}
        </div>
        <div className="sc-ppts">{d.finished ? d.won[i] : d.cur[i]}</div>
        <div className="sc-pgames">
          <span className="sc-pwon">เกม <b>{d.won[i]}</b></span>
          {d.games.map((g, k) => <em key={k} className={g[i] > g[1 - i] ? "w" : ""}>{g[i]}</em>)}
        </div>
      </div>
    );
  };
  const tag = d.finished ? `จบการแข่งขัน ${Math.max(...d.won)}–${Math.min(...d.won)}`
    : d.matchPoint ? "แมตช์พอยต์" : d.gamePoint ? "เกมพอยต์" : d.changeEnds ? "เปลี่ยนแดน" : `เกมที่ ${d.gameNo}`;
  const [l, r]: Side[] = live.swap ? ["b", "a"] : ["a", "b"];
  return (
    <div className="sc-sb">
      <div className="sc-sb-head">
        <span>{live.title} <span className="muted">· {live.label}</span></span>
        <span className={`sc-tag ${d.finished ? "done" : d.matchPoint || d.gamePoint ? "hot" : ""}`}>{tag}<small> · ชนะ {need(live.bestOf ?? 5)} ใน {live.bestOf ?? 5}</small></span>
      </div>
      <div className="sc-panels">{panel(l)}{panel(r)}</div>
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
      <a className="sc-back" href="/score"><ChevronLeft size={18} />โต๊ะ</a>
      <b>{data.court.label} · กรอกคะแนน</b>
      <span className={`sc-sync ${sync}`}>{sync === "ok" ? "บันทึกแล้ว" : sync === "sending" ? "กำลังส่ง…" : "ส่งไม่ได้ กำลังลองใหม่"}</span>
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
          ? <ScoreSheet s={dr.state} title={dr.title} event={localStorage.getItem("ss-event")?.trim() || undefined}
              m={{ id: sheetLive.match, a: sheetLive.a, b: sheetLive.b, label: sheetLive.label ?? "" }}
              live={{ sheet: { ...sheetOf(sheetLive), court: data.court.label, t1: sheetLive.at }, sa: f.sa, sb: f.sb }} />
          : <p className="sc-warn">ไม่พบข้อมูลคู่นี้</p>}
      </div>
    );
  }

  return (
    <div className="sc-app sc-entry">
      {head}
      {sync === "error" && syncErr && <p className="sc-warn">{syncErr}</p>}
      {hasMatch(live)
        ? <Scoring live={live} push={push} token={token} court={data.court.id} reload={load} onSheet={() => setSheetLive(live)} />
        : <Pick draws={draws} onPick={(d, id, label, a, b) => push({
            draw: d.id, match: id, title: d.title, label, a, b, an: displayName(d.state, a), bn: displayName(d.state, b),
            bestOf: d.state.bestOf, log: "", at: Date.now(),
          })} />}
    </div>
  );
}

type DrawItem = { id: number; title: string; state: DrawState };

function Pick({ draws, onPick }: { draws: DrawItem[]; onPick: (d: DrawItem, match: string, label: string, a: string, b: string) => void }) {
  const [sel, setSel] = useState<number | null>(null);
  const d = draws.find((x) => x.id === sel);
  if (!d) {
    return (
      <div className="sc-pick">
        <h2>เลือกประเภทการแข่งขัน</h2>
        {draws.length === 0 && <p className="muted">ยังไม่มีรายการแข่งขัน</p>}
        {draws.map((x) => {
          const ms = playableMatches(x.state);
          const left = ms.filter((m) => !m.done).length;
          return (
            <button key={x.id} className="sc-item" onClick={() => setSel(x.id)}>
              <b>{x.title}</b><small>{ms.length ? `รอแข่ง ${left} คู่` : "ยังไม่มีคู่ที่แข่งได้"}</small>
            </button>
          );
        })}
      </div>
    );
  }
  const ms = playableMatches(d.state);
  return (
    <div className="sc-pick">
      <button className="sc-back" onClick={() => setSel(null)}><ChevronLeft size={18} />{d.title}</button>
      <h2>เลือกคู่ที่จะแข่งบนโต๊ะนี้</h2>
      {ms.length === 0 && <p className="muted">ยังไม่มีคู่ที่รู้ทั้งสองฝ่าย (รอผลรอบก่อน)</p>}
      {ms.map(({ m, done }) => (
        <button key={m.id} className={`sc-item ${done ? "done" : ""}`} disabled={done} onClick={() => onPick(d, m.id, m.label, m.a!, m.b!)}>
          <small>{m.label}{done ? " · มีผลแล้ว" : ""}</small>
          <b>{displayName(d.state, m.a!)} <span className="muted">พบ</span> {displayName(d.state, m.b!)}</b>
        </button>
      ))}
      <p className="muted small">รอบแบ่งกลุ่มเลือกได้ทุกคู่ · รอบรอง/ชิงขึ้นเมื่อรู้ผลรอบก่อน · คู่ที่มีผลแล้วเจ้าหน้าที่แก้ได้ในหน้า /sports</p>
    </div>
  );
}

function Scoring({ live, push, token, court, reload, onSheet }: { live: Live; push: (l: Live) => void; token: string; court: number; reload: () => Promise<unknown>; onSheet: () => void }) {
  const d = derive(live);
  const [confirmNew, setConfirmNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const left: Side = live.swap ? "b" : "a";
  const right: Side = live.swap ? "a" : "b";
  // ผู้เสิร์ฟ: ลูกที่เท่าไรของรอบ (คนละ 2 ลูก; 10–10 คนละลูก) + เพิ่งเปลี่ยนมือหรือไม่
  const deuce = d.cur[0] >= 10 && d.cur[1] >= 10;
  const serveNo = deuce ? 0 : ((d.cur[0] + d.cur[1]) % 2) + 1;
  const prevServer = live.log ? derive({ ...live, log: live.log.slice(0, -1) }).server : null;
  const serveChanged = !!d.server && !!prevServer && prevServer !== d.server;
  const flipServe = () => push({ ...live, first: live.first === "a" ? "b" : "a", noServe: false, at: Date.now() });

  if (!live.first && !live.noServe && !live.log) {
    return (
      <div className="sc-pick">
        <h2>ใครเสิร์ฟก่อน?</h2>
        <p className="muted">{live.title} · {live.label}</p>
        {(["a", "b"] as const).map((s) => (
          <button key={s} className="sc-item big" onClick={() => push({ ...live, first: s, at: Date.now() })}>
            <b>{s === "a" ? live.an : live.bn}</b><small>เสิร์ฟก่อน</small>
          </button>
        ))}
        <button className="sc-link" onClick={() => push({ ...live, noServe: true, at: Date.now() })}>ข้าม (ไม่แสดงผู้เสิร์ฟ)</button>
        <button className="sc-link" onClick={() => push({})}>เลือกคู่อื่น</button>
      </div>
    );
  }

  const zone = (s: Side) => {
    const i = s === "a" ? 0 : 1;
    return (
      <button className={`sc-zone ${s} ${d.winner === s ? "win" : ""}`} disabled={d.finished} onClick={() => push(addPoint(live, s))}>
        <span className="sc-zname">{d.server === s && <i className="sc-dot" title="เสิร์ฟ" />}{s === "a" ? live.an : live.bn}</span>
        {d.server === s
          ? <span key={live.log?.length ?? 0} className={`sc-serve-pill${serveChanged ? " new" : ""}`}>{serveChanged ? "เปลี่ยนเสิร์ฟ" : "เสิร์ฟ"}{serveNo ? ` · ลูกที่ ${serveNo}/2` : " · ลูกละครั้ง"}</span>
          : <span className="sc-serve-pill off" aria-hidden />}
        <span className="sc-zpts">{d.finished ? d.won[i] : d.cur[i]}</span>
        <span className="sc-zgames">{d.finished ? "เกมที่ชนะ" : `เกม ${d.won[i]}`}</span>
      </button>
    );
  };

  const finish = async () => {
    const f = finalScore(live);
    if (!f || !live.draw || !live.match || !live.a || !live.b) return;
    setSaving(true); setErr("");
    try {
      await call({ action: "finish", token, draw: live.draw, match: live.match, a: live.a, b: live.b, sa: f.sa, sb: f.sb, sheet: sheetOf(live) });
      push({ ...live, saved: true, at: Date.now() });
      reload();
    } catch (e) { setErr((e as Error).message); }
    setSaving(false);
  };

  return (
    <div className="sc-scoring">
      <div className="sc-meta"><b>{live.title}</b><span>{live.label} · {d.finished ? "จบการแข่งขัน" : `เกมที่ ${d.gameNo}`}{d.games.length ? ` · ${d.games.map((g) => g.join("–")).join(", ")}` : ""}</span></div>
      {d.changeEnds && <div className="sc-banner">เปลี่ยนแดน <button onClick={() => push({ ...live, swap: !live.swap, at: Date.now() })}><ArrowLeftRight size={16} />สลับฝั่งบนจอ</button></div>}
      <div className="sc-zones">{zone(left)}{zone(right)}</div>

      {d.finished ? (
        <div className="sc-done">
          <b><Trophy size={20} /> {d.winner === "a" ? live.an : live.bn} ชนะ {Math.max(...d.won)}–{Math.min(...d.won)} เกม</b>
          {live.saved
            ? <><p className="ok"><Check size={18} /> บันทึกผลเข้าตารางแล้ว</p><button className="sc-btn" onClick={onSheet}><ClipboardList size={18} />พิมพ์ใบบันทึกคะแนน</button><button className="sc-btn primary" onClick={() => push({})}>คู่ถัดไป</button></>
            : <button className="sc-btn primary" disabled={saving} onClick={finish}>{saving ? "กำลังบันทึก…" : "ยืนยันผล บันทึกเข้าตาราง"}</button>}
          {err && <p className="sc-warn">{err}</p>}
        </div>
      ) : null}

      <div className="sc-tools">
        <button className="sc-btn" disabled={!live.log} onClick={() => push(undo(live))}><RotateCcw size={18} />ย้อนแต้ม</button>
        <button className="sc-btn" onClick={() => push({ ...live, swap: !live.swap, at: Date.now() })}><ArrowLeftRight size={18} />สลับฝั่ง</button>
        <button className="sc-btn" disabled={d.finished} onClick={flipServe}><Repeat size={18} />สลับผู้เสิร์ฟ</button>
        <button className="sc-btn" onClick={() => setConfirmNew(true)}>เลือกคู่อื่น</button>
      </div>
      {confirmNew && (
        <div className="sc-confirm">
          <p>{live.saved || !live.log ? "เลือกคู่ใหม่บนโต๊ะนี้?" : "คะแนนคู่นี้ยังไม่ได้บันทึกเข้าตาราง จะถูกล้าง เลือกคู่ใหม่?"}</p>
          <button className="sc-btn danger" onClick={() => { setConfirmNew(false); push({}); }}>เลือกคู่ใหม่</button>
          <button className="sc-btn" onClick={() => setConfirmNew(false)}>ยกเลิก</button>
        </div>
      )}
      <p className="muted small sc-help">แตะฝั่งที่ได้แต้ม · กดผิดกด "ย้อนแต้ม" · ผู้เสิร์ฟไม่ตรงกับในสนาม กด "สลับผู้เสิร์ฟ" · ป้ายคะแนนของโต๊ะนี้: {window.location.origin}/board/{court}</p>
    </div>
  );
}
