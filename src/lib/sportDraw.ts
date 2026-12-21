import type { Profile } from "./supabase";
import { hasRole } from "./roles";

/**
 * จับสลากไขว้สายกีฬา (เริ่มจากเทเบิลเทนนิส): 6 สหวิทยาเขต × 2 ทีม (ที่ 1/ที่ 2) = 12 ทีม → 4 กลุ่ม กลุ่มละ 3
 * กฎ: สหวิทยาเขตเดียวกันห้ามอยู่กลุ่มเดียวกัน · จับโถ 1 (ทีมที่ 1 ทั้ง 6) ก่อน แล้วโถ 2
 * ทีมที่จับได้ลงกลุ่มที่ทีมน้อยที่สุดก่อน (เท่ากัน = A B C D) ถ้าลงไม่ได้ข้ามไปกลุ่มถัดไป พร้อมเหตุผลบนจอ
 * รูปแบบน็อกเอาต์ (`ko`): "qf" = ที่ 1–2 ของกลุ่มเข้ารอบ 8 ทีม ไขว้มาตรฐาน (ทีมกลุ่มเดียวกันอยู่คนละครึ่งสาย)
 *   "sf" = เฉพาะที่ 1 ของกลุ่มเข้ารอบรองชนะเลิศ A1–B1, C1–D1 (ใช้เมื่อกลุ่มส่วนใหญ่มี 2 ทีม)
 * ตรรกะล้วน ไม่มี React/Supabase — เทสต์ด้วย node scripts/test_sport_draw.mjs
 */

export const GROUPS = 4;
export const PER_GROUP = 3;
export const GROUP_NAMES = ["A", "B", "C", "D"];
export const DEFAULT_COLLEGES = [
  "สหวิทยาเขตเทสรังษี", "สหวิทยาเขตหนองคาย", "สหวิทยาเขตปทุมเทวาภิบาล",
  "สหวิทยาเขตท่าบ่อ", "สหวิทยาเขตพิสัยสรเดช", "สหวิทยาเขตเบญจพิทย์",
];

/** ผลการแข่งของคู่หนึ่ง: เก็บรหัสทีมไว้ด้วย ถ้าคู่เปลี่ยน (แก้ผลรอบก่อน) ผลเดิมจะไม่ถูกนำมาใช้ */
export type Result = { a: string; b: string; sa: number; sb: number; /** ใบบันทึกคะแนนจากกรอกคะแนนสด (อ่านด้วย normalizeSheet ใน score.ts) */ sheet?: unknown };
export type SkipReason = "same" | "dead";
/** หนึ่งลูกที่จับ: ทีม → กลุ่ม + กลุ่มที่ดูแล้วข้าม (เหตุผล) ตามลำดับที่ดู */
export type DrawStep = { team: string; group: number; skipped: { group: number; reason: SkipReason; with?: string }[] };
export type DrawState = {
  v: 1;
  colleges: string[];
  /** แข่งกี่เกมต่อคู่ (ชนะเกินครึ่ง) — รอบน็อกเอาต์ (และรอบแบ่งกลุ่มถ้าไม่ได้ตั้ง groupBestOf) */
  bestOf: number;
  /** แข่งกี่เกมต่อคู่ ในรอบแบ่งกลุ่ม (เช่น กลุ่ม 2 ใน 3 · น็อกเอาต์ 3 ใน 5) */
  groupBestOf: number;
  /** มีนัดชิงที่ 3 ไหม (ไม่มี = ที่ 3 ร่วม) */
  thirdPlace: boolean;
  steps: DrawStep[];
  results: Record<string, Result>;
  /** ลำดับที่ตั้งเองเมื่อคะแนนเสมอตัดสินไม่ได้ (กลุ่ม → รหัสทีมเรียงอันดับ) */
  tieOrder: Record<string, string[]>;
  /** ชื่อโรงเรียนของแต่ละทีม (รหัสทีม → ชื่อ) เช่น "0-1" → "วังม่วงพิทยาคม" */
  names: Record<string, string>;
  /** ทีมที่ไม่ส่งแข่ง (สหวิทยาเขตไม่มีที่ 2) — ไม่อยู่ในโถ ถ้าจับไปแล้วเป็นช่องว่างในกลุ่ม */
  absent: string[];
  /** รูปแบบน็อกเอาต์: qf = ที่ 1–2 เข้ารอบ 8 ทีม · sf = ที่ 1 เข้ารอบรองชนะเลิศ */
  ko: KoFormat;
  /** ผลแบ่งกลุ่มที่จับนอกระบบแล้วนำมาบันทึก (ข้อความแสดงในแท็บ จับสลาก) — ว่าง = จับในระบบ */
  source: string;
};
export type KoFormat = "qf" | "sf";
export const KO_FORMATS: Record<KoFormat, string> = { qf: "ที่ 1–2 ของกลุ่มเข้ารอบ 8 ทีม (ไขว้สาย)", sf: "ที่ 1 ของกลุ่มเข้ารอบรองชนะเลิศ (A1–B1, C1–D1)" };

const BEST_OF = [3, 5, 7, 9];
/** จำนวนเกมของคู่นี้: รอบแบ่งกลุ่ม (g…) ใช้ groupBestOf · น็อกเอาต์ใช้ bestOf */
export const bestOfFor = (s: Pick<DrawState, "bestOf" | "groupBestOf">, matchId: string) => (/^g\d/.test(matchId) ? s.groupBestOf : s.bestOf);
/** ข้อความรูปแบบการแข่ง เช่น "แบ่งกลุ่ม ชนะ 2 ใน 3 เกม · น็อกเอาต์ ชนะ 3 ใน 5 เกม" */
export const formatText = (s: Pick<DrawState, "bestOf" | "groupBestOf">) => {
  const t = (b: number) => `ชนะ ${Math.floor(b / 2) + 1} ใน ${b} เกม`;
  return s.groupBestOf === s.bestOf ? t(s.bestOf) : `แบ่งกลุ่ม ${t(s.groupBestOf)} · น็อกเอาต์ ${t(s.bestOf)}`;
};
export const newState = (colleges = DEFAULT_COLLEGES): DrawState =>
  ({ v: 1, colleges: [...colleges], bestOf: 5, groupBestOf: 5, thirdPlace: false, steps: [], results: {}, tieOrder: {}, names: {}, absent: [], ko: "qf", source: "" });

/** อ่าน state จาก DB อย่างระวัง (ข้อมูลเก่า/ผิดรูปไม่ทำให้หน้าแตก) */
export function normalize(raw: unknown): DrawState {
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<DrawState>;
  const base = newState();
  const colleges = Array.isArray(s.colleges) && s.colleges.length === GROUPS * PER_GROUP / 2
    ? s.colleges.map((c) => String(c ?? "")) : base.colleges;
  return {
    v: 1, colleges,
    bestOf: BEST_OF.includes(Number(s.bestOf)) ? Number(s.bestOf) : 5,
    // ข้อมูลเก่าไม่มี groupBestOf = เท่ากับ bestOf (ทุกรอบเท่ากัน)
    groupBestOf: BEST_OF.includes(Number(s.groupBestOf)) ? Number(s.groupBestOf) : BEST_OF.includes(Number(s.bestOf)) ? Number(s.bestOf) : 5,
    thirdPlace: !!s.thirdPlace,
    steps: Array.isArray(s.steps) ? s.steps : [],
    results: s.results && typeof s.results === "object" ? s.results : {},
    tieOrder: s.tieOrder && typeof s.tieOrder === "object" ? s.tieOrder : {},
    names: s.names && typeof s.names === "object"
      ? Object.fromEntries(Object.entries(s.names).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, v.trim()])) : {},
    absent: Array.isArray(s.absent) ? s.absent.filter((x) => typeof x === "string" && /^\d+-[12]$/.test(x)) : [],
    ko: s.ko === "sf" ? "sf" : "qf",
    source: typeof s.source === "string" ? s.source.trim() : "",
  };
}

// ---------- ทีม ----------
/** รหัสทีม "<ลำดับสหวิทยาเขต>-<ที่>" เช่น "0-1" */
export const teamId = (college: number, n: 1 | 2) => `${college}-${n}`;
export const collegeOf = (id: string) => Number(id.split("-")[0]);
export const rankOf = (id: string) => Number(id.split("-")[1]) as 1 | 2;
export const allTeams = (s: Pick<DrawState, "colleges">) =>
  ([1, 2] as const).flatMap((n) => s.colleges.map((_, i) => teamId(i, n)));
/** ชื่อสั้น: ตัดคำว่า "สหวิทยาเขต" ออก */
export const shortCollege = (name: string) => name.replace(/^สหวิทยาเขต\s*/, "") || name;
/** ทีมว่างในรอบน็อกเอาต์ (กลุ่มมีทีมไม่พอ) = คู่แข่งชนะผ่าน */
export const BYE = "bye";
export const isBye = (id: string | null) => id === BYE;
/** ชื่อทีม: "เบญจพิทย์ ที่ 1 · นาดี" (มีชื่อโรงเรียนต่อท้ายเมื่อใส่ไว้) */
export const teamName = (s: Pick<DrawState, "colleges"> & Partial<Pick<DrawState, "names">>, id: string, short = false) => {
  if (id === BYE) return "บาย (ไม่มีทีม)";
  const c = s.colleges[collegeOf(id)] ?? "?";
  const school = s.names?.[id];
  const base = `${short ? shortCollege(c) : c} ที่ ${rankOf(id)}`;
  return school ? (short ? `${base} · ${school}` : `${base} (${school})`) : base;
};
export const schoolOf = (s: Pick<DrawState, "names">, id: string) => s.names[id] ?? "";
export const isAbsent = (s: Pick<DrawState, "absent">, id: string) => s.absent.includes(id);
/** ทีมที่ส่งแข่งจริง */
export const entered = (s: DrawState) => allTeams(s).filter((t) => !isAbsent(s, t));
export const groupLabel = (g: number) => `กลุ่ม ${GROUP_NAMES[g] ?? g + 1}`;

/** โถ 1 = ทีมที่ 1 ทุกสหวิทยาเขต, โถ 2 = ทีมที่ 2 */
export const pot = (s: DrawState, n: 1 | 2) => s.colleges.map((_, i) => teamId(i, n)).filter((t) => !isAbsent(s, t));

// ---------- จับสลาก ----------
export function groupsOf(s: Pick<DrawState, "steps">): string[][] {
  const g: string[][] = Array.from({ length: GROUPS }, () => []);
  for (const st of s.steps) g[st.group]?.push(st.team);
  return g;
}
/** กลุ่มเฉพาะทีมที่ส่งแข่ง (ทีมที่จับไปแล้วแต่ภายหลังไม่ส่ง = ช่องว่าง) */
export const presentGroupsOf = (s: DrawState) => groupsOf(s).map((g) => g.filter((t) => !isAbsent(s, t)));
/** ผลจับใช้ไม่ได้: มีกลุ่มเหลือทีมส่งแข่งไม่ถึง 2 ทั้งที่ทีมพอให้ทุกกลุ่มมี 2 → ควรล้างแล้วจับใหม่ */
export const needsRedraw = (s: DrawState) =>
  drawDone(s) && entered(s).length >= GROUPS * 2 && presentGroupsOf(s).some((g) => g.length < 2);
export const drawn = (s: Pick<DrawState, "steps">) => new Set(s.steps.map((x) => x.team));
/** โถที่กำลังจับ (1/2) หรือ null ถ้าจับครบแล้ว */
export function currentPot(s: DrawState): 1 | 2 | null {
  const d = drawn(s);
  if (pot(s, 1).some((t) => !d.has(t))) return 1;
  if (pot(s, 2).some((t) => !d.has(t))) return 2;
  return null;
}
export const remainingInPot = (s: DrawState, n: 1 | 2) => { const d = drawn(s); return pot(s, n).filter((t) => !d.has(t)); };
export const drawDone = (s: DrawState) => currentPot(s) === null;

const clash = (group: string[], team: string) => group.find((t) => collegeOf(t) === collegeOf(team));

/** ทีมที่เหลือทั้งหมดยังลงกลุ่มได้ครบตามกฎไหม (ค้นแบบย้อนกลับ ทีมน้อยมาก) */
export function feasible(groups: string[][], rest: string[]): boolean {
  if (rest.length === 0) return true;
  const [t, ...more] = rest;
  for (let g = 0; g < groups.length; g++) {
    if (groups[g].length >= PER_GROUP || clash(groups[g], t)) continue;
    groups[g].push(t);
    const ok = feasible(groups, more);
    groups[g].pop();
    if (ok) return true;
  }
  return false;
}

/** ลำดับกลุ่มที่จะดูสำหรับลูกถัดไป: ทีมน้อยก่อน เท่ากันเรียง A B C D (กลุ่มเต็มไม่ดู) */
export function examineOrder(groups: string[][]): number[] {
  return groups.map((g, i) => ({ i, n: g.length })).filter((x) => x.n < PER_GROUP)
    .sort((a, b) => a.n - b.n || a.i - b.i).map((x) => x.i);
}

/** วางทีมที่จับได้ลงกลุ่ม: กลุ่มแรกตามลำดับที่ไม่มีสหวิทยาเขตเดียวกัน และไม่ทำให้ทีมที่เหลือลงไม่ได้ */
export function place(s: DrawState, team: string): DrawStep {
  const groups = groupsOf(s);
  const d = drawn(s);
  if (d.has(team)) throw new Error("already_drawn");
  const rest = entered(s).filter((t) => t !== team && !d.has(t));
  const skipped: DrawStep["skipped"] = [];
  for (const g of examineOrder(groups)) {
    const c = clash(groups[g], team);
    if (c) { skipped.push({ group: g, reason: "same", with: c }); continue; }
    groups[g].push(team);
    const ok = feasible(groups, rest);
    groups[g].pop();
    if (ok) return { team, group: g, skipped };
    skipped.push({ group: g, reason: "dead" });
  }
  throw new Error("no_group"); // ไม่ควรเกิด: ตรวจ feasible มาตลอดแล้ว
}

/** สุ่มเลขแบบ crypto (ยุติธรรมกว่า Math.random) */
export function randomInt(n: number, rnd?: () => number): number {
  if (rnd) return Math.floor(rnd() * n);
  const buf = new Uint32Array(1);
  const lim = Math.floor(0x100000000 / n) * n; // กันเอนเอียงจาก modulo
  do crypto.getRandomValues(buf); while (buf[0] >= lim);
  return buf[0] % n;
}

/** จับลูกถัดไปจากโถปัจจุบัน → step ใหม่ (ยังไม่ได้ใส่ใน state) */
export function drawNext(s: DrawState, rnd?: () => number): DrawStep | null {
  const p = currentPot(s);
  if (!p) return null;
  const left = remainingInPot(s, p);
  return place(s, left[randomInt(left.length, rnd)]);
}

export function reasonText(s: DrawState, sk: DrawStep["skipped"][number]): string {
  if (sk.reason === "same") return `${groupLabel(sk.group)} มี${s.colleges[collegeOf(sk.with!)] ?? ""}อยู่แล้ว`;
  return `${groupLabel(sk.group)} ลงได้ แต่จะทำให้ทีมที่เหลือลงกลุ่มไม่ได้ตามกฎ`;
}

// ---------- รอบแบ่งกลุ่ม ----------
/** ลำดับคู่ตามจำนวนทีมในกลุ่ม (ตามลำดับที่จับได้): 3 ทีม = 2–3, 1–3, 1–2 · 2 ทีม = 1–2 (แข่งเพื่อจัดอันดับ) */
const RR: Record<number, [number, number][]> = { 3: [[1, 2], [0, 2], [0, 1]], 2: [[0, 1]] };
export type Match = { id: string; a: string | null; b: string | null; label: string };
export function groupMatches(s: DrawState, g: number): Match[] {
  const t = drawDone(s) ? presentGroupsOf(s)[g] : groupsOf(s)[g];
  const pairs = drawDone(s) ? RR[t.length] ?? [] : RR[3];
  return pairs.map(([x, y], k) => ({ id: `g${g}m${k + 1}`, a: t[x] ?? null, b: t[y] ?? null, label: `${groupLabel(g)} คู่ที่ ${k + 1}` }));
}

export const need = (bestOf: number) => Math.floor(bestOf / 2) + 1;
/** สกอร์ถูกต้องไหม: ฝ่ายชนะได้ครบตามที่ต้องชนะพอดี อีกฝ่ายน้อยกว่า */
export function validScore(bestOf: number, sa: number, sb: number): boolean {
  const n = need(bestOf);
  if (![sa, sb].every((x) => Number.isInteger(x) && x >= 0)) return false;
  return (sa === n && sb < n) || (sb === n && sa < n);
}

/** ผลของคู่ ถ้าทีมในผลตรงกับคู่ปัจจุบัน (สลับข้างได้) */
export function resultOf(s: DrawState, m: Match): { sa: number; sb: number; winner: string; loser: string } | null {
  const r = s.results[m.id];
  if (!r || !m.a || !m.b || isBye(m.a) || isBye(m.b)) return null;
  let sa: number, sb: number;
  if (r.a === m.a && r.b === m.b) { sa = r.sa; sb = r.sb; }
  else if (r.a === m.b && r.b === m.a) { sa = r.sb; sb = r.sa; }
  else return null;
  if (!validScore(bestOfFor(s, m.id), sa, sb)) return null;
  return { sa, sb, winner: sa > sb ? m.a : m.b, loser: sa > sb ? m.b : m.a };
}
/** มีผลบันทึกไว้แต่คู่ไม่ตรงแล้ว (เพราะแก้ผลรอบก่อน) */
export const staleResult = (s: DrawState, m: Match) => !!s.results[m.id] && !resultOf(s, m);

export type Row = { team: string; played: number; won: number; lost: number; pts: number; mf: number; ma: number; rank: number };
export type Standing = { rows: Row[]; complete: boolean; /** ทีมที่คะแนนเสมอและกติกาตัดสินไม่ได้ ต้องเลือกลำดับเอง */ unresolved: string[]; note: string };

const ratio = (f: number, a: number) => (a === 0 ? (f === 0 ? 0 : Infinity) : f / a);

/**
 * ตารางคะแนนกลุ่ม (ตามแนว ITTF): ชนะ 2 แพ้ 1 · เสมอ 2 ทีม = ผลที่เจอกัน · เสมอ 3 ทีม = อัตราส่วนคู่ที่ชนะ/แพ้ระหว่างทีมที่เสมอ
 * ยังเท่ากันอีก = ต้องดูเกม/แต้ม (ระบบไม่ได้เก็บ) → ให้เจ้าหน้าที่เลือกลำดับเอง (tieOrder)
 */
export function standings(s: DrawState, g: number): Standing {
  const ms = groupMatches(s, g);
  const teams = presentGroupsOf(s)[g];
  const row = new Map<string, Row>(teams.map((t) => [t, { team: t, played: 0, won: 0, lost: 0, pts: 0, mf: 0, ma: 0, rank: 0 }]));
  const res = ms.map((m) => ({ m, r: resultOf(s, m) }));
  for (const { m, r } of res) {
    if (!r || !m.a || !m.b) continue;
    const A = row.get(m.a)!, B = row.get(m.b)!;
    A.played++; B.played++; A.mf += r.sa; A.ma += r.sb; B.mf += r.sb; B.ma += r.sa;
    const [W, L] = r.winner === m.a ? [A, B] : [B, A];
    W.won++; W.pts += 2; L.lost++; L.pts += 1;
  }
  const complete = teams.length > 0 && (res.length ? res.every((x) => x.r) : drawDone(s));
  const h2h = (x: string, y: string) => res.find(({ m }) => (m.a === x && m.b === y) || (m.a === y && m.b === x))?.r?.winner;
  // อัตราส่วนคู่ย่อยเฉพาะนัดระหว่างทีมในชุดนั้น
  const subRatio = (set: string[], t: string) => {
    let f = 0, a = 0;
    for (const { m, r } of res) {
      if (!r || !m.a || !m.b || !set.includes(m.a) || !set.includes(m.b)) continue;
      if (m.a === t) { f += r.sa; a += r.sb; } else if (m.b === t) { f += r.sb; a += r.sa; }
    }
    return ratio(f, a);
  };
  const unresolved: string[] = [];
  let note = "";
  // แยกเป็นชุดที่คะแนนเท่ากัน แล้วเรียงในชุด
  const sorted = [...row.values()].sort((x, y) => y.pts - x.pts);
  const out: Row[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i; while (j < sorted.length && sorted[j].pts === sorted[i].pts) j++;
    const tied = sorted.slice(i, j).map((r) => r.team);
    out.push(...resolve(tied).map((t) => row.get(t)!));
    i = j;
  }
  function resolve(tied: string[]): string[] {
    if (tied.length === 1 || !complete) return tied;
    if (tied.length === 2) {
      const w = h2h(tied[0], tied[1]);
      return w ? [w, tied.find((t) => t !== w)!] : tied;
    }
    const withR = tied.map((t) => ({ t, r: subRatio(tied, t) })).sort((x, y) => y.r - x.r);
    note = "คะแนนเท่ากัน 3 ทีม ตัดสินด้วยอัตราส่วนคู่ที่ชนะ/แพ้";
    const result: string[] = [];
    for (let i = 0; i < withR.length;) {
      let j = i; while (j < withR.length && withR[j].r === withR[i].r) j++;
      const sub = withR.slice(i, j).map((x) => x.t);
      if (sub.length === 2) { const w = h2h(sub[0], sub[1]); result.push(...(w ? [w, sub.find((t) => t !== w)!] : sub)); }
      else if (sub.length > 2) {
        // เท่ากันทั้งหมด: ใช้ลำดับที่เจ้าหน้าที่ตั้ง (ตัดสินด้วยเกม/แต้มนอกระบบ)
        const manual = s.tieOrder[`g${g}`];
        const ok = manual && sub.every((t) => manual.includes(t));
        if (ok) { result.push(...[...sub].sort((x, y) => manual.indexOf(x) - manual.indexOf(y))); note = "คะแนนและอัตราส่วนเท่ากัน ใช้ลำดับที่เจ้าหน้าที่กำหนด (เกม/แต้ม)"; }
        else { unresolved.push(...sub); result.push(...sub); note = "คะแนนและอัตราส่วนคู่เท่ากันทั้ง 3 ทีม ต้องดูเกม/แต้มแล้วกำหนดลำดับเอง"; }
      } else result.push(...sub);
      i = j;
    }
    return result;
  }
  out.forEach((r, i) => { r.rank = i + 1; });
  return { rows: out, complete, unresolved, note };
}

/** ที่ 1/ที่ 2 ของกลุ่ม (null = ยังแข่งไม่ครบ/ยังตัดสินไม่ได้ · BYE = กลุ่มมีทีมไม่ถึงอันดับนี้) */
export function qualifier(s: DrawState, g: number, place: 1 | 2): string | null {
  if (!drawDone(s)) return null;
  if (presentGroupsOf(s)[g].length < place) return BYE;
  const st = standings(s, g);
  if (!st.complete || st.unresolved.length) return null;
  return st.rows[place - 1]?.team ?? null;
}

/** ผู้ชนะของคู่น็อกเอาต์: เจอบาย = ชนะผ่านทันที */
export function koWinner(s: DrawState, m: Match): string | null {
  if (isBye(m.a) && isBye(m.b)) return BYE;
  if (isBye(m.a)) return m.b;
  if (isBye(m.b)) return m.a;
  return resultOf(s, m)?.winner ?? null;
}
export function koLoser(s: DrawState, m: Match): string | null {
  if (isBye(m.a) || isBye(m.b)) return m.a && m.b ? BYE : null;
  return resultOf(s, m)?.loser ?? null;
}

// ---------- น็อกเอาต์ ----------
/** ไขว้มาตรฐาน: ครึ่งบน A1–B2, C1–D2 · ครึ่งล่าง B1–A2, D1–C2 (ทีมกลุ่มเดียวกันอยู่คนละครึ่ง) */
export const QF_SEEDS: [[number, 1 | 2], [number, 1 | 2]][] = [
  [[0, 1], [1, 2]], [[2, 1], [3, 2]], [[1, 1], [0, 2]], [[3, 1], [2, 2]],
];
export const seedLabel = ([g, p]: [number, 1 | 2]) => `ที่ ${p} ${groupLabel(g)}`;
export type KoMatch = Match & { round: "qf" | "sf" | "f" | "3p"; from: [string, string] };

/** แบบ sf: ที่ 1 ของกลุ่มเจอกันในรอบรองชนะเลิศ */
export const SF_SEEDS: [[number, 1 | 2], [number, 1 | 2]][] = [[[0, 1], [1, 1]], [[2, 1], [3, 1]]];

export function knockout(s: DrawState): KoMatch[] {
  const win = (m: KoMatch) => koWinner(s, m);
  const lose = (m: KoMatch) => koLoser(s, m);
  const tail = (sf: KoMatch[]): KoMatch[] => {
    const f: KoMatch = { id: "f", round: "f", label: "รอบชิงชนะเลิศ", a: win(sf[0]), b: win(sf[1]), from: ["ผู้ชนะรองฯ คู่ที่ 1", "ผู้ชนะรองฯ คู่ที่ 2"] };
    const out = [...sf, f];
    if (s.thirdPlace) out.push({ id: "3p", round: "3p", label: "ชิงที่ 3", a: lose(sf[0]), b: lose(sf[1]), from: ["ผู้แพ้รองฯ คู่ที่ 1", "ผู้แพ้รองฯ คู่ที่ 2"] });
    return out;
  };
  if (s.ko === "sf") {
    return tail(SF_SEEDS.map(([x, y], i) => ({
      id: `sf${i + 1}`, round: "sf", label: `รอบรองชนะเลิศ คู่ที่ ${i + 1}`,
      a: qualifier(s, x[0], x[1]), b: qualifier(s, y[0], y[1]), from: [seedLabel(x), seedLabel(y)],
    })));
  }
  const qf: KoMatch[] = QF_SEEDS.map(([x, y], i) => ({
    id: `qf${i + 1}`, round: "qf", label: `รอบ 8 ทีม คู่ที่ ${i + 1}`,
    a: qualifier(s, x[0], x[1]), b: qualifier(s, y[0], y[1]), from: [seedLabel(x), seedLabel(y)],
  }));
  const sf: KoMatch[] = [0, 1].map((i) => ({
    id: `sf${i + 1}`, round: "sf", label: `รอบรองชนะเลิศ คู่ที่ ${i + 1}`,
    a: win(qf[i * 2]), b: win(qf[i * 2 + 1]), from: [`ผู้ชนะคู่ที่ ${i * 2 + 1}`, `ผู้ชนะคู่ที่ ${i * 2 + 2}`],
  }));
  return [...qf, ...tail(sf)];
}

/** อันดับสุดท้าย (เมื่อมีผลชิงแล้ว) */
export function podium(s: DrawState): { gold: string; silver: string; bronze: string[] } | null {
  const ko = knockout(s);
  const fm = ko.find((m) => m.id === "f")!;
  const gold = koWinner(s, fm), silver = koLoser(s, fm);
  if (!gold || isBye(gold)) return null;
  const real = (x: string | null): x is string => !!x && !isBye(x);
  let bronze = ko.filter((m) => m.round === "sf").map((m) => koLoser(s, m)).filter(real);
  if (s.thirdPlace) { const t = koWinner(s, ko.find((m) => m.id === "3p")!); bronze = real(t) ? [t] : []; }
  return { gold, silver: real(silver) ? silver : "", bronze };
}

/** ทีมสหวิทยาเขตเดียวกันเจอกันในคู่นี้ (แจ้งให้ทราบ ไม่ห้าม) */
export const sameCollegeMatch = (m: Match) => !!m.a && !!m.b && !isBye(m.a) && !isBye(m.b) && collegeOf(m.a) === collegeOf(m.b);

// ---------- สิทธิ์ ----------
type P = Pick<Profile, "role" | "extra_roles">;
/** ผู้จัดการแข่งขัน: สร้าง/จับสลาก/บันทึกผล (ตรงกับ sport_is_team ใน DB) — บุคลากรอื่นดูได้อย่างเดียว */
export const isSportTeam = (p: P) => hasRole(p, "admin", "ga_head", "facilities_head");

/** สีประจำสหวิทยาเขต (ใช้ทั้งจอจับสลากและตาราง) */
export const collegeClass = (id: string) => (isBye(id) ? "bye" : `col-${collegeOf(id) % 6}`);

// ---------- กรอกคะแนนสด ----------
/** ชื่อที่แสดงบนป้ายคะแนน: ชื่อโรงเรียน (ถ้ามี) ไม่งั้น "สหวิทยาเขต ที่ n" */
export const displayName = (s: DrawState, id: string) => s.names[id] || teamName(s, id, true);
/** คู่ที่แข่งได้ตอนนี้ (รู้ทั้งสองทีม ไม่ใช่บาย) เรียงรอบแบ่งกลุ่ม → น็อกเอาต์ · done = มีผลแล้ว */
export function playableMatches(s: DrawState): { m: Match; done: boolean }[] {
  if (!drawDone(s)) return [];
  const all: Match[] = [...Array.from({ length: GROUPS }, (_, g) => groupMatches(s, g)).flat(), ...knockout(s)];
  return all.filter((m) => m.a && m.b && !isBye(m.a) && !isBye(m.b)).map((m) => ({ m, done: !!resultOf(s, m) }));
}
