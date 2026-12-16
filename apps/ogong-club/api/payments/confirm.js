// 토스페이먼츠 결제 승인 (Vercel Serverless Function).
// 시크릿 키는 Vercel 환경변수 TOSS_SECRET_KEY 에만 둡니다. 저장소에 넣지 마세요.
// 참고: 금액 검증은 orderId 규칙 + 허용 금액 목록으로 하고, 토스 승인 API가 실제 결제 금액과 대조합니다.
// 운영 전에는 주문을 DB(orders 테이블)에 저장해 서버에서 금액을 대조하도록 바꿔 주세요.

const ALLOWED_AMOUNTS = [10000, 30000];
const ORDER_ID_RE = /^ogong_(\d+)_[A-Za-z0-9]{6,40}$/;

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ message: "POST만 허용됩니다." });
  }

  const secret = process.env.TOSS_SECRET_KEY;
  if (!secret) {
    return res.status(500).json({ message: "서버에 결제 키가 설정되지 않았어요." });
  }

  const body = req.body || {};
  const paymentKey = typeof body.paymentKey === "string" ? body.paymentKey : "";
  const orderId = typeof body.orderId === "string" ? body.orderId : "";
  const amount = Number(body.amount);

  const m = ORDER_ID_RE.exec(orderId);
  if (!paymentKey || !m) {
    return res.status(400).json({ message: "결제 정보가 올바르지 않아요." });
  }
  if (!ALLOWED_AMOUNTS.includes(amount) || Number(m[1]) !== amount) {
    return res.status(400).json({ message: "약속금 금액이 맞지 않아요." });
  }

  try {
    const r = await fetch("https://api.tosspayments.com/v1/payments/confirm", {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(secret + ":").toString("base64"),
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ paymentKey, orderId, amount })
    });
    const data = await r.json();
    if (!r.ok) {
      return res.status(r.status).json({ message: data.message || "승인에 실패했어요.", code: data.code });
    }
    return res.status(200).json({
      status: data.status,
      orderId: data.orderId,
      paymentKey: data.paymentKey,
      totalAmount: data.totalAmount
    });
  } catch (err) {
    return res.status(502).json({ message: "토스 승인 서버와 통신하지 못했어요." });
  }
};
