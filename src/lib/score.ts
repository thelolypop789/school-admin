/**
 * กรอกคะแนนสดเทเบิลเทนนิส (ตรรกะล้วน ไม่มี React/Supabase — เทสต์ด้วย node scripts/test_score.mjs)
 * สถานะคู่เก็บเป็น log แต้มทีละลูก ('a' = ฝั่ง A ได้แต้ม, 'b' = ฝั่ง B) แล้วคำนวณเกม/คะแนน/ผู้เสิร์ฟจาก log
 * → ย้อนแต้ม (undo) = ตัดตัวท้าย, ส่งข้ามเครื่องได้ทั้งก้อน, ไม่มีสถานะค้างผิด
 * กติกา: เกมละ 11 แต้ม ต้องนำ 2 · ชนะ need(bestOf) เกมก่อน = ชนะคู่ · เสิร์ฟคนละ 2 ลูก ตั้งแต่ 10–10 คนละลูก
 *        ผู้เสิร์ฟคนแรกของเกมสลับกันทุกเกม · เกมตัดสินเปลี่ยนแดนเมื่อฝ่ายใดถึง 5 แต้ม
 */

export type Side = "a" | "b";
export type Live = {
  /** รายการแข่ง (sport_draws.id) และคู่ (id ใน sportDraw: g0m1, sf1, f …) */
  draw?: number;
  match?: string;
  /** ชื่อรายการ/คู่ สำหรับป้ายคะแนน (คัดไว้ ป้ายไม่ต้องอ่านรายการแข่ง) */
  title?: string;
  label?: string;
  /** รหัสทีม + ชื่อที่แสดง */
  a?: string;
  b?: string;
  an?: string;
  bn?: string;
  /** แข่งกี่เกม (ชนะเกินครึ่ง) */
  bestOf?: number;
  log?: string;
  /** ผู้เสิร์ฟคนแรกของเกมแรก */
  first?: Side;
  /** กรรมการเลือกไม่แสดงผู้เสิร์ฟ */
  noServe?: boolean;
  /** ฝั่ง A อยู่ขวามือกรรมการ (สลับแดน) */
  swap?: boolean;
  /** ตำแหน่งใน log ที่กรรมการยืนยันเปลี่ยนแดนแล้ว */
  ends?: number[];
  /** บันทึกผลเข้าตารางแล้ว */
  saved?: boolean;
  /** เวลาที่แก้ล่าสุด (ms) */
  at?: number;
  /** เวลาแต้มแรก (ms) = เวลาเริ่มในใบบันทึกคะแนน */
  t0?: number;
};

/** ข้อมูลใบบันทึกคะแนนที่เก็บไว้กับผลคู่ (state.results[match].sheet) — แต้มทีละลูก ใช้พิมพ์ใบย้อนหลัง */
export type Sheet = {
  log: string;
  /** ฝ่ายที่ได้เสิร์ฟก่อน */
  first?: Side;
  /** ชื่อโต๊ะ (เซิร์ฟเวอร์ใส่ให้) */
  court?: string;
  /** เวลาเริ่ม/จบ (ms) */
  t0?: number;
  t1?: number;
};

/** ชื่อการแข่งขันบนใบบันทึกคะแนน/ใบรายงานตัว (แก้ได้ในแถบบนหน้าพิมพ์ เก็บ localStorage ss-event) */
export const DEFAULT_EVENT = "การแข่งขันกีฬาปาริชาติเกมส์ ครั้งที่ 5";

export const POINTS = 11;
export const need = (bestOf: number) => Math.floor(bestOf / 2) + 1;
const clampBest = (n: unknown) => ([1, 3, 5, 7, 9].includes(Number(n)) ? Number(n) : 5);

export type Derived = {
  /** เกมที่จบแล้ว [แต้ม A, แต้ม B] */
  games: [number, number][];
  /** แต้มเกมปัจจุบัน */
  cur: [number, number];
  /** จำนวนเกมที่ชนะ */
  won: [number, number];
  finished: boolean;
  winner: Side | null;
  /** ผู้เสิร์ฟลูกถัดไป (null = ยังไม่เลือกผู้เสิร์ฟแรก หรือจบคู่แล้ว) */
  server: Side | null;
  /** เกมปัจจุบันเป็นเกมที่เท่าไร (1…) */
  gameNo: number;
  /** เกมนี้จะจบถ้าฝั่งนี้ได้แต้มถัดไป (เกมพอยต์) / คู่จะจบ (แมตช์พอยต์) */
  gamePoint: Side | null;
  matchPoint: Side | null;
  /** ต้องเปลี่ยนแดนตอนนี้ (เพิ่งจบเกม หรือเกมตัดสินถึง 5 แต้ม) */
  changeEnds: boolean;
};

const gameOver = (x: number, y: number) => (x >= POINTS || y >= POINTS) && Math.abs(x - y) >= 2;
const other = (s: Side): Side => (s === "a" ? "b" : "a");

export function derive(live: Pick<Live, "log" | "bestOf" | "first">): Derived {
  const best = clampBest(live.bestOf);
  const n = need(best);
  const games: [number, number][] = [];
  let cur: [number, number] = [0, 0];
  const won: [number, number] = [0, 0];
  let changeEnds = false;
  for (const ch of live.log ?? "") {
    if (won[0] === n || won[1] === n) break; // ครบแล้ว แต้มเกินไม่นับ
    if (ch !== "a" && ch !== "b") continue;
    changeEnds = false;
    cur = ch === "a" ? [cur[0] + 1, cur[1]] : [cur[0], cur[1] + 1];
    const deciding = won[0] === n - 1 && won[1] === n - 1;
    if (gameOver(cur[0], cur[1])) {
      games.push(cur);
      won[cur[0] > cur[1] ? 0 : 1]++;
      cur = [0, 0];
      changeEnds = true;
    } else if (deciding) {
      // เกมตัดสิน: เปลี่ยนแดนเมื่อฝ่ายแรกถึง 5 แต้ม (ฝ่ายที่เพิ่งได้แต้มถึง 5 พอดี และอีกฝ่ายยังไม่ถึง)
      const [mine, theirs] = ch === "a" ? cur : [cur[1], cur[0]];
      changeEnds = mine === 5 && theirs < 5;
    }
  }
  const finished = won[0] === n || won[1] === n;
  const winner: Side | null = finished ? (won[0] === n ? "a" : "b") : null;
  let server: Side | null = null;
  if (!finished && live.first) {
    const g = games.length;
    const firstOfGame = g % 2 === 0 ? live.first : other(live.first);
    const p = cur[0] + cur[1];
    const turns = p < 20 ? Math.floor(p / 2) : 10 + (p - 20);
    server = turns % 2 === 0 ? firstOfGame : other(firstOfGame);
  }
  const wouldWin = (s: Side): boolean => {
    const x = s === "a" ? cur[0] + 1 : cur[0], y = s === "b" ? cur[1] + 1 : cur[1];
    return gameOver(x, y);
  };
  const gamePoint: Side | null = finished ? null : wouldWin("a") ? "a" : wouldWin("b") ? "b" : null;
  const matchPoint: Side | null = gamePoint && won[gamePoint === "a" ? 0 : 1] === n - 1 ? gamePoint : null;
  return { games, cur, won, finished, winner, server, gameNo: games.length + (finished ? 0 : 1), gamePoint, matchPoint, changeEnds: changeEnds && !finished };
}

/** เพิ่มแต้ม (ไม่รับเมื่อจบคู่แล้ว) */
export function addPoint(live: Live, s: Side): Live {
  if (derive(live).finished) return live;
  const now = Date.now();
  return { ...live, log: (live.log ?? "") + s, at: now, t0: live.log ? live.t0 ?? now : now };
}
/** ย้อนแต้มล่าสุด */
export function awaitingEnds(live: Live): boolean {
  return derive(live).changeEnds && !live.ends?.includes(live.log?.length ?? 0);
}
export function confirmEnds(live: Live): Live {
  if (!awaitingEnds(live)) return live;
  return { ...live, swap: !live.swap, ends: [...(live.ends ?? []), live.log!.length], at: Date.now() };
}
export function undo(live: Live): Live {
  const log = live.log ?? "";
  if (!log || live.saved) return live;
  const ends = live.ends ?? [];
  return { ...live, log: log.slice(0, -1), ends: ends.filter(n => n < log.length),
    swap: ends.includes(log.length) ? !live.swap : live.swap, at: Date.now() };
}

/** ผลที่จะบันทึก: จำนวนเกมที่ชนะของ A/B */
export const finalScore = (live: Live) => { const d = derive(live); return d.finished ? { sa: d.won[0], sb: d.won[1] } : null; };

/** อ่าน live จาก DB อย่างระวัง */
export function normalizeLive(raw: unknown): Live {
  const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s = (k: string, max = 120) => (typeof x[k] === "string" ? (x[k] as string).slice(0, max) : undefined);
  return {
    draw: Number.isInteger(x.draw) ? (x.draw as number) : undefined,
    match: s("match", 8), title: s("title"), label: s("label"),
    a: s("a", 8), b: s("b", 8), an: s("an"), bn: s("bn"),
    bestOf: clampBest(x.bestOf),
    log: typeof x.log === "string" ? x.log.replace(/[^ab]/g, "").slice(0, 600) : "",
    first: x.first === "a" || x.first === "b" ? x.first : undefined,
    ends: Array.isArray(x.ends) ? x.ends.filter(n => Number.isInteger(n) && n > 0 && n <= 600).slice(0, 9) : [],
    noServe: !!x.noServe, swap: !!x.swap, saved: !!x.saved,
    at: typeof x.at === "number" ? x.at : undefined,
    t0: typeof x.t0 === "number" ? x.t0 : undefined,
  };
}

/** ข้อมูลใบบันทึกคะแนนที่ส่งไปพร้อมผล (ตอนกดยืนยันผล) */
export const sheetOf = (live: Live): Sheet => ({ log: live.log ?? "", first: live.first, t0: live.t0 });

/** อ่าน sheet จากผลใน DB อย่างระวัง (ไม่มี/ผิดรูป = null) */
export function normalizeSheet(raw: unknown): Sheet | null {
  if (!raw || typeof raw !== "object") return null;
  const x = raw as Record<string, unknown>;
  if (typeof x.log !== "string" || !/^[ab]{1,600}$/.test(x.log)) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return {
    log: x.log, first: x.first === "a" || x.first === "b" ? x.first : undefined,
    court: typeof x.court === "string" ? x.court.slice(0, 40) : undefined, t0: num(x.t0), t1: num(x.t1),
  };
}

/** แต้มของแต่ละเกมจาก sheet ถ้าตรงกับผลที่บันทึก (จำนวนเกม sa–sb) ไม่ตรง = null (แก้ผลด้วยมือภายหลัง) */
export function sheetGames(sheet: Sheet | null, bestOf: number, sa: number, sb: number): [number, number][] | null {
  if (!sheet) return null;
  const d = derive({ log: sheet.log, bestOf });
  return d.finished && d.won[0] === sa && d.won[1] === sb ? d.games : null;
}
export const hasMatch = (l: Live) => !!(l.a && l.b && l.match && l.draw);
