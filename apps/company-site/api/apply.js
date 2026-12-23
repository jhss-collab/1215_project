// 베타 신청: 입력값 검증 후 구글 시트 '신청자' 탭에 기록
const { clientInfo, readBody, forward } = require('./_sheet');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD' });
  const b = await readBody(req);
  if (b.website) return res.status(200).json({ ok: true }); // 봇 차단용 숨김 칸
  const name = String(b.name || '').trim();
  const phone = String(b.phone || '').replace(/\D/g, '');
  const email = String(b.email || '').trim();
  if (name.length < 2 || name.length > 30) return res.status(400).json({ ok: false, error: 'INVALID_NAME' });
  if (!/^01[016789]\d{7,8}$/.test(phone)) return res.status(400).json({ ok: false, error: 'INVALID_PHONE' });
  if (email && (email.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return res.status(400).json({ ok: false, error: 'INVALID_EMAIL' });
  if (String(b.consent) !== 'true') return res.status(400).json({ ok: false, error: 'NO_CONSENT' });
  const info = clientInfo(req);
  const s = (v, n = 200) => String(v ?? '').slice(0, n);
  try {
    const out = await forward('apply', {
      name, phone, email, stage: s(b.stage, 20), interests: s(b.interests, 120), poc: b.poc === 'Y' ? 'Y' : 'N',
      message: s(b.message, 1000), page: s(b.page, 200), ref: s(b.ref, 300), vid: s(b.vid, 40),
      ip: info.ip, country: info.country, region: info.region, city: info.city, ua: info.ua,
    });
    if (!out.ok) return res.status(502).json({ ok: false, error: out.error || 'SHEET_FAILED' });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ ok: false, error: 'SHEET_FAILED' });
  }
};
