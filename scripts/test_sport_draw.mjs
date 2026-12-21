// เทสต์ตรรกะจับสลากไขว้สาย (รันจาก root ของ repo: node scripts/test_sport_draw.mjs)
import ts from 'typescript';
import fs from 'fs';
import os from 'os';
import path from 'path';
let src = fs.readFileSync('src/lib/sportDraw.ts', 'utf8');
// ตัดส่วนที่ import ของแอป (สิทธิ์) ออก ใช้ตัวแทนแทน
src = src.replace(/^import .*$/gm, '').replace(/hasRole\(/g, '((p, ...r) => r.includes(p.role))(');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const out = path.join(os.tmpdir(), 'school_sport_draw.mjs');
fs.writeFileSync(out, js);
const L = await import(out);
let n = 0, bad = 0; const t = (name, c) => { n++; if (!c) { bad++; console.log('FAIL', name); } };

// สุ่มแบบกำหนดได้
const rng = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

// จับครบ 2000 รอบด้วย seed ต่างกัน: ต้องจบเสมอ ไม่มีสหวิทยาเขตซ้ำในกลุ่ม กลุ่มละ 3 โถ 1 ก่อนโถ 2
let deadSeen = 0, sameSeen = 0;
for (let seed = 1; seed <= 2000; seed++) {
  let s = L.newState();
  const r = rng(seed);
  let steps = 0;
  while (!L.drawDone(s)) {
    const st = L.drawNext(s, r);
    if (L.rankOf(st.team) === 2 && L.remainingInPot(s, 1).length) { t('pot order', false); break; }
    // กลุ่มที่ข้ามต้องอยู่ก่อนกลุ่มที่ได้ในลำดับที่ดู
    const order = L.examineOrder(L.groupsOf(s));
    t('skips precede chosen', st.skipped.every((k) => order.indexOf(k.group) < order.indexOf(st.group)));
    deadSeen += st.skipped.filter((k) => k.reason === 'dead').length;
    sameSeen += st.skipped.filter((k) => k.reason === 'same').length;
    s = { ...s, steps: [...s.steps, st] };
    if (++steps > 12) break;
  }
  const g = L.groupsOf(s);
  t('12 steps', steps === 12);
  t('3 per group', g.every((x) => x.length === 3));
  t('no same college in group', g.every((x) => new Set(x.map(L.collegeOf)).size === x.length));
  t('pot 1 spread: each group has a ที่ 1 team', g.every((x) => x.some((id) => L.rankOf(id) === 1)));
}
t('rule "same" actually triggers sometimes', sameSeen > 0);
console.log(`(ข้ามเพราะสหวิทยาเขตซ้ำ ${sameSeen} ครั้ง, ข้ามเพราะทางตัน ${deadSeen} ครั้ง)`);

// feasible: ทางตันจริง
t('feasible detects dead end', L.feasible([['0-1', '1-1', '2-1'], ['3-1', '4-1', '5-1'], ['0-2', '1-2'], ['0-9', '1-9']], ['0-8', '2-8']) === false && L.feasible([[], [], [], []], ['0-1', '0-2']) === true);

// สกอร์
t('valid 3-0 3-2', L.validScore(5, 3, 0) && L.validScore(5, 2, 3));
t('invalid 3-3 4-1 2-1', !L.validScore(5, 3, 3) && !L.validScore(5, 4, 1) && !L.validScore(5, 2, 1));
t('best of 3', L.validScore(3, 2, 1) && !L.validScore(3, 3, 0));

// สร้างการจับที่กำหนดเอง: กลุ่ม ก = 0-1, 1-1, 2-2 (ตามลำดับ)
const mk = (groups) => {
  const s = L.newState();
  s.steps = groups.flatMap((g, gi) => g.map((team) => ({ team, group: gi, skipped: [] })));
  return s;
};
const fixed = mk([['0-1', '1-2', '2-2'], ['1-1', '0-2', '3-2'], ['2-1', '4-2', '5-2'], ['3-1', '4-1', '5-1']]);
const res = (s, id, sa, sb) => { const m = [...[0, 1, 2, 3].flatMap((g) => L.groupMatches(s, g)), ...L.knockout(s)].find((x) => x.id === id); s.results[id] = { a: m.a, b: m.b, sa, sb }; };
// กลุ่ม ก: คู่ 1 = 1-2 v 2-2, คู่ 2 = 0-1 v 2-2, คู่ 3 = 0-1 v 1-2
res(fixed, 'g0m1', 3, 1); res(fixed, 'g0m2', 3, 0); res(fixed, 'g0m3', 3, 2);
let st = L.standings(fixed, 0);
t('group A order', st.complete && st.rows.map((r) => r.team).join() === '0-1,1-2,2-2');
t('points W2 L1', st.rows[0].pts === 4 && st.rows[1].pts === 3 && st.rows[2].pts === 2);

// เสมอ 3 ทีม (ชนะกันเป็นวง): อัตราส่วนคู่
const s3 = mk([['0-1', '1-2', '2-2'], [], [], []]);
res(s3, 'g0m1', 3, 0); // 1-2 ชนะ 2-2 3-0
res(s3, 'g0m2', 1, 3); // 2-2 ชนะ 0-1 3-1
res(s3, 'g0m3', 3, 2); // 0-1 ชนะ 1-2 3-2
st = L.standings(s3, 0);
// 0-1: 4-5 (0.8), 1-2: 5-3 (1.67), 2-2: 3-4 (0.75)
t('3-way tie by ratio', st.rows.map((r) => r.team).join() === '1-2,0-1,2-2' && st.unresolved.length === 0);

// เสมอ 3 ทีม อัตราส่วนเท่ากันหมด → ต้องตั้งเอง
const s4 = mk([['0-1', '1-2', '2-2'], [], [], []]);
res(s4, 'g0m1', 3, 0); res(s4, 'g0m2', 0, 3); res(s4, 'g0m3', 3, 0);
st = L.standings(s4, 0);
t('unresolved full tie', st.unresolved.length === 3 && L.qualifier(s4, 0, 1) === null);
s4.tieOrder.g0 = ['2-2', '0-1', '1-2'];
st = L.standings(s4, 0);
t('manual tie order', st.unresolved.length === 0 && st.rows.map((r) => r.team).join() === '2-2,0-1,1-2');

// ผลที่บันทึกแบบสลับข้างก็อ่านได้, ผลของคู่เก่าไม่ถูกใช้
const s5 = mk([['0-1', '1-2', '2-2'], [], [], []]);
s5.results.g0m1 = { a: '2-2', b: '1-2', sa: 1, sb: 3 };
t('swapped result', L.resultOf(s5, L.groupMatches(s5, 0)[0])?.winner === '1-2');
s5.results.g0m2 = { a: '5-1', b: '2-2', sa: 3, sb: 0 };
t('stale result ignored', L.resultOf(s5, L.groupMatches(s5, 0)[1]) === null && L.staleResult(s5, L.groupMatches(s5, 0)[1]));

// น็อกเอาต์: ทีมกลุ่มเดียวกันอยู่คนละครึ่งสาย
const top = L.QF_SEEDS.slice(0, 2).flat(), bottom = L.QF_SEEDS.slice(2).flat();
for (let g = 0; g < 4; g++) {
  t(`group ${g} split across halves`, top.filter(([x]) => x === g).length === 1 && bottom.filter(([x]) => x === g).length === 1);
}
t('every QF is a 1st vs a 2nd of another group', L.QF_SEEDS.every(([a, b]) => a[1] === 1 && b[1] === 2 && a[0] !== b[0]));

// ทั้งทัวร์นาเมนต์จนได้แชมป์
const full = fixed;
for (const g of [1, 2, 3]) for (const m of L.groupMatches(full, g)) res(full, m.id, 3, 1);
for (const id of ['qf1', 'qf2', 'qf3', 'qf4', 'sf1', 'sf2', 'f']) res(full, id, 3, 2);
const ko = L.knockout(full);
t('qf1 = A1 v B2', ko[0].a === '0-1' && ko[0].b === L.qualifier(full, 1, 2));
const pod = L.podium(full);
t('podium', pod && pod.gold === ko.find((m) => m.id === 'f').a && pod.bronze.length === 2);
full.thirdPlace = true;
t('3rd place needs match', L.podium(full).bronze.length === 0);

// normalize ข้อมูลเสีย
t('normalize junk', L.normalize(null).colleges.length === 6 && L.normalize({ bestOf: 4 }).bestOf === 5);


// ---------- ทีมไม่ส่งแข่ง ----------
// จับใหม่ 10 ทีม (หนองคาย 2, เทสรังษี 2 ไม่ส่ง): จบเสมอ กลุ่ม 3-3-2-2 ไม่มีสหวิทยาเขตซ้ำ ไม่มีทีมไม่ส่งในโถ
for (let seed = 1; seed <= 1000; seed++) {
  let s = L.newState(); s.absent = ['1-2', '0-2'];
  const r = rng(seed); let k = 0;
  while (!L.drawDone(s) && k++ < 20) s = { ...s, steps: [...s.steps, L.drawNext(s, r)] };
  const g = L.groupsOf(s);
  t('10 teams drawn', s.steps.length === 10 && !s.steps.some((x) => s.absent.includes(x.team)));
  t('sizes 3-3-2-2', g.map((x) => x.length).sort().join() === '2,2,3,3');
  t('no clash (10)', g.every((x) => new Set(x.map(L.collegeOf)).size === x.length));
  t('no redraw needed', !L.needsRedraw(s));
}
// 7 ทีม: กลุ่มหนึ่งได้ 1 ทีม → รอบ 8 ทีมมีบาย
{
  let s = L.newState(); s.absent = ['0-2', '1-2', '2-2', '3-2', '4-2'];
  const r = rng(7); while (!L.drawDone(s)) s = { ...s, steps: [...s.steps, L.drawNext(s, r)] };
  t('7 teams sizes', L.groupsOf(s).map((x) => x.length).sort().join() === '1,2,2,2');
  const lone = L.groupsOf(s).findIndex((x) => x.length === 1);
  t('lone group: 2nd is bye', L.qualifier(s, lone, 2) === L.BYE && L.qualifier(s, lone, 1) === L.groupsOf(s)[lone][0]);
  t('lone group no matches, complete', L.groupMatches(s, lone).length === 0 && L.standings(s, lone).complete);
  for (let gi = 0; gi < 4; gi++) for (const m of L.groupMatches(s, gi)) s.results[m.id] = { a: m.a, b: m.b, sa: 3, sb: 1 };
  const ko = L.knockout(s);
  const byeQf = ko.filter((m) => m.round === 'qf' && (m.a === L.BYE || m.b === L.BYE));
  t('one bye QF', byeQf.length === 1 && L.koWinner(s, byeQf[0]) && L.koWinner(s, byeQf[0]) !== L.BYE);
  const sf = ko.find((m) => m.id === 'sf1'), sf2 = ko.find((m) => m.id === 'sf2');
  t('bye winner advances to SF', [sf.a, sf.b, sf2.a, sf2.b].includes(L.koWinner(s, byeQf[0])));
}
// ผลจับเดิม (12 ทีม) แล้วภายหลังติ๊กไม่ส่ง: ช่องว่าง, กลุ่ม 2 ทีมแข่ง 1 คู่ เข้ารอบทั้งคู่
{
  const s = mk([['0-1', '1-2', '2-2'], ['1-1', '0-2', '3-2'], ['2-1', '4-2', '5-2'], ['3-1', '4-1', '5-1']]);
  s.absent = ['1-2'];
  t('group of 2 one match', L.groupMatches(s, 0).length === 1 && L.groupMatches(s, 0)[0].a === '0-1');
  s.results.g0m1 = { a: '0-1', b: '2-2', sa: 1, sb: 3 };
  t('group of 2 ranks', L.qualifier(s, 0, 1) === '2-2' && L.qualifier(s, 0, 2) === '0-1');
  t('absent removed from entered', L.entered(s).length === 11 && !L.needsRedraw(s));
  s.absent = ['1-2', '2-2'];
  t('needs redraw when group drops to 1', L.needsRedraw(s));
  s.names = { '0-1': 'วังม่วงพิทยาคม' };
  t('school name in team name', L.teamName(s, '0-1', true) === 'เทสรังษี ที่ 1 · วังม่วงพิทยาคม');
  t('normalize keeps names/absent', L.normalize({ names: { '0-1': ' x ' }, absent: ['1-2', 'bad'] }).names['0-1'] === 'x' && L.normalize({ absent: ['1-2', 'bad'] }).absent.join() === '1-2');
}

// แบบ sf: เฉพาะที่ 1 ของกลุ่มเข้ารอบรอง A1–B1, C1–D1 (กลุ่ม 2–3 ทีม)
{
  const s = mk([['0-1', '1-2', '2-2'], ['1-1', '0-2'], ['2-1', '4-2'], ['3-1', '4-1']]);
  s.absent = ['3-2', '5-1', '5-2']; s.ko = 'sf';
  const ko0 = L.knockout(s);
  t('sf format no qf', !ko0.some((m) => m.round === 'qf') && ko0.filter((m) => m.round === 'sf').length === 2 && ko0.some((m) => m.id === 'f'));
  t('sf seeds labels', ko0[0].from.join() === 'ที่ 1 กลุ่ม A,ที่ 1 กลุ่ม B' && ko0[1].from.join() === 'ที่ 1 กลุ่ม C,ที่ 1 กลุ่ม D');
  for (let gi = 0; gi < 4; gi++) for (const m of L.groupMatches(s, gi)) s.results[m.id] = { a: m.a, b: m.b, sa: 3, sb: 0 };
  const ko = L.knockout(s);
  const w = [0, 1, 2, 3].map((g) => L.qualifier(s, g, 1));
  t('sf filled by group winners', ko[0].a === w[0] && ko[0].b === w[1] && ko[1].a === w[2] && ko[1].b === w[3] && w.every((x) => x && x !== L.BYE));
  s.results.sf1 = { a: ko[0].a, b: ko[0].b, sa: 3, sb: 1 }; s.results.sf2 = { a: ko[1].a, b: ko[1].b, sa: 0, sb: 3 };
  const f = L.knockout(s).find((m) => m.id === 'f');
  s.results.f = { a: f.a, b: f.b, sa: 3, sb: 2 };
  const pd = L.podium(s);
  t('sf podium', pd && pd.gold === w[0] && pd.silver === w[3] && pd.bronze.length === 2);
  t('normalize ko/source', L.normalize({ ko: 'sf', source: ' x ' }).ko === 'sf' && L.normalize({ ko: 'zz' }).ko === 'qf' && L.normalize({ source: ' x ' }).source === 'x');
}

// จำนวนเกมแยกรอบ: แบ่งกลุ่ม 2 ใน 3 · น็อกเอาต์ 3 ใน 5
{
  const s6 = mk([['0-1', '1-2', '2-2'], [], [], []]);
  s6.bestOf = 5; s6.groupBestOf = 3;
  const g = L.groupMatches(s6, 0)[0];
  t('bestOfFor group/ko', L.bestOfFor(s6, 'g0m1') === 3 && L.bestOfFor(s6, 'sf1') === 5 && L.bestOfFor(s6, 'f') === 5 && L.bestOfFor(s6, '3p') === 5);
  s6.results[g.id] = { a: g.a, b: g.b, sa: 2, sb: 1 };
  t('group 2-1 valid in bo3', L.resultOf(s6, g)?.winner === g.a);
  s6.results[g.id] = { a: g.a, b: g.b, sa: 3, sb: 0 };
  t('group 3-0 invalid in bo3', L.resultOf(s6, g) === null && L.staleResult(s6, g));
  t('formatText split', L.formatText(s6) === 'แบ่งกลุ่ม ชนะ 2 ใน 3 เกม · น็อกเอาต์ ชนะ 3 ใน 5 เกม' && L.formatText({ bestOf: 5, groupBestOf: 5 }) === 'ชนะ 3 ใน 5 เกม');
  t('normalize old data groupBestOf = bestOf', L.normalize({ bestOf: 3 }).groupBestOf === 3 && L.normalize({ bestOf: 5, groupBestOf: 3 }).groupBestOf === 3 && L.normalize({ groupBestOf: 4 }).groupBestOf === 5);
}
console.log(`${n - bad}/${n} ผ่าน`);
process.exit(bad ? 1 : 0);
