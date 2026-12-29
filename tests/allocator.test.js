// 실행: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../js/allocator.js');

const base = { total: 1000, nSel: 20, nEss: 0, essMode: 'pt', essVal: 200, min: 30, max: 70, unit: 10, method: 'rising', seed: 1 };
const conf = (p) => ({ ...base, ...p });
const none = () => ({ sel: [], ess: [] });
const add = (list) => list.reduce((a, b) => a + b, 0);
const lock = (entries, n) => Array.from({ length: n }, (_, i) => (i in entries ? { score: entries[i], locked: true } : { score: null, locked: false }));

function check(cfg, items = none()) {
  const r = A.solve(cfg, items);
  assert.ok(r.ok, r.message);
  assert.equal(r.sel.length, cfg.nSel);
  assert.equal(r.ess.length, cfg.nEss);
  const all = r.sel.concat(r.ess);
  assert.equal(add(all), cfg.total);
  // 화면에 보이는 글자를 다시 읽어 더해도 총점과 같아야 한다
  assert.equal(add(all.map((v) => A.parseScore(A.format(v, cfg.unit !== 10)))), cfg.total);
  r.sel.forEach((v, i) => {
    if (items.sel[i]?.locked) return assert.equal(v, items.sel[i].score);
    assert.ok(Number.isInteger(v) && v % cfg.unit === 0 && v >= cfg.min && v <= cfg.max, `${i + 1}번 ${v}`);
  });
  r.ess.forEach((v) => assert.ok(v > 0 && v % cfg.unit === 0));
  return r;
}

const CASES = {
  정수: [
    { nSel: 20 },
    { nSel: 18, nEss: 2, min: 30, max: 60 },
    { nSel: 33, min: 20, max: 40 },
    { nSel: 7, total: 500, min: 50, max: 90 },
  ],
  '0.5': [
    { unit: 5, nSel: 23, min: 25, max: 60 },
    { unit: 5, nSel: 17, nEss: 3, essVal: 355, min: 20, max: 55 },
    { unit: 5, nSel: 13, total: 705, min: 35, max: 75 },
  ],
  '0.1': [
    { unit: 1, nSel: 20, nEss: 3, essVal: 300, min: 25, max: 45 },
    { unit: 1, nSel: 27, min: 21, max: 53 },
    { unit: 1, nSel: 19, nEss: 4, essMode: 'pct', essVal: 333, total: 997, min: 20, max: 50 },
    { unit: 1, nSel: 30, total: 1000, min: 33, max: 34 },
  ],
};
for (const [unit, list] of Object.entries(CASES)) {
  for (const p of list) {
    for (const method of ['equal', 'rising', 'random']) {
      test(`합계 정확성 ${unit}단위 ${JSON.stringify(p)} ${method}`, () => check(conf({ ...p, method })));
    }
  }
}

test('임의 조건 20,000건: 성공이면 합계·범위 정확, 실패면 안내 문구가 있고 조정안이 실제로 풀린다', () => {
  let s = 12345;
  const r = (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return Math.floor((s / 4294967296) * n); };
  let solved = 0;
  let failed = 0;
  for (let k = 0; k < 20000; k++) {
    const cfg = conf({
      total: r(4) ? 1000 : r(1500), nSel: r(45), nEss: r(6), essMode: r(3) ? 'pt' : 'pct', essVal: r(500),
      min: r(60), max: 20 + r(80), unit: [10, 5, 1][r(3)], method: ['equal', 'rising', 'random'][r(3)], seed: s,
    });
    const items = none();
    if (r(2) && cfg.nSel) items.sel = lock({ [r(cfg.nSel)]: 1 + r(90), [r(cfg.nSel)]: 10 * (1 + r(9)) }, cfg.nSel);
    const res = A.solve(cfg, items);
    if (res.ok) { solved++; check(cfg, items); continue; }
    failed++;
    assert.match(res.message, /[가-힣]/);
    assert.doesNotMatch(res.message, /NaN|undefined|null|Infinity/);
    for (const fix of res.fixes) {
      const next = A.applyFix(cfg, items, fix);
      assert.ok(A.solve(next.cfg, next.items).ok, fix.label);
    }
  }
  assert.ok(solved > 2000 && failed > 2000, `${solved}/${failed}`);
});

test('불가능 조건은 원인과 조정안을 알려 준다', () => {
  const low = A.solve(conf({ nSel: 40 }), none());
  assert.equal(low.ok, false);
  assert.match(low.message, /40문항.*최소 3점.*120점.*100점/);
  assert.ok(low.fixes.length);
  const high = A.solve(conf({ nSel: 10 }), none());
  assert.match(high.message, /최대 7점.*70점.*100점/);
  assert.match(A.solve(conf({ min: 80 }), none()).message, /최소 배점.*최대 배점/);
  assert.match(A.solve(conf({ nEss: 2, essVal: 1200 }), none()).message, /서술형 총점/);
  assert.match(A.solve(conf({ total: 1005 }), none()).message, /나누어떨어지지/);
  assert.match(A.solve(conf({ nSel: 0 }), none()).message, /하나도 없어요/);
  assert.match(A.solve(conf({ nSel: null }), none()).message, /선택형 문항 수/);
});

test('잠근 문항은 다시 뽑아도 유지되고 총점이 맞는다', () => {
  const items = { sel: lock({ 2: 80, 9: 45, 19: 65 }, 20), ess: [] };
  const seen = new Set();
  for (let seed = 1; seed <= 200; seed++) {
    seen.add(check(conf({ method: 'random', unit: 5, seed }), items).sel.join());
  }
  assert.ok(seen.size > 150);
});

test('모두 잠겼는데 합계가 다르면 잠금 해제를 권한다', () => {
  const items = { sel: lock({ 0: 40, 1: 40 }, 2), ess: [] };
  const r = A.solve(conf({ nSel: 2, total: 100, min: 10, max: 90 }), items);
  assert.match(r.message, /모두 잠겨/);
  assert.equal(r.fixes[0].unlock, 'sel');
});

test('난이도 상승형은 난이도·번호 순으로 배점이 줄지 않는다', () => {
  const r = check(conf({ unit: 1, nSel: 23, min: 20, max: 70 }));
  r.sel.forEach((v, i) => assert.ok(!i || v >= r.sel[i - 1]));
  const items = { sel: Array.from({ length: 20 }, (_, i) => ({ score: null, locked: false, level: i === 0 ? 2 : null })), ess: [] };
  const moved = check(conf({}), items);
  assert.ok(moved.sel[0] > moved.sel[1]);
});

test('직접 수정(keep)은 다른 문항을 차이만큼만 움직인다', () => {
  const cfg = conf({ method: 'random', seed: 5 });
  const before = check(cfg).sel;
  const items = { sel: before.map((score) => ({ score, locked: false })), ess: [] };
  items.sel[4] = { score: before[4] + 20, locked: true };
  const after = A.solve(cfg, items, true).sel;
  assert.equal(add(after), 1000);
  assert.equal(after.filter((v, i) => i !== 4 && v !== before[i]).length, 2);
});

test('저장 문자열은 왕복해도 같고, 망가진 문자열은 null', () => {
  const cfg = conf({ nEss: 2, essMode: 'pct', essVal: 200, unit: 1 });
  const item = (score, locked, level, area) => ({ score, locked, level, area });
  const items = { sel: Array.from({ length: 20 }, (_, i) => item(40, i === 3, i % 4 ? null : 1, i ? '' : '수와 연산 <b>')), ess: [item(100, false, null, ''), item(100, true, 0, '함수')] };
  const text = A.encode(cfg, items);
  assert.match(text, /^[\w-]+$/);
  assert.deepEqual(A.decode(text), { cfg, items });
  for (const nSel of [null, 150]) assert.equal(A.decode(A.encode({ ...cfg, nSel }, items)).cfg.nSel, nSel);
  for (const bad of ['', '!!!', text.slice(0, -9), btoa('[1]'), btoa('{}'), btoa('null')]) assert.equal(A.decode(bad), null);
});

test('숫자 읽기', () => {
  assert.equal(A.parseScore('4.5'), 45);
  assert.equal(A.parseScore('4.50'), 45);
  assert.equal(A.parseScore('100'), 1000);
  for (const bad of ['', '-3', '4.55', 'abc', '1e3']) assert.equal(A.parseScore(bad), null);
});
