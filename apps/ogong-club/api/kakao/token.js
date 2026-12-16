// 카카오 로그인 후 받은 인증 코드(code)를 액세스 토큰으로 바꿔 줍니다.
// REST API 키는 서버 환경변수 KAKAO_REST_KEY 에서만 읽습니다 (코드에 넣지 않음).
module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method not allowed" });

  const { code, redirectUri } = req.body || {};
  if (!code || !redirectUri) return res.status(400).json({ error: "code and redirectUri are required" });

  const restKey = process.env.KAKAO_REST_KEY;
  if (!restKey) return res.status(500).json({ error: "server not configured" });

  try {
    const params = {
      grant_type: "authorization_code",
      client_id: restKey,
      redirect_uri: redirectUri,
      code,
    };
    // 카카오 REST 키에 클라이언트 시크릿이 켜져 있으면 KAKAO_CLIENT_SECRET 환경변수를 함께 보냅니다.
    if (process.env.KAKAO_CLIENT_SECRET) params.client_secret = process.env.KAKAO_CLIENT_SECRET;
    const body = new URLSearchParams(params);
    const r = await fetch("https://kauth.kakao.com/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded;charset=utf-8" },
      body,
    });
    const data = await r.json();
    if (!r.ok || !data.access_token) {
      // 카카오가 준 오류 내용만 전달합니다 (키·시크릿은 포함되지 않음)
      return res.status(400).json({
        error: "token exchange failed",
        kakao: [data.error, data.error_code, data.error_description || data.msg].filter(Boolean).join(" | ").slice(0, 300),
      });
    }
    return res.status(200).json({ access_token: data.access_token });
  } catch (e) {
    return res.status(500).json({ error: "kakao request failed" });
  }
};
