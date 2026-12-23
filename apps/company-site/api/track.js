// 방문 기록: 브라우저가 보낸 페이지 정보 + 서버가 아는 IP·지역 → 구글 시트 '방문기록'
const { clientInfo, readBody, forward } = require('./_sheet');

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|kakaotalk-scrap|headless|lighthouse|vercel-screenshot/i;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const info = clientInfo(req);
  const b = await readBody(req);
  const s = (v, n = 200) => String(v ?? '').slice(0, n);
  const payload = {
    ...info,
    bot: BOT.test(info.ua) ? 'Y' : '',
    vid: s(b.vid, 40), path: s(b.path, 200), title: s(b.title, 100), ref: s(b.ref, 300),
    lang: s(b.lang, 20), screen: s(b.screen, 20), tz: s(b.tz, 40), localVisits: Number(b.localVisits) || '',
  };
  try {
    const out = await forward('visit', payload);
    return res.status(200).json({ ok: !!out.ok });
  } catch (e) {
    return res.status(200).json({ ok: false });
  }
};
