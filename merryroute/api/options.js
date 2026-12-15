'use strict';
// GET /api/options : 입력 선택지와 LLM 설정 상태
const { sendJson, sendError, getOptions } = require('../lib/merryroute');

module.exports = (req, res) => {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method Not Allowed' });
  try {
    return sendJson(res, 200, getOptions());
  } catch (err) {
    return sendError(res, err);
  }
};
