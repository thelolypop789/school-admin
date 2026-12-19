import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, Trophy } from "lucide-react";
import { SCHOOL_NAME } from "../lib/brand";
import { supabase } from "../lib/supabase";
import { awaitingEnds, derive, hasMatch, need, normalizeLive, type Live, type Side } from "../lib/score";
import { ApiError, call } from "./api";
import "./board.css";

type BoardData = { id: number; label: string; live: unknown; version: number; updated_at: string };

export default function Board({ court }: { court: number }) {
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
    const t = setInterval(load, rt && !err ? 15000 : 2500);
    return () => clearInterval(t);
  }, [rt, err, load]);
  useEffect(() => {
    document.title = `ป้ายคะแนน โต๊ะ ${court} · ${SCHOOL_NAME}`;
    // กันจอดับระหว่างแข่ง (ถ้าเบราว์เซอร์รองรับ)
    let lock: { release: () => Promise<void> } | null = null;
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    const get = () => wl?.request("screen").then((l) => { lock = l; }).catch(() => {});
    get();
    const vis = () => { if (document.visibilityState === "visible") { get(); load(); } };
    document.addEventListener("visibilitychange", vis);
    const fs = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", fs);
    return () => { lock?.release().catch(() => {}); document.removeEventListener("visibilitychange", vis); document.removeEventListener("fullscreenchange", fs); };
  }, [court, load]);

  const live = data ? normalizeLive(data.live) : null;
  const active = live && hasMatch(live);
  return (
    <main className="court-board">
      <header>
        <a href="/board" title="เปลี่ยนโต๊ะ">{data?.label || `โต๊ะ ${court}`}</a>
        <span className="cb-event">{active && [live.title, live.label].filter(Boolean).join(" · ")}</span>
        <small role="status" className={err ? "warn" : ""}>
          {err ? "กำลังเชื่อมต่อใหม่" : !data ? "กำลังโหลด" : rt ? "● สด" : "อัปเดตทุก 2–3 วิ"}
        </small>
        {document.fullscreenEnabled && (
          <button onClick={() => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
            aria-label={full ? "ออกจากเต็มจอ" : "เต็มจอ"}>
            {full ? <Minimize2 /> : <Maximize2 />}
          </button>
        )}
      </header>
      {active ? <Scoreboard live={live} /> : (
        <div className="cb-idle">{data ? "รอคู่ถัดไป" : err || "กำลังโหลดคะแนน…"}</div>
      )}
      {err && data && <div role="alert" className="cb-alert">ข้อมูลอาจล่าช้า · กำลังแสดงข้อมูลล่าสุดที่ได้รับ</div>}
    </main>
  );
}

function Scoreboard({ live }: { live: Live }) {
  const d = derive(live);
  const deuce = d.cur[0] >= 10 && d.cur[1] >= 10;
  const status = d.finished ? (live.saved ? "บันทึกผลแล้ว" : "รอยืนยันผล")
    : awaitingEnds(live) ? "เปลี่ยนแดน" : d.matchPoint ? "แมตช์พอยต์"
    : d.gamePoint ? "เกมพอยต์" : deuce ? "ดิวซ์" : "";
  const sides: Side[] = live.swap ? ["b", "a"] : ["a", "b"];
  return (
    <>
      <div className="cb-phase">
        <strong>{d.finished ? "จบการแข่งขัน" : `เกมที่ ${d.gameNo}`}</strong>
        {status && <b>{status}</b>}
        {!d.finished && <span>ชนะ {need(live.bestOf ?? 5)} เกมก่อน</span>}
      </div>
      <div className="cb-sides">
        {sides.map((s) => {
          const i = s === "a" ? 0 : 1;
          const name = (i ? live.bn : live.an) || (i ? live.b : live.a);
          return (
            <section key={s} className={`cb-side ${s}`}>
              <div className="cb-name" title={name}>{name}</div>
              <div className="cb-marker">
                {d.winner === s && <><Trophy size="1em" />ผู้ชนะ</>}
                {!live.noServe && d.server === s && <>● เสิร์ฟ{!deuce && ` ${(d.cur[0] + d.cur[1]) % 2 + 1}/2`}</>}
              </div>
              <div className="cb-points">{d.finished ? d.won[i] : d.cur[i]}</div>
              <div className="cb-wins">{d.finished ? "เกมที่ชนะ" : <>ชนะแล้ว <b>{d.won[i]}</b> เกม</>}</div>
            </section>
          );
        })}
      </div>
      {!!d.games.length && (
        <footer aria-label="ผลรายเกมตามฝั่งบนจอ">
          {d.games.map(([a, b], k) => (
            <span key={k}>เกม {k + 1} <b>{live.swap ? `${b}–${a}` : `${a}–${b}`}</b></span>
          ))}
        </footer>
      )}
    </>
  );
}
