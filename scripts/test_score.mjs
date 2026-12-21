// เทสต์ตรรกะกรอกคะแนนสด (รันจาก root ของ repo: node scripts/test_score.mjs)
import ts from 'typescript';
import fs from 'fs';
import os from 'os';
import path from 'path';
const js = ts.transpileModule(fs.readFileSync('src/lib/score.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const out = path.join(os.tmpdir(), 'school_score.mjs');
fs.writeFileSync(out, js);
const L = await import(out);
let n = 0, bad = 0; const t = (name, c) => { n++; if (!c) { bad++; console.log('FAIL', name); } };
const rep = (s, k) => s.repeat(k);

// เกม 11–0 → จบเกม
let d = L.derive({ log: rep('a', 11), bestOf: 5 });
t('11-0 game', d.games.length === 1 && d.games[0].join() === '11,0' && d.won.join() === '1,0' && d.cur.join() === '0,0' && d.changeEnds);
// 10–10 ต้องนำ 2
d = L.derive({ log: rep('ab', 10) + 'a', bestOf: 5 });
t('deuce no win at 11-10', d.games.length === 0 && d.cur.join() === '11,10' && d.gamePoint === 'a');
d = L.derive({ log: rep('ab', 10) + 'aa', bestOf: 5 });
t('deuce win 12-10', d.games.length === 1 && d.games[0].join() === '12,10');
// ชนะ 3 เกม = จบคู่ แต้มเกินไม่นับ
d = L.derive({ log: rep('a', 33) + 'bbb', bestOf: 5 });
t('match done 3-0', d.finished && d.winner === 'a' && d.won.join() === '3,0' && d.cur.join() === '0,0' && d.server === null);
t('addPoint after finish ignored', L.addPoint({ log: rep('a', 33), bestOf: 5 }, 'b').log === rep('a', 33));
t('finalScore', JSON.stringify(L.finalScore({ log: rep('b', 33), bestOf: 5 })) === '{"sa":0,"sb":3}' && L.finalScore({ log: 'a' }) === null);
// bestOf 3 → 2 เกม
t('best of 3', L.derive({ log: rep('a', 22), bestOf: 3 }).finished);
// ผู้เสิร์ฟ: คนละ 2 ลูก
const srv = (log, first = 'a') => L.derive({ log, bestOf: 5, first }).server;
t('server 0', srv('') === 'a' && srv('a') === 'a' && srv('ab') === 'b' && srv('abb') === 'b' && srv('abba') === 'a');
t('server none without first', L.derive({ log: 'a', bestOf: 5 }).server === null);
// 10–10 คนละลูก: 20 แต้ม → ผู้เสิร์ฟแรก, 21 → อีกฝ่าย
t('deuce alternates', srv(rep('ab', 10)) === 'a' && srv(rep('ab', 10) + 'a') === 'b' && srv(rep('ab', 10) + 'ab') === 'a');
// เกม 2 ผู้เสิร์ฟแรกสลับ
t('game 2 first server', srv(rep('a', 11)) === 'b' && srv(rep('a', 11), 'b') === 'a');
// แมตช์พอยต์
d = L.derive({ log: rep('a', 22) + rep('a', 10), bestOf: 5 });
t('match point', d.matchPoint === 'a' && d.gamePoint === 'a');
// เกมตัดสินเปลี่ยนแดนที่ 5
const two = rep('a', 22) + rep('b', 22); // 2–2
d = L.derive({ log: two + 'aaaa', bestOf: 5 }); t('deciding 4 no change', !d.changeEnds);
d = L.derive({ log: two + 'aaaaa', bestOf: 5 }); t('deciding 5 change', d.changeEnds && d.cur.join() === '5,0');
d = L.derive({ log: two + 'aaaaab', bestOf: 5 }); t('deciding after 5 no change', !d.changeEnds);
d = L.derive({ log: two + 'aaaaabbbbb', bestOf: 5 }); t('second side reaching 5 no change', !d.changeEnds);
d = L.derive({ log: rep('a', 5), bestOf: 5 }); t('non-deciding 5 no change', !d.changeEnds);
// undo
t('undo', L.undo({ log: 'ab' }).log === 'a' && L.undo({ log: '' }).log === '');
// normalize
const nl = L.normalizeLive({ log: 'abxz<b', bestOf: 8, first: 'c', draw: 2, match: 'g0m1' });
t('normalize', nl.log === 'abb' && nl.bestOf === 5 && nl.first === undefined && nl.draw === 2 && L.hasMatch({ ...nl, a: '0-1', b: '1-1' }));
const nine = L.normalizeLive({ bestOf: 9, log: rep('a', 44) });
t('best of nine needs five wins', !L.derive(nine).finished && L.finalScore({ ...nine, log: rep('a',55) }).sa === 5);
const boundary = { bestOf: 3, log: rep('a',11), swap: false };
const swapped = L.normalizeLive(L.confirmEnds(boundary));
t('confirm once across refresh', swapped.swap && !L.awaitingEnds(swapped) && L.confirmEnds(swapped) === swapped);
const returned = L.undo(L.addPoint(swapped,'b'));
t('undo first rally keeps confirmed sides', returned.swap && !L.awaitingEnds(returned));
const before = L.undo(returned);
t('undo game point restores original sides', !before.swap && L.awaitingEnds(L.addPoint(before,'a')));
const deciding = L.confirmEnds({ ...swapped, log: swapped.log + rep('b',11) + rep('a',5) });
t('deciding switch', !deciding.swap && L.undo(deciding).swap && !L.awaitingEnds(deciding));
t('saved match is locked', L.undo({saved:true, log:'aaa'}).log === 'aaa');
// สุ่มทั้งคู่ 2000 ครั้ง: แต้มรวมตรง, เกมที่จบถูกกติกา
for (let s = 1; s <= 2000; s++) {
  let x = s, log = '';
  for (let i = 0; i < 200; i++) { x = (x * 1103515245 + 12345) % 2147483648; log += x % 3 ? 'a' : 'b'; }
  const r = L.derive({ log, bestOf: 5, first: 'a' });
  const ok = r.games.every(([p, q]) => Math.max(p, q) >= 11 && Math.abs(p - q) >= 2 && (Math.max(p, q) === 11 || Math.abs(p - q) === 2));
  t('random games valid', ok && r.finished);
}
// ใบบันทึกคะแนน: เวลาเริ่ม (t0) = แต้มแรก, ย้อนจนว่างแล้วเริ่มใหม่ = เวลาใหม่
{
  let l = L.addPoint({ bestOf: 3, log: '' }, 'a');
  t('t0 set on first point', typeof l.t0 === 'number');
  const t0 = l.t0; l = { ...L.addPoint(l, 'b') };
  t('t0 kept', l.t0 === t0);
  l = L.undo(L.undo(l)); l = L.addPoint({ ...l, t0: 1 }, 'a');
  t('t0 reset after full undo', l.t0 !== 1);
  t('normalizeLive keeps t0', L.normalizeLive({ t0: 5 }).t0 === 5);
  const log = rep('a', 11) + rep('b', 11) + rep('a', 11);
  const sh = L.normalizeSheet({ log, first: 'b', court: 'โต๊ะ 3', t0: 1, t1: 2, x: 'junk' });
  t('normalizeSheet', sh && sh.log === log && sh.first === 'b' && sh.court === 'โต๊ะ 3' && !('x' in sh));
  t('normalizeSheet rejects bad', L.normalizeSheet({ log: 'abc' }) === null && L.normalizeSheet(null) === null && L.normalizeSheet({ log: '' }) === null);
  const g = L.sheetGames(sh, 3, 2, 1);
  t('sheetGames', g && g.map((x) => x.join('-')).join() === '11-0,0-11,11-0');
  t('sheetGames mismatch (แก้ผลมือ) = null', L.sheetGames(sh, 3, 1, 2) === null && L.sheetGames(sh, 5, 2, 1) === null);
  t('sheetOf', JSON.stringify(L.sheetOf({ log: 'ab', first: 'a', t0: 9, an: 'x' })) === JSON.stringify({ log: 'ab', first: 'a', t0: 9 }));
}
console.log(`${n - bad}/${n} ผ่าน`);
process.exit(bad ? 1 : 0);
