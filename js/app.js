/* 화면 연결: 입력 → 계산(allocator.js) → 표 갱신 → 저장 */
(function () {
  'use strict';

  const A = window.Allocator;
  const $ = (id) => document.getElementById(id);
  const STORE_KEY = 'teacher-toolbox.score-allocator';
  const LEVELS = ['하', '중', '상'];
  const GROUPS = ['sel', 'ess'];

  const base = { total: 1000, essMode: 'pt', essVal: 200, method: 'rising', seed: 1 };
  const PRESETS = [
    { nSel: 20, nEss: 0, min: 30, max: 70, unit: 10 },
    { nSel: 18, nEss: 2, min: 30, max: 60, unit: 10 },
    { nSel: 20, nEss: 3, essVal: 300, min: 25, max: 45, unit: 1 },
  ].map((p) => Object.assign({}, base, p));

  let cfg;
  let items;
  let result;
  const rowEls = { sel: [], ess: [] };

  const countOf = (group) => (group === 'sel' ? cfg.nSel : cfg.nEss);
  const newItem = () => ({ score: null, locked: false, level: null, area: '' });
  const clone = (v) => JSON.parse(JSON.stringify(v));

  /* ---------- 상태 갱신 ---------- */

  function fillItems() {
    GROUPS.forEach((g) => {
      const n = Math.min(countOf(g) || 0, A.LIMITS[g]);
      while (items[g].length < n) items[g].push(newItem());
    });
  }

  // mode: 'solve' 새로 배분 / 'keep' 나머지 배점을 되도록 유지 / 'check' 이미 맞으면 그대로
  function update(mode) {
    fillItems();
    if (mode === 'check' && A.isSatisfied(cfg, items)) {
      result = { ok: true };
    } else {
      result = A.solve(cfg, items, mode !== 'solve' && cfg.method === 'random');
      GROUPS.forEach((g) => items[g].forEach((it, i) => {
        if (result.ok && i < countOf(g)) it.score = result[g][i];
        else if (!it.locked) it.score = null;
      }));
    }
    render();
    save();
  }

  function load(state) {
    cfg = clone(state.cfg);
    items = clone(state.items);
    writeInputs();
    update('check');
  }

  const snapshot = () => clone({ cfg, items });

  function save() {
    try {
      localStorage.setItem(STORE_KEY, A.encode(cfg, items));
      $('saved').textContent = '이 브라우저에만 저장돼요 · 다른 기기 이동은 링크 복사';
    } catch (e) {
      $('saved').textContent = '이 브라우저에서는 자동 저장이 꺼져 있어요 · 링크 복사로 보관하세요';
    }
  }

  function readSaved() {
    try {
      const text = localStorage.getItem(STORE_KEY);
      return text ? A.decode(text) : null;
    } catch (e) {
      return null;
    }
  }

  /* ---------- 그리기 ---------- */

  function writeInputs() {
    const show = (v) => (v == null ? '' : A.format(v));
    $('nSel').value = cfg.nSel == null ? '' : cfg.nSel;
    $('nEss').value = cfg.nEss == null ? '' : cfg.nEss;
    ['total', 'essVal', 'min', 'max'].forEach((k) => { $(k).value = show(cfg[k]); });
    $('essMode').value = cfg.essMode;
  }

  function numberLabel(group, i) {
    return group === 'sel' ? String(i + 1) : '서술 ' + (i + 1);
  }

  function makeRow(group, i) {
    const tr = document.createElement('tr');
    if (group === 'ess' && i === 0) tr.className = 'group-start';
    const name = group === 'sel' ? `${i + 1}번` : `서술형 ${i + 1}번`;
    const cell = (cls, child, tag) => {
      const td = document.createElement(tag || 'td');
      td.className = cls;
      td.append(child);
      tr.append(td);
    };
    const control = (tag, type, label) => {
      const el = document.createElement(tag);
      if (type) el.type = type;
      el.setAttribute('aria-label', `${name} ${label}`);
      return el;
    };

    const level = control('select', '', '난이도');
    LEVELS.forEach((text, v) => level.add(new Option(text, v)));
    const area = control('input', 'text', '영역');
    area.placeholder = '–';
    area.maxLength = 30;
    const score = control('input', 'text', '배점');
    score.inputMode = 'decimal';
    score.autocomplete = 'off';
    score.placeholder = '–';
    const lock = control('input', 'checkbox', '잠금');

    const no = document.createTextNode(numberLabel(group, i));
    cell('c-no', no, 'th');
    tr.firstChild.scope = 'row';
    cell('c-type', group === 'sel' ? '선택형' : '서술형');
    cell('c-level', level);
    cell('c-area', area);
    cell('c-score', score);
    cell('c-lock', lock);

    level.addEventListener('change', () => {
      items[group][i].level = Number(level.value);
      // 균등·상승형은 난이도 순서를 배점에 반영하고, 뽑아 둔 배점은 건드리지 않는다
      update(cfg.method === 'random' ? 'check' : 'solve');
    });
    area.addEventListener('input', () => {
      items[group][i].area = A.cleanArea(area.value);
      save();
    });
    score.addEventListener('focus', () => score.select());
    score.addEventListener('change', () => editScore(group, i, score.value));
    lock.addEventListener('change', () => {
      const it = items[group][i];
      if (lock.checked && it.score == null) {
        lock.checked = false;
        toast('배점이 비어 있는 문항은 잠글 수 없어요. 배점을 먼저 넣어 주세요.');
        return;
      }
      it.locked = lock.checked;
      update('check');
    });
    [score, area].forEach((el) => el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      const all = rowEls.sel.concat(rowEls.ess).filter((r) => r.tr.isConnected);
      const next = all[all.findIndex((r) => r.tr === tr) + 1];
      if (next) next[el === score ? 'score' : 'area'].focus();
      else el.blur();
    }));
    return { tr, level, area, score, lock };
  }

  function editScore(group, i, text) {
    const it = items[group][i];
    const value = A.parseScore(text);
    if (text.trim() === '') {
      it.locked = false;
      update('solve');
    } else if (!value || value > A.LIMITS.total) {
      toast('배점은 0보다 큰 수로, 소수는 첫째 자리까지 넣어 주세요.');
      render();
    } else if (value !== it.score) {
      it.score = value;
      it.locked = true;
      update('keep');
    } else {
      render();
    }
  }

  function render() {
    const fixed = cfg.unit !== 10;
    const body = $('rows');

    // 줄 수가 바뀔 때만 다시 붙여 입력 중인 칸의 포커스를 지킨다
    const wanted = [];
    GROUPS.forEach((g) => {
      const n = Math.min(countOf(g) || 0, A.LIMITS[g]);
      while (rowEls[g].length < n) rowEls[g].push(makeRow(g, rowEls[g].length));
      for (let i = 0; i < n; i++) wanted.push(rowEls[g][i].tr);
    });
    if (wanted.length !== body.children.length || wanted.some((tr, i) => body.children[i] !== tr)) {
      body.replaceChildren(...wanted);
    }

    let sum = 0;
    let lockedCount = 0;
    const outside = [];
    GROUPS.forEach((g) => {
      const n = Math.min(countOf(g) || 0, A.LIMITS[g]);
      for (let i = 0; i < n; i++) {
        const it = items[g][i];
        const el = rowEls[g][i];
        el.level.value = A.levelOf(g, items[g], i, n);
        if (el.area.value !== it.area) el.area.value = it.area;
        el.score.value = it.score == null ? '' : A.format(it.score, fixed);
        el.lock.checked = it.locked;
        el.tr.classList.toggle('locked', it.locked);
        sum += it.score || 0;
        if (it.locked) {
          lockedCount += 1;
          if (g === 'sel' && (it.score < cfg.min || it.score > cfg.max)) outside.push(`${i + 1}번`);
        }
      }
    });

    const sumEl = $('sum');
    const totalText = cfg.total == null ? '–' : A.format(cfg.total);
    sumEl.textContent = result.ok ? `합계 ${A.format(sum, fixed)} / ${totalText}점 ✓` : '조건을 확인해 주세요';
    sumEl.className = 'sum ' + (result.ok ? 'ok' : 'bad');
    $('tableSum').textContent = result.ok ? A.format(sum, fixed) : '–';

    const parts = [];
    const essT = result.ok ? A.essayTotal(cfg) : 0;
    if (result.ok && cfg.nSel) parts.push(`선택형 ${cfg.nSel}문항 ${A.format(cfg.total - essT)}점`);
    if (result.ok && cfg.nEss) parts.push(`서술형 ${cfg.nEss}문항 ${A.format(essT)}점`);
    if (result.ok && outside.length) parts.push(`잠근 ${outside.join(', ')}은 최소·최대 범위 밖`);
    $('meta').textContent = parts.join(' · ');

    $('problem').hidden = result.ok;
    if (!result.ok) {
      $('problemText').textContent = result.message;
      $('fixes').replaceChildren(...result.fixes.map((fix) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = fix.label;
        b.addEventListener('click', () => {
          const next = A.applyFix(cfg, items, fix);
          cfg = next.cfg;
          items = next.items;
          writeInputs();
          update('solve');
        });
        return b;
      }));
    }

    ['copyTable', 'csv', 'print'].forEach((id) => { $(id).disabled = !result.ok; });
    $('unlockAll').hidden = !lockedCount;
    $('essVal').disabled = $('essMode').disabled = cfg.nEss === 0;
    $('min').disabled = $('max').disabled = cfg.nSel === 0;
    document.querySelectorAll('[data-unit]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.unit) === cfg.unit));
    document.querySelectorAll('[data-method]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.method === cfg.method));
    document.querySelectorAll('[data-preset]').forEach((b) => {
      const p = PRESETS[b.dataset.preset];
      b.setAttribute('aria-pressed', Object.keys(p).every((k) => k === 'seed' || p[k] === cfg[k]));
    });
  }

  /* ---------- 알림 ---------- */

  let toastTimer;
  function toast(text, action, sticky) {
    clearTimeout(toastTimer);
    $('toastText').textContent = text;
    $('toastAction').hidden = !action;
    if (action) {
      $('toastAction').textContent = action.label;
      $('toastAction').onclick = () => { $('toast').hidden = true; action.run(); };
    }
    $('toast').hidden = false;
    if (!sticky) toastTimer = setTimeout(() => { $('toast').hidden = true; }, action ? 10000 : 3500);
  }
  $('toastClose').addEventListener('click', () => { $('toast').hidden = true; });

  /* ---------- 내보내기 ---------- */

  function tableData() {
    const fixed = cfg.unit !== 10;
    // 영역 글자가 =, +, -, @로 시작하면 엑셀이 수식으로 읽으므로 막는다
    const safe = (s) => (/^\s*[=+\-@]/.test(s) ? "'" + s : s);
    const rows = [['번호', '유형', '난이도', '영역', '배점']];
    let sum = 0;
    GROUPS.forEach((g) => {
      for (let i = 0; i < countOf(g); i++) {
        const it = items[g][i];
        sum += it.score;
        rows.push([numberLabel(g, i), g === 'sel' ? '선택형' : '서술형', LEVELS[A.levelOf(g, items[g], i, countOf(g))], safe(it.area), A.format(it.score, fixed)]);
      }
    });
    rows.push(['합계', '', '', '', A.format(sum, fixed)]);
    return rows;
  }

  function toHtml(rows) {
    const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const numFormat = cfg.unit === 10 ? '' : "mso-number-format:'0.0';";
    const css = 'border:1px solid #000;padding:2px 8px;text-align:center;';
    const body = rows.map((row, r) => {
      const tag = r === 0 ? 'th' : 'td';
      const strong = r === 0 ? 'background:#eeeeee;font-weight:bold;' : r === rows.length - 1 ? 'font-weight:bold;' : '';
      return '<tr>' + row.map((v, c) => `<${tag} style="${css}${strong}${r && c === 4 ? numFormat : ''}">${esc(v)}</${tag}>`).join('') + '</tr>';
    }).join('');
    return `<table border="1" cellspacing="0" style="border-collapse:collapse;font-size:10pt;">${body}</table>`;
  }

  async function copy(text, html) {
    try {
      if (html) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        })]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      return true;
    } catch (e) {
      // 구형 브라우저이거나 https가 아닌 주소일 때
      let done = false;
      const onCopy = (ev) => {
        ev.preventDefault();
        ev.clipboardData.setData('text/plain', text);
        if (html) ev.clipboardData.setData('text/html', html);
        done = true;
      };
      document.addEventListener('copy', onCopy);
      try { document.execCommand('copy'); } catch (err) { done = false; }
      document.removeEventListener('copy', onCopy);
      return done;
    }
  }

  $('copyTable').addEventListener('click', async () => {
    const rows = tableData();
    const ok = await copy(rows.map((r) => r.join('\t')).join('\r\n'), toHtml(rows));
    toast(ok ? '표를 복사했어요. 한글이나 엑셀에서 Ctrl+V로 붙여넣으세요.' : '브라우저가 복사를 막았어요. CSV 다운로드를 이용해 주세요.');
  });

  $('csv').addEventListener('click', () => {
    const quote = (v) => (/[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    const text = '\ufeff' + tableData().map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = '지필고사_배점표.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $('print').addEventListener('click', () => window.print());

  $('copyLink').addEventListener('click', async () => {
    const link = new URL('score-allocator.html', location.href.split(/[?#]/)[0]).href + '#s=' + A.encode(cfg, items);
    const ok = await copy(link);
    toast(ok ? '설정 링크를 복사했어요. 북마크하거나 다른 기기에서 열어 보세요.' : '브라우저가 복사를 막았어요. 주소창 옆 권한 설정을 확인해 주세요.');
  });

  /* ---------- 입력 ---------- */

  ['nSel', 'nEss'].forEach((k) => $(k).addEventListener('input', () => {
    cfg[k] = A.parseCount($(k).value);
    update('solve');
  }));
  ['total', 'essVal', 'min', 'max'].forEach((k) => $(k).addEventListener('input', () => {
    cfg[k] = A.parseScore($(k).value);
    update('solve');
  }));
  $('essMode').addEventListener('change', () => {
    // 점 ↔ %를 바꿔도 서술형 총점은 그대로 유지
    const points = cfg.essVal == null || !cfg.total ? null : A.essayTotal(cfg);
    cfg.essMode = $('essMode').value;
    if (points != null) cfg.essVal = cfg.essMode === 'pct' ? Math.round((points * 1000) / cfg.total) : points;
    writeInputs();
    update('check');
  });
  document.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => {
    cfg.unit = Number(b.dataset.unit);
    update('solve');
  }));
  document.querySelectorAll('[data-method]').forEach((b) => b.addEventListener('click', () => {
    cfg.method = b.dataset.method;
    if (cfg.method === 'random') cfg.seed = Math.floor(Math.random() * 4294967296);
    update('solve');
  }));
  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    const before = snapshot();
    const edited = GROUPS.some((g) => items[g].some((it) => it.locked || it.area || it.level != null));
    load({ cfg: PRESETS[b.dataset.preset], items: { sel: [], ess: [] } });
    if (edited) toast('프리셋으로 새로 시작했어요.', { label: '되돌리기', run: () => load(before) });
    // 터치 기기에서는 키보드가 표를 가리므로 포커스를 옮기지 않는다
    if (matchMedia('(pointer: fine)').matches) focusCount();
  }));
  $('unlockAll').addEventListener('click', () => {
    GROUPS.forEach((g) => items[g].forEach((it) => { it.locked = false; }));
    update('check');
  });

  function focusCount() {
    $('nSel').focus({ preventScroll: true });
    $('nSel').select();
  }

  /* ---------- 시작 ---------- */

  function openLink() {
    const m = /^#s=(.+)$/.exec(location.hash);
    if (!m) return false;
    const shared = A.decode(m[1]);
    // 주소에 남겨 두면 새로고침할 때 고친 내용이 링크 내용으로 되돌아간다
    history.replaceState(null, '', location.pathname + location.search);
    if (!shared) {
      toast('링크가 잘렸거나 잘못되어 열 수 없어요. 링크 전체를 다시 복사해 주세요.', null, true);
      return false;
    }
    const mine = readSaved();
    load(shared);
    if (mine && A.encode(mine.cfg, mine.items) !== A.encode(cfg, items)) {
      toast('링크의 배점표를 열었어요.', { label: '내 배점표로 되돌리기', run: () => load(mine) }, true);
    }
    return true;
  }

  if (!openLink()) load(readSaved() || { cfg: PRESETS[0], items: { sel: [], ess: [] } });
  window.addEventListener('hashchange', openLink);
  focusCount();
})();
