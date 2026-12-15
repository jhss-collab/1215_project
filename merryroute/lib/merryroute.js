'use strict';
// MerryRoute 핵심 로직. 로컬 실행(server.js)과 Vercel 서버리스 함수(api/)가 함께 씁니다.
// 운영자의 API 키는 서버에 두지 않습니다. 방문자가 '샘플 코스' 또는 '자신의 API 키로 AI 추천' 중 하나를 고르고,
// AI를 고른 경우에만 방문자가 입력한 키를 요청마다 헤더로 받아 씁니다. 키는 저장하지 않습니다.
const PLACES = require('../data/places.json');

// ---- LLM 설정 (키 없이 제공사와 모델만 환경 변수로 정합니다) ----
const PROVIDER = (process.env.LLM_PROVIDER || 'google').trim().toLowerCase();
const IS_GOOGLE = PROVIDER !== 'anthropic';
const PROVIDER_NAME = IS_GOOGLE ? 'Google Gemini' : 'Anthropic Claude';
const KEY_GUIDE = IS_GOOGLE
  ? 'Google AI Studio(https://aistudio.google.com/apikey)에서 키를 발급받을 수 있습니다.'
  : 'Anthropic Console에서 키를 발급받을 수 있습니다.';
const MODEL = process.env.LLM_MODEL || (IS_GOOGLE ? 'gemini-2.5-flash' : 'claude-haiku-5-5');
const ANTHROPIC_BASE = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
const GOOGLE_BASE = process.env.GOOGLE_BASE_URL || 'https://generativelanguage.googleapis.com';
// 한 번 호출의 제한 시간. 두 번 시도해도 서버리스 함수 제한 시간 안에 끝나도록 짧게 둡니다.
const ATTEMPT_TIMEOUT_MS = 15_000;
const KEY_MAX_LEN = 300;

const MAX_BODY = 10 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;
// 주의: 서버리스에서는 인스턴스마다 따로 세기 때문에 요청 제한은 대략적인 보호입니다.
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

// ---- HTTP 도우미 ----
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

function sendError(res, err) {
  const isHttp = err instanceof HttpError;
  const status = isHttp ? err.status : 500;
  if (!isHttp) console.error(err);
  sendJson(res, status, {
    error: isHttp ? err.message : '서버 오류가 발생했어요.',
    fields: err.fields,
    detail: err.detail,
  });
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function rateLimited(ip) {
  const now = Date.now();
  const hits = (rateBook.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  hits.push(now);
  rateBook.set(ip, hits);
  return hits.length > RATE_MAX;
}

// Vercel은 JSON 본문을 req.body로 미리 파싱합니다. 로컬에서는 직접 읽습니다.
function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return parseJsonText(req.body);
    return req.body;
  }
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
        resolve(parseJsonText(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function parseJsonText(text) {
  try {
    return JSON.parse(text || 'null');
  } catch {
    throw new HttpError(400, 'JSON 형식이 올바르지 않습니다.');
  }
}

// ---- API 키 (방문자가 헤더 x-llm-key로 보냅니다. 저장하지 않습니다) ----
function normalizeKey(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^["']+|["']+$/g, '');
}

// 키 형식 문제를 사람이 읽을 문장으로 돌려줍니다. 문제가 없으면 빈 문자열입니다.
function keyProblem(key) {
  if (key.length > KEY_MAX_LEN) return 'API 키 길이가 너무 깁니다. 복사한 키가 맞는지 확인하세요.';
  if (!/^[\x21-\x7e]+$/.test(key)) {
    return 'API 키에 한글이나 공백 등 허용되지 않는 문자가 있습니다. 복사한 실제 키만 붙여 넣으세요.';
  }
  return '';
}

function readKey(req) {
  return normalizeKey(req.headers['x-llm-key']);
}

// ---- 입력 검증 ----
function parseInput(b) {
  if (!b || typeof b !== 'object') throw new HttpError(400, '요청 형식이 올바르지 않습니다.');
  const fields = {};
  const pick = (key, allowed, msg) => {
    if (!allowed.includes(b[key])) fields[key] = msg;
    return b[key];
  };
  const mode = b.mode === 'ai' || b.mode === 'rule' ? b.mode : null;
  if (!mode) fields.mode = '추천 방식을 선택해 주세요.';
  const region = pick('region', OPTIONS.regions.map((r) => r.id), '지원 지역을 선택해 주세요.');
  const companion = pick('companion', OPTIONS.companions, '동행 유형을 선택해 주세요.');
  const duration = pick('duration', OPTIONS.durations, '예상 소요 시간을 선택해 주세요.');
  const budget = pick('budget', OPTIONS.budgets, '예산 수준을 선택해 주세요.');
  const transport = pick('transport', OPTIONS.transports, '이동 수단을 선택해 주세요.');
  const rawInterests = Array.isArray(b.interests) ? b.interests : [];
  const interests = [...new Set(rawInterests.filter((i) => OPTIONS.interests.includes(i)))];
  if (interests.length === 0) fields.interests = '관심 활동을 최소 1개 선택해 주세요.';
  if (Object.keys(fields).length) throw new HttpError(400, '입력값을 확인해 주세요.', fields);
  return { mode, region, companion, duration, budget, transport, interests };
}

// ---- 1단계: 규칙 기반 후보 필터링 (후보가 부족하면 조건을 단계적으로 완화) ----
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
    conditions: { companion: input.companion, duration: input.duration, budget: input.budget, transport: input.transport, interests: input.interests },
    target_stops: need,
    candidates: pool.map((p) => ({
      place_id: p.id,
      name: p.name,
      category: CATEGORY_LABEL[p.category] || p.category,
      tags: p.tags,
    })),
  });
}

// ---- LLM 호출 (키는 헤더로만 보냅니다. Google도 URL 쿼리에 키를 넣지 않습니다) ----
async function callGoogle(system, user, expectJson, key) {
  const generationConfig = { maxOutputTokens: 4096 };
  if (expectJson) generationConfig.responseMimeType = 'application/json';
  const res = await fetch(`${GOOGLE_BASE}/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig,
    }),
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`LLM HTTP ${res.status}: ${detail}`);
  }
  const data = await res.json();
  const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  return parts.map((p) => p.text || '').join('');
}

async function callAnthropic(system, user, key) {
  const res = await fetch(`${ANTHROPIC_BASE}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1024,
      system,
      messages: [{ role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`LLM HTTP ${res.status}: ${detail}`);
  }
  const data = await res.json();
  return (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
}

function callLLM(system, user, expectJson, key) {
  const problem = keyProblem(key);
  if (problem) throw new Error(`API 키 형식 오류: ${problem}`);
  return IS_GOOGLE ? callGoogle(system, user, expectJson, key) : callAnthropic(system, user, key);
}

function parseJsonLoose(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('JSON 객체를 찾지 못함');
  return JSON.parse(text.slice(start, end + 1));
}

// ---- 2단계: AI 응답 검증 (후보 ID 존재, 중복 제거, 개수 제한) ----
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

// AI 없이 관심 활동 일치 순으로 고른 샘플
function ruleBasedCourse(input, pool, need) {
  const interests = new Set(input.interests);
  return {
    title: '샘플 코스',
    summary: `${input.companion}와 함께하는 ${input.duration} 나들이 샘플이에요. AI 없이 관심 활동 일치 순으로 골랐어요.`,
    stops: pool.slice(0, need).map((p) => ({
      place_id: p.id,
      reason: `선택하신 관심 활동(${p.tags.filter((t) => interests.has(t)).join(', ')})과 맞아요.`,
    })),
  };
}

// 원본 장소 데이터와 결합: 이름·주소·지도 링크는 AI가 아니라 정적 데이터에서 가져옵니다.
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

// ---- 실패 원인 진단 (키 값은 메시지에 넣지 않습니다) ----
function describeError(err) {
  if (!err) return 'unknown';
  const cause = err.cause ? ` (${err.cause.code || err.cause.message || err.cause})` : '';
  return `${err.message}${cause}`;
}

function diagnose(err) {
  const msg = describeError(err);
  const m = /LLM HTTP (\d{3})/.exec(msg);
  const status = m ? Number(m[1]) : 0;
  if (/API 키 형식 오류|ByteString|greater than 255/.test(msg)) {
    return {
      cause: '입력한 API 키에 허용되지 않는 문자가 들어 있습니다.',
      fix: '복사한 실제 키를 다시 붙여 넣으세요. 설명 문구나 한글이 섞이지 않았는지 확인하세요.',
    };
  }
  if (/API key not valid|API_KEY_INVALID|invalid x-api-key|invalid_api_key/i.test(msg) || status === 401 || status === 403) {
    return {
      cause: `${PROVIDER_NAME} API 키가 잘못되었거나 권한이 없습니다. (HTTP ${status || 400})`,
      fix: `입력한 키를 확인하세요. 키를 새로 만들었다면 새 키를 입력하세요. ${KEY_GUIDE}`,
    };
  }
  if (status === 404) {
    return {
      cause: `이 키로 모델을 찾을 수 없습니다. (HTTP 404, 모델: ${MODEL})`,
      fix: '서버에 설정된 모델 이름(LLM_MODEL)이 이 키에서 쓸 수 없는 것 같습니다. 운영자에게 확인을 요청하거나 샘플 코스를 이용하세요.',
    };
  }
  if (status === 400) {
    return {
      cause: `${PROVIDER_NAME} API가 요청을 거부했습니다. (HTTP 400)`,
      fix: '입력한 키가 맞는지 확인하세요. 아래 raw 항목의 응답 메시지도 함께 확인하세요.',
    };
  }
  if (status === 429) {
    return {
      cause: '이 키의 요청 한도를 넘었거나 사용 가능한 쿼터(크레딧)가 없습니다. (HTTP 429)',
      fix: '잠시 후 다시 시도하거나, 키의 쿼터와 결제 상태를 확인하세요.',
    };
  }
  if (status >= 500) {
    return {
      cause: `${PROVIDER_NAME} 서버 오류입니다. (HTTP ${status})`,
      fix: '잠시 후 다시 시도하세요. 계속되면 샘플 코스를 이용하세요.',
    };
  }
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|UNABLE_TO_VERIFY|CERT|certificate|timeout|aborted/i.test(msg)) {
    return {
      cause: `AI 서버에 연결하지 못했습니다. (${msg})`,
      fix: '인터넷 연결이나 보안 프로그램 설정을 확인하세요. 샘플 코스로도 이용할 수 있습니다.',
    };
  }
  if (/스키마|stops|place_id|JSON|비어 있음/.test(msg)) {
    return {
      cause: `AI 응답 형식이 맞지 않았습니다. (${msg})`,
      fix: '일시적인 문제일 수 있어 한 번 더 시도했습니다. 다시 시도하거나 샘플 코스를 이용하세요.',
    };
  }
  return {
    cause: `알 수 없는 오류입니다. (${msg})`,
    fix: '문제가 계속되면 운영자에게 이 내용을 전달하세요.',
  };
}

// ---- 코스 생성 ----
// mode 'rule': AI 없이 샘플 코스. mode 'ai': 방문자 키로 AI 추천, 실패하면 샘플 코스로 대체하고 원인을 알려 줍니다.
async function generateCourse(input, llmKey) {
  const { pool, notes } = selectCandidates(input);
  const need = STOP_COUNT[input.duration];
  if (input.mode === 'rule') {
    return buildResponse(ruleBasedCourse(input, pool, need), notes, 'rule_based');
  }
  const candidateIds = new Set(pool.map((p) => p.id));
  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const text = await callLLM(SYSTEM_PROMPT, userPrompt(input, pool, need), true, llmKey);
      const ai = validateAi(parseJsonLoose(text), candidateIds);
      return buildResponse(ai, notes, 'ai');
    } catch (err) {
      lastError = err;
      console.error(`[llm] attempt ${attempt} failed: ${describeError(err)}`);
    }
  }
  const diag = diagnose(lastError);
  const response = buildResponse(ruleBasedCourse(input, pool, need), notes, 'fallback');
  response.warning = {
    message: 'AI 추천에 실패해서 샘플 코스로 대신 보여드려요.',
    cause: diag.cause,
    fix: diag.fix,
  };
  return response;
}

// ---- 공개 함수: api/ 와 server.js 가 사용 ----
function llmStatus() {
  return { provider: PROVIDER_NAME, model: MODEL };
}

function getOptions() {
  return { ...OPTIONS, provider: PROVIDER_NAME, model: MODEL };
}

// 방문자가 입력한 키로 연결을 점검합니다. 운영자 키는 쓰지 않습니다.
async function llmCheck(rawKey) {
  const key = normalizeKey(rawKey);
  if (!key) {
    return {
      ok: false,
      provider: PROVIDER_NAME,
      cause: 'API 키가 입력되지 않았습니다.',
      fix: '키를 입력란에 넣고 다시 점검하세요. 입력한 키는 저장되지 않습니다.',
    };
  }
  const problem = keyProblem(key);
  if (problem) {
    return { ok: false, provider: PROVIDER_NAME, cause: problem, fix: '복사한 실제 키를 다시 붙여 넣으세요.' };
  }
  try {
    const reply = await callLLM('Reply with the word OK.', 'ping', false, key);
    return { ok: true, provider: PROVIDER_NAME, model: MODEL, reply: reply.slice(0, 50) };
  } catch (err) {
    return {
      ok: false,
      provider: PROVIDER_NAME,
      model: MODEL,
      raw: describeError(err),
      ...diagnose(err),
    };
  }
}

// POST /api/course 전체 처리: 요청 제한 → 본문 → 검증 → 키 확인 → 코스 생성
async function handleCourse(req) {
  if (rateLimited(clientIp(req))) {
    throw new HttpError(429, '요청이 너무 많아요. 1분 뒤에 다시 시도해 주세요.');
  }
  const input = parseInput(await readJsonBody(req));
  let llmKey = '';
  if (input.mode === 'ai') {
    llmKey = readKey(req);
    if (!llmKey) throw new HttpError(400, '입력값을 확인해 주세요.', { apikey: 'API 키를 입력해 주세요.' });
    const problem = keyProblem(llmKey);
    if (problem) throw new HttpError(400, '입력값을 확인해 주세요.', { apikey: problem });
  }
  return generateCourse(input, llmKey);
}

module.exports = {
  HttpError,
  sendJson,
  sendError,
  getOptions,
  llmCheck,
  llmStatus,
  readKey,
  handleCourse,
};
