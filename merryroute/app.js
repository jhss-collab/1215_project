(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  // special: 'apikey'는 추천 방식이 AI일 때만 보이는 입력란입니다.
  const FIELDS = [
    { key: 'mode', label: '추천 방식', multi: false },
    { key: 'apikey', label: 'API 키', special: true },
    { key: 'region', label: '지원 지역', multi: false },
    { key: 'companion', label: '동행 유형', multi: false },
    { key: 'duration', label: '예상 소요 시간', multi: false },
    { key: 'budget', label: '예산 수준', multi: false },
    { key: 'transport', label: '이동 수단', multi: false },
    { key: 'interests', label: '관심 활동 (1개 이상)', multi: true },
  ];

  let options = null;
  let providerName = 'AI';
  // 키는 이 화면 메모리에만 있고, 저장하거나 서버 주소에 붙이지 않습니다.
  const values = {
    mode: 'rule', apikey: '', region: null, companion: null, duration: null,
    budget: null, transport: null, interests: [],
  };
  let errors = {};
  let lastInput = null;
  let lastKey = '';
  let lastCourse = null;
  let busy = false;

  const NON_ASCII = /[^\x21-\x7e]/;

  function itemsFor(key) {
    if (key === 'mode') {
      return [
        { value: 'rule', label: '샘플 코스 (AI 없이)' },
        { value: 'ai', label: `AI 추천 (내 ${providerName} 키 입력)` },
      ];
    }
    if (key === 'region') return options.regions.map((r) => ({ value: r.id, label: r.label }));
    const list = options[key === 'interests' ? 'interests' : key + 's'];
    return list.map((v) => ({ value: v, label: v }));
  }

  function isSelected(f, value) {
    return f.multi ? values[f.key].includes(value) : values[f.key] === value;
  }

  function renderKeyField() {
    const fs = document.createElement('fieldset');
    fs.dataset.field = 'apikey';
    const lg = document.createElement('legend');
    lg.textContent = `${providerName} API 키`;

    const input = document.createElement('input');
    input.type = 'password';
    input.className = 'key-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = '키를 붙여 넣으세요';
    input.value = values.apikey;
    input.addEventListener('input', () => { values.apikey = input.value; });

    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = '입력한 키는 추천을 만들 때만 사용하며 서버에 저장하지 않습니다. 새로고침하면 지워집니다.';

    const check = document.createElement('button');
    check.type = 'button';
    check.className = 'secondary small';
    check.textContent = '키 확인';
    const result = document.createElement('p');
    result.className = 'hint';
    check.addEventListener('click', () => checkKey(result));

    const err = document.createElement('p');
    err.className = 'err';
    err.setAttribute('role', 'alert');
    err.textContent = errors.apikey || '';

    fs.append(lg, input, note, check, result, err);
    return fs;
  }

  function renderForm() {
    const wrap = $('#fields');
    wrap.textContent = '';
    for (const f of FIELDS) {
      if (f.special) {
        if (values.mode === 'ai') wrap.appendChild(renderKeyField());
        continue;
      }
      const fs = document.createElement('fieldset');
      fs.dataset.field = f.key;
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
    if (values.mode === 'ai') {
      const key = values.apikey.trim();
      if (!key) e.apikey = 'API 키를 입력해 주세요.';
      else if (NON_ASCII.test(key)) e.apikey = '키에 한글이나 공백이 섞여 있어요. 복사한 키를 다시 붙여 넣으세요.';
    }
    for (const f of FIELDS) {
      if (f.special || f.key === 'mode') continue;
      if (f.multi ? values[f.key].length === 0 : !values[f.key]) {
        e[f.key] = f.multi ? '관심 활동을 최소 1개 선택해 주세요.' : `${f.label}을(를) 선택해 주세요.`;
      }
    }
    return e;
  }

  // 키 확인: 입력한 키로 연결만 점검합니다. 키는 저장되지 않습니다.
  async function checkKey(resultEl) {
    const key = values.apikey.trim();
    if (!key) { resultEl.textContent = '먼저 키를 입력해 주세요.'; return; }
    if (NON_ASCII.test(key)) {
      resultEl.textContent = '키에 한글이나 공백이 섞여 있어요. 복사한 키를 다시 붙여 넣으세요.';
      return;
    }
    resultEl.textContent = '확인 중...';
    try {
      const res = await fetch('/api/llm-check', { headers: { 'x-llm-key': key } });
      const data = await res.json();
      resultEl.textContent = data.ok
        ? '연결 확인 완료! 키가 정상이에요.'
        : `확인 실패: ${data.cause || ''} ${data.fix || ''}`;
    } catch {
      resultEl.textContent = '점검 요청에 실패했어요. 인터넷 연결을 확인하세요.';
    }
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

  async function requestCourse(input, key) {
    if (busy) return;
    busy = true;
    lastInput = input;
    lastKey = key;
    $('#submit').disabled = true;
    $('#retry').disabled = true;
    show('loading');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (key) headers['x-llm-key'] = key;
      const res = await fetch('/api/course', {
        method: 'POST',
        headers,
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
      const input = {
        mode: values.mode,
        region: values.region,
        companion: values.companion,
        duration: values.duration,
        budget: values.budget,
        transport: values.transport,
        interests: [...values.interests],
      };
      requestCourse(input, values.mode === 'ai' ? values.apikey.trim() : '');
    });
    $('#retry').addEventListener('click', () => {
      if (lastInput) requestCourse(lastInput, lastKey);
    });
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
    providerName = options.provider || 'AI';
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
