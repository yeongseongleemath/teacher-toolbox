/*
 * 배점 계산 로직 (화면과 무관한 순수 함수)
 *
 * 모든 점수는 "0.1점 = 1"인 정수로 다룬다. 소수 덧셈을 하지 않으므로
 * 부동소수점 오차가 생기지 않는다. (예: 4.5점 → 45)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Allocator = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = { sel: 100, ess: 30, total: 10000 };
  const METHODS = ['equal', 'rising', 'random'];
  const UNIT_NAME = { 10: '정수', 5: '0.5점', 1: '0.1점' };

  /* ---------- 숫자 변환 ---------- */

  // "4.5" → 45. 소수 둘째 자리 이하나 숫자가 아닌 값은 null
  function parseScore(text) {
    const m = /^(\d{1,5})(?:\.(\d)?0*)?$/.exec(String(text).trim());
    return m ? Number(m[1]) * 10 + Number(m[2] || 0) : null;
  }

  function parseCount(text) {
    const s = String(text).trim();
    return /^\d{1,4}$/.test(s) ? Number(s) : null;
  }

  // 45 → "4.5", 50 → "5" (fixed가 참이면 "5.0")
  function format(value, fixed) {
    const whole = Math.floor(value / 10);
    const tenth = value % 10;
    return tenth || fixed ? whole + '.' + tenth : String(whole);
  }

  /* ---------- 난이도 기본값: 0 하, 1 중, 2 상 ---------- */

  function autoLevel(group, index, count) {
    if (group === 'ess') return 2;
    const pos = (index + 0.5) / count;
    return pos < 0.3 ? 0 : pos < 0.7 ? 1 : 2;
  }

  function levelOf(group, items, index, count) {
    const it = items[index];
    return it && it.level != null ? it.level : autoLevel(group, index, count);
  }

  /* ---------- 난수 (시드 고정) ---------- */

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- 배분 방식. 단위는 step의 배수, 반환 합은 항상 sum ---------- */

  // 남는 몫은 뒤쪽(어려운) 문항부터 하나씩
  function spreadEqual(n, sum) {
    const base = Math.floor(sum / n);
    const extra = sum - base * n;
    return Array.from({ length: n }, (_, i) => base + (i >= n - extra ? 1 : 0));
  }

  // 평균을 중심으로 lo~hi 안에서 가장 넓게 벌린 등차 배열을 정수로 반올림
  function spreadRising(n, sum, lo, hi) {
    if (n === 1) return [sum];
    const half = Math.min(sum - lo * n, hi * n - sum);
    const den = n * (n - 1);
    const num = Array.from({ length: n }, (_, i) => (sum - half) * (n - 1) + 2 * half * i);
    const out = num.map((x) => Math.floor(x / den));
    let left = sum - out.reduce((a, b) => a + b, 0);
    num
      .map((x, i) => ({ i, rest: x % den }))
      .sort((a, b) => b.rest - a.rest || b.i - a.i)
      .forEach(({ i }) => {
        if (left > 0) { out[i] += 1; left -= 1; }
      });
    return out;
  }

  function spreadRandom(n, sum, lo, hi, rand) {
    const out = spreadEqual(n, sum);
    if (n > 1) {
      for (let k = 0; k < n * 6; k++) {
        const i = Math.floor(rand() * n);
        const j = (i + 1 + Math.floor(rand() * (n - 1))) % n;
        const pair = out[i] + out[j];
        const a = Math.max(lo, pair - hi);
        const b = Math.min(hi, pair - lo);
        out[i] = a + Math.floor(rand() * (b - a + 1));
        out[j] = pair - out[i];
      }
    }
    return out.sort((a, b) => a - b);
  }

  // 기존 값을 최대한 유지하면서 차이만 한 단위씩 나눠 맞춘다
  function nudge(values, sum, lo, hi) {
    if (values.some((v) => !Number.isInteger(v) || v < lo || v > hi)) return null;
    const out = values.slice();
    let diff = sum - out.reduce((a, b) => a + b, 0);
    while (diff !== 0) {
      let moved = false;
      for (let i = out.length - 1; i >= 0 && diff !== 0; i--) {
        const next = out[i] + Math.sign(diff);
        if (next < lo || next > hi) continue;
        out[i] = next;
        diff -= Math.sign(diff);
        moved = true;
      }
      if (!moved) return null;
    }
    return out;
  }

  /* ---------- 조건 검사 ---------- */

  function fail(message, fixes) {
    return { ok: false, message, fixes: fixes || [] };
  }

  function pt(v) {
    return format(v) + '점';
  }

  function essayTotal(cfg) {
    if (!cfg.nEss) return 0;
    if (cfg.essMode !== 'pct') return cfg.essVal;
    return Math.round((cfg.total * cfg.essVal) / (1000 * cfg.unit)) * cfg.unit;
  }

  function prepare(cfg) {
    const { total, nSel, nEss, unit } = cfg;
    if (nSel == null) return fail('선택형 문항 수를 0 이상의 정수로 넣어 주세요.');
    if (nEss == null) return fail('서술형 문항 수를 0 이상의 정수로 넣어 주세요.');
    if (nSel > LIMITS.sel) return fail(`선택형은 ${LIMITS.sel}문항까지 만들 수 있어요.`, [{ label: `선택형 ${LIMITS.sel}문항으로`, patch: { nSel: LIMITS.sel } }]);
    if (nEss > LIMITS.ess) return fail(`서술형은 ${LIMITS.ess}문항까지 만들 수 있어요.`, [{ label: `서술형 ${LIMITS.ess}문항으로`, patch: { nEss: LIMITS.ess } }]);
    if (nSel + nEss === 0) return fail('문항이 하나도 없어요. 선택형이나 서술형 문항 수를 1 이상으로 넣어 주세요.');
    if (!total) return fail('총점을 0보다 큰 수로 넣어 주세요. 소수는 첫째 자리까지 쓸 수 있어요.', [{ label: '총점 100점으로', patch: { total: 1000 } }]);
    if (total > LIMITS.total) return fail(`총점은 ${pt(LIMITS.total)}까지 넣을 수 있어요.`);
    if (total % unit) {
      return fail(`총점 ${pt(total)}은 배점 단위(${UNIT_NAME[unit]})로 나누어떨어지지 않아요. 단위를 더 잘게 바꾸거나 총점을 고쳐 주세요.`, unitFixes(unit));
    }
    if (nEss && cfg.essVal == null) return fail(`서술형 ${cfg.essMode === 'pct' ? '비율' : '총점'}을 넣어 주세요. 소수는 첫째 자리까지 쓸 수 있어요.`);

    const essT = essayTotal(cfg);
    if (essT > total) return fail(`서술형 총점 ${pt(essT)}이 전체 총점 ${pt(total)}보다 커요. 서술형 총점을 줄여 주세요.`, essayFixes(cfg));
    if (!nSel) {
      if (essT !== total) {
        return fail(`선택형이 0문항이라 서술형 총점이 전체 총점과 같아야 해요. 지금은 ${pt(essT)} / ${pt(total)}이에요.`, [{ label: `서술형 총점 ${pt(total)}으로`, patch: { essMode: 'pt', essVal: total } }]);
      }
      return { ok: true, selT: 0, essT, lo: 1, hi: 1 };
    }

    if (cfg.min == null || cfg.max == null) return fail('선택형 최소·최대 배점을 모두 넣어 주세요. 소수는 첫째 자리까지 쓸 수 있어요.');
    if (cfg.min === 0) return fail('최소 배점은 0보다 커야 해요.', [{ label: `최소 ${pt(unit)}으로`, patch: { min: unit } }]);
    if (cfg.min > cfg.max) return fail(`최소 배점(${pt(cfg.min)})이 최대 배점(${pt(cfg.max)})보다 커요.`, [{ label: '두 값 서로 바꾸기', patch: { min: cfg.max, max: cfg.min } }]);
    const lo = Math.ceil(cfg.min / unit);
    const hi = Math.floor(cfg.max / unit);
    if (lo > hi) return fail(`${pt(cfg.min)}~${pt(cfg.max)} 사이에는 배점 단위(${UNIT_NAME[unit]})에 맞는 점수가 없어요. 범위를 넓히거나 단위를 더 잘게 바꿔 주세요.`, unitFixes(unit));
    return { ok: true, selT: total - essT, essT, lo, hi };
  }

  function unitFixes(unit) {
    return [5, 1].filter((u) => u < unit).map((u) => ({ label: `배점 단위 ${UNIT_NAME[u]}으로`, patch: { unit: u } }));
  }

  // 선택형이 최소~최대 범위에 들어가도록 만드는, 지금 값과 가장 가까운 서술형 총점
  function essayFixes(cfg, lockedSum, freeCount) {
    if (!cfg.nEss || cfg.min == null || cfg.max == null) return [];
    const u = cfg.unit;
    const L = lockedSum || 0;
    const f = freeCount == null ? cfg.nSel : freeCount;
    const low = Math.max(cfg.nEss * u, cfg.total - L - f * Math.floor(cfg.max / u) * u);
    const high = cfg.total - L - f * Math.ceil(cfg.min / u) * u;
    if (low > high) return [];
    const v = Math.min(Math.max(essayTotal(cfg), low), high);
    return [{ label: `서술형 총점 ${pt(v)}으로`, patch: { essMode: 'pt', essVal: v } }];
  }

  /* ---------- 영역(선택형/서술형) 하나 배분 ---------- */

  function allocateGroup(group, cfg, items, prep, keep) {
    const isSel = group === 'sel';
    const n = isSel ? cfg.nSel : cfg.nEss;
    const target = isSel ? prep.selT : prep.essT;
    const name = isSel ? '선택형' : '서술형';
    const u = cfg.unit;
    const scores = new Array(n).fill(null);
    const free = [];
    let locked = 0;
    for (let i = 0; i < n; i++) {
      const it = items[i];
      if (it && it.locked && it.score != null) { scores[i] = it.score; locked += it.score; }
      else free.push(i);
    }
    if (!n) return { ok: true, scores };

    const f = free.length;
    const nLocked = n - f;
    const rest = target - locked;
    const unlock = nLocked ? [{ label: `${name} 잠금 모두 해제`, unlock: group }] : [];

    if (!f) {
      if (rest === 0) return { ok: true, scores };
      return fail(`${name}이 모두 잠겨 있는데 합계가 ${pt(locked)}이라 ${name} 총점 ${pt(target)}과 ${pt(Math.abs(rest))} 차이가 나요. 한 문항 이상 잠금을 풀어 주세요.`, unlock);
    }
    if (rest < 0) {
      return fail(`잠근 ${name} 배점의 합(${pt(locked)})이 ${name} 총점 ${pt(target)}을 넘었어요. 잠근 배점을 줄이거나 잠금을 풀어 주세요.`, unlock.concat(isSel ? essayFixes(cfg, locked, f) : []));
    }
    if (rest % u) {
      return fail(`잠근 문항을 뺀 ${name} 점수 ${pt(rest)}은 배점 단위(${UNIT_NAME[u]})로 나누어떨어지지 않아요. 단위를 더 잘게 바꾸거나 잠근 배점·서술형 총점을 고쳐 주세요.`, unitFixes(u).concat(unlock));
    }

    const sum = rest / u;
    const who = nLocked ? `잠그지 않은 ${name} ${f}문항` : `${name} ${f}문항`;
    let lo = prep.lo;
    let hi = prep.hi;
    if (isSel) {
      if (sum < lo * f) {
        const fixes = [];
        const lower = Math.floor(sum / f) * u;
        if (lower > 0) fixes.push({ label: `최소 배점 ${pt(lower)}으로`, patch: { min: lower } });
        if (!nLocked) fixes.push({ label: `선택형 ${Math.floor(sum / lo)}문항으로`, patch: { nSel: Math.floor(sum / lo) } });
        return fail(`${who}에 최소 ${pt(lo * u)}씩만 줘도 ${pt(lo * f * u)}이 필요한데, 나눌 수 있는 점수는 ${pt(rest)}이에요. 최소 배점이나 문항 수를 줄여 주세요.`, fixes.concat(essayFixes(cfg, locked, f), unlock));
      }
      if (sum > hi * f) {
        const fixes = [{ label: `최대 배점 ${pt(Math.ceil(sum / f) * u)}으로`, patch: { max: Math.ceil(sum / f) * u } }];
        if (!nLocked) fixes.push({ label: `선택형 ${Math.ceil(sum / hi)}문항으로`, patch: { nSel: Math.ceil(sum / hi) } });
        return fail(`${who}에 최대 ${pt(hi * u)}씩 줘도 ${pt(hi * f * u)}이라 ${pt(rest)}을 채울 수 없어요. 최대 배점이나 문항 수를 늘려 주세요.`, fixes.concat(essayFixes(cfg, locked, f), unlock));
      }
    } else {
      if (sum < f) {
        return fail(`${who}에 나눌 점수가 ${pt(rest)}뿐이라 한 문항에 ${pt(u)}씩도 줄 수 없어요. 서술형 총점을 늘리거나 문항 수를 줄여 주세요.`, essayFixes(cfg).concat(unlock));
      }
      // 서술형은 최소·최대 입력이 없으므로 평균의 ±20% 안에서 벌린다
      lo = Math.max(1, Math.floor((8 * sum) / (10 * f)));
      hi = Math.ceil((12 * sum) / (10 * f));
    }

    const kept = keep ? nudge(free.map((i) => (items[i] && items[i].score != null ? items[i].score / u : NaN)), sum, lo, hi) : null;
    if (kept) {
      free.forEach((i, k) => { scores[i] = kept[k] * u; });
      return { ok: true, scores };
    }

    const rand = rng(cfg.seed + (isSel ? 0 : 7919));
    const order = free
      .map((i) => ({ i, level: levelOf(group, items, i, n), tie: cfg.method === 'random' ? rand() : i }))
      .sort((a, b) => a.level - b.level || a.tie - b.tie);
    const values = cfg.method === 'equal' ? spreadEqual(f, sum)
      : cfg.method === 'rising' ? spreadRising(f, sum, lo, hi)
        : spreadRandom(f, sum, lo, hi, rand);
    order.forEach(({ i }, k) => { scores[i] = values[k] * u; });
    return { ok: true, scores };
  }

  /* ---------- 공개 함수 ---------- */

  function solveOnce(cfg, items, keep) {
    const prep = prepare(cfg);
    if (!prep.ok) return prep;
    const sel = allocateGroup('sel', cfg, items.sel, prep, keep);
    if (!sel.ok) return sel;
    const ess = allocateGroup('ess', cfg, items.ess, prep, keep);
    if (!ess.ok) return ess;
    return { ok: true, sel: sel.scores, ess: ess.scores, selT: prep.selT, essT: prep.essT };
  }

  function applyFix(cfg, items, fix) {
    const clear = (list, on) => (on ? list.map((it) => Object.assign({}, it, { locked: false })) : list);
    return {
      cfg: Object.assign({}, cfg, fix.patch),
      items: { sel: clear(items.sel, fix.unlock === 'sel'), ess: clear(items.ess, fix.unlock === 'ess') },
    };
  }

  // 실패하면 원인(message)과, 적용하면 실제로 풀리는 조정안(fixes)만 돌려준다
  function solve(cfg, items, keep) {
    const res = solveOnce(cfg, items, keep);
    if (!res.ok) {
      res.fixes = res.fixes.filter((fix) => {
        const next = applyFix(cfg, items, fix);
        return solveOnce(next.cfg, next.items).ok;
      }).slice(0, 3);
    }
    return res;
  }

  // 현재 배점이 조건을 이미 만족하는지 (잠금만 바꿨을 때 재계산을 피하려고 쓴다)
  function isSatisfied(cfg, items) {
    const prep = prepare(cfg);
    if (!prep.ok) return false;
    const check = (list, n, target, lo, hi) => {
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const it = list[i];
        if (!it || it.score == null) return false;
        if (!it.locked && (it.score % cfg.unit || it.score < lo * cfg.unit || it.score > hi * cfg.unit)) return false;
        sum += it.score;
      }
      return sum === target;
    };
    return check(items.sel, cfg.nSel, prep.selT, prep.lo, prep.hi)
      && check(items.ess, cfg.nEss, prep.essT, 1, Infinity);
  }

  /* ---------- 저장·공유용 문자열 ---------- */

  function cleanArea(text) {
    return String(text).replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 30);
  }

  function packItems(list, n) {
    const rows = Array.from({ length: n }, (_, i) => list[i] || {});
    const areas = {};
    rows.forEach((it, i) => { if (it.area) areas[i] = it.area; });
    return [
      rows.map((it) => (it.score == null ? -1 : it.score)),
      rows.map((it) => (it.locked ? 1 : 0)).join(''),
      rows.map((it) => (it.level == null ? '-' : it.level)).join(''),
      areas,
    ];
  }

  function unpackItems(raw, n) {
    const [scores, locks, levels, areas] = raw;
    if (scores.length !== n) throw new Error('length');
    return scores.map((s, i) => ({
      score: Number.isInteger(s) && s >= 0 && s <= LIMITS.total ? s : null,
      locked: locks[i] === '1' && Number.isInteger(s) && s >= 0 && s <= LIMITS.total,
      level: '012'.includes(levels[i] || '-') ? Number(levels[i]) : null,
      area: typeof areas[i] === 'string' ? cleanArea(areas[i]) : '',
    }));
  }

  function encode(cfg, items) {
    const data = [1, cfg.total, cfg.nSel, cfg.nEss, cfg.essMode === 'pct' ? 1 : 0, cfg.essVal, cfg.min, cfg.max,
      cfg.unit, METHODS.indexOf(cfg.method), cfg.seed, packItems(items.sel, Math.min(cfg.nSel, LIMITS.sel)), packItems(items.ess, Math.min(cfg.nEss, LIMITS.ess))];
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // 형식이 하나라도 어긋나면 null
  function decode(text) {
    try {
      const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
      const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
      const num = (v, max) => {
        if (v === null) return null;
        if (!Number.isInteger(v) || v < 0 || v > max) throw new Error('range');
        return v;
      };
      if (d[0] !== 1 || ![10, 5, 1].includes(d[8]) || !METHODS[d[9]]) return null;
      const cfg = {
        total: num(d[1], 999999), nSel: num(d[2], 9999), nEss: num(d[3], 9999),
        essMode: d[4] === 1 ? 'pct' : 'pt', essVal: num(d[5], 999999), min: num(d[6], 999999), max: num(d[7], 999999),
        unit: d[8], method: METHODS[d[9]], seed: num(d[10], 4294967295) || 0,
      };
      return { cfg, items: { sel: unpackItems(d[11], Math.min(cfg.nSel, LIMITS.sel)), ess: unpackItems(d[12], Math.min(cfg.nEss, LIMITS.ess)) } };
    } catch (e) {
      return null;
    }
  }

  return { LIMITS, parseScore, parseCount, format, levelOf, essayTotal, solve, applyFix, isSatisfied, cleanArea, encode, decode };
});
