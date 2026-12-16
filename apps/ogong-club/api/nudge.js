// AI 코치 한마디 (Vercel Serverless Function).
// Anthropic 키는 서버 환경변수 ANTHROPIC_API_KEY 에만 둡니다. 브라우저에는 키가 가지 않습니다.
// 보내는 값은 진행 숫자와 트랙 이름뿐입니다. 이름·답변 내용은 보내지 않습니다.

const MODEL = "claude-haiku-5-5";

const SYSTEM = [
  "너는 50대 초보가 AI를 처음 써 보는 21일 프로그램 '오공클럽'의 코치다.",
  "규칙: 한국어 존댓말. 두 문장 이내, 120자 이내. 칭찬은 구체적으로 하고, 다음 행동은 하나만 제안한다.",
  "AI 답은 그대로 믿지 말고 확인하는 습관을 자연스럽게 짚는다. 훈계, 과장, 영어, 의료·금융 조언은 하지 않는다.",
  "situation 이 done 이면 오늘 미션을 마친 것을 축하하고 내일을 위한 작은 힌트를 준다.",
  "situation 이 stuck 이면 막힌 것을 안심시키고, 지금 할 한 가지 동작만 안내한다 (문장 복사 → AI 앱에 붙여넣기 → 답을 길게 눌러 복사)."
].join("\n");

const ALLOWED = ["done", "stuck"];

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ message: "POST만 허용됩니다." });
  }

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(500).json({ message: "AI 키가 설정되지 않았어요." });

  const b = req.body || {};
  const situation = ALLOWED.includes(b.situation) ? b.situation : null;
  const day = Number(b.day), done = Number(b.done);
  const track = typeof b.track === "string" ? b.track.slice(0, 40) : "";
  if (!situation || !(day >= 1 && day <= 21) || !(done >= 0 && done <= 21)) {
    return res.status(400).json({ message: "요청 값이 올바르지 않아요." });
  }

  const ctx = { situation, track, day, done, total: 21, checksDoneToday: Math.max(0, Math.min(3, Number(b.lastChecks) || 0)) };

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 200,
        system: SYSTEM,
        messages: [{ role: "user", content: JSON.stringify(ctx) }]
      })
    });
    const data = await r.json();
    if (!r.ok) return res.status(502).json({ message: "AI 응답을 받지 못했어요." });
    const text = (data.content || []).filter(x => x.type === "text").map(x => x.text).join("").trim().slice(0, 200);
    if (!text) return res.status(502).json({ message: "AI 응답이 비어 있어요." });
    return res.status(200).json({ text });
  } catch (err) {
    return res.status(502).json({ message: "AI 서버와 통신하지 못했어요." });
  }
};
