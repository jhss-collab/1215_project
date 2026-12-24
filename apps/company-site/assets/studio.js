/* 제작 도구: 종류 선택 → 그림 올리기 → 자동 정리·미리보기 → 규정 점검 → ZIP 내보내기 */
(function () {
  'use strict';
  let RULES = null;
  const urls = new Map(); // Blob → objectURL
  const url = b => { if (!b) return ''; if (!urls.has(b)) urls.set(b, URL.createObjectURL(b)); return urls.get(b); };
  const freeUrls = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); };

  const STEPS = [['upload', '올리기'], ['arrange', '정리·미리보기'], ['check', '규정 점검'], ['export', '내보내기']];
  const HELP = {
    upload: '<h2>이렇게 하면 돼요</h2><p>① 아래 상자를 누르고 그린 그림 파일을 여러 장 한꺼번에 고르세요 (PNG·JPG).<br>② 손그림은 밝은 곳에서 종이를 정면으로 찍으면 배경 지우기가 잘 돼요.<br>③ 한 장씩 처리하니 휴대폰에서도 잠시만 기다려 주세요. 그림은 서버로 가지 않아요.</p>',
    arrange: '<h2>이렇게 하면 돼요</h2><p>• 빨간 표시가 있는 그림은 고쳐야 내보낼 수 있어요.<br>• 흰 종이 배경이 남아 있으면 <b>배경 지우기</b>를 누르세요. 다시 누르면 원본으로 돌아가요.<br>• 다크 채팅방에서 글자가 묻히면 <b>흰 외곽선</b>을 켜 보세요.<br>• ← → 버튼이나 끌어서 순서를 바꿔요. 번호대로 파일 이름이 붙어요.<br>• 상황(인사·감사 등)을 골라 두면 빠진 상황을 알려 드려요.</p>',
    check: '<h2>이렇게 하면 돼요</h2><p>모든 질문에 답해야 다음으로 넘어가요. 앱이 그림을 보고 판정하지는 않아요. 예시를 읽고 사실대로 골라 주세요.<br>• <span class="badge b-err">차단</span> 항목이 있으면 내보낼 수 없어요.<br>• <span class="badge b-warn">경고</span>는 내보낼 수 있지만 다시 확인하길 권해요.</p>',
    export: '<h2>이렇게 하면 돼요</h2><p>ZIP을 받은 뒤 이모티콘 스튜디오에서 직접 제출하세요. 제출한 다음 <b>제안 관리</b>에 제출 시각을 기록하면 24시간 취소 시한과 심사 일정을 알려 드려요.</p>',
  };

  const { $, $$, esc, Sets, Store, Metrics, modal, toast, download, fmtDT, uid, confetti } = window.App || {};
  const app = () => document.getElementById('app');
  const imgKey = id => 'img:' + id;
  const getImgs = id => Store.get(imgKey(id), []);
  const setImgs = (id, arr) => Store.set(imgKey(id), arr);
  const spec = set => RULES.specs[set.kind];
  const SIT_NAMES = () => RULES.situations.map(x => x.name);
  /* 아직 담지 않은 다음 상황 (from 다음부터 한 바퀴) */
  function nextSit(from, imgs) {
    const used = new Set(imgs.map(i => i.situation).filter(Boolean)), L = RULES.situations.length;
    for (let k = 1; k <= L; k++) { const j = ((from ?? -1) + k) % L; if (!used.has(RULES.situations[j].name)) return j; }
    return Math.max(0, from ?? 0);
  }
  function sitOf(set) {
    if (set.sit == null || set.sit >= RULES.situations.length) { set.sit = nextSit(-1, getImgs(set.id)); Sets.save(set); }
    return RULES.situations[set.sit];
  }

  /* ---------- 라우터 ---------- */
  async function route() {
    freeUrls();
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    if (parts[0] === 'new') return viewNew();
    if (parts[0] === 'sets') return viewList();
    if (parts[0] === 's' && parts[1]) {
      const set = Sets.get(parts[1]);
      if (!set) { location.hash = '#/'; return; }
      Store.set('currentSet', set.id);
      const step = parts[2] || 'upload';
      if (step === 'upload') return viewUpload(set);
      if (step === 'arrange') return viewArrange(set);
      if (step === 'check') return viewCheck(set);
      if (step === 'export') return viewExport(set);
    }
    return viewQuick();
  }

  function head(set, step, title, desc) {
    const i = STEPS.findIndex(s => s[0] === step);
    return `<div class="page-head">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <a href="#/sets" class="small muted">← 내 세트 목록</a>
        <button class="help-btn" data-help="${step}">🙋 막혔어요</button>
      </div>
      <p class="small" style="margin-top:12px"><span class="badge b-info">${esc(spec(set).name)} · ${spec(set).count}개</span> <b>${esc(set.title)}</b></p>
      <div class="steps-bar">${STEPS.map((s, k) => `<span class="${k < i ? 'done' : k === i ? 'on' : ''}" title="${s[1]}"></span>`).join('')}</div>
      <h1>${i + 1}. ${title}</h1>${desc ? `<p>${desc}</p>` : ''}</div>`;
  }
  function bindHelp() {
    $$('[data-help]').forEach(b => b.addEventListener('click', () => { Metrics.log('help', { step: b.dataset.help }); modal(HELP[b.dataset.help]); }));
  }

  /* ---------- 목록 ---------- */
  function viewList() {
    const sets = Sets.list();
    app().innerHTML = `<div class="page-head"><a href="#/" class="small muted">← 한 장씩 담기로</a><h1 style="margin-top:10px">내 세트 목록</h1><p>세트를 여러 개 만들거나, 미니 이모티콘(42개)을 만들 때 써요.</p></div>
      <div style="margin-bottom:18px"><a class="btn btn-accent" href="#/new">+ 새 세트 만들기</a></div>
      ${sets.length ? `<div class="setlist">${sets.map(s => {
        const n = getImgs(s.id).length, st = App.STATUS[s.status] || App.STATUS.draft;
        return `<div class="card setcard"><div><b>${esc(s.title)}</b> <span class="badge ${st[1]}">${st[0]}</span><div class="small muted">${esc(RULES.specs[s.kind].name)} · 그림 ${n}/${RULES.specs[s.kind].count} · ${fmtDT(s.updatedAt || s.createdAt)}</div></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap"><a class="btn btn-sm btn-primary" href="#/s/${s.id}/${n ? 'arrange' : 'upload'}">이어서 하기</a><a class="btn btn-sm btn-ghost" href="/manage#/s/${s.id}">제안 관리</a><button class="btn btn-sm btn-danger" data-del="${s.id}">삭제</button></div></div>`;
      }).join('')}</div>` : `<div class="card" style="text-align:center;padding:40px"><div style="font-size:40px">🎨</div><p style="margin-top:8px">아직 만든 세트가 없어요. 새 세트를 만들어 그림을 올려 보세요.</p></div>`}`;
    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      const ok = await modal('<h2>이 세트를 지울까요?</h2><p>올린 그림과 점검 답변이 이 기기에서 지워져요. 되돌릴 수 없어요.</p>', [{ label: '취소' }, { label: '지우기', danger: true, value: 'del' }]);
      if (ok === 'del') { Sets.remove(b.dataset.del); Store.set(imgKey(b.dataset.del), []); route(); }
    }));
  }


  /* ---------- 한 장씩 담기 (기본 첫 화면) ---------- */
  const OWN = [
    { v: 'me', label: '네, 직접 그렸어요', allow: true },
    { v: 'ai', label: 'AI로 만들었거나, AI 그림을 따라 그렸어요', allow: false, why: '카카오는 생성형 AI를 활용한 이모티콘 제안을 제한해요. 제출용으로는 담을 수 없으니, 직접 새로 그린 그림을 올려 주세요.' },
    { v: 'other', label: '다른 사람의 그림이나 캐릭터예요', allow: false, why: '다른 사람의 그림이나 캐릭터는 허락 없이 제출할 수 없어요. 직접 만든 캐릭터로 시작해 보세요.' },
  ];
  const START_STRENGTH = 40;
  const tolOf = v => v; // 세기 0~100 그대로 배경 지우기에 전달
  const Q = { item: null, mine: false, strength: START_STRENGTH, own: '', dark: false, busy: false, removed: null, job: 0 };

  function currentSet() {
    let set = Sets.get(Store.get('currentSet'));
    if (!set) set = Sets.list().find(s => s.status === 'draft' && s.kind === 'still');
    if (!set) {
      set = Sets.save({ id: uid(), kind: 'still', title: '내 첫 이모티콘', createdAt: Date.now(), status: 'draft', margin: 0.05, tolerance: 38, iconIndex: 0, answers: {}, rights: [{ item: '원본 그림 파일', basis: '직접 그림', note: '' }, { item: '폰트', basis: '', note: '' }], aiMemo: '', rulesVersion: RULES.version });
      Metrics.log('set_create', { set: set.id, kind: 'still', quick: true });
    }
    Store.set('currentSet', set.id);
    return set;
  }

  async function quickRender(set) {
    if (!Q.item) return;
    const id = ++Q.job; Q.busy = true; paintQuick(set);
    Q.item.removeBg = Q.strength > 0;
    const saved = set.tolerance; set.tolerance = tolOf(Q.strength);
    try { await processItem(set, Q.item); } catch (_) { Q.item.errors = ['그림을 처리하지 못했어요. 다시 올려 주세요.']; }
    set.tolerance = saved;
    if (id !== Q.job) return;
    Q.busy = false; paintQuick(set);
  }

  async function viewQuick() {
    const set = currentSet();
    if (!Q.item) {
      try {
        const blob = await (await fetch('/assets/sample.svg')).blob();
        const n = await ImgTools.normalizeUpload(new File([blob], 'sample.svg', { type: 'image/svg+xml' }));
        Q.item = { id: uid(), name: '예시 그림', src: n.blob, removeBg: true, outline: 0, situation: '' };
        Q.mine = false; quickRender(set);
      } catch (_) {}
    }
    paintQuick(set);
  }

  function paintQuick(set) {
    if (location.hash.replace(/^#\/?/, '')) return; // 다른 화면으로 이동했으면 그리지 않음
    const sp = spec(set), imgs = getImgs(set.id), full = imgs.length >= sp.count;
    const it = Q.item, own = OWN.find(o => o.v === Q.own);
    const problem = Q.mine && !Q.busy && it?.errors?.length ? it.errors[0] : '';
    const canKeep = Q.mine && !Q.busy && it?.out && !it.errors?.length && own?.allow && !full;
    const slots = Array.from({ length: sp.count }, (_, i) => imgs[i]);
    const now = sitOf(set);
    const y = scrollY;
    app().innerHTML = `
      <div class="page-head" style="padding-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><span class="small muted">${esc(sp.name)} · <a class="link" href="#/sets" style="font-weight:600">내 세트 목록</a></span><button class="help-btn" data-help="quick">🙋 막혔어요</button></div>
        <h1 style="margin-top:12px">낙서 한 장이<br>이모티콘이 돼요</h1>
        <p>${Q.mine ? '채팅방에서는 이렇게 보여요.' : Q.kept ? '잘 담겼어요. 다음 그림도 올려 보세요.' : '종이에 그린 그림도 괜찮아요. 먼저 한 장만 올려 보세요.'}</p>
      </div>
      <div class="quick-stage">
        <div class="paper">${it ? `<img src="${url(it.src)}" alt="원본 그림">` : ''}<span>${Q.mine ? '내 그림' : Q.kept ? '담은 그림' : '예시 그림'}</span></div>
        <div class="chat ${Q.dark ? 'dark' : 'light'}" style="--pv:120px">
          <div style="text-align:right;margin-bottom:6px"><button class="btn btn-sm btn-ghost" id="darkBtn" aria-pressed="${Q.dark}">${Q.dark ? '☀️ 밝은 방으로' : '🌙 어두운 방으로'}</button></div>
          <div><span class="bubble">${esc((Q.kept && RULES.situations.find(x => x.name === it?.situation)?.friend) || now.friend)}</span></div>
          <div class="me">${it?.out ? `<img src="${url(it.out)}" alt="채팅방에 보낸 이모티콘">` : '<span class="small muted">그림을 다듬는 중…</span>'}</div>
        </div>
      </div>
      <input type="file" id="qfile" accept="image/png,image/jpeg,image/webp" hidden>
      <p class="privacy-pill" style="margin:4px 0 14px">🔒 그림은 이 기기 안에서만 처리하고 서버로 보내지 않아요</p>
      ${!Q.mine ? `<button class="btn btn-accent btn-block" id="pick" ${full ? 'disabled' : ''}>${Q.kept ? `‘${esc(now.name)}’ 그림 올리기` : '내 그림 올리기'}</button>${!full ? `<p class="small muted" style="margin-top:8px;text-align:center">지금 그릴 상황: <b>‘${esc(now.name)}’</b> — 친구가 “${esc(now.friend)}”라고 할 때 보낼 그림 · <button class="link" id="otherSit" style="font-size:inherit">다른 상황</button></p>` : ''}` : `
      <div class="card" style="margin-bottom:14px">
        <p class="small" style="margin-bottom:12px">이 그림의 상황: <b>‘${esc(now.name)}’</b> <button class="link" id="otherSit" style="font-size:inherit">다른 상황으로</button></p>
        <label class="lbl" for="str" style="display:flex;justify-content:space-between"><span>배경 지우기 세기</span><span>${Q.strength}${Q.busy ? ' · 다듬는 중…' : ''}</span></label>
        <input type="range" id="str" min="0" max="100" value="${Q.strength}" style="width:100%;accent-color:var(--accent)">
        <p class="small muted">배경이 남으면 올리고, 그림까지 지워지면 내려 주세요. 0이면 지우지 않아요.</p>
        ${problem ? `<div class="notice n-warn" style="margin-top:10px">${esc(problem)}</div>` : ''}
        <fieldset style="border:0;margin-top:14px"><legend class="lbl">직접 그린 그림인가요?</legend>
          <div class="q" style="padding:0;border:0;margin:0"><div class="ans">${OWN.map(o => `<label class="${Q.own === o.v ? 'sel' : ''}"><input type="radio" name="own" value="${o.v}" ${Q.own === o.v ? 'checked' : ''}><span>${o.label}</span></label>`).join('')}</div></div>
        </fieldset>
        ${own && !own.allow ? `<div class="notice n-err" style="margin-top:10px">${own.why}</div>` : ''}
        <button class="btn btn-accent btn-block" id="keep" style="margin-top:14px" ${canKeep ? '' : 'disabled'}>이모티콘으로 담기</button>
        <button class="btn btn-ghost btn-block" id="pick" style="margin-top:8px">다른 그림 고르기</button>
      </div>`}
      <section style="padding:24px 0 0" id="tray">
        <h2 style="font-size:1.2em;letter-spacing:-.02em">${full ? `${sp.count}장을 다 모았어요 🎉` : imgs.length ? `${imgs.length}장 모았어요. ${sp.count}장까지 ${sp.count - imgs.length}장 남았어요` : `아직 담은 그림이 없어요 (0/${sp.count})`}</h2>
        ${full ? `<div class="notice n-ok" style="margin:10px 0">이제 규정 질문에 답하고 제출용 ZIP을 받을 수 있어요.</div><a class="btn btn-primary btn-block" href="#/s/${set.id}/check">제출 준비하기 →</a>` : ''}
        ${Q.removed ? `<div class="notice n-info" style="margin:10px 0;display:flex;justify-content:space-between;align-items:center;gap:8px"><span>그림 한 장을 뺐어요.</span><button class="btn btn-sm btn-ghost" id="undo">되돌리기</button></div>` : ''}
        <ul class="slots">${slots.map((im, i) => `<li class="${im ? 'on' : ''}">${im ? `<button data-rm="${i}" aria-label="${esc(im.situation || i + 1 + '번')} 그림 빼기" title="${esc(im.situation || '')}"><img src="${url(im.out)}" alt="${esc(im.situation || i + 1 + '번')}"></button>` : i + 1}</li>`).join('')}</ul>
        ${imgs.length ? `<p class="small muted" style="margin-top:8px">담은 그림을 누르면 뺄 수 있어요. 이 브라우저에만 저장돼요.</p>` : ''}
        <p class="small" style="margin-top:14px"><a class="link" href="#/s/${set.id}/upload">여러 장 한 번에 올리기</a> · <a class="link" href="#/s/${set.id}/arrange">순서·세부 조정</a></p>
      </section>`;
    scrollTo(0, y);
    bindQuick(set);
  }

  function bindQuick(set) {
    $$('[data-help]').forEach(b => b.addEventListener('click', () => { Metrics.log('help', { step: 'quick' }); modal('<h2>이렇게 하면 돼요</h2><p>① <b>내 그림 올리기</b>를 누르고 그린 그림 한 장을 골라요. 종이에 그려 찍은 사진도 돼요.<br>② 배경이 남으면 세기를 올리고, 그림까지 지워지면 내려요.<br>③ "직접 그린 그림인가요?"에 답하고 <b>이모티콘으로 담기</b>를 눌러요.<br>④ 32장이 차면 규정 질문에 답하고 ZIP을 받아요.</p>'); }));
    const input = $('#qfile');
    $$('#pick').forEach(b => b.addEventListener('click', () => input.click()));
    input.addEventListener('change', async () => {
      const f = input.files[0]; input.value = ''; if (!f) return;
      try {
        if (!set.startedAt) { set.startedAt = Date.now(); Sets.save(set); Metrics.log('upload_start', { set: set.id }); }
        const n = await ImgTools.normalizeUpload(f);
        Q.item = { id: uid(), name: f.name, src: n.blob, origType: n.origType, origKB: n.origKB, removeBg: true, outline: 0, situation: '' };
        Q.mine = true; Q.kept = false; Q.own = ''; Q.strength = START_STRENGTH; Q.removed = null; Q.t0 = performance.now();
        await quickRender(set);
        Metrics.log('first_preview', { ms: Math.round(performance.now() - Q.t0) });
        scrollTo({ top: 0, behavior: 'smooth' });
      } catch (_) { toast('이 파일은 열 수 없어요. PNG나 JPG로 올려 주세요.'); }
    });
    $('#otherSit')?.addEventListener('click', () => { set.sit = nextSit(set.sit, getImgs(set.id)); Sets.save(set); Metrics.log('other_sit'); paintQuick(set); });
    $('#darkBtn')?.addEventListener('click', () => { Q.dark = !Q.dark; paintQuick(set); });
    let t;
    $('#str')?.addEventListener('input', e => { Q.strength = +e.target.value; Q.adjusted = (Q.adjusted || 0) + 1; clearTimeout(t); t = setTimeout(() => quickRender(set), 150); });
    $$('input[name=own]').forEach(r => r.addEventListener('change', () => { Q.own = r.value; paintQuick(set); }));
    $('#keep')?.addEventListener('click', () => {
      const imgs = getImgs(set.id);
      if (imgs.length >= spec(set).count) return;
      const item = { ...Q.item, own: Q.own, strength: tolOf(Q.strength), situation: sitOf(set).name };
      imgs.push(item); setImgs(set.id, imgs);
      set.sit = nextSit(set.sit, imgs);
      if (Q.own === 'me' && !set.answers?.ai_image) { set.answers = { ...(set.answers || {}), ai_image: 'none' }; }
      Sets.save(set);
      Metrics.log('keep', { set: set.id, n: imgs.length, adjusted: Q.adjusted || 0 });
      Q.mine = false; Q.kept = true; Q.own = ''; Q.adjusted = 0; Q.removed = null;
      Q.item = { ...item }; // 방금 담은 그림을 미리보기에 남겨 둠
      paintQuick(set);
      document.getElementById('tray')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $$('[data-rm]').forEach(b => b.addEventListener('click', () => {
      const imgs = getImgs(set.id), k = +b.dataset.rm;
      Q.removed = { at: k, item: imgs[k] }; imgs.splice(k, 1); setImgs(set.id, imgs); paintQuick(set);
    }));
    $('#undo')?.addEventListener('click', () => {
      if (!Q.removed) return; const imgs = getImgs(set.id); imgs.splice(Q.removed.at, 0, Q.removed.item); setImgs(set.id, imgs.slice(0, spec(set).count)); Q.removed = null; paintQuick(set);
    });
  }

  /* ---------- 1. 종류 선택 ---------- */
  function viewNew() {
    app().innerHTML = `<div class="page-head"><a href="#/sets" class="small muted">← 내 세트 목록</a><h1 style="margin-top:10px">어떤 이모티콘을 만들까요?</h1><p>지금은 멈춰있는 종류만 지원해요.</p></div>
      <form id="newForm">
        <div class="kind">
          <label><input type="radio" name="kind" value="still" checked><div class="card"><div style="font-size:30px">🙂</div><h3>멈춰있는 이모티콘</h3><p class="muted small">32개 · 360×360px · 150KB 이하<br>아이콘 78×78px 따로 1개</p></div></label>
          <label><input type="radio" name="kind" value="mini"><div class="card"><div style="font-size:30px">🔹</div><h3>멈춰있는 미니</h3><p class="muted small">42개 · 180×180px · 100KB 이하<br>42개 중 1개를 아이콘으로 지정</p></div></label>
        </div>
        <div class="field" style="margin-top:18px"><label for="title">세트 이름 (나만 보는 이름)</label><input type="text" id="title" maxlength="40" placeholder="예: 말랑 고양이 1탄" value="새 이모티콘 세트"></div>
        <button class="btn btn-accent" type="submit">만들고 그림 올리기 →</button>
      </form>`;
    $('#newForm').addEventListener('submit', e => {
      e.preventDefault();
      const set = Sets.save({ id: uid(), kind: e.target.kind.value, title: $('#title').value.trim() || '새 이모티콘 세트', createdAt: Date.now(), status: 'draft', margin: 0.05, tolerance: 38, iconIndex: 0, answers: {}, rights: [{ item: '원본 그림 파일', basis: '직접 그림', note: '' }, { item: '폰트', basis: '', note: '' }], aiMemo: '', rulesVersion: RULES.version });
      Metrics.log('set_create', { set: set.id, kind: set.kind });
      location.hash = `#/s/${set.id}/upload`;
    });
  }

  /* ---------- 2. 그림 올리기 ---------- */
  function viewUpload(set) {
    const sp = spec(set), imgs = getImgs(set.id);
    app().innerHTML = head(set, 'upload', '그림 올리기', `직접 그린 파일이나 손그림 사진을 한 번에 올려요. 최대 ${sp.count}장까지 들어가요.`) + `
      <label class="drop" id="drop"><input type="file" id="file" accept="image/png,image/jpeg" multiple hidden>
        <div style="font-size:34px">🖼️</div><b>여기를 눌러 그림 고르기</b><span class="muted small">또는 파일을 끌어다 놓기 · PNG, JPG</span><br>
        <span class="privacy-pill">🔒 그림은 이 기기 안에서만 처리하고 서버로 보내지 않아요</span></label>
      <div id="prog" class="hide"><div class="progress"><i id="bar"></i></div><p class="small muted" id="progTxt"></p></div>
      <p style="margin-top:14px">지금 <b>${imgs.length}</b> / ${sp.count}장</p>
      <div class="navrow"><span></span>${imgs.length ? `<a class="btn btn-primary" href="#/s/${set.id}/arrange">다음: 정리·미리보기 →</a>` : ''}</div>`;
    bindHelp();
    const input = $('#file'), drop = $('#drop');
    input.addEventListener('change', () => addFiles(set, [...input.files]));
    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => addFiles(set, [...e.dataTransfer.files]));
  }

  async function addFiles(set, files) {
    const sp = spec(set);
    files = files.filter(f => /image\/(png|jpeg)/.test(f.type) || /\.(png|jpe?g)$/i.test(f.name));
    if (!files.length) return toast('PNG나 JPG 파일만 올릴 수 있어요');
    const imgs = getImgs(set.id);
    const room = sp.count - imgs.length;
    if (room <= 0) return toast(`이미 ${sp.count}장이 모두 찼어요. 정리 화면에서 지우고 다시 올려 주세요.`);
    if (files.length > room) toast(`${sp.count}장까지만 들어가요. 앞의 ${room}장만 올릴게요.`);
    files = files.slice(0, room).sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
    if (!set.startedAt) { set.startedAt = Date.now(); Sets.save(set); Metrics.log('upload_start', { set: set.id }); }
    $('#prog').classList.remove('hide');
    for (let k = 0; k < files.length; k++) {
      $('#progTxt').textContent = `${k + 1} / ${files.length}장 처리 중… (${files[k].name})`;
      $('#bar').style.width = `${(k / files.length) * 100}%`;
      try {
        const n = await ImgTools.normalizeUpload(files[k]);
        const item = { id: uid(), name: files[k].name, src: n.blob, origType: n.origType, origKB: n.origKB, removeBg: false, outline: 0, situation: '' };
        await processItem(set, item);
        imgs.push(item);
        setImgs(set.id, imgs);
      } catch (e) { toast(`${files[k].name}을(를) 읽지 못했어요`); }
      await ImgTools.yieldUI();
    }
    $('#bar').style.width = '100%';
    Metrics.log('upload', { set: set.id, n: files.length, total: imgs.length });
    location.hash = `#/s/${set.id}/arrange`;
  }

  async function processItem(set, item) {
    const sp = spec(set);
    const r = await ImgTools.processOne(item.src, { size: sp.size, maxKB: sp.maxKB, margin: set.margin ?? 0.05, removeBg: item.removeBg, strength: item.strength ?? set.tolerance ?? 40, outline: item.outline });
    item.out = r.blob; item.outKB = +(r.blob.size / 1024).toFixed(1); item.reduced = r.reduced; item.analysis = r.analysis; item.empty = r.empty; item.bgInfo = r.bgInfo;
    item.errors = []; item.warns = [];
    const info = await ImgTools.readPngInfo(r.blob);
    if (!info.png) item.errors.push('PNG 형식이 아니에요');
    if (info.w !== sp.size || info.h !== sp.size) item.errors.push(`크기가 ${sp.size}×${sp.size}px가 아니에요`);
    if (r.blob.size > sp.maxKB * 1024) item.errors.push(`용량 ${item.outKB}KB — ${sp.maxKB}KB 이하로 줄여야 해요`);
    if (r.analysis.rectBg) item.errors.push('사각형 배경이 남아 있어요 — 배경 지우기를 눌러 보세요');
    else if (!r.analysis.hasAlpha) item.errors.push('투명 배경이 없어요 — 배경 지우기를 눌러 보세요');
    else if (r.analysis.cornerOpaque >= 2 && r.analysis.transparentRatio < 0.15) item.warns.push('배경이 남았는지 확인해 주세요');
    if (r.empty) item.errors.push('그림이 비어 있어요');
    if (r.reduced) item.warns.push(`용량을 맞추려고 색 수를 줄였어요 — 화질 확인`);
    if (r.analysis.darkEdgeRatio > 0.55 && !item.outline) item.warns.push('다크모드에서 묻힐 수 있어요 — 흰 외곽선 권장');
    return item;
  }

  /* ---------- 3. 정리·미리보기 ---------- */
  function specSummary(set, imgs) {
    const sp = spec(set);
    const errs = imgs.filter(i => i.errors?.length).length, warns = imgs.filter(i => i.warns?.length).length;
    const countOk = imgs.length === sp.count;
    return { sp, errs, warns, countOk, blocking: errs + (countOk ? 0 : 1) };
  }

  function viewArrange(set) {
    const imgs = getImgs(set.id), s = specSummary(set, imgs), sp = s.sp;
    app().innerHTML = head(set, 'arrange', '자동 정리·미리보기', `크기·여백·용량·투명 배경을 맞췄어요. 번호 순서대로 파일 이름이 붙어요.`) + `
      <div class="sum">
        <div class="card"><span class="small muted">개수</span><b style="color:${s.countOk ? 'var(--ok)' : 'var(--err)'}">${imgs.length} / ${sp.count}</b></div>
        <div class="card"><span class="small muted">규격 오류</span><b style="color:${s.errs ? 'var(--err)' : 'var(--ok)'}">${s.errs}장</b></div>
        <div class="card"><span class="small muted">확인 권장</span><b style="color:${s.warns ? 'var(--warn)' : 'var(--ok)'}">${s.warns}장</b></div>
        <div class="card"><span class="small muted">규격</span><b style="font-size:1em;margin-top:6px">${sp.size}px · ${sp.maxKB}KB↓</b></div>
      </div>
      ${!s.countOk ? `<div class="notice n-warn" style="margin-bottom:14px">${sp.name}은(는) <b>${sp.count}장</b>이 필요해요. ${imgs.length < sp.count ? `<a class="link" href="#/s/${set.id}/upload">${sp.count - imgs.length}장 더 올리기</a>` : `${imgs.length - sp.count}장을 지워 주세요.`}</div>` : ''}
      <div class="toolbar">
        <label>여백 <input type="range" id="margin" min="0" max="20" step="1" value="${Math.round((set.margin ?? .05) * 100)}"><span id="mv">${Math.round((set.margin ?? .05) * 100)}%</span></label>
        <label>배경 지우기 세기 <input type="range" id="tol" min="5" max="95" step="2" value="${set.tolerance ?? 38}"><span id="tv">${set.tolerance ?? 38}</span></label>
        <button class="btn btn-sm btn-ghost" id="bgAll">모든 그림 배경 지우기</button>
        <span id="busy" class="small muted"></span>
      </div>
      <div class="imgs" id="grid">${imgs.map((im, k) => card(set, im, k)).join('')}</div>
      <h2 style="margin:28px 0 10px;font-size:1.2em">채팅방 미리보기</h2>
      <div class="toolbar" style="margin-bottom:10px"><label><input type="radio" name="pv" value="120" checked> 채팅방 크기 (약 120px)</label><label><input type="radio" name="pv" value="${sp.size}"> 파일 실제 크기 (${sp.size}px)</label></div>
      <div class="grid g2" id="preview">${['light', 'dark'].map(m => `<div class="chat ${m}"><div class="small" style="color:${m === 'dark' ? '#aaa' : '#666'};margin-bottom:8px">${m === 'dark' ? '🌙 다크' : '☀️ 라이트'} 채팅방</div>
        <div><span class="bubble">오늘 저녁 뭐 먹을까?</span></div>
        ${imgs.slice(0, 3).map(im => `<div class="me"><img src="${url(im.out)}" alt=""></div>`).join('')}
        <div><span class="bubble">좋아 ㅋㅋ</span></div>${imgs[3] ? `<div><img src="${url(imgs[3].out)}" alt=""></div>` : ''}</div>`).join('')}</div>
      <p class="small muted" style="margin-top:8px">앞 4장을 보여 줘요. 순서를 바꾸면 미리보기도 바뀌어요.</p>
      <div class="navrow"><a class="btn btn-ghost" href="#/s/${set.id}/upload">← 그림 더 올리기</a><a class="btn btn-primary" href="#/s/${set.id}/check">다음: 규정 점검 →</a></div>`;
    bindHelp();
    bindArrange(set);
  }

  function card(set, im, k) {
    const sp = spec(set), isIcon = (set.iconIndex ?? 0) === k;
    const cls = im.errors?.length ? 'err' : im.warns?.length ? 'warn' : '';
    return `<div class="im ${cls}" draggable="true" data-k="${k}">
      <span class="no">${String(k + 1).padStart(2, '0')}</span>${isIcon ? `<span class="icon-tag">아이콘</span>` : ''}
      <div class="thumb"><img src="${url(im.out)}" alt="${esc(im.name)}" loading="lazy"></div>
      <div class="meta"><span title="${esc(im.name)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(im.name)}</span><span>${im.outKB}KB</span></div>
      <div class="issues">${(im.errors || []).map(e => `<div style="color:var(--err)">● ${esc(e)}</div>`).join('')}${(im.warns || []).map(e => `<div style="color:var(--warn)">▲ ${esc(e)}</div>`).join('')}${!im.errors?.length && !im.warns?.length ? '<div style="color:var(--ok)">✓ 규격 맞음</div>' : ''}</div>
      <select data-sit="${k}" aria-label="상황"><option value="">상황 고르기</option>${SIT_NAMES().map(s => `<option ${im.situation === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      <div class="acts">
        <button data-act="left" data-k="${k}" aria-label="앞으로">←</button><button data-act="right" data-k="${k}" aria-label="뒤로">→</button>
        <button data-act="bg" data-k="${k}" class="${im.removeBg ? 'on' : ''}">${im.removeBg ? '원본 배경으로' : '배경 지우기'}</button>
        <button data-act="ol" data-k="${k}" class="${im.outline ? 'on' : ''}">흰 외곽선</button>
        ${sp.icon ? `<button data-act="icon" data-k="${k}">아이콘 지정</button>` : ''}
        <button data-act="del" data-k="${k}" style="color:var(--err)">삭제</button>
      </div></div>`;
  }

  function bindArrange(set) {
    const reprocessAll = async (filter = () => true) => {
      const imgs = getImgs(set.id); const busy = $('#busy');
      for (let k = 0; k < imgs.length; k++) { if (!filter(imgs[k])) continue; busy.textContent = `다시 맞추는 중… ${k + 1}/${imgs.length}`; await processItem(set, imgs[k]); await ImgTools.yieldUI(); }
      setImgs(set.id, imgs); route();
    };
    let mt;
    $('#margin').addEventListener('input', e => { $('#mv').textContent = e.target.value + '%'; clearTimeout(mt); mt = setTimeout(() => { set.margin = e.target.value / 100; Sets.save(set); reprocessAll(); }, 500); });
    $('#tol').addEventListener('input', e => { $('#tv').textContent = e.target.value; clearTimeout(mt); mt = setTimeout(() => { set.tolerance = +e.target.value; Sets.save(set); const all = getImgs(set.id); all.forEach(i => delete i.strength); setImgs(set.id, all); reprocessAll(i => i.removeBg); }, 500); });
    $('#bgAll').addEventListener('click', () => { Metrics.log('bg_toggle', { on: true, all: true }); const imgs = getImgs(set.id); imgs.forEach(i => i.removeBg = true); setImgs(set.id, imgs); reprocessAll(); });
    $$('input[name=pv]').forEach(r => r.addEventListener('change', () => $('#preview').style.setProperty('--pv', r.value + 'px')));
    $$('[data-sit]').forEach(s => s.addEventListener('change', () => { const imgs = getImgs(set.id); imgs[s.dataset.sit].situation = s.value; setImgs(set.id, imgs); }));
    const move = (from, to) => { const imgs = getImgs(set.id); if (to < 0 || to >= imgs.length) return; const [x] = imgs.splice(from, 1); imgs.splice(to, 0, x);
      let ic = set.iconIndex ?? 0; if (ic === from) ic = to; else if (from < ic && to >= ic) ic--; else if (from > ic && to <= ic) ic++; set.iconIndex = ic; Sets.save(set);
      setImgs(set.id, imgs); route(); };
    $$('[data-act]').forEach(b => b.addEventListener('click', async () => {
      const k = +b.dataset.k, imgs = getImgs(set.id), im = imgs[k];
      if (b.dataset.act === 'left') return move(k, k - 1);
      if (b.dataset.act === 'right') return move(k, k + 1);
      if (b.dataset.act === 'icon') { set.iconIndex = k; Sets.save(set); toast(`${k + 1}번을 아이콘으로 지정했어요`); return route(); }
      if (b.dataset.act === 'del') { imgs.splice(k, 1); if ((set.iconIndex ?? 0) >= imgs.length) { set.iconIndex = 0; Sets.save(set); } setImgs(set.id, imgs); return route(); }
      b.disabled = true; b.textContent = '처리 중…';
      if (b.dataset.act === 'bg') { im.removeBg = !im.removeBg; Metrics.log('bg_toggle', { on: im.removeBg }); }
      if (b.dataset.act === 'ol') im.outline = im.outline ? 0 : Math.max(2, Math.round(spec(set).size / 90));
      await processItem(set, im); setImgs(set.id, imgs); route();
    }));
    // 끌어서 순서 바꾸기 (데스크톱)
    let dragK = null;
    $$('.im').forEach(el => {
      el.addEventListener('dragstart', () => { dragK = +el.dataset.k; el.classList.add('drag'); });
      el.addEventListener('dragend', () => el.classList.remove('drag'));
      el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); });
      el.addEventListener('dragleave', () => el.classList.remove('over'));
      el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('over'); if (dragK != null && dragK !== +el.dataset.k) move(dragK, +el.dataset.k); });
    });
  }

  /* ---------- 4. 규정 점검 ---------- */
  function evaluate(set) {
    const imgs = getImgs(set.id), s = specSummary(set, imgs);
    const qs = RULES.questions, a = set.answers || {};
    const items = qs.map(q => { const opt = q.options.find(o => o.v === a[q.id]); return { q, opt, level: opt ? opt.level : 'unanswered' }; });
    const blocks = items.filter(i => i.level === 'block'), warns = items.filter(i => i.level === 'warn'), un = items.filter(i => i.level === 'unanswered');
    return { s, items, blocks, warns, un, exportable: !s.blocking && !blocks.length && !un.length };
  }

  function viewCheck(set) {
    const ev = evaluate(set), imgs = getImgs(set.id);
    const used = new Set(imgs.map(i => i.situation).filter(Boolean));
    const common = SIT_NAMES().slice(0, 10), missing = common.filter(x => !used.has(x));
    const groups = [...new Set(RULES.questions.map(q => q.group))];
    app().innerHTML = head(set, 'check', '규정 점검', '자동 검사 결과를 보고, 권리·표현·AI 사용 여부를 직접 답해 주세요.') + `
      <div class="notice n-info" style="margin-bottom:16px">규정 확인일 <b>${RULES.checkedOn}</b> · 원문이 모호하면 더 엄격한 쪽으로 해석했어요. 그림이 규정에 맞는지는 앱이 자동으로 판정하지 않아요. <a class="link" href="/guide">규정 안내·원문 링크</a></div>

      <h2 style="font-size:1.15em;margin:6px 0 10px">① 규격 자동 검사</h2>
      <div class="card" style="margin-bottom:18px">
        <table class="tbl"><tbody>
          <tr><td>개수</td><td>${imgs.length} / ${ev.s.sp.count}</td><td>${ev.s.countOk ? '<span class="badge b-ok">맞음</span>' : '<span class="badge b-err">차단</span>'}</td></tr>
          <tr><td>크기·용량·형식·투명 배경</td><td>오류 ${ev.s.errs}장 · 확인 권장 ${ev.s.warns}장</td><td>${ev.s.errs ? '<span class="badge b-err">차단</span>' : '<span class="badge b-ok">맞음</span>'}</td></tr>
          <tr><td>아이콘</td><td>${ev.s.sp.icon.separate ? `${(set.iconIndex ?? 0) + 1}번 그림으로 ${ev.s.sp.icon.size}×${ev.s.sp.icon.size}px 자동 생성` : `${(set.iconIndex ?? 0) + 1}번을 스튜디오에서 아이콘으로 지정`}</td><td><span class="badge b-ok">준비</span></td></tr>
          <tr><td>공통 조건</td><td>${RULES.specs.common}</td><td><span class="badge b-ok">자동 적용</span></td></tr>
        </tbody></table>
        ${ev.s.blocking ? `<p style="margin-top:10px"><a class="link" href="#/s/${set.id}/arrange">정리 화면에서 고치기 →</a></p>` : ''}
      </div>

      <h2 style="font-size:1.15em;margin:6px 0 10px">② 상황 목록 <span class="badge b-gray">참고</span></h2>
      <div class="card" style="margin-bottom:18px">
        <p class="small muted" style="margin-bottom:8px">흔히 쓰는 일반 상황 중 아직 고르지 않은 것이에요. 그림이나 문구를 만들어 주지는 않아요.</p>
        <div class="sit">${common.map(x => `<span class="${used.has(x) ? 'b-ok' : 'b-gray'}" style="background:${used.has(x) ? '#e4f6ed' : '#f0eff3'}">${used.has(x) ? '✓ ' : ''}${x}</span>`).join('')}</div>
        ${missing.length ? `<p class="small" style="margin-top:8px">빠진 상황 ${missing.length}개: ${missing.join(', ')}</p>` : '<p class="small" style="margin-top:8px;color:var(--ok)">일반 상황을 모두 담았어요.</p>'}
      </div>

      <h2 style="font-size:1.15em;margin:6px 0 10px">③ 권리 증빙 목록</h2>
      <div class="card" style="margin-bottom:18px">
        <p class="small muted" style="margin-bottom:10px">원본 파일, 폰트, 소재별로 이용 허락 근거를 적어 두세요. 나중에 문제가 생겼을 때 내 기록이 돼요.</p>
        <div id="rights">${(set.rights || []).map((r, k) => `<div class="rights-row"><input type="text" data-r="${k}" data-f="item" placeholder="항목 (예: 폰트 ○○체)" value="${esc(r.item)}"><input type="text" data-r="${k}" data-f="basis" placeholder="근거 (예: 직접 제작, 상업용 무료 라이선스)" value="${esc(r.basis)}"><input type="text" data-r="${k}" data-f="note" placeholder="링크·메모" value="${esc(r.note)}"><button class="btn btn-sm btn-ghost" data-rdel="${k}">삭제</button></div>`).join('')}</div>
        <button class="btn btn-sm btn-ghost" id="radd">+ 항목 추가</button>
      </div>

      <h2 style="font-size:1.15em;margin:6px 0 10px">④ 규정 점검 질문 <span class="badge b-info">${RULES.questions.length - ev.un.length}/${RULES.questions.length} 답함</span></h2>
      ${groups.map(g => `<h3 class="small muted" style="margin:14px 0 8px">${g}</h3>` + RULES.questions.filter(q => q.group === g).map(q => {
        const it = ev.items.find(i => i.q.id === q.id);
        return `<div class="q ${it.level === 'unanswered' ? 'unanswered' : ''}" id="q-${q.id}"><h4>${esc(q.q)}</h4>${q.help ? `<p class="help">${esc(q.help)}</p>` : ''}
          <div class="ans">${q.options.map(o => `<label class="${set.answers?.[q.id] === o.v ? 'sel' : ''}"><input type="radio" name="${q.id}" value="${o.v}" ${set.answers?.[q.id] === o.v ? 'checked' : ''}><span>${esc(o.label)}</span></label>`).join('')}</div>
          ${it.opt && it.opt.level !== 'ok' ? `<div class="why notice ${it.opt.level === 'block' ? 'n-err' : 'n-warn'}"><b>${it.opt.level === 'block' ? '차단' : '경고'}</b> · ${esc(it.opt.why)}</div>` : ''}
          ${it.opt?.memo ? `<textarea id="aiMemo" placeholder="AI를 어디에 어떻게 썼는지 적어 두세요 (예: 상황 아이디어 목록만 참고, 문구는 직접 씀)" style="margin-top:8px">${esc(set.aiMemo || '')}</textarea>` : ''}
        </div>`;
      }).join('')).join('')}
      <div class="notice n-warn" style="margin:14px 0">${esc(RULES.falseAnswerNotice)}</div>

      <div class="card" id="result" style="margin-top:16px">${resultHtml(ev)}</div>
      <div class="navrow"><a class="btn btn-ghost" href="#/s/${set.id}/arrange">← 정리로</a><button class="btn btn-primary" id="toExport">다음: 내보내기 →</button></div>`;
    bindHelp();

    $$('.q input[type=radio]').forEach(r => r.addEventListener('change', () => {
      set.answers = { ...(set.answers || {}), [r.name]: r.value }; Sets.save(set);
      const y = scrollY; viewCheck(set); scrollTo(0, y);
    }));
    $('#aiMemo')?.addEventListener('input', e => { set.aiMemo = e.target.value; Sets.save(set); });
    $$('[data-r]').forEach(inp => inp.addEventListener('input', () => { set.rights[inp.dataset.r][inp.dataset.f] = inp.value; Sets.save(set); }));
    $$('[data-rdel]').forEach(b => b.addEventListener('click', () => { set.rights.splice(+b.dataset.rdel, 1); Sets.save(set); const y = scrollY; viewCheck(set); scrollTo(0, y); }));
    $('#radd').addEventListener('click', () => { set.rights = [...(set.rights || []), { item: '', basis: '', note: '' }]; Sets.save(set); const y = scrollY; viewCheck(set); scrollTo(0, y); });
    $('#toExport').addEventListener('click', async () => {
      const ev2 = evaluate(set);
      if (ev2.un.length) {
        Metrics.log('check_unanswered', { n: ev2.un.length });
        await modal(`<h2>확인 안 한 항목이 있어요</h2><p>모든 질문에 답해야 다음으로 넘어갈 수 있어요. 남은 질문 ${ev2.un.length}개:</p><ul style="margin:8px 0 0 18px">${ev2.un.map(i => `<li>${esc(i.q.q)}</li>`).join('')}</ul>`, [{ label: '답하러 가기', primary: true }]);
        document.getElementById('q-' + ev2.un[0].q.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      Metrics.log('check_done', { set: set.id, blocks: ev2.blocks.length, warns: ev2.warns.length });
      set.checkedAt = Date.now(); Sets.save(set);
      location.hash = `#/s/${set.id}/export`;
    });
  }

  function resultHtml(ev) {
    if (ev.un.length) return `<b>아직 답하지 않은 질문이 ${ev.un.length}개 있어요.</b><p class="small muted">모든 질문에 답하면 결과를 보여 드려요.</p>`;
    const lines = [];
    if (ev.s.blocking) lines.push(`<div class="notice n-err" style="margin-bottom:8px"><b>규격 차단</b> · 개수나 규격 오류를 먼저 고쳐 주세요.</div>`);
    ev.blocks.forEach(b => lines.push(`<div class="notice n-err" style="margin-bottom:8px"><b>차단</b> · ${esc(b.q.q)} — ${esc(b.opt.why)}</div>`));
    ev.warns.forEach(b => lines.push(`<div class="notice n-warn" style="margin-bottom:8px"><b>경고</b> · ${esc(b.q.q)} — ${esc(b.opt.why)}</div>`));
    const head = ev.exportable
      ? `<h3 style="margin-bottom:6px">답변한 항목에서 문제를 찾지 못했어요${ev.warns.length ? ` (경고 ${ev.warns.length}개)` : ''}</h3><p class="small muted">이 결과는 승인을 보장하지 않아요. 승인 여부는 카카오가 정해요.</p>`
      : `<h3 style="margin-bottom:6px">차단 항목 ${ev.blocks.length + (ev.s.blocking ? 1 : 0)}개 — 고쳐야 내보낼 수 있어요</h3>`;
    return head + (lines.length ? `<div style="margin-top:10px">${lines.join('')}</div>` : '');
  }

  /* ---------- 5. 내보내기 ---------- */
  function viewExport(set) {
    const ev = evaluate(set), sp = spec(set);
    app().innerHTML = head(set, 'export', '내보내기', '규격 오류와 차단 항목이 없으면 번호가 붙은 PNG와 아이콘을 ZIP으로 받아요.') + `
      <div class="card" style="margin-bottom:16px">${resultHtml(ev)}</div>
      ${ev.exportable ? `
        <div class="card" style="margin-bottom:16px">
          <h3>📦 ZIP에 들어가는 파일</h3>
          <p class="small muted" style="margin:6px 0 12px">${sp.count}개 PNG (01.png ~ ${String(sp.count).padStart(2, '0')}.png)${sp.icon.separate ? ` + icon.png (${sp.icon.size}×${sp.icon.size}px, ${sp.icon.maxKB}KB 이하)` : ` · 아이콘은 스튜디오에서 ${(set.iconIndex ?? 0) + 1}번으로 지정`} · 72dpi 기록</p>
          <button class="btn btn-accent" id="zipBtn">ZIP 받기</button>
          <button class="btn btn-ghost" id="recBtn">점검 기록 받기 (.txt)</button>
          <p class="small muted" style="margin-top:10px">⚠️ 제출본(이 ZIP)을 보관해 두세요. 승인된 이미지와 콘셉트가 달라지면 제작이 중단될 수 있어요.</p>
        </div>
        <div class="card" style="margin-bottom:16px">
          <h3>다음 순서: 직접 제출하기</h3>
          <ol style="margin:10px 0 0 18px;font-size:.95em">
            <li>이모티콘 스튜디오에 로그인해 새 제안을 시작해요.</li>
            <li>종류로 <b>${sp.name}</b>을(를) 고르고 ZIP을 푼 PNG를 번호 순서대로 올려요.</li>
            <li>${sp.icon.separate ? 'icon.png를 아이콘 자리에 올려요.' : `${(set.iconIndex ?? 0) + 1}번 그림을 아이콘으로 지정해요.`}</li>
            <li>미리보기로 순서를 확인하고 제출해요. <b>제출 후 24시간 안에만 취소할 수 있어요.</b></li>
            <li>만 14세 미만이면 법정대리인 동의가 필요해요.</li>
          </ol>
          <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-primary" href="/manage#/s/${set.id}">제출했어요 — 제출 시각 기록하기 →</a><a class="btn btn-ghost" href="https://emoticonstudio.kakao.com" target="_blank" rel="noopener">이모티콘 스튜디오 열기 ↗</a></div>
        </div>` : `<div class="navrow"><a class="btn btn-primary" href="#/s/${set.id}/check">← 점검으로 돌아가 고치기</a></div>`}
      <p class="small muted">카카오와 제휴한 서비스가 아니며 심사 결과를 보장하지 않습니다.</p>`;
    bindHelp();
    $('#zipBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'ZIP 만드는 중…';
      const ev2 = evaluate(set); if (!ev2.exportable) { toast('차단 항목이 생겼어요. 점검을 다시 확인해 주세요.'); return route(); }
      const imgs = getImgs(set.id);
      const files = imgs.map((im, k) => ({ name: `${String(k + 1).padStart(2, '0')}.png`, blob: im.out }));
      if (sp.icon.separate) files.push({ name: 'icon.png', blob: await ImgTools.iconFrom(imgs[set.iconIndex ?? 0].out, sp.icon.size, sp.icon.maxKB) });
      const zip = await ImgTools.makeZip(files);
      download(`${set.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'emoticon'}_${sp.count}개.zip`, zip);
      const first = !set.exportedAt;
      set.exportedAt = Date.now(); if (set.status === 'draft') set.status = 'exported'; Sets.save(set);
      Metrics.log('zip', { set: set.id, prepMs: set.startedAt ? set.exportedAt - set.startedAt : null, kind: set.kind });
      btn.disabled = false; btn.textContent = 'ZIP 다시 받기';
      if (first) {
        confetti();
        const ans = await modal('<h2>ZIP을 받았어요 🎉</h2><p>다음 세트도 여기서 준비하시겠어요?</p>', [{ label: '아니요', value: 'no' }, { label: '잘 모르겠어요', value: 'maybe' }, { label: '네, 다음에도 쓸래요', primary: true, value: 'yes' }]);
        if (ans) Metrics.log('reuse', { set: set.id, answer: ans });
      }
    });
    $('#recBtn')?.addEventListener('click', () => {
      const imgs = getImgs(set.id), ev2 = evaluate(set);
      const t = [`[${App.SERVICE}] 점검 기록`, `세트: ${set.title} (${sp.name})`, `기록 시각: ${fmtDT(Date.now())}`, `규정 확인일: ${RULES.checkedOn} (규칙 버전 ${RULES.version})`, '',
        '■ 규격', `개수 ${imgs.length}/${sp.count}, 규격 오류 ${ev2.s.errs}장`, ...imgs.map((im, k) => `${String(k + 1).padStart(2, '0')}.png  ${im.outKB}KB  원본:${im.name}  상황:${im.situation || '-'}${im.removeBg ? '  배경 지움' : ''}`), '',
        '■ 점검 질문 답변', ...ev2.items.map(i => `- ${i.q.q}\n  → ${i.opt ? i.opt.label : '(답 없음)'}${i.opt && i.opt.level !== 'ok' ? ` [${i.opt.level === 'block' ? '차단' : '경고'}]` : ''}`),
        set.aiMemo ? `\nAI 사용 메모: ${set.aiMemo}` : '', '', '■ 권리 증빙', ...(set.rights || []).map(r => `- ${r.item}: ${r.basis} ${r.note}`), '',
        '결과: ' + (ev2.exportable ? '답변한 항목에서 문제를 찾지 못했어요 (승인을 보장하지 않음)' : '차단 항목 있음'), '이 기록은 본인 확인용이며 카카오 심사 결과와 무관합니다.'].join('\n');
      download(`${set.title}_점검기록.txt`, '\ufeff' + t, 'text/plain;charset=utf-8');
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try { RULES = await (await fetch('/assets/rules-2026-12-23.json')).json(); }
    catch (_) { app().innerHTML = '<div class="page-head"><h1>규정 파일을 불러오지 못했어요</h1><p>인터넷 연결을 확인하고 새로고침해 주세요.</p></div>'; return; }
    await Store.ready;
    window.addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
    route();
  });
})();
