/**
 * 이모티콘 부업 매니저 — 신청자·방문 기록 수집 (Google Apps Script 웹앱)
 *
 * 설치
 *  1) 구글 시트 > 확장 프로그램 > Apps Script 에 이 파일 내용을 붙여넣고 저장
 *  2) (선택, 권장) 프로젝트 설정 > 스크립트 속성 > SECRET 추가 + Vercel 환경 변수 SHEET_SECRET 에 같은 값
 *     넣으면 이 주소를 아는 사람이라도 Vercel 서버를 거치지 않고는 기록할 수 없다.
 *  3) 배포 > 새 배포 > 유형: 웹 앱 / 실행: 나 / 액세스: 모든 사용자 → .../exec 주소를
 *     Vercel 환경 변수 SHEET_WEBHOOK_URL 에 넣는다.
 *  브라우저가 아니라 Vercel 서버(/api/track, /api/apply)만 이 주소를 부른다.
 */
const TABS = {
  apply: { name: '신청자', headers: ['신청 시각', '이름', '휴대폰', '이메일', '작가 단계', '관심 기능', '사용 테스트', '메시지', '개인정보 동의', 'IP', '국가', '지역', '도시', '유입 페이지', '이전 페이지', '방문자 ID', 'User-Agent'] },
  visit: { name: '방문기록', headers: ['방문 시각', 'IP', '국가', '지역', '도시', '이 IP 방문 횟수', '이 브라우저 방문 횟수', '페이지', '페이지 제목', '이전 페이지', '방문자 ID', '언어', '화면', '시간대', '봇 추정', 'User-Agent'] },
  summary: { name: '방문자요약', headers: ['IP', '첫 방문', '마지막 방문', '방문 횟수', '국가', '지역', '도시', '마지막 페이지', '마지막 User-Agent'] },
};

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const d = parse_(e);
    const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    if (secret && d.secret !== secret) return json_({ ok: false, error: 'FORBIDDEN' });
    if (d.kind === 'apply') return json_(apply_(d));
    if (d.kind === 'visit') return json_(visit_(d));
    return json_({ ok: false, error: 'UNKNOWN_KIND' });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() { return json_({ ok: true, service: 'emoticon-side-manager-log' }); }

function apply_(d) {
  const name = String(d.name || '').trim(), digits = String(d.phone || '').replace(/\D/g, '');
  if (name.length < 2 || name.length > 30) return { ok: false, error: 'INVALID_NAME' };
  if (!/^01[016789]\d{7,8}$/.test(digits)) return { ok: false, error: 'INVALID_PHONE' };
  sheet_('apply').appendRow([
    new Date(), safe_(name), "'" + phone_(digits), safe_(d.email), safe_(d.stage), safe_(d.interests), d.poc === 'Y' ? 'Y' : 'N',
    safe_(String(d.message || '').slice(0, 1000)), 'Y', safe_(d.ip), safe_(d.country), safe_(d.region), safe_(d.city),
    safe_(d.page), safe_(d.ref), safe_(d.vid), safe_(String(d.ua || '').slice(0, 300)),
  ]);
  return { ok: true };
}

function visit_(d) {
  const now = new Date(), ip = String(d.ip || '').trim();
  const sum = sheet_('summary');
  let count = 1;
  const hit = ip ? sum.getRange('A:A').createTextFinder(ip).matchEntireCell(true).findNext() : null;
  if (hit && hit.getRow() > 1) {
    const r = hit.getRow();
    count = Number(sum.getRange(r, 4).getValue() || 0) + 1;
    sum.getRange(r, 3, 1, 7).setValues([[now, count, safe_(d.country), safe_(d.region), safe_(d.city), safe_(d.path), safe_(String(d.ua || '').slice(0, 300))]]);
  } else if (ip) {
    sum.appendRow([safe_(ip), now, now, 1, safe_(d.country), safe_(d.region), safe_(d.city), safe_(d.path), safe_(String(d.ua || '').slice(0, 300))]);
  }
  sheet_('visit').appendRow([
    now, safe_(ip), safe_(d.country), safe_(d.region), safe_(d.city), count, d.localVisits || '', safe_(d.path), safe_(d.title), safe_(d.ref),
    safe_(d.vid), safe_(d.lang), safe_(d.screen), safe_(d.tz), d.bot || '', safe_(String(d.ua || '').slice(0, 300)),
  ]);
  return { ok: true, count: count };
}

function sheet_(key) {
  const t = TABS[key], ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(t.name);
  if (!sh) sh = ss.insertSheet(t.name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(t.headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, t.headers.length).setFontWeight('bold').setBackground('#efeaff');
  }
  return sh;
}

/** 처음 한 번 편집기에서 실행: 탭 3개와 머리글을 만들고 시간대를 서울로 맞춘다 */
function setup() {
  SpreadsheetApp.getActiveSpreadsheet().setSpreadsheetTimeZone('Asia/Seoul');
  Object.keys(TABS).forEach(sheet_);
  const first = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('시트1') || SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Sheet1');
  if (first && first.getLastRow() === 0 && SpreadsheetApp.getActiveSpreadsheet().getSheets().length > 1) SpreadsheetApp.getActiveSpreadsheet().deleteSheet(first);
}

function parse_(e) {
  if (e && e.postData && e.postData.contents) { try { return JSON.parse(e.postData.contents); } catch (_) {} }
  return (e && e.parameter) || {};
}
function phone_(d) { return d.length === 11 ? d.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3') : d.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3'); }
function safe_(v) { const s = String(v == null ? '' : v); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
