'use strict';
// MerryRoute MVP server. 외부 패키지 없이 Node.js 18+ 기본 모듈만 사용합니다.
// LLM 제공사: Google Gemini (기본) 또는 Anthropic Claude. LLM_PROVIDER로 고릅니다.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const PLACES = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'places.json'), 'utf8'));

// ---- LLM 설정 ----
// 제공사: LLM_PROVIDER가 없으면, ANTHROPIC_API_KEY만 있을 때 anthropic, 그 외에는 google을 사용합니다.
const PROVIDER = (process.env.LLM_PROVIDER
  || (process.env.ANTHROPIC_API_KEY && !process.env.GOOGLE_API_KEY ? 'anthropic' : 'google')).toLowerCase();
const IS_GOOGLE = PROVIDER === 'google';
const PROVIDER_NAME = IS_GOOGLE ? 'Google Gemini' : 'Anthropic Claude';
const KEY_ENV = IS_GOOGLE ? 'GOOGLE_API_KEY' : 'ANTHROPIC_API_KEY';
const KEY_GUIDE = IS_GOOGLE
  ? 'Google AI Studio(https://aistudio.google.com/apikey)에서 키를 발급받으세요. 키는 보통 AIza로 시작합니다.'
  : 'Anthropic Console에서 키를 발급받으세요. 키는 보통 sk-ant-로 시작합니다.';
const MODEL = process.env.LLM_MODEL || (IS_GOOGLE ? 'gemini-2.5-flash' : 'claude-haiku-5-5');
// 앞뒤 공백과 따옴표를 제거합니다. 키는 영문·숫자·기호만 가능합니다(한글 등이 섞이면 HTTP 헤더 오류가 납니다).
const API_KEY = (process.env[KEY_ENV] || '').trim().replace(/^["']+|["']+$/g, '');
const API_KEY_FORMAT_OK = API_KEY === '' || /^[\x21-\x7e]+$/.test(API_KEY);
const ANTHROPIC_BASE = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
const GOOGLE_BASE = process.env.GOOGLE_BASE_URL || 'https://generativelanguage.googleapis.com';

const MAX_BODY = 10 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;
const rateBook = new Map();

const OPTIONS = {
  regions: [{ id: 'pilot_city', label: '시범 지역 (미정)' }],
  companions: ['연인', '친구', '가족', '혼자'],
  durations: ['2~3시간', '반나절', '하루'],
  budgets: ['부담 적게', '보통', '여유롭게'],
  transports: ['대중교통', '자동차', '도보 중심'],
  interests: ['야경·조명', '카페·디저트', '사진', '쇼핑', '전시·체험', '식사'],
};
const BUDGET_LEVEL = { '부담 적게': 1, '보통': 2, '여유롭게': 3 };
const PRICE_LEVEL = { low: 1, medium: 2, high: 3 };
const TRANSPORT_TAG = { '대중교통': 'public_transport', '자동차': 'car', '도보 중심': 'walk' };
const STOP_COUNT = { '2~3시간': 3, '반나절': 3, '하루': 4 };
const CATEGORY_LABEL = {
  park: '공원', event_space: '행사장', cafe: '카페', restaurant: '식당',
  exhibition: '전시·체험', shopping: '쇼핑', landmark: '명소',
};
const NOTICE = '운영 시간·행사 일정·입장 가능 여부는 변동될 수 있으니 방문 전 공식 안내를 확인해 주세요. 표시된 시간은 장소 체류 시간의 합이며 이동 시간은 포함하지 않습니다.';
const PLACE_BY_ID = new Map(PLACES.map((p) => [p.id, p]));

const SYSTEM_PROMPT = [
  '당신은 나들이 코스 큐레이터입니다.',
  '반드시 user 메시지의 candidates에 있는 place_id 중에서만 장소를 고르세요.',
  '장소를 새로 만들거나 주소·영업시간·가격·이동시간·행사 일정을 말하지 마세요.',
  '응답은 아래 형식의 JSON 객체 하나만 출력하세요.',
  '{"title": "문자열", "summary": "한두 문장", "stops": [{"place_id": "문자열", "order": 1, "reason": "80자 이내"}]}',
  'stops 개수는 target_stops 이하이며, 후보가 부족하면 가능한 만큼만 고르세요.',
].join('\n');

class HttpError extends Error {
  constructor(status, message, fields, detail) {
    super(message);
    this.status = status;
    this.fields = fields;
    this.detail = detail;
  }
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, '요청이 너무 큽니다.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'));
      } catch {
        reject(new HttpError(400, 'JSON 형식이 올바르지 않습니다.'));
      }
    });
    req.on('error', reject);
  });
}

function rateLimited(ip) {
  const now = Date.now();
  const hits = (rateBook.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  hits.push(now);
  rateBook.set(ip, hits);
  return hits.length > RATE_MAX;
}

// 입력값 검증 및 정규화 (클라이언트 값은 신뢰하지 않음)
function parseInput(b) {
  if (!b || typeof b !== 'object') throw new HttpError(400, '요청 형식이 올바르지 않습니다.');
  const fields = {};
  const pick = (key, allowed, msg) => {
    if (!allowed.includes(b[key])) fields[key] = msg;
    return b[key];
  };
  const region = pick('region', OPTIONS.regions.map((r) => r.id), '지원 지역을 선택해 주세요.');
  const companion = pick('companion', OPTIONS.companions, '동행 유형을 선택해 주세요.');
  const duration = pick('duration', OPTIONS.durations, '예상 소요 시간을 선택해 주세요.');
  const budget = pick('budget', OPTIONS.budgets, '예산 수준을 선택해 주세요.');
  const transport = pick('transport', OPTIONS.transports, '이동 수단을 선택해 주세요.');
  const rawInterests = Array.isArray(b.interests) ? b.interests : [];
  const interests = [...new Set(rawInterests.filter((i) => OPTIONS.interests.includes(i)))];
  if (interests.length === 0) fields.interests = '관심 활동을 최소 1개 선택해 주세요.';
  if (Object.keys(fields).length) throw new HttpError(400, '입력값을 확인해 주세요.', fields);
  return { region, companion, duration, budget, transport, interests };
}

// 1단계: 규칙 기반 후보 필터링. 후보가 부족하면 조건을 단계적으로 완화합니다.
function selectCandidates(input) {
  const need = STOP_COUNT[input.duration];
  const budget = BUDGET_LEVEL[input.budget];
  const transportTag = TRANSPORT_TAG[input.transport];
  const interests = new Set(input.interests);
  const hits = (p) => p.tags.filter((t) => interests.has(t)).length;
  const budgetOk = (p) => Math.abs(PRICE_LEVEL[p.price_level] - budget) <= 1;
  const transportOk = (p) => p.transport_tags.includes(transportTag);
  const base = PLACES.filter((p) => p.region_id === input.region);

  const steps = [
    { note: null, filter: (p) => budgetOk(p) && transportOk(p) && hits(p) > 0 },
    { note: '이동 수단 조건을 완화해 후보를 넓혔어요.', filter: (p) => budgetOk(p) && hits(p) > 0 },
    { note: '관심 활동 조건을 완화해 후보를 넓혔어요.', filter: (p) => budgetOk(p) && transportOk(p) },
    { note: '예산·이동·관심 조건을 완화해 후보를 넓혔어요.', filter: (p) => budgetOk(p) },
  ];
  let pool = [];
  let notes = [];
  for (let i = 0; i < steps.length; i++) {
    pool = base
      .filter(steps[i].filter)
      .sort((a, b) => hits(b) - hits(a) || a.id.localeCompare(b.id))
      .slice(0, 12);
    notes = i > 0 ? [steps[i].note] : [];
    if (pool.length >= need) break;
  }
  if (pool.length === 0) {
    throw new HttpError(422, '조건에 맞는 장소가 없어요. 관심 활동이나 예산 조건을 바꿔 보세요.');
  }
  if (pool.length < need) notes.push(`후보가 ${pool.length}곳뿐이라 가능한 만큼만 추천해요.`);
  return { pool, notes };
}

function mapUrl(place) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.map_query)}`;
}

function userPrompt(input, pool, need) {
  return JSON.stringify({
    conditions: input,
    target_stops: need,
    candidates: pool.map((p) => ({
      place_id: p.id,
      name: p.name,
      category: CATEGORY_LABEL[p.category] || p.category,
      tags: p.tags,
    })),
  });
}

// ---- LLM 호출 ----
// 키는 헤더로만 보냅니다(Google은 URL 쿼리에 키를 넣지 않습니다. 주소창·로그에 남기 위해서입니다).
async function callGoogle(system, user, expectJson) {
  if (!API_KEY_FORMAT_OK) throw new Error('API 키 형식 오류: 허용되지 않는 문자(한글 등)가 들어 있습니다');
  const generationConfig = { maxOutputTokens: 4096 };
  if (expectJson) generationConfig.responseMimeType = 'application/json';
  const res = await fetch(`${GOOGLE_BASE}/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': API_KEY,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`LLM HTTP ${res.status}: ${detail}`);
  }
  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || '').join('');
}

async function callAnthropic(system, user) {
  if (!API_KEY_FORMAT_OK) throw new Error('API 키 형식 오류: 허용되지 않는 문자(한글 등)가 들어 있습니다');
  const res = await fetch(`${ANTHROPIC_BASE}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1024,
      system,
      messages: [{ role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`LLM HTTP ${res.status}: ${detail}`);
  }
  const data = await res.json();
  return (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
}

function callLLM(system, user, expectJson = true) {
  return IS_GOOGLE ? callGoogle(system, user, expectJson) : callAnthropic(system, user);
}

function parseJsonLoose(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('JSON 객체를 찾지 못함');
  return JSON.parse(text.slice(start, end + 1));
}

// 2단계 검증: 스키마, 후보 ID 존재, 중복 제거, 개수 제한
function validateAi(obj, candidateIds) {
  if (!obj || !Array.isArray(obj.stops)) throw new Error('응답 스키마 불일치: stops 배열 없음');
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title : '나들이 코스';
  const summary = typeof obj.summary === 'string' ? obj.summary : '';
  const sorted = [...obj.stops].sort((a, b) => (Number(a && a.order) || 0) - (Number(b && b.order) || 0));
  const seen = new Set();
  const stops = [];
  for (const s of sorted) {
    if (!s || typeof s.place_id !== 'string') throw new Error('stop 스키마 불일치');
    if (!candidateIds.has(s.place_id)) throw new Error(`후보에 없는 place_id: ${s.place_id}`);
    if (seen.has(s.place_id)) continue;
    seen.add(s.place_id);
    stops.push({
      place_id: s.place_id,
      reason: String(s.reason ?? '').trim().slice(0, 200) || '추천 장소예요.',
    });
  }
  if (stops.length === 0) throw new Error('stops 비어 있음');
  return {
    title: title.trim().slice(0, 60),
    summary: summary.trim().slice(0, 300),
    stops: stops.slice(0, 4),
  };
}

// AI 대신 쓰는 규칙 기반 샘플
function ruleBasedCourse(input, pool, need) {
  const interests = new Set(input.interests);
  return {
    title: '샘플 코스 (규칙 기반)',
    summary: `${input.companion}와 함께하는 ${input.duration} 나들이 샘플이에요. AI 대신 관심 활동 일치 순으로 골랐어요.`,
    stops: pool.slice(0, need).map((p) => ({
      place_id: p.id,
      reason: `선택하신 관심 활동(${p.tags.filter((t) => interests.has(t)).join(', ')})과 맞아요.`,
    })),
  };
}

// 원본 장소 데이터와 결합: 이름·주소·지도 링크는 AI가 아니라 정적 데이터에서 가져옴
function buildResponse(ai, notes, mode) {
  const stops = ai.stops.map((s, i) => {
    const p = PLACE_BY_ID.get(s.place_id);
    return {
      order: i + 1,
      id: p.id,
      name: p.name,
      category: CATEGORY_LABEL[p.category] || p.category,
      address: p.address,
      tags: p.tags,
      visit_minutes: p.default_visit_minutes,
      reason: s.reason,
      map_url: mapUrl(p),
    };
  });
  return {
    mode,
    notes,
    course: {
      title: ai.title,
      summary: ai.summary,
      stops,
      total_visit_minutes: stops.reduce((sum, s) => sum + s.visit_minutes, 0),
      notice: NOTICE,
    },
  };
}

// 실패 원인을 사람이 읽을 수 있는 문장과 해결 방법으로 바꿉니다.
function describeError(err) {
  if (!err) return 'unknown';
  const cause = err.cause ? ` (${err.cause.code || err.cause.message || err.cause})` : '';
  return `${err.message}${cause}`;
}

function setKeyCommand() {
  return `PowerShell에서 $env:${KEY_ENV} = "실제 키" 를 입력하고, 같은 창에서 node server.js를 다시 실행하세요.`;
}

function diagnose(err) {
  const msg = describeError(err);
  const m = /LLM HTTP (\d{3})/.exec(msg);
  const status = m ? Number(m[1]) : 0;
  if (/API 키 형식 오류|ByteString|greater than 255/.test(msg)) {
    return {
      cause: `API 키 자리에 한글 등 잘못된 문자가 들어 있습니다. 설명용 문구(예: 발급받은_키)를 그대로 넣은 것 같습니다.`,
      fix: `실제 키로 다시 설정하세요. ${KEY_GUIDE} ${setKeyCommand()}`,
    };
  }
  if (/API key not valid|API_KEY_INVALID|invalid x-api-key|invalid_api_key/i.test(msg) || status === 401 || status === 403) {
    return {
      cause: `${PROVIDER_NAME} API 키가 잘못되었거나 권한이 없습니다. (HTTP ${status || 400})`,
      fix: `1) ${KEY_GUIDE} 2) ${setKeyCommand()} 3) 키 앞뒤에 공백이나 따옴표가 없는지 확인하세요.`,
    };
  }
  if (status === 404) {
    return {
      cause: `모델 이름을 찾을 수 없습니다. (HTTP 404, 현재 모델: ${MODEL})`,
      fix: `$env:LLM_MODEL = "사용 가능한 모델 이름" 을 입력한 뒤 서버를 다시 실행하세요. ${IS_GOOGLE ? '사용 가능한 모델은 Google AI Studio 문서에서 확인하세요.' : 'Anthropic Console에서 확인하세요.'}`,
    };
  }
  if (status === 400) {
    return {
      cause: `${PROVIDER_NAME} API가 요청 또는 모델 설정을 거부했습니다. (HTTP 400)`,
      fix: '아래 raw 항목의 응답 메시지를 확인하세요. 모델 이름(LLM_MODEL)과 키 형식부터 점검하세요.',
    };
  }
  if (status === 429) {
    return {
      cause: '요청 한도를 넘었거나 사용 가능한 쿼터(크레딧)가 없습니다. (HTTP 429)',
      fix: IS_GOOGLE
        ? '잠시 후 다시 시도하세요. 계속되면 Google AI Studio에서 쿼터와 결제 상태를 확인하거나, LLM_MODEL을 다른 모델로 바꿔 보세요.'
        : '잠시 후 다시 시도하세요. 계속되면 Anthropic Console에서 사용량과 결제 상태를 확인하세요.',
    };
  }
  if (status >= 500) {
    return {
      cause: `${PROVIDER_NAME} 서버 오류입니다. (HTTP ${status})`,
      fix: '잠시 후 다시 시도하세요. 계속되면 제공사 상태 페이지를 확인하세요.',
    };
  }
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|UNABLE_TO_VERIFY|CERT|certificate|timeout|aborted/i.test(msg)) {
    return {
      cause: `API 서버에 연결하지 못했습니다. (${msg})`,
      fix: '인터넷 연결을 확인하세요. 회사·학교 네트워크나 보안 프로그램이 HTTPS를 가로채면 인증서 오류가 날 수 있습니다. 브라우저에서 http://127.0.0.1:3000/api/llm-check 를 열면 연결 상태를 다시 점검할 수 있습니다.',
    };
  }
  if (/스키마|stops|place_id|JSON|비어 있음/.test(msg)) {
    return {
      cause: `AI 응답 형식이 맞지 않았습니다. (${msg})`,
      fix: '일시적인 문제일 수 있어 한 번 더 시도했습니다. 반복되면 LLM_MODEL을 다른 모델로 바꿔 보세요.',
    };
  }
  return {
    cause: `알 수 없는 오류입니다. (${msg})`,
    fix: 'node server.js를 실행한 창에 출력된 [llm] 로그 줄을 복사해 전달하세요.',
  };
}

async function generateCourse(input) {
  const { pool, notes } = selectCandidates(input);
  const need = STOP_COUNT[input.duration];
  if (!API_KEY) {
    const response = buildResponse(ruleBasedCourse(input, pool, need), notes, 'rule_based');
    response.warning = {
      message: 'AI가 연결되지 않아 규칙 기반 샘플 코스를 보여드려요.',
      cause: `${KEY_ENV} 환경 변수가 설정되지 않았습니다.`,
      fix: `${KEY_GUIDE} ${setKeyCommand()}`,
    };
    return response;
  }
  const candidateIds = new Set(pool.map((p) => p.id));
  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const text = await callLLM(SYSTEM_PROMPT, userPrompt(input, pool, need), true);
      const ai = validateAi(parseJsonLoose(text), candidateIds);
      return buildResponse(ai, notes, 'ai');
    } catch (err) {
      lastError = err;
      console.error(`[llm] attempt ${attempt} failed: ${describeError(err)}`);
    }
  }
  // AI가 두 번 실패해도 서비스가 멈추지 않도록 규칙 기반 코스로 대체하고, 원인과 해결 방법을 함께 보여 줍니다.
  const diag = diagnose(lastError);
  const response = buildResponse(ruleBasedCourse(input, pool, need), notes, 'fallback');
  response.warning = {
    message: 'AI 추천에 실패해서 규칙 기반 샘플 코스로 대신 보여드려요.',
    cause: diag.cause,
    fix: diag.fix,
  };
  return response;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function serveStatic(pathname, res) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    return sendJson(res, 404, { error: 'Not found' });
  }
  fs.readFile(filePath, (err, data) => {
    if (err) return sendJson(res, 404, { error: 'Not found' });
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/api/options') {
      return sendJson(res, 200, { ...OPTIONS, llm_enabled: Boolean(API_KEY), provider: PROVIDER_NAME });
    }

    if (req.method === 'POST' && url.pathname === '/api/course') {
      const ip = req.socket.remoteAddress || 'unknown';
      if (rateLimited(ip)) throw new HttpError(429, '요청이 너무 많아요. 1분 뒤에 다시 시도해 주세요.');
      const input = parseInput(await readBody(req));
      return sendJson(res, 200, await generateCourse(input));
    }

    if (req.method === 'GET' && url.pathname === '/api/llm-check') {
      if (!API_KEY) {
        return sendJson(res, 200, {
          ok: false,
          provider: PROVIDER_NAME,
          cause: `${KEY_ENV} 환경 변수가 설정되지 않았습니다.`,
          fix: `${KEY_GUIDE} ${setKeyCommand()}`,
        });
      }
      try {
        const reply = await callLLM('Reply with the word OK.', 'ping', false);
        return sendJson(res, 200, { ok: true, provider: PROVIDER_NAME, model: MODEL, reply: reply.slice(0, 50) });
      } catch (err) {
        return sendJson(res, 200, {
          ok: false,
          provider: PROVIDER_NAME,
          model: MODEL,
          raw: describeError(err),
          ...diagnose(err),
        });
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      throw new HttpError(405, 'Method Not Allowed');
    }
    return serveStatic(url.pathname, res);
  } catch (err) {
    const isHttp = err instanceof HttpError;
    const status = isHttp ? err.status : 500;
    if (!isHttp) console.error(err);
    sendJson(res, status, {
      error: isHttp ? err.message : '서버 오류가 발생했어요.',
      fields: err.fields,
      detail: err.detail,
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`MerryRoute running at http://${HOST}:${PORT}`);
  if (!API_KEY) {
    console.log(`LLM: 미연결 (${KEY_ENV} 없음) - 규칙 기반 샘플로 동작`);
  } else if (!API_KEY_FORMAT_OK) {
    console.log(`경고: ${KEY_ENV}에 한글 등 잘못된 문자가 있습니다. 실제 키로 다시 설정하세요.`);
  } else {
    console.log(`LLM: ${PROVIDER_NAME} / 모델 ${MODEL}`);
  }
});
