(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const FIELDS = [
    { key: 'region', label: '지원 지역', multi: false },
    { key: 'companion', label: '동행 유형', multi: false },
    { key: 'duration', label: '예상 소요 시간', multi: false },
    { key: 'budget', label: '예산 수준', multi: false },
    { key: 'transport', label: '이동 수단', multi: false },
    { key: 'interests', label: '관심 활동 (1개 이상)', multi: true },
  ];

  let options = null;
  let values = { region: null, companion: null, duration: null, budget: null, transport: null, interests: [] };
  let errors = {};
  let lastInput = null;
  let lastCourse = null;
  let busy = false;

  const toItems = (arr) => arr.map((v) => ({ value: v, label: v }));
  function itemsFor(key) {
    if (key === 'region') return options.regions.map((r) => ({ value: r.id, label: r.label }));
    return toItems(options[key + (key === 'interests' ? '' : 's')] || options[key]);
  }

  function isSelected(f, value) {
    return f.multi ? values[f.key].includes(value) : values[f.key] === value;
  }

  function renderForm() {
    const wrap = $('#fields');
    wrap.textContent = '';
    for (const f of FIELDS) {
      const fs = document.createElement('fieldset');
      const lg = document.createElement('legend');
      lg.textContent = f.label;
      const chips = document.createElement('div');
      chips.className = 'chips';
      for (const item of itemsFor(f.key)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.textContent = item.label;
        b.setAttribute('aria-pressed', String(isSelected(f, item.value)));
        b.addEventListener('click', () => select(f, item.value));
        chips.appendChild(b);
      }
      const err = document.createElement('p');
      err.className = 'err';
      err.setAttribute('role', 'alert');
      err.textContent = errors[f.key] || '';
      fs.append(lg, chips, err);
      wrap.appendChild(fs);
    }
  }

  function select(f, value) {
    if (f.multi) {
      const list = values[f.key];
      const i = list.indexOf(value);
      if (i >= 0) list.splice(i, 1);
      else list.push(value);
    } else {
      values[f.key] = value;
    }
    errors[f.key] = '';
    renderForm();
  }

  function validateClient() {
    const e = {};
    for (const f of FIELDS) {
      if (f.multi ? values[f.key].length === 0 : !values[f.key]) {
        e[f.key] = f.multi ? '관심 활동을 최소 1개 선택해 주세요.' : `${f.label}을(를) 선택해 주세요.`;
      }
    }
    return e;
  }

  function show(name) {
    document.querySelectorAll('.screen').forEach((s) => {
      s.classList.toggle('active', s.dataset.screen === name);
    });
    window.scrollTo(0, 0);
  }

  function renderResult(data) {
    const { course, notes, mode } = data;
    $('#mode-badge').hidden = mode === 'ai';

    const warnEl = $('#warning');
    warnEl.textContent = '';
    if (data.warning) {
      const w = data.warning;
      const title = document.createElement('p');
      title.className = 'warning-title';
      title.textContent = w.message;
      const cause = document.createElement('p');
      cause.textContent = `원인: ${w.cause}`;
      const fix = document.createElement('p');
      fix.textContent = `해결: ${w.fix}`;
      warnEl.append(title, cause, fix);
      warnEl.hidden = false;
    } else {
      warnEl.hidden = true;
    }

    const notesEl = $('#notes');
    notesEl.textContent = '';
    for (const n of notes || []) {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = n;
      notesEl.appendChild(p);
    }

    $('#course-title').textContent = course.title;
    $('#course-summary').textContent = course.summary;

    const ol = $('#stops');
    ol.textContent = '';
    for (const s of course.stops) {
      const li = document.createElement('li');
      const name = document.createElement('div');
      name.className = 'name';
      name.textContent = s.name;
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = `${s.category} · ${s.address} · 권장 체류 ${s.visit_minutes}분`;
      const reason = document.createElement('p');
      reason.className = 'reason';
      reason.textContent = s.reason;
      const link = document.createElement('a');
      link.href = s.map_url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = '지도에서 보기';
      li.append(name, meta, reason, link);
      ol.appendChild(li);
    }

    $('#total').textContent = `장소 체류 시간 합계 약 ${course.total_visit_minutes}분 (이동 시간 미포함)`;
    $('#notice').textContent = course.notice;
    lastCourse = course;
  }

  function copyText() {
    if (!lastCourse) return '';
    const lines = [lastCourse.title, lastCourse.summary, ''];
    lastCourse.stops.forEach((s) => {
      lines.push(`${s.order}. ${s.name} (${s.category}) - ${s.address}`);
      lines.push(`   ${s.reason}`);
      lines.push(`   권장 체류 ${s.visit_minutes}분 / 지도: ${s.map_url}`);
    });
    lines.push('', lastCourse.notice);
    return lines.join('\n');
  }

  async function requestCourse(input) {
    if (busy) return;
    busy = true;
    lastInput = input;
    $('#submit').disabled = true;
    $('#retry').disabled = true;
    show('loading');
    try {
      const res = await fetch('/api/course', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 400 && data.fields) {
          errors = data.fields;
          show('form');
          renderForm();
          return;
        }
        const err = new Error(data.error || '추천에 실패했어요. 잠시 후 다시 시도해 주세요.');
        err.detail = data.detail;
        throw err;
      }
      renderResult(data);
      show('result');
    } catch (e) {
      $('#error-msg').textContent = e.detail ? `${e.message} ${e.detail}` : e.message;
      show('error');
    } finally {
      busy = false;
      $('#submit').disabled = false;
      $('#retry').disabled = false;
    }
  }

  function bind() {
    document.querySelectorAll('[data-go]').forEach((el) => {
      el.addEventListener('click', () => show(el.dataset.go));
    });
    $('#submit').addEventListener('click', () => {
      errors = validateClient();
      renderForm();
      if (Object.keys(errors).length) return;
      requestCourse({
        region: values.region,
        companion: values.companion,
        duration: values.duration,
        budget: values.budget,
        transport: values.transport,
        interests: [...values.interests],
      });
    });
    $('#retry').addEventListener('click', () => { if (lastInput) requestCourse(lastInput); });
    $('#copy').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      try {
        await navigator.clipboard.writeText(copyText());
        btn.textContent = '복사됨!';
      } catch {
        btn.textContent = '복사 실패';
      }
      setTimeout(() => { btn.textContent = '결과 복사'; }, 1500);
    });
  }

  async function boot() {
    options = await (await fetch('/api/options')).json();
    values.region = options.regions[0].id; // 지원 지역이 하나이므로 자동 선택
    $('#region-label').textContent = options.regions.map((r) => r.label).join(', ');
    renderForm();
    bind();
  }

  boot().catch(() => {
    $('#error-msg').textContent = '서버에 연결하지 못했어요. 서버가 실행 중인지 확인해 주세요.';
    show('error');
  });
})();
