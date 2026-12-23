// 구글 시트(Apps Script 웹앱)로 기록을 전달하는 공용 함수
// Vercel 프로젝트 > Settings > Environment Variables 에
//   SHEET_WEBHOOK_URL : Apps Script 웹앱 주소 (.../exec)
//   SHEET_SECRET      : Apps Script 스크립트 속성 SECRET 과 같은 값
// 을 넣는다. (값은 저장소에 쓰지 않는다)

function clientInfo(req) {
  const h = req.headers;
  const xff = String(h['x-forwarded-for'] || '');
  const ip = (h['x-real-ip'] || xff.split(',')[0] || req.socket?.remoteAddress || '').toString().trim();
  const dec = v => { try { return decodeURIComponent(String(v || '')); } catch (_) { return String(v || ''); } };
  return {
    ip,
    country: dec(h['x-vercel-ip-country']),
    region: dec(h['x-vercel-ip-country-region']),
    city: dec(h['x-vercel-ip-city']),
    lat: dec(h['x-vercel-ip-latitude']),
    lon: dec(h['x-vercel-ip-longitude']),
    ua: String(h['user-agent'] || '').slice(0, 300),
  };
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) { return {}; } }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (_) { return {}; }
}

async function forward(kind, payload) {
  const url = process.env.SHEET_WEBHOOK_URL;
  if (!url) return { ok: false, error: 'NOT_CONFIGURED' };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ kind, secret: process.env.SHEET_SECRET || '', ...payload }),
    redirect: 'follow',
  });
  const text = await res.text();
  try { return JSON.parse(text); } catch (_) { return { ok: false, error: 'BAD_RESPONSE', status: res.status }; }
}

module.exports = { clientInfo, readBody, forward };
