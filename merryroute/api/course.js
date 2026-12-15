'use strict';
// POST /api/course : 조건을 받아 나들이 코스를 돌려줍니다.
const { sendJson, sendError, handleCourse } = require('../lib/merryroute');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
  try {
    const course = await handleCourse(req);
    return sendJson(res, 200, course);
  } catch (err) {
    return sendError(res, err);
  }
};
