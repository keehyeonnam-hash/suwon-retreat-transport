// ===== Apps Script 연결부: 시트 읽기·쓰기, 잠금, 임시 자리 저장. 판단은 모두 Core =====
const ROSTER_TAB = '시트1';
const SIGNUP_TAB = '버스 신청';
const DISPATCH_TAB = '배차';
const SURVEY_TAB = '탑승 여부 조사';
const SIDES = { go: true, back: true };
const FAIL_MAX = 5, FAIL_SEC = 600;

function doPost(e) {
  let out;
  try { out = route_(JSON.parse(e.postData.contents)); } catch (err) { out = { error: String(err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

const TOKEN = /^[0-9a-f-]{36}$/; // 기기 임시 번호(crypto.randomUUID). ':'가 없어 'h:<token>:<side>' 열쇠가 안전하다

function route_(b) {
  const a = b.action;
  if (a === 'status') return status_();
  if (a === 'identify') return identify_(b);
  if (a === 'survey') return survey_(b);
  if (ADMIN_[a]) {
    const bad = adminCheck_(b.code);
    if (bad) return bad;
    return a === 'adminState' ? adminState_() : locked_(() => ADMIN_[a](b));
  }
  if (a === 'hold' || a === 'release' || a === 'submit') {
    if (!TOKEN.test(String(b.token))) return { error: 'bad_token' };
  }
  if (a === 'hold' ? !SIDES[b.side] : a === 'release' && b.side != null && !SIDES[b.side]) return { error: 'bad_side' };
  // 자리 잡기·풀기는 본인 확인 없이 기기 번호로
  if (a === 'hold') return locked_(() => hold_(b), 10000);
  if (a === 'release') return locked_(() => release_(b), 3000);
  const fn = { submit: submit_, cancel: cancel_ }[a];
  if (!fn) return { error: 'bad_action' };
  // 본인 확인은 잠금 밖에서(명단 IMPORTRANGE 읽기가 느릴 수 있다). 취소는 뒷자리로만
  const w = b.who || {};
  const who = a === 'cancel' ? { name: w.name, last4: w.last4, campus: w.campus } : w;
  const roster = roster_();
  if (!roster.ok) return { rosterDown: true };
  const f = lookup_(roster, signups_(), who);
  if (f.locked) return f;
  if (!f.person) return { notFound: true };
  return locked_(() => fn(b, f.person, roster.people), 10000);
}

// 쓰기 action 공통: 잠금 -> fn -> flush -> 풀기 -> status 캐시 지움
function locked_(fn, ms) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(ms || 10000)) return { busy: true };
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush(); // 시트 쓰기는 버퍼링되고 hold 삭제는 즉시라, 잠금을 풀기 전에 반영해야 다음 요청이 빈자리로 착각하지 않는다
    lock.releaseLock();
    CacheService.getScriptCache().remove('status');
  }
}

// ----- 읽기 -----
function sheet_(name) { return SpreadsheetApp.getActive().getSheetByName(name); }

function roster_() {
  const sh = sheet_(ROSTER_TAB);
  return sh ? Core.parseRoster(sh.getDataRange().getValues()) : { ok: false, people: [] };
}

function signups_() {
  const sh = sheet_(SIGNUP_TAB);
  return sh ? Core.parseSignups(sh.getDataRange().getValues()) : [];
}

function dispatch_() {
  const sh = sheet_(DISPATCH_TAB);
  if (!sh) return Core.parseDispatch([]);
  const range = sh.getDataRange(), v = range.getValues(), shown = range.getDisplayValues();
  // 시각 칸은 1899-12-30 Date로 오고 옛 시간대 오프셋 때문에 분이 틀어지므로 표시값을 쓴다
  const h = v.findIndex(r => r.some(c => String(c).trim() === '출발 시각'));
  if (h >= 0) {
    const c = v[h].findIndex(x => String(x).trim() === '출발 시각');
    for (let i = h + 1; i < v.length; i++) v[i][c] = shown[i][c];
  }
  return Core.parseDispatch(v);
}

// 임시 자리: script properties 'h:<key>:<side>' = {id, exp}
function loadHolds_() {
  const all = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(all).filter(k => k.indexOf('h:') === 0).map(k => {
    const i = k.lastIndexOf(':'), v = JSON.parse(all[k]);
    return { key: k.slice(2, i), side: k.slice(i + 1), id: v.id, exp: v.exp };
  });
}

function holdMap_(holds) {
  const m = {};
  holds.forEach(h => { m['h:' + h.key + ':' + h.side] = JSON.stringify({ id: h.id, exp: h.exp }); });
  return m;
}

// 잠금 안에서만 부른다. 바뀐 것만 지우고 쓴다
function saveHolds_(before, after) {
  const props = PropertiesService.getScriptProperties();
  const have = holdMap_(before), want = holdMap_(after), set = {};
  Object.keys(have).forEach(k => { if (!(k in want)) props.deleteProperty(k); });
  Object.keys(want).forEach(k => { if (want[k] !== have[k]) set[k] = want[k]; });
  if (Object.keys(set).length) props.setProperties(set);
}

function state_() {
  const raw = loadHolds_(), now = Date.now();
  return { d: dispatch_(), signups: signups_(), raw: raw, holds: Core.pruneHolds(raw, now), now: now };
}

function core_(s) { return { options: s.d.options, signups: s.signups, holds: s.holds }; }
function open_(s) { return Core.periodState(s.d.settings, new Date(s.now)) === 'open'; }
function options_(s, holds) { return Core.statusView(s.d, s.signups, holds || s.holds, s.now).options; }
function stamp_(d) { return Utilities.formatDate(d || new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'); }

// ----- action -----
function status_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('status');
  if (hit) return JSON.parse(hit);
  const out = Core.statusView(dispatch_(), signups_(), loadHolds_(), Date.now());
  out.campuses = campuses_();
  cache.put('status', JSON.stringify(out), 5);
  return out;
}

// 조사 화면 캠퍼스 목록(명단 읽기가 느려 10분 따로 보관). 명단이 안 읽히면 빈 목록, 보관하지 않음
function campuses_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('campuses');
  if (hit) return JSON.parse(hit);
  const r = roster_();
  if (!r.ok) return [];
  const list = Core.campusList(r.people);
  cache.put('campuses', JSON.stringify(list), 600);
  return list;
}

// 이름+끝 4자리로 찾을 때는 모든 action이 같은 fail:<이름> 횟수를 쓴다(뒷자리 무작위 대입 방지)
function lookup_(roster, signups, who) {
  who = who || {};
  const byLast4 = !String(who.phone == null ? '' : who.phone).trim();
  const cache = CacheService.getScriptCache(), fk = 'fail:n:' + String(who.name == null ? '' : who.name).trim().slice(0, 100);
  const fails = byLast4 ? Number(cache.get(fk)) || 0 : 0;
  // shortcut: CacheService는 남은 TTL을 알려 주지 않아 retrySec은 최대값(10분)
  if (fails >= FAIL_MAX) return { locked: true, retrySec: FAIL_SEC };
  const f = Core.findPerson(roster.people, signups, who);
  if (f.notFound && byLast4) cache.put(fk, String(fails + 1), FAIL_SEC);
  return f;
}

function identify_(b) {
  const roster = roster_();
  if (!roster.ok) return { rosterDown: true };
  const signups = signups_();
  // {name, phone}: 탑승자 정보 단계(연락처 전체라 실패 횟수 없음) / {name, last4, campus?}: 내 신청 보기
  const who = String(b.phone == null ? '' : b.phone).trim() ? { name: b.name, phone: b.phone } : { name: b.name, last4: b.last4, campus: b.campus };
  const f = lookup_(roster, signups, who);
  if (f.locked) return f;
  if (f.notFound) return { notFound: true };
  if (f.ambiguous) return { ambiguous: true, campuses: f.campuses };
  const mine = signups.find(x => x.key === f.person.key);
  return Object.assign(Core.identifyView(f.person, mine, mine ? dispatch_().options : []), { inRoster: !!f.person.inRoster });
}

function hold_(b) {
  const s = state_();
  if (!open_(s)) return { closed: true };
  const t = Core.takeHold(core_(s), b.token, b.id, b.side, s.now, s.d.settings.holdMin);
  if (!t.ok) return { ok: false, reason: t.reason, options: options_(s) };
  saveHolds_(s.raw, t.holds);
  return { ok: true, exp: t.exp, options: options_(s, t.holds) };
}

function release_(b) {
  const raw = loadHolds_();
  saveHolds_(raw, Core.dropHolds(Core.pruneHolds(raw, Date.now()), b.token, b.side == null ? null : b.side));
  return { ok: true };
}

function submit_(b, p, people) {
  const s = state_();
  if (!open_(s)) return { closed: true };
  const c = Core.checkSubmit(core_(s), p.key, b.go, b.back, s.now, b.token);
  if (!c.ok) return { ok: false, reason: c.reason, options: options_(s) };
  const go = Core.findOption(s.d.options, b.go), back = Core.findOption(s.d.options, b.back);
  const prev = s.signups.find(x => x.key === p.key);
  const row = Core.signupRow(p, b.info, go, back, Core.noteFor(p, b.info, people), stamp_(), prev);
  const sh = sheet_(SIGNUP_TAB);
  sh.getRange(prev ? prev.row : sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  saveHolds_(s.raw, Core.dropHolds(s.holds, b.token, null));
  return { ok: true, signup: Core.mySignup({ go: go.id, back: back.id, status: '신청' }, s.d.options) };
}

function cancel_(b, p) {
  const s = state_();
  if (!open_(s)) return { closed: true };
  const prev = s.signups.find(x => x.key === p.key);
  if (prev) {
    const sh = sheet_(SIGNUP_TAB);
    sh.getRange(prev.row, 9).setValue('취소');
    sh.getRange(prev.row, 17).setValue(stamp_());
  }
  return { ok: true };
}

function survey_(b) {
  if (!dispatch_().settings.surveyOn) return { closed: true };
  const c = Core.checkSurvey(b.answers);
  if (!c.ok) return { ok: false, field: c.field };
  return locked_(() => {
    const sh = sheet_(SURVEY_TAB);
    const key = Core.personKey(c.v.name, c.v.phone), prev = Core.parseSurvey(sh.getDataRange().getValues()).find(x => x.key === key);
    // 같은 사람이면 그 줄을 고치고 제출 시각은 처음 값(시트가 Date로 돌려주면 같은 모양 글자로)
    const created = prev && (prev.created instanceof Date ? stamp_(prev.created) : prev.created);
    const row = Core.surveyRow(c.v, stamp_(), prev && { created: created });
    sh.getRange(prev ? prev.row : sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    return { ok: true };
  });
}

// ----- 관리자: 모든 action에 code. 틀리면 fail:admin 횟수, 5번이면 10분 잠김 -----
const ADMIN_ = { adminState: true, adminSettings: adminSettings_, adminSlot: adminSlot_, adminSlotDelete: adminSlotDelete_ };

function adminCheck_(code) {
  const cache = CacheService.getScriptCache(), fails = Number(cache.get('fail:admin')) || 0;
  if (fails >= FAIL_MAX) return { locked: true, retrySec: FAIL_SEC };
  const want = PropertiesService.getScriptProperties().getProperty('ADMIN_CODE');
  if (want && String(code == null ? '' : code) === want) return null;
  cache.put('fail:admin', String(fails + 1), FAIL_SEC);
  return { badCode: true };
}

// 배차 6줄부터 마지막 줄까지 A..E 표시값(시각은 표시값이어야 분이 맞다)
function slotRows_(sh) {
  const n = sh.getLastRow() - 5;
  return n > 0 ? sh.getRange(6, 1, n, 5).getDisplayValues() : [];
}

function adminState_() {
  const sv = sheet_(SURVEY_TAB);
  const out = Core.adminView(dispatch_(), slotRows_(sheet_(DISPATCH_TAB)), signups_(), sv ? Core.parseSurvey(sv.getDataRange().getValues()) : []);
  out.sheetUrl = SpreadsheetApp.getActive().getUrl();
  return out;
}

function adminSettings_(b) {
  const c = Core.checkSettings(b, dispatch_().options.some(o => o.dir !== 'both'));
  if (!c.ok) return c;
  const sh = sheet_(DISPATCH_TAB), at = { start: 'B1', end: 'B2', signupOn: 'E1', surveyOn: 'E2', notice: 'B4' };
  if ('notice' in c.v) sh.getRange('A4').setValue(Core.LABELS.notice); // setup을 다시 돌리지 않아도 이름표가 생기게
  Object.keys(c.v).forEach(k => sh.getRange(at[k]).setValue(c.v[k]));
  return { ok: true };
}

// 방향 칸 드롭다운을 앱이 아는 이름으로. 시트에서 목록을 바꾸면 앱의 저장이 '확인 규칙 위반'으로 거부되므로 저장 때마다 맞춘다
function dirRule_(sh) {
  sh.getRange('A6:A').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(Core.DIRS, true).setAllowInvalid(false).setHelpText('편 추가·수정은 관리자 화면에서 해 주세요').build());
}

const slotRowOk_ = (sh, row) => Number.isInteger(row) && row >= 6 && row <= sh.getLastRow();

function adminSlot_(b) {
  const c = Core.checkSlot(b);
  if (!c.ok) return c;
  const sh = sheet_(DISPATCH_TAB);
  let row = b.row;
  if (row != null) {
    if (!slotRowOk_(sh, row)) return { ok: false, reason: 'bad_row' };
  } else {
    const i = slotRows_(sh).findIndex(r => r.every(x => x === '')); // 지운 자리부터 채운다
    row = i >= 0 ? i + 6 : Math.max(sh.getLastRow(), 5) + 1;
  }
  dirRule_(sh);
  sh.getRange(row, 1, 1, 5).setValues([c.row]);
  return { ok: true, row: row };
}

function adminSlotDelete_(b) {
  const sh = sheet_(DISPATCH_TAB);
  if (!slotRowOk_(sh, b.row)) return { ok: false, reason: 'bad_row' };
  sh.getRange(b.row, 1, 1, 5).clearContent();
  return { ok: true };
}

// ----- 시트 설정: 처음 한 번 실행. 다시 실행해도 안전(탭·머리글·확인 규칙은 있으면 두고, 수식은 다시 쓰고, 데이터 줄은 지우지 않는다) -----
function setup() {
  const ss = SpreadsheetApp.getActive();
  const roster = ss.getSheetByName(ROSTER_TAB);
  if (!roster) throw new Error("'" + ROSTER_TAB + "' 탭이 없습니다.");
  // 아무것도 바꾸기 전에 원본 IMPORTRANGE부터 찾는다
  const src = Core.importSource(roster.getRange('A1').getFormula());
  if (!src) throw new Error("'" + ROSTER_TAB + "' A1에서 IMPORTRANGE 수식을 찾지 못했습니다. A1에 원래 명단 수식(=IMPORTRANGE(\"…\", \"수원!A:L\"))을 다시 넣고 실행해 주세요. 아무것도 바꾸지 않았습니다.");
  const tab = n => ss.getSheetByName(n) || ss.insertSheet(n);

  const sg = tab(SIGNUP_TAB);
  if (sg.getRange('A1').getValue() === '') sg.getRange(1, 1, 1, Core.SIGNUP_HEAD.length).setValues([Core.SIGNUP_HEAD]);
  sg.getRange('B2:C').setNumberFormat('@'); // 연락처·열쇠는 글자로(앞 0 보존)
  sg.setFrozenRows(1);
  sg.hideColumns(3);      // C 열쇠
  sg.hideColumns(15, 3);  // O 가는 id, P 오는 id, Q 수정 시각

  const dp = tab(DISPATCH_TAB);
  if (dp.getRange('A1').getValue() === '') {
    dp.getRange('A1:A3').setValues([[Core.LABELS.start], [Core.LABELS.end], [Core.LABELS.hold]]);
    dp.getRange('B3').setValue(5);
  }
  if (dp.getRange('A4').getValue() === '') dp.getRange('A4').setValue(Core.LABELS.notice); // B4: 비우면 기본 공지
  dp.getRange('B1:B2').setNumberFormat('yyyy-mm-dd hh:mm')
    .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).setHelpText('달력에서 날짜를 고른 뒤 시각을 적어 주세요. 비우면 제한 없음').build());
  if (dp.getRange('A5').getValue() === '') dp.getRange('A5:E5').setValues([Core.DISPATCH_HEAD.slice(0, 5)]);
  dp.getRange('F5:G5').setValues([Core.DISPATCH_HEAD.slice(5)]);
  dirRule_(dp);
  dp.getRange('C6:C').setNumberFormat('HH:mm');
  if (dp.getRange('A6:E').getValues().every(r => r.every(c => c === ''))) dp.getRange('A6:E6').setValues([['왕복', '버스', '9:30', '수원', '']]);
  dp.getRange('F6').setFormula(Core.DISPATCH_COUNT_FORMULA);
  dp.getRange('G6').setFormula(Core.DISPATCH_LEFT_FORMULA);
  dp.setFrozenRows(5);
  dp.getRange('D1:D2').setValues([[Core.LABELS.signupOn], [Core.LABELS.surveyOn]]);
  dp.getRange('E1:E2').insertCheckboxes(); // 빈 칸은 꺼진 상태, 이미 켠 값은 그대로

  const sv = tab(SURVEY_TAB);
  if (sv.getRange('A1').getValue() === '') sv.getRange(1, 1, 1, Core.SURVEY_HEAD.length).setValues([Core.SURVEY_HEAD]);
  sv.getRange('B2:B').setNumberFormat('@'); // 캠퍼스
  sv.getRange('F2:F').setNumberFormat('@'); // 연락처(앞 0 보존)
  sv.setFrozenRows(1);
  sv.hideColumns(12, 2); // L 열쇠, M 수정 시각

  roster.getRange('A1').setFormula(Core.rosterFormula(src.url, src.range));
  roster.getRange('M1').setValue("시트1은 수식으로 채워집니다. 직접 입력하지 마세요. 신청 수정·취소는 '버스 신청' 탭에서 하세요.");
  roster.getRange('M6:S6').setValues([Core.ROSTER_INFO_HEAD]);
  roster.getRange('M7').setFormula(Core.ROSTER_INFO_FORMULA);
  const p = roster.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0] || roster.protect();
  p.setDescription('수식 영역');
  p.removeEditors(p.getEditors()); // 소유자는 지워지지 않는다
  if (p.canDomainEdit()) p.setDomainEdit(false);
  SpreadsheetApp.flush();

  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ADMIN_CODE')) {
    const code = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    props.setProperty('ADMIN_CODE', code);
    const msg = '관리자 코드: ' + code + '\n관리자 화면에 들어갈 때 씁니다. 잊으면 [프로젝트 설정 > 스크립트 속성]의 ADMIN_CODE에서 볼 수 있습니다.';
    try { SpreadsheetApp.getUi().alert(msg); } catch (e) { console.log(msg); }
  }
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('이동 신청').addItem('남은 자리 새로고침', 'refreshStatus').addToUi();
}

function refreshStatus() {
  CacheService.getScriptCache().remove('status');
  SpreadsheetApp.getActive().toast('남은 자리를 새로 계산하도록 했습니다. 학생 화면은 10초 안에 바뀝니다.', '이동 신청');
}
