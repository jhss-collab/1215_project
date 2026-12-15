'use strict';
// GET /api/llm-check : 방문자가 헤더 x-llm-key로 보낸 키의 연결 상태를 점검합니다. 키는 응답에 넣지 않습니다.
const { sendJson, sendError, llmCheck, readKey } = require('../lib/merryroute');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method Not Allowed' });
  try {
    return sendJson(res, 200, await llmCheck(readKey(req)));
  } catch (err) {
    return sendError(res, err);
  }
};
