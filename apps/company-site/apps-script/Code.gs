/**
 * 정현소랩스 홈페이지 신청 폼 → 구글시트 수집
 * 사용법: 구글시트 > 확장 프로그램 > Apps Script 에 붙여넣기
 *        배포 > 새 배포 > 유형: 웹 앱 / 실행: 나 / 액세스: 모든 사용자
 *        발급된 .../exec URL 을 index.html 의 SHEET_ENDPOINT 에 넣는다.
 */
const SHEET_NAME = '신청자';
const HEADERS = ['제출시각', '이름', '휴대폰', '관심 서비스', '메시지', '개인정보 동의', '유입 페이지', 'User-Agent'];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const data = parseBody_(e);

    // 봇 차단용 숨김 필드(honeypot): 값이 있으면 저장하지 않고 성공처럼 응답
    if (data.website) return json_({ ok: true });

    const name = String(data.name || '').trim();
    const digits = String(data.phone || '').replace(/[^0-9]/g, '');
    if (name.length < 2 || name.length > 30) return json_({ ok: false, error: 'INVALID_NAME' });
    if (!/^01[016789][0-9]{7,8}$/.test(digits)) return json_({ ok: false, error: 'INVALID_PHONE' });
    if (String(data.consent) !== 'true') return json_({ ok: false, error: 'NO_CONSENT' });

    const sheet = getSheet_();
    sheet.appendRow([
      new Date(),
      safe_(name),
      "'" + formatPhone_(digits),          // 앞자리 0 유지를 위해 텍스트로 저장
      safe_(data.service || ''),
      safe_(String(data.message || '').slice(0, 1000)),
      'Y',
      safe_(data.page || ''),
      safe_(String(data.ua || '').slice(0, 200)),
    ]);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// 브라우저로 URL을 열었을 때 상태 확인용
function doGet() {
  return json_({ ok: true, service: 'junghyunso-lead-form' });
}

function parseBody_(e) {
  if (e && e.postData && e.postData.contents) {
    try { return JSON.parse(e.postData.contents); } catch (_) { /* form-encoded fallback */ }
  }
  return (e && e.parameter) || {};
}

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  }
  return sh;
}

function formatPhone_(d) {
  return d.length === 11 ? d.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3')
                         : d.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');
}

// 시트 수식 주입 방지 (=, +, -, @ 로 시작하는 값)
function safe_(v) {
  const s = String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
