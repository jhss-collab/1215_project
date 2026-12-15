'use strict';
// 로컬 실행용 서버 (node server.js). 배포(Vercel)에서는 이 파일을 쓰지 않습니다.
// 같은 api/ 함수와 루트의 화면 파일(index.html, app.js, style.css)을 그대로 연결해 줍니다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { sendJson, sendError, llmStatus } = require('./lib/merryroute');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1';
const ROOT_DIR = __dirname;
// 화면에 쓰는 파일만 내보냅니다. 서버 코드나 설정 파일은 주소로 열 수 없게 막습니다.
const STATIC_FILES = new Set(['index.html', 'app.js', 'style.css']);

const ROUTES = {
  '/api/options': require('./api/options'),
  '/api/course': require('./api/course'),
  '/api/llm-check': require('./api/llm-check'),
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function serveStatic(pathname, res) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (!STATIC_FILES.has(rel)) {
    return sendJson(res, 404, { error: 'Not found' });
  }
  const filePath = path.join(ROOT_DIR, rel);
  fs.readFile(filePath, (err, data) => {
    if (err) return sendJson(res, 404, { error: 'Not found' });
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const handler = ROUTES[url.pathname];
  if (handler) {
    Promise.resolve(handler(req, res)).catch((err) => sendError(res, err));
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Method Not Allowed' });
  }
  try {
    serveStatic(url.pathname, res);
  } catch (err) {
    sendError(res, err);
  }
});

server.listen(PORT, HOST, () => {
  const s = llmStatus();
  console.log(`MerryRoute running at http://${HOST}:${PORT}`);
  console.log(`AI 추천: ${s.provider} / 모델 ${s.model} (방문자가 입력한 API 키를 사용합니다)`);
});
