/* 이모티콘 부업 매니저 — 공통 스크립트
 * 머리글·바닥글, 큰 글씨, 저장소(IndexedDB), 방문 기록 전송, 모달·토스트, PoC 지표 기록
 */
(function () {
  'use strict';
  const SERVICE = '이모티콘 부업 매니저';
  const RULES_CHECKED = '2026년 12월 23일';

  const NAV = [
    ['/', '소개', 'home'],
    ['/studio', '제작 도구', 'studio'],
    ['/manage', '제안 관리', 'manage'],
    ['/ledger', '손익·정산', 'ledger'],
    ['/guide', '규정 안내', 'guide'],
    ['/settings', '설정', 'settings'],
  ];

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = n => (Number(n) || 0).toLocaleString('ko-KR') + '원';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const fmtDate = d => { if (!d) return '-'; d = new Date(d); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`; };
  const fmtDT = d => { if (!d) return '-'; d = new Date(d); return `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const daysLeft = d => Math.ceil((new Date(d) - new Date()) / 86400000);

  /* ---------- 저장소: IndexedDB (안 되면 localStorage) ---------- */
  const DB_NAME = 'emoji-side-mgr', STORE = 'kv';
  const cache = {};
  const pending = new Set();
  let db = null;
  function openDB() {
    return new Promise(resolve => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  }
  const ready = (async () => {
    db = await openDB();
    if (db) {
      await new Promise(res => {
        const tx = db.transaction(STORE, 'readonly'), st = tx.objectStore(STORE);
        const r = st.openCursor();
        r.onsuccess = () => { const c = r.result; if (c) { cache[c.key] = c.value; c.continue(); } else res(); };
        r.onerror = () => res();
      });
    } else {
      try { Object.keys(localStorage).filter(k => k.startsWith('esm.')).forEach(k => { cache[k.slice(4)] = JSON.parse(localStorage.getItem(k)); }); } catch (_) {}
    }
  })();
  const Store = {
    ready,
    get(k, def) { return k in cache ? structuredClone(cache[k]) : def; },
    set(k, v) {
      cache[k] = structuredClone(v);
      if (db) {
        try {
          const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(cache[k], k);
          const p = new Promise(r => { tx.oncomplete = r; tx.onerror = r; tx.onabort = r; });
          pending.add(p); p.then(() => pending.delete(p));
        } catch (_) {}
      }
      else { try { localStorage.setItem('esm.' + k, JSON.stringify(v)); } catch (_) {} }
    },
    all() { return structuredClone(cache); },
    flush() { return Promise.all([...pending]); },
    async replaceAll(obj) {
      for (const k of Object.keys(cache)) delete cache[k];
      if (db) await new Promise(r => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).clear(); tx.oncomplete = r; tx.onerror = r; });
      try { Object.keys(localStorage).filter(k => k.startsWith('esm.')).forEach(k => localStorage.removeItem(k)); } catch (_) {}
      for (const [k, v] of Object.entries(obj || {})) Store.set(k, v);
    },
  };

  /* ---------- 제안 세트 ---------- */
  const Sets = {
    list() { return Store.get('sets', []); },
    get(id) { return Sets.list().find(s => s.id === id); },
    save(set) {
      const all = Sets.list(); const i = all.findIndex(s => s.id === set.id);
      set.updatedAt = Date.now();
      if (i >= 0) all[i] = set; else all.unshift(set);
      Store.set('sets', all); return set;
    },
    remove(id) { Store.set('sets', Sets.list().filter(s => s.id !== id)); },
  };
  const STATUS = {
    draft: ['준비 중', 'b-gray'], exported: ['ZIP 받음', 'b-info'], submitted: ['심사 중', 'b-warn'],
    approved: ['승인', 'b-ok'], rejected: ['미승인', 'b-err'], producing: ['제작 중', 'b-info'], done: ['제작 완료', 'b-ok'], launched: ['출시', 'b-ok'],
  };

  /* ---------- PoC 지표 (진행자용, 기기 안에만 저장) ---------- */
  const Metrics = {
    log(type, data = {}) {
      const ev = Store.get('metrics', []);
      ev.push({ t: Date.now(), type, ...data });
      Store.set('metrics', ev.slice(-2000));
    },
    list() { return Store.get('metrics', []); },
  };

  /* ---------- 방문 기록 (서버가 IP·지역을 붙여 구글 시트에 기록) ---------- */
  function visitorId() {
    try {
      let v = localStorage.getItem('esm.vid');
      if (!v) { v = uid() + uid(); localStorage.setItem('esm.vid', v); }
      return v;
    } catch (_) { return 'no-storage'; }
  }
  function track() {
    if (navigator.doNotTrack === '1' || location.hostname === 'localhost' || location.protocol === 'file:') return;
    let n = 0;
    try { n = Number(localStorage.getItem('esm.visits') || 0) + 1; localStorage.setItem('esm.visits', n); } catch (_) {}
    const body = JSON.stringify({
      vid: visitorId(), path: location.pathname + location.hash, title: document.title,
      ref: document.referrer || '', lang: navigator.language || '',
      screen: `${screen.width}x${screen.height}`, localVisits: n,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    });
    try {
      if (navigator.sendBeacon) navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }));
      else fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true });
    } catch (_) {}
  }

  /* ---------- 머리글·바닥글 ---------- */
  function shell() {
    const page = document.body.dataset.page || '';
    const hdr = document.createElement('header');
    hdr.className = 'site';
    hdr.innerHTML = `<div class="wrap nav">
      <a class="logo" href="/"><i>✎</i>${SERVICE}</a>
      <ul id="navList">${NAV.map(([h, t, k]) => `<li><a href="${h}" class="${k === page ? 'on' : ''}">${t}</a></li>`).join('')}</ul>
      <div style="display:flex;gap:8px;align-items:center">
        <a class="btn btn-accent btn-sm cta-top" href="/apply">베타 신청</a>
        <button class="menu-btn" id="menuBtn" aria-label="메뉴 열기" aria-expanded="false">☰</button>
      </div></div>`;
    document.body.prepend(hdr);
    $('#menuBtn').addEventListener('click', e => {
      const open = $('#navList').classList.toggle('open');
      e.currentTarget.setAttribute('aria-expanded', open);
    });
    window.addEventListener('scroll', () => hdr.classList.toggle('scrolled', scrollY > 8), { passive: true });

    const ft = document.createElement('footer');
    ft.className = 'site';
    ft.innerHTML = `<div class="wrap">
      <div class="cols">
        <span><b style="color:var(--ink)">${SERVICE}</b> · 직접 그린 그림을 제안 파일로, 제안부터 정산까지</span>
        <nav><a href="/apply">베타 신청</a><a href="/guide">규정 안내</a><a href="/privacy">개인정보 처리방침</a><a href="/labs">정현소랩스</a></nav>
      </div>
      <p class="disc">카카오와 제휴하거나 카카오가 운영하는 서비스가 아니며, 심사 결과를 보장하지 않습니다. 규정 해석은 ${RULES_CHECKED} 기준 원문을 바탕으로 한 제품 설계용 해석이고 법률 자문이 아닙니다. 승인 여부는 카카오가 정합니다.<br>
      그림은 내 기기 안에서만 처리되며 서버로 보내지 않습니다. 방문 통계를 위해 접속 IP·대략적 지역·시각을 기록합니다 (<a class="link" href="/privacy">자세히</a>).<br>
      © 2026 정현소랩스 (JunghyunSo Labs) · junghyunso.shop</p></div>`;
    document.body.append(ft);
  }

  /* ---------- 큰 글씨 (오공클럽에서 이식) ---------- */
  function applyBig() { document.documentElement.classList.toggle('big', !!Store.get('bigText', false)); }
  try { if (localStorage.getItem('esm.big') === '1') document.documentElement.classList.add('big'); } catch (_) {}
  function setBig(on) { Store.set('bigText', !!on); try { localStorage.setItem('esm.big', on ? '1' : '0'); } catch (_) {} applyBig(); }

  /* ---------- 모달·토스트 ---------- */
  function modal(html, buttons = [{ label: '닫기', primary: true }]) {
    return new Promise(resolve => {
      const bg = document.createElement('div');
      bg.className = 'modal-bg';
      bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}<div class="row">${buttons.map((b, i) => `<button class="btn btn-sm ${b.primary ? 'btn-accent' : b.danger ? 'btn-danger' : 'btn-ghost'}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
      const close = v => { bg.remove(); resolve(v); };
      bg.addEventListener('click', e => { if (e.target === bg) close(null); const i = e.target.closest('[data-i]')?.dataset.i; if (i != null) close(buttons[i].value ?? Number(i)); });
      document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { document.removeEventListener('keydown', k); close(null); } });
      document.body.append(bg);
      bg.querySelector('.btn-accent,.btn')?.focus();
    });
  }
  let toastT;
  function toast(msg) {
    $('.toast')?.remove(); clearTimeout(toastT);
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.append(t);
    toastT = setTimeout(() => t.remove(), 2600);
  }

  /* ---------- 나타나기 애니메이션 ---------- */
  function reveal() {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .1 });
    $$('.reveal:not(.in)').forEach(el => io.observe(el));
  }

  /* ---------- 파일 내려받기 ---------- */
  function download(name, data, type = 'application/octet-stream') {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  /* ---------- 축하 효과 (정현소랩스에서 이식) ---------- */
  function confetti() {
    const c = document.createElement('canvas');
    c.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:80';
    document.body.append(c);
    const x = c.getContext('2d'); c.width = innerWidth; c.height = innerHeight;
    const colors = ['#6d4aff', '#ff7aa8', '#19b394', '#ffc24b', '#1b1a22'];
    const ps = Array.from({ length: 130 }, () => ({ x: innerWidth / 2, y: innerHeight / 3, vx: (Math.random() - .5) * 14, vy: Math.random() * -12 - 3, s: Math.random() * 7 + 4, r: Math.random() * 6, c: colors[Math.random() * colors.length | 0] }));
    let t = 0;
    (function tick() {
      x.clearRect(0, 0, c.width, c.height);
      ps.forEach(p => { p.vy += .35; p.x += p.vx; p.y += p.vy; p.r += .1; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore(); });
      if (++t < 150) requestAnimationFrame(tick); else c.remove();
    })();
  }

  window.App = { $, $$, esc, won, uid, ymd, fmtDate, fmtDT, addDays, daysLeft, Store, Sets, STATUS, Metrics, modal, toast, download, confetti, setBig, reveal, SERVICE, RULES_CHECKED };

  document.addEventListener('DOMContentLoaded', () => {
    shell(); reveal(); track();
    ready.then(applyBig);
  });
})();
