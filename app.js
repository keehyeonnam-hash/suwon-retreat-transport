// 학생 화면: 첫 화면(버튼 셋) → 탑승 여부 조사 / 이동 신청(출발지 → 시간표 → 오는 길 → 탑승자 → 탑승권) / 내 신청 보기.
// 판단(본인 확인·남은 자리·자리 잡기)은 서버가 하고, 여기서는 상태·요청·화면 전환만 한다.
// 배포한 Apps Script 웹 앱 주소(https://script.google.com/macros/s/…/exec)를 아래 따옴표 안에 넣어 주세요.
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwgu-Kp5jvgkETIz5VVpurGGZ52HNSiInAqxmnv9R9CEKBucYiGljMNNSo1ros40TnH/exec';

const QS = new URLSearchParams(location.search);
const MOCK = QS.get('mock') === '1'; // 개발용: mock.js 가짜 서버. 이 값이 없으면 mock.js는 불러오지도 않는다
const DAY = { go: '12/28(월)', back: '12/30(수)' };
const LONG_DAY = { go: '12월 28일 (월)', back: '12월 30일 (수)' };
const SIDE = { go: '가는 편', back: '오는 편' };
const OTHER = { go: 'back', back: 'go' };
const SELF = '자차';
const ETC = '기타';
const MSG = {
  full: '방금 만석이 됐어요. 다른 편을 골라 주세요.',
  expired: '자리가 풀렸어요, 다시 골라 주세요.',
  changed: '배차가 바뀌었어요, 다시 골라 주세요.',
  net: '연결이 원활하지 않아요. 잠시 후 다시 시도해 주세요.',
  rosterDown: '명단을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
  error: '문제가 생겼어요. 잠시 후 다시 시도해 주세요.',
  contact: '변경은 담당 간사님께 연락해 주세요.',
  again: '본인 확인을 다시 해 주세요.',
  closed: '신청이 마감됐어요.',
};
const FIELD_MSG = {
  campus: '캠퍼스를 골라 주세요.', name: '이름을 적어 주세요.', gender: '성별을 골라 주세요.', hakbun: '학번을 적어 주세요.',
  phone: '연락처를 전체(예: 010-1234-5678) 적어 주세요.', attend: '참석 여부를 골라 주세요.', go: '가는 날 방법을 골라 주세요.',
  back: '오는 날 방법을 골라 주세요.', arrive: '천안아산역 도착 시간을 골라 주세요.', notify: '알려 주실지 골라 주세요.',
};

// 기기 임시 번호. 자리 잡기·풀기·신청에 쓴다(새로고침해도 같은 탭이면 유지)
const TOKEN = sessionStorage.getItem('token') || crypto.randomUUID();
sessionStorage.setItem('token', TOKEN);

// ===== 상태 =====
// 이름·연락처·뒷자리는 저장하지 않고 메모리에만 둔다(새로고침하면 첫 화면부터)
const S = {
  screen: 'loading', // setup|error|home|survey|thanks|kind|depart|times|passenger|ticket|lookup
  trip: null,        // 'round' 왕복 | 'one' 편도 | 'self' 개별 이동
  mode: null,        // 'round' 왕복 | 'go' 가는 날만 | 'back' 오는 날만 | 'self' 버스 안 탐
  side: 'go',        // depart·times 화면이 다루는 방향
  status: null,      // status 응답
  who: null,         // 서버에 보내는 본인 정보: 내 신청 보기로 확인했으면 {name,last4,campus}, 신청했으면 {name,phone}
  me: null,          // 화면 표시용 {name, campus}
  found: null,       // identify 응답(탑승자 단계·내 신청 보기)
  foundKey: '',      // found가 어떤 이름|연락처의 결과인지
  signup: null,      // 내 신청('신청' 상태만)
  sel: { go: null, back: null },
  exp: { go: null, back: null }, // 임시 자리 만료 시각(ms). 정원 없는 편·내 신청 그대로는 null
  place: { go: null, back: null }, // 고른 출발지(자차면 '자차')
  form: {}, msg: '', sheetMsg: '', errField: '', sheet: false, ambiguous: null, done: false, pending: false,
};

const opts = () => (S.status ? S.status.options : []);
const findOpt = id => (id && S.status ? Core.findOption(S.status.options, id) : null);
const isRound = id => (findOpt(id) || {}).dir === 'round';
const isOpen = () => !!S.status && !!S.status.signupOpen;
const mine = (side, id) => !!S.signup && S.signup[side] === id;
// 그 방향에서 고를 수 있는 버스·셔틀(자차 빼고). 오는 길 목록에 왕복은 없다(가는 길에서 고른다)
const sideOpts = side => opts().filter(o => o.dir !== 'both' && (side === 'go' ? o.labelGo : o.labelBack && o.dir !== 'round'));
// 고른 종류에 맞는 편: 왕복은 왕복 편만, 편도는 그 날 편도만
const modeOpts = side => sideOpts(side).filter(o => (S.mode === 'round' ? o.dir === 'round' : o.dir === side));
const places = side => Array.from(new Set(modeOpts(side).map(o => o.place)));
const placeOf = id => { const o = findOpt(id); return !o ? null : o.dir === 'both' ? SELF : o.place; };

function drop(side) {
  if (isRound(S.sel[side])) { S.sel = { go: null, back: null }; S.exp = { go: null, back: null }; return; }
  S.sel[side] = null; S.exp[side] = null;
}
function clearSel() { S.sel = { go: null, back: null }; S.exp = { go: null, back: null }; }
const holding = () => !!(S.exp.go || S.exp.back);

// ===== 요청 =====
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function send(body) {
  if (MOCK) return window.MockServer.call(body);
  const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify(body) }); // 머리글 없이 보내야 CORS 사전 요청이 없다
  return res.json();
}

// {busy}나 네트워크 오류(동시 실행 한도를 넘으면 구글이 오류 페이지를 준다)면 2~5초 무작위 간격으로 최대 4분 다시 보낸다.
// 서버는 자리 잡기·신청을 한 명씩 처리해 1분에 20~30명이라, 100명이 몰리면 4분쯤 걸린다(2026-12-21 실제 시험). 입력은 그대로 둔다
async function api(body) {
  const until = Date.now() + 240000;
  S.pending = true; busy(true);
  try {
    for (;;) {
      try { const r = await send(body); if (r && !r.busy) return r; } catch (e) { /* 다시 보낸다 */ }
      if (Date.now() > until) return { netFail: true };
      document.getElementById('busy-text').textContent = '신청하는 사람이 많아 순서대로 처리하고 있어요. 이 화면을 닫지 말고 기다려 주세요';
      await sleep(2000 + Math.random() * 3000);
    }
  } finally { S.pending = false; busy(false); }
}

const lockedText = r => '여러 번 맞지 않아 잠시 막아 두었어요. ' + Math.ceil(r.retrySec / 60) + '분 뒤에 다시 시도해 주세요.';

// 공통 실패 응답을 처리했으면 true
function failed(r) {
  if (r.netFail) S.msg = MSG.net;
  else if (r.rosterDown) S.msg = MSG.rosterDown;
  else if (r.locked) S.msg = lockedText(r);
  else if (r.closed) {
    Object.assign(S.status, { signupOpen: false, period: 'closed' });
    clearSel(); S.sheet = false;
    S.msg = MSG.closed + ' ' + MSG.contact;
    go(S.signup ? 'ticket' : 'home');
    return true;
  } else if (r.notFound) { restart('lookup', MSG.again); return true; }
  else if (r.error) S.msg = MSG.error;
  else return false;
  render();
  return true;
}

// ===== 동작 =====
async function boot() {
  if (MOCK) document.getElementById('badge').hidden = false;
  if (!SCRIPT_URL && !MOCK) return go('setup');
  const r = await api({ action: 'status' });
  if (!r.options) { S.msg = r.netFail ? MSG.net : MSG.error; return go('error'); }
  S.status = r;
  go('home');
}

async function startSignup() {
  const r = await api({ action: 'status' }); // 최신 배차·남은 자리로 시작
  if (r.options) S.status = r;
  if (!isOpen()) { S.msg = r.options ? '' : MSG.net; return go('home'); }
  // 바꾸기: 지금 신청을 미리 골라 둔다(사라진 편, 반쪽만 남은 왕복은 비운다)
  const keep = side => (S.signup && findOpt(S.signup[side]) ? S.signup[side] : null);
  S.sel = { go: keep('go'), back: keep('back') };
  if (S.sel.go !== S.sel.back) ['go', 'back'].forEach(sd => { if (isRound(S.sel[sd])) S.sel[sd] = null; });
  S.exp = { go: null, back: null };
  S.place = { go: placeOf(S.sel.go), back: placeOf(S.sel.back) };
  S.side = 'go'; S.done = false;
  S.mode = S.signup ? modeOf(S.signup) : null; S.trip = S.mode ? (S.mode === 'go' || S.mode === 'back' ? 'one' : S.mode) : null;
  if (!S.signup) { S.msgTitle = '신청 전에 확인해 주세요'; S.msg = (S.status && S.status.notice) || Core.DEFAULT_NOTICE + ' 자리는 고른 뒤 ' + ((S.status && S.status.holdMin) || 5) + '분 동안 잡아 둬요.'; }
  go('kind');
}

// 지금 신청이 어떤 종류인지: 한쪽만 버스면 그 날 편도
function modeOf(sg) {
  const bus = id => !!id && id !== SELF;
  return bus(sg.go) && !bus(sg.back) ? 'go' : !bus(sg.go) && bus(sg.back) ? 'back' : bus(sg.go) ? 'round' : 'self';
}

// 편도: 안 타는 날은 예전 신청의 편도가 있으면 그대로 두고(편도 추가), 없으면 개별 이동
const keepOther = sd => { const id = S.signup && S.signup[sd]; return id && findOpt(id) && !isRound(id) ? id : SELF; };

function kindNext() {
  if (!S.mode || app.querySelector('#b-kindNext[disabled]')) return;
  // 개별 이동: 잡은 자리를 풀고 바로 탑승자 정보로
  if (S.mode === 'self') { releaseAll(); S.sel = { go: SELF, back: SELF }; S.place = { go: SELF, back: SELF }; return go('passenger'); }
  // 종류를 바꾸면 그 종류에 없는 편은 비운다(왕복을 풀면 반대쪽도 풀린다)
  ['go', 'back'].forEach(sd => { const id = S.sel[sd]; if (id && id !== SELF && !(S.mode === 'round' && isRound(id)) && !modeOpts(sd).some(o => o.id === id)) drop(sd); });
  S.side = S.mode === 'back' ? 'back' : 'go';
  if (!S.place[S.side] || S.place[S.side] === SELF) S.place[S.side] = placeOf(S.sel[S.side]);
  go('depart');
}

// 고르는 순간 서버가 자리를 잡는다. 정원 없는 편(자차)도 보내서 그 방향의 예전 임시 자리를 풀게 한다
async function pick(side, id) {
  const o = findOpt(id);
  if (!o || S.pending) return false;
  const hs = o.dir === 'round' ? 'go' : side;
  let exp = null;
  if (mine(hs, id) && (o.dir !== 'round' || mine('back', id))) {
    // 내 신청에 있는 편은 서버가 이미 자리로 인정한다. 다시 잡으면 두 번 세어지니 잡지 않고, 그 방향 임시 자리만 푼다
    await api({ action: 'release', token: TOKEN, side: o.dir === 'round' ? undefined : hs });
  } else {
    const r = await api({ action: 'hold', token: TOKEN, id, side: hs });
    if (r.options) S.status.options = r.options;
    if (failed(r)) return false;
    if (!r.ok) { S.msg = r.reason === 'full' ? MSG.full : MSG.changed; render(); return false; } // 실패하면 서버는 원래 자리를 그대로 둔다
    if (r.exp) exp = Date.now() + ((S.status && S.status.holdMin) || 5) * 60000; // 기기 시계 기준(서버 r.exp는 시계가 틀리면 바로 만료로 보임). 확정은 서버가 판단
  }
  if (o.dir === 'round') { S.sel = { go: id, back: id }; S.exp = { go: exp, back: exp }; }
  else {
    if (isRound(S.sel[side])) { S.sel[OTHER[side]] = null; S.exp[OTHER[side]] = null; } // 왕복을 풀면 반대쪽도 함께 풀린다
    S.sel[side] = id; S.exp[side] = exp;
  }
  S.place[side] = placeOf(id);
  render();
  return true;
}

function advance(side) {
  S.msg = '';
  if (S.mode !== 'round') { const o = OTHER[side]; S.sel[o] = keepOther(o); S.exp[o] = null; return go('passenger'); }
  if (side === 'go' && !isRound(S.sel.go)) { S.side = 'back'; if (!S.place.back) S.place.back = placeOf(S.sel.back); return go('depart'); }
  go('passenger');
}

// 뒤로: 한 단계 앞 화면. 신청 흐름을 벗어나면 잡은 자리를 푼다
function back() {
  const sc = S.screen, sd = S.side;
  if (sc === 'times') return go('depart');
  if (sc === 'depart' && sd === 'back' && S.mode === 'round') { S.side = 'go'; return go('times'); }
  if (sc === 'depart') return go('kind');
  if (sc === 'passenger' && S.mode === 'self') return go('kind');
  if (sc === 'passenger') {
    S.side = S.mode === 'round' ? (isRound(S.sel.go) ? 'go' : 'back') : S.mode;
    return go('times');
  }
  if (sc === 'kind') releaseAll();
  go(S.signup && S.who ? 'ticket' : 'home');
}

function releaseAll() {
  if (holding()) send({ action: 'release', token: TOKEN }).catch(() => {}); // 실패해도 만료되면 풀린다
  clearSel();
}

// ----- 탑승자 정보 -----
const t = k => String(S.form[k] || '').trim();
const personKey = () => t('name') + '|' + Core.digits(S.form.phone);
const canIdentify = () => !!t('name') && Core.digits(S.form.phone).length >= 10;
// 더 받을 칸: 명단에 있지만 미등록이면 미리 채운 값을 고치게, 이름+연락처로 찾았는데 명단에 없으면(신규) 새로
const needInfo = () => !!S.found && (!!S.found.prefill || (!S.who && !S.found.inRoster));
const campusOf = () => (S.form.campus === ETC ? t('campusOther') : t('campus'));
const infoOf = () => ({ campus: campusOf(), gubun: t('gubun'), gender: t('gender'), hakbun: t('hakbun') });

function fillInfo(p) {
  const list = (S.status && S.status.campuses) || [];
  const known = !p.campus || list.includes(p.campus);
  Object.assign(S.form, { campus: known ? p.campus || '' : ETC, campusOther: known ? '' : p.campus, gubun: p.gubun || '', gender: p.gender || '', hakbun: p.hakbun || '' });
}

// 한 번에 하나만: 칸 벗어남(change)과 0.7초 타이머, 신청하기가 겹쳐도 같은 요청을 기다린다
let idRun = null;
function identifyPhone() {
  clearTimeout(idTimer);
  if (!idRun) idRun = identifyOnce().finally(() => { idRun = null; });
  return idRun;
}
async function identifyOnce() {
  if (!canIdentify() || S.who) return;
  const key = personKey();
  if (S.found && S.foundKey === key) return;
  const r = await api({ action: 'identify', name: t('name'), phone: Core.digits(S.form.phone) });
  if (personKey() !== key) return; // 기다리는 사이 고쳤다(신청하기가 다시 부른다)
  if (r.notFound) { S.found = null; S.msg = FIELD_MSG.phone; return render(); }
  if (failed(r)) return;
  if (!r.found) { S.msg = MSG.error; return render(); }
  S.found = r; S.foundKey = key;
  if (r.prefill) fillInfo(r.prefill);
  else if (!r.inRoster) fillInfo({ campus: r.who.campus });
  render();
}

async function submit() {
  if (idRun) { await idRun; if (S.pending) return; } // 두 번 누른 것은 한 번만
  if (!S.who) {
    if (!canIdentify()) { S.msg = !t('name') ? FIELD_MSG.name : FIELD_MSG.phone; return render(); }
    if (!S.found || S.foundKey !== personKey()) {
      const had = needInfo();
      await identifyPhone();
      if (!S.found) return;
      if (needInfo() && !had) { S.msg = '명단에 없어서 몇 가지를 더 적어 주세요.'; return render(); }
    }
  }
  const info = needInfo() ? infoOf() : null;
  if (info && (!info.campus || !info.gubun || !info.gender || !info.hakbun)) {
    S.msg = '캠퍼스·구분·성별·학번을 모두 적어 주세요.'; return render();
  }
  const who = S.who || { name: t('name'), phone: Core.digits(S.form.phone) };
  const r = await api({ action: 'submit', token: TOKEN, who, go: S.sel.go, back: S.sel.back, info });
  if (r.options) S.status.options = r.options;
  if (failed(r)) return;
  if (!r.ok) {
    let sides;
    if (r.reason === 'holdExpired') {
      // 만료된 쪽만 비운다. 시계가 어긋나 못 고르면 새로 잡아야 하는 쪽을 모두 비운다
      const now = Date.now();
      const fresh = sd => { const o = findOpt(S.sel[sd]); return !!o && o.cap != null && !mine(sd, o.id); };
      sides = ['go', 'back'].filter(sd => fresh(sd) && !(S.exp[sd] > now));
      if (!sides.length) sides = ['go', 'back'].filter(fresh);
      S.msg = MSG.expired;
    } else {
      sides = ['go', 'back'].filter(sd => !findOpt(S.sel[sd]));
      S.msg = MSG.changed;
    }
    sides.forEach(drop);
    S.side = sides.includes('go') || !S.sel.go ? 'go' : 'back';
    return go(S.place[S.side] && S.place[S.side] !== SELF && places(S.side).includes(S.place[S.side]) ? 'times' : 'depart');
  }
  S.signup = r.signup; S.who = who;
  if (!S.me) S.me = { name: S.found ? S.found.who.name : who.name, campus: info ? info.campus : S.found ? S.found.who.campus : '' };
  clearSel(); S.done = true;
  go('ticket');
}

// ----- 내 신청 보기·취소 -----
const last4Of = p => [0, 1, 2, 3].map(i => Core.digits(S.form[p + i]).slice(-1)).join('');
const clearDigits = p => [0, 1, 2, 3].forEach(i => { S.form[p + i] = ''; });

async function lookup(w) {
  const r = await api({ action: 'identify', name: w.name, last4: w.last4, campus: w.campus || '' });
  if (r.notFound) { clearDigits('d'); S.msg = '찾지 못했어요. 이름과 뒷자리를 다시 확인해 주세요.'; return render(); }
  if (failed(r)) return;
  if (r.ambiguous) { S.ambiguous = { w, campuses: r.campuses }; return render(); }
  S.ambiguous = null; clearDigits('d');
  S.who = { name: w.name, last4: w.last4, campus: w.campus || '' };
  S.me = r.who; S.found = r; S.done = false;
  if (r.prefill) fillInfo(r.prefill);
  S.signup = r.signup && r.signup.status !== '취소' ? r.signup : null;
  go('ticket');
}

async function cancel() {
  const last4 = last4Of('c');
  if (last4.length !== 4) { S.sheetMsg = '뒷자리 4개를 모두 넣어 주세요.'; render(); return focus('f-c0'); }
  const r = await api({ action: 'cancel', who: { name: S.who.name, last4, campus: (S.me && S.me.campus) || S.who.campus || '' } });
  clearDigits('c');
  if (r.notFound) { S.sheetMsg = '뒷자리가 맞지 않아요. 다시 확인해 주세요.'; render(); return focus('f-c0'); }
  if (r.locked) { S.sheetMsg = lockedText(r); render(); return focus('f-c0'); }
  if (failed(r)) return;
  S.sheet = false; S.signup = null; S.done = false;
  S.msg = '신청을 취소했어요.';
  go('ticket');
}

function openSheet() { S.sheet = true; S.sheetMsg = ''; clearDigits('c'); render(); focus('f-c0'); }
function closeSheet() { S.sheet = false; render(); focus('b-cancelOpen'); }

// ----- 탑승 여부 조사 -----
function surveyAnswers() {
  const a = { campus: campusOf(), name: t('name'), gender: t('gender'), hakbun: t('hakbun'), phone: t('phone'), attend: t('attend'), go: '', back: '', arrive: '', notify: t('notify') };
  if (a.attend !== '못 가요') { a.go = t('go'); a.back = t('back'); if (a.go === '천안아산역 셔틀') a.arrive = t('arrive'); }
  return a;
}
function fieldError(field) {
  S.errField = FIELD_MSG[field] ? field : ''; S.msg = FIELD_MSG[field] || MSG.error;
  render(); // 팝업 [확인]을 누르면 그 칸으로 간다(noticeOk)
}
async function sendSurvey() {
  const a = surveyAnswers();
  const c = Core.checkSurvey(a); // 서버와 같은 검사로 먼저 알려 준다
  if (!c.ok) return fieldError(c.field);
  const r = await api({ action: 'survey', answers: a });
  if (r.closed) { S.status.surveyOpen = false; S.msg = '지금은 조사를 받지 않아요.'; return go('home'); }
  if (r.ok === false && r.field) return fieldError(r.field);
  if (failed(r)) return;
  S.errField = '';
  go('thanks');
}

function restart(screen, msg) {
  releaseAll();
  clearTimeout(idTimer);
  // 같은 휴대폰을 다음 사람이 쓸 수 있어 입력한 것(이름·연락처·뒷자리·조사 답)을 모두 지운다
  Object.assign(S, { who: null, me: null, found: null, foundKey: '', signup: null, form: {}, sheet: false, ambiguous: null, done: false, msg: msg || '' });
  go(screen);
}

async function refresh() {
  let r;
  try { r = await send({ action: 'status' }); } catch (e) { return; }
  if (!r || !r.options || S.pending || !FLOW.includes(S.screen)) return;
  S.status = r;
  if (!r.signupOpen) return failed({ closed: true });
  if (S.screen !== 'passenger') render(); // 탑승자 화면은 입력(한글 조합) 중에 다시 그리지 않는다
}

// 1초마다 남은 시간, 신청 흐름에서는 10초마다 남은 자리
const FLOW = ['kind', 'depart', 'times', 'passenger'];
let ticks = 0;
setInterval(() => {
  if (!FLOW.includes(S.screen)) return;
  const now = Date.now();
  const lost = ['go', 'back'].filter(sd => S.exp[sd] && S.exp[sd] <= now);
  if (lost.length) {
    lost.forEach(drop); S.msg = MSG.expired;
    if (S.screen === 'passenger') { S.side = lost[0]; return go('times'); }
    return render();
  }
  document.querySelectorAll('[data-cd]').forEach(el => { el.textContent = leftText(el.dataset.cd); });
  if (++ticks % 10 === 0 && !S.pending) refresh();
}, 1000);

addEventListener('pagehide', () => {
  if (!holding()) return;
  const body = JSON.stringify({ action: 'release', token: TOKEN });
  if (MOCK) window.MockServer.call(JSON.parse(body));
  else if (SCRIPT_URL) navigator.sendBeacon(SCRIPT_URL, body);
});
// 뒤로 가기 캐시에서 돌아오면 pagehide로 자리를 이미 풀었다
addEventListener('pageshow', e => { if (e.persisted && holding()) { ['go', 'back'].forEach(sd => { if (S.exp[sd]) drop(sd); }); S.msg = MSG.expired; render(); } });

const ACT = {
  start: startSignup,
  survey: () => { S.errField = ''; go('survey'); },
  lookup: () => { S.ambiguous = null; go('lookup'); },
  home: () => restart('home'),
  back,
  place: v => { S.place[S.side] = v; render(); },
  timetable: () => { if (S.place[S.side]) go('times'); },
  trip: v => { S.trip = v; S.mode = v !== 'one' ? v : S.mode === 'go' || S.mode === 'back' ? S.mode : null; render(); },
  day: v => { S.mode = v; render(); },
  kindNext,
  pick: v => pick(S.side, v),
  next: () => { const o = findOpt(S.sel[S.side]); if (o && placeOf(o.id) === S.place[S.side]) advance(S.side); },
  campus: v => lookup(Object.assign({}, S.ambiguous.w, { campus: v })),
  retype: () => { S.ambiguous = null; render(); },
  change: startSignup,
  cancelOpen: openSheet,
  cancelClose: closeSheet,
  noticeOk: () => {
    render();
    const el = S.errField && document.querySelector(`[data-field="${S.errField}"]`);
    if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
  },
  reload: () => location.reload(),
};
const FORM = {
  passenger: submit,
  lookup: () => {
    const name = t('name'), last4 = last4Of('d');
    if (!name || last4.length !== 4) { S.msg = '이름과 연락처 뒷자리 4개를 입력해 주세요.'; return render(); }
    lookup({ name, last4 });
  },
  cancel,
  survey: sendSurvey,
};

// ===== 화면 =====
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const btn = (act, text, cls, v, attrs) => `<button type="button" id="b-${act}${v ? '-' + esc(v) : ''}" class="${cls || 'btn'}" data-act="${act}"${v ? ` data-v="${esc(v)}"` : ''}${attrs || ''}>${text}</button>`;
// 안내·공지는 화면 안이 아니라 레이어 팝업으로(render가 맨 위에 띄운다)
const msgBox = () => '';
const NOTICE_TITLE = '안내';
function popup() {
  return `<div class="scrim pop-scrim" data-act="noticeOk"></div>
    <div class="pop" role="alertdialog" aria-modal="true" aria-labelledby="pop-t" aria-describedby="pop-d">
      <h2 id="pop-t">${esc(S.msgTitle || NOTICE_TITLE)}</h2><p id="pop-d">${esc(S.msg)}</p>
      <button type="button" class="btn primary" id="b-noticeOk" data-act="noticeOk">확인</button></div>`;
}
const val = k => esc(S.form[k] || '');
const grow = '<div class="grow"></div>';
const chip = s => (s ? `<span class="chip">${esc(s)}</span>` : '');
const ICON_BACK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
const topBar = label => `<div class="top">${btn('back', ICON_BACK, 'back', '', ' aria-label="뒤로"')}<p>${esc(label)}</p></div>`;
const steps = n => `<div class="steps" role="img" aria-label="4단계 중 ${n}단계">${[1, 2, 3, 4].map(i => `<span${i <= n ? ' class="on"' : ''}></span>`).join('')}</div>`;
const h1 = (s, cls) => `<h1 class="title${cls ? ' ' + cls : ''}">${s}</h1>`;
const primary = (act, text, attrs) => btn(act, text, 'btn primary', '', attrs);
function when(iso) {
  const d = new Date(iso), h = d.getHours(), m = d.getMinutes();
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ' ' + m + '분' : ''}`;
}
function leftText(side) {
  const exp = side === 'all' ? Math.min(...['go', 'back'].map(sd => S.exp[sd] || Infinity)) : S.exp[side];
  const left = (exp || 0) - Date.now();
  if (!isFinite(left) || left <= 0) return '0:00';
  const s = Math.ceil(left / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const timeOf = (o, side) => (!o.time || (o.dir === 'round' && side === 'back') ? '미정' : o.time);
const kindOf = o => (o.dir === 'round' ? '왕복 ' : '') + o.kind;
const routeOf = (o, side) => (o.dir === 'both' ? ['개별 이동', '개별 이동'] : side === 'go' ? [o.place, '수련회장'] : ['수련회장', o.place]);

// 입력 칸
const input = (k, label, attrs) => `<label class="field" for="f-${k}"><span>${label}</span><input id="f-${k}" name="${k}" data-field="${k}" value="${val(k)}"${S.errField === k ? ' aria-invalid="true"' : ''} ${attrs || ''}></label>`;
function pills(k, label, list, opt) {
  opt = opt || {};
  return `<fieldset class="q${S.errField === k ? ' err' : ''}"><legend>${label}</legend>${opt.hint ? `<p class="hint">${opt.hint}</p>` : ''}
    <div class="pills${opt.cls ? ' ' + opt.cls : ''}">${list.map((v, i) => `<label class="pill" for="f-${k}-${i}"><input type="radio" id="f-${k}-${i}" name="${k}" value="${esc(v)}"${i === 0 ? ` data-field="${k}"` : ''}${S.form[k] === v ? ' checked' : ''}${opt.req ? ' required' : ''}><span>${esc(v)}</span></label>`).join('')}</div></fieldset>`;
}
function campusField(req) {
  const list = ((S.status && S.status.campuses) || []).concat(ETC);
  const sel = S.form.campus || '';
  return `<div class="field-stack"><label class="field" for="f-campus"><span>캠퍼스</span><span class="select"><select id="f-campus" name="campus" data-field="campus"${req ? ' required' : ''}${S.errField === 'campus' ? ' aria-invalid="true"' : ''}>
    <option value="">골라 주세요</option>${list.map(c => `<option${sel === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></span></label>
    ${sel === ETC ? input('campusOther', '캠퍼스 이름', `maxlength="40" autocomplete="off"${req ? ' required' : ''}`) : ''}</div>`;
}
function digitBoxes(p, label) {
  return `<div class="field"><span id="lbl-${p}">${label}</span><div class="digits" role="group" aria-labelledby="lbl-${p}">${[0, 1, 2, 3].map(i =>
    `<input id="f-${p}${i}" name="${p}${i}" value="${val(p + i)}" inputmode="numeric" pattern="[0-9]" autocomplete="off" placeholder=" " aria-label="${i + 1}번째 숫자">`).join('')}</div></div>`;
}

function originBtn(side, place) {
  const list = modeOpts(side).filter(o => o.place === place);
  const kinds = Array.from(new Set(list.map(kindOf))).join('·');
  // 시각은 출발 시각: 오는 길은 수련회장에서 떠나는 시각이라 도착 시각으로 읽히지 않게 출발지를 함께 쓴다
  const t = list.length === 1 ? timeOf(list[0], side) : '';
  const when = t === '미정' ? '시간 미정' : side === 'back' ? `수련회장 ${t} 출발` : `${t} 출발`;
  const sub = list.length === 1 ? `${kinds} · ${when}` : `${kinds} · 시간 ${list.length}개`;
  const on = S.place[side] === place;
  return `<button type="button" id="b-place-${esc(place)}" class="origin${on ? ' on' : ''}" data-act="place" data-v="${esc(place)}" aria-pressed="${on}"><span class="o-name">${esc(place)}</span><span class="o-sub">${esc(sub)}</span></button>`;
}

function optCard(o, side) {
  const chosen = S.sel[side] === o.id, my = mine(side, o.id);
  const full = o.left === 0 && !chosen && !my;
  const [from, to] = routeOf(o, side), time = timeOf(o, side);
  const head = `<div class="leg"><div class="end"><span class="time${full ? ' struck' : ''}">${esc(time)}</span><span class="sub">${esc(from)}</span></div>
    <svg class="line" height="22" viewBox="0 0 120 22" preserveAspectRatio="none" aria-hidden="true"><path d="M4 11h112" stroke-width="2" stroke-dasharray="3 5"/><rect x="48" y="3" width="24" height="16" rx="5"/><path class="win" d="M52 8h16" stroke-width="2"/></svg>
    <div class="end right"><span class="to">${esc(to)}</span><span class="sub">${chosen ? (S.exp[side] ? '내 자리 잡힘' : '골랐어요') : esc(kindOf(o))}</span></div></div>`;
  const note = o.dir === 'round' ? '<p class="note">왕복이에요. 오는 편도 이 차로 정해져요(오는 시간은 현지 상황에 따라 안내).</p>' : '';
  if (chosen) {
    return `<article class="opt chosen" aria-label="${esc(time)} ${esc(from)} 출발, 고름">${head}${note}${S.exp[side]
      ? `<div class="band"><span>이 안에 신청을 마쳐 주세요</span><span class="cd" data-cd="${side}">${leftText(side)}</span></div>` : ''}</article>`;
  }
  const taken = o.cap ? Math.round(100 * (o.cap - (o.left || 0)) / o.cap) : 0;
  const seat = o.cap == null ? '<span class="seat">자리 넉넉해요</span>'
    : `<div class="bar" aria-hidden="true"><div style="width:${Math.min(100, Math.max(0, taken))}%"></div></div><span class="seat">${full ? '' : esc(o.left) + '석 남음'}</span>`;
  const act = full ? '<span class="full">만석</span>' : btn('pick', '선택', 'btn small', o.id, ` aria-label="${esc(time)} ${esc(from)} 출발 선택"`);
  return `<article class="opt${full ? ' is-full' : ''}">${head}${note}<div class="seats">${seat}${my ? chip('지금 내 신청') : ''}${act}</div></article>`;
}

function legSummary(side) {
  const o = findOpt(S.sel[side]);
  if (!o) return '';
  const [from, to] = routeOf(o, side);
  const route = o.dir === 'both' ? '버스 신청 안 해요 (개별 이동)' : `${esc(from)} → ${esc(to)} <span class="num">${timeOf(o, side) === '미정' ? '시간 미정' : esc(timeOf(o, side))}</span>`;
  return `<div class="sum-row"><div><span class="label">${SIDE[side]} · ${DAY[side]}</span><span class="route">${route}</span></div>${o.dir === 'both' ? '' : chip(kindOf(o))}</div>`;
}

function ticketLeg(side, last) {
  const l = S.signup[side + 'Label'], o = findOpt(S.signup[side]);
  const cls = side === 'go' ? 'tk tk-top' : 'tk tk-mid';
  if (!l) return `<div class="${cls}"><div class="tk-head"><span>${DAY[side]} ${SIDE[side]}</span></div><p class="warn">${isOpen() ? MSG.changed : '배차가 바뀌었어요. ' + MSG.contact}</p></div>`;
  const self = l.route === '개별 이동' || l.route === '각자 이동'; // 각자 이동: 서버를 다시 배포하기 전 이름
  const [from, to] = self ? ['개별 이동', ''] : l.route.split(' → ');
  const time = self ? '' : /^\d/.test(l.time) ? l.time + ' 출발' : l.time;
  return `<div class="${cls}"><div class="tk-head"><span>${DAY[side]} ${SIDE[side]}</span>${self ? chip('버스 신청 안 함') : chip((o && o.dir === 'round' ? '왕복 ' : '') + l.mode)}</div>
    <div class="leg"><div class="end"><span class="place">${esc(from)}</span>${time ? `<span class="sub">${esc(time)}</span>` : ''}</div>
    ${self ? '' : `<svg class="tline" height="12" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true"><path d="M2 6h92" stroke-width="2" stroke-dasharray="4 5"/><circle cx="2" cy="6" r="3"/><circle class="dot" cx="96" cy="6" r="4" stroke-width="2"/></svg>
    <span class="place">${esc(to)}</span>`}</div></div>`;
}

const VIEW = {
  loading: () => '<p class="loading">불러오는 중이에요…</p>',
  setup: () => `${h1('준비 중이에요')}<p class="card pad">아직 신청 서버가 연결되지 않았어요. 담당 간사님께 알려 주세요.</p>`,
  error: () => `${h1('잠시 문제가 생겼어요')}${msgBox()}${grow}${primary('reload', '다시 시도')}`,
  home: () => {
    const st = S.status;
    const why = st.period === 'before' && st.start ? when(st.start) + '부터 열려요' : st.period === 'closed' ? '신청이 마감됐어요' : '배차가 정해지면 열려요';
    const signup = st.signupOpen ? primary('start', '이동 신청하기')
      : `<button type="button" id="b-start" class="btn locked" disabled aria-disabled="true"><span>이동 신청하기</span><small>${esc(why)}</small></button>`;
    const survey = st.surveyOpen ? btn('survey', '탑승 여부 조사', st.signupOpen ? 'btn soft' : 'btn primary')
      : '<button type="button" id="b-survey" class="btn locked" disabled aria-disabled="true"><span>탑승 여부 조사</span><small>지금은 조사를 받지 않아요</small></button>';
    return `<div class="hero"><p class="eyebrow">2026 경인 금식수련회 · 수원지구</p>
      ${h1('수련회<br>가는 길,<br>같이 가요', 'xl')}
      <p>12월 28일 가고 30일 와요.<br>버스·셔틀 자리는 선착순이에요.</p></div>
      ${msgBox()}${grow}
      <div class="home-btns">${signup}${survey}${btn('lookup', '내 신청 보기', 'btn soft')}</div>`;
  },
  kind: () => {
    // 편이 없는 종류는 고를 수 없게(막다른 화면 방지)
    const has = { round: sideOpts('go').some(o => o.dir === 'round'), go: sideOpts('go').some(o => o.dir === 'go'), back: sideOpts('back').length > 0 };
    has.one = has.go || has.back;
    const choice = (act, v, on, name, sub, ok) => `<button type="button" id="b-${act}-${v}" class="origin${on && ok ? ' on' : ''}" data-act="${act}" data-v="${v}" aria-pressed="${on && ok}"${ok ? '' : ' disabled'}><span class="o-name">${name}</span><span class="o-sub">${ok ? sub : '아직 탈 수 있는 편이 없어요'}</span></button>`;
    has.self = true;
    const ready = S.mode && (S.mode === 'round' ? has.round : has[S.mode]);
    return `${topBar('이동 신청')}${steps(1)}${h1('어떻게 타세요?')}${msgBox()}
      <div class="origins" role="group" aria-label="왕복, 편도 또는 개별 이동">${choice('trip', 'round', S.trip === 'round', '왕복', `${DAY.go} 가고 ${DAY.back} 와요`, has.round)}${choice('trip', 'one', S.trip === 'one', '편도', '하루만 타요', has.one)}${choice('trip', 'self', S.trip === 'self', '개별 이동', '버스 안 타요', true)}</div>
      ${S.trip === 'one' && has.one ? `<p class="hint">어느 날 타세요?</p><div class="origins" role="group" aria-label="편도 타는 날">${choice('day', 'go', S.mode === 'go', '가는 날', `${DAY.go} 수련회장으로`, has.go)}${choice('day', 'back', S.mode === 'back', '오는 날', `${DAY.back} 수련회장에서`, has.back)}</div>` : ''}
      ${grow}${primary('kindNext', '다음', ready ? '' : ' disabled')}`;
  },
  depart: () => {
    const sd = S.side, list = places(sd), pl = S.place[sd];
    const o1 = pl && pl !== SELF ? modeOpts(sd).find(o => o.place === pl) : null;
    const [from, to] = sd === 'go' ? [pl || '골라 주세요', '수련회장'] : ['수련회장', pl || '골라 주세요'];
    const row = (icon, k, v, extra) => `<div class="info-row">${icon}<div><span class="k">${k}</span><span class="v">${esc(v)}</span></div>${extra || ''}</div>`;
    const DOT = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>';
    const PIN = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.2"/></svg>';
    const CAL = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
    const ready = pl && list.includes(pl);
    // 시각은 '출발' 줄에 붙여서 도착 시각으로 읽히지 않게 (그 장소 편이 하나일 때만)
    const one = pl && pl !== SELF ? modeOpts(sd).filter(o => o.place === pl) : [];
    const depart = one.length === 1 && timeOf(one[0], sd) !== '미정' ? ` ${timeOf(one[0], sd)}` : '';
    return `${topBar(sd === 'go' ? '가는 길' : '오는 길')}${steps(2)}
      ${h1(sd === 'go' ? '어디서 출발하세요?' : '어디로 돌아가세요?')}${msgBox()}
      <div class="card info">${row(DOT, '출발', from + depart, o1 && sd === 'go' ? chip(kindOf(o1)) : '')}<hr>${row(PIN, '도착', to, o1 && sd === 'back' ? chip(kindOf(o1)) : '')}<hr>${row(CAL, sd === 'go' ? '가는 날' : '오는 날', LONG_DAY[sd])}</div>
      ${list.length ? `<div class="origins">${list.map(p => originBtn(sd, p)).join('')}</div>` : `<p class="card pad">${sd === 'go' ? '가는' : '오는'} 날 탈 수 있는 편이 아직 없어요. 뒤로 가서 다른 종류를 골라 주세요.</p>`}
      ${grow}
      ${primary('timetable', '시간표 보기', ready ? '' : ' disabled')}`;
  },
  times: () => {
    const sd = S.side, pl = S.place[sd];
    const list = modeOpts(sd).filter(o => o.place === pl);
    const o = findOpt(S.sel[sd]);
    const ok = o && placeOf(o.id) === pl;
    const label = S.mode === 'round' && sd === 'go' && !(o && o.dir === 'round') ? '오는 편 고르기' : '다음';
    return `${topBar(`${SIDE[sd]} · ${DAY[sd]}`)}${steps(3)}
      ${h1(sd === 'go' ? `${esc(pl)} → 수련회장` : `수련회장 → ${esc(pl)}`, 'md')}${msgBox()}
      ${list.length ? list.map(x => optCard(x, sd)).join('') : '<p class="card pad">이 출발지의 편이 없어졌어요. 뒤로 가서 다시 골라 주세요.</p>'}
      ${grow}${primary('next', label, ok ? '' : ' disabled')}`;
  },
  passenger: () => {
    let who;
    if (S.who) {
      who = `<div class="card form"><p class="me"><b>${esc(S.me ? S.me.name : S.who.name)}</b> 님${S.me && S.me.campus ? ' · ' + esc(S.me.campus) : ''}</p>
        ${S.found && S.found.prefill ? `<p class="hint">아직 수련회 등록이 확인되지 않았어요. 정보가 맞는지 확인하고, 다르면 고쳐 주세요.</p>${infoFields()}` : ''}</div>`;
    } else {
      const f = S.found && S.foundKey === personKey() ? S.found : null;
      const status = !f ? '<p class="hint" id="find-hint">이름과 연락처를 넣으면 금수 신청 명단에서 찾아볼게요.</p>'
        : f.inRoster ? `<span class="chip found" role="status">금수 신청 명단에서 찾았어요${f.who.campus ? ' · ' + esc(f.who.campus) : ''}</span>${f.prefill ? '<p class="hint">아직 수련회 등록이 확인되지 않았어요. 정보가 맞는지 확인하고, 다르면 고쳐 주세요.</p>' : ''}`
          : '<span class="chip warn-chip" role="status">명단에 없어요 · 아래 정보를 더 적어 주세요</span>';
      who = `<div class="card form">${input('name', '이름', 'autocomplete="name" maxlength="40" required')}
        ${input('phone', '연락처', 'type="tel" inputmode="numeric" autocomplete="tel" maxlength="20" placeholder="010-1234-5678" required')}
        ${status}${f && f.signup && f.signup.status !== '취소' ? '<p class="hint">이미 신청한 내역이 있어요. 신청하면 지금 고른 편으로 바뀌어요.</p>' : ''}
        ${f && needInfo() ? infoFields() : ''}</div>`;
    }
    return `${topBar('마지막 단계')}${steps(4)}${h1('누가 타나요?')}
      ${holding() ? '<div class="band solo"><span>잡아 둔 자리가 풀리기까지</span><span class="cd" data-cd="all">' + leftText('all') + '</span></div>' : ''}
      ${msgBox()}
      <form data-form="passenger" class="stack" novalidate>${who}
      <div class="card sum">${legSummary('go')}<hr>${legSummary('back')}</div>
      ${grow}<button type="submit" id="b-submit" class="btn primary">${S.signup ? '신청 바꾸기' : '신청하기'}</button></form>`;
  },
  ticket: () => {
    const me = S.me ? `${esc(S.me.name)} 님${S.me.campus ? ' · ' + esc(S.me.campus) : ''}` : '';
    const homeLink = btn('home', '처음으로', 'link');
    if (!S.signup) {
      return `<div class="top plain"><p>${me}</p>${homeLink}</div>${h1('신청한 내역이 없어요')}${msgBox()}
        <p class="card pad">${isOpen() ? '아래에서 이동 신청을 할 수 있어요.' : MSG.contact}</p>${grow}${isOpen() ? primary('change', '이동 신청하기') : ''}`;
    }
    const dl = S.status.deadline && isOpen() ? `${when(S.status.deadline)}까지 바꿀 수 있어요` : '';
    const page = `<div class="top plain"><p>${me}</p>${homeLink}</div>
      ${h1(S.done ? '신청이 끝났어요' : '내 신청')}${msgBox()}
      <div class="ticket">${ticketLeg('go')}${ticketLeg('back')}<div class="tk-foot"><span>신청 완료</span><span>${esc(dl)}</span></div></div>
      ${isOpen() ? '' : `<p class="card pad">${MSG.closed} ${MSG.contact}</p>`}
      ${grow}${isOpen() ? primary('change', '신청 바꾸기') + btn('cancelOpen', '신청 취소', 'btn soft slim') : ''}`;
    if (!S.sheet) return page;
    return `<div class="page" inert>${page}</div><div class="scrim" data-act="cancelClose"></div>
      <form class="sheet" data-form="cancel" role="dialog" aria-modal="true" aria-labelledby="sheet-title" novalidate>
        <span class="grip" aria-hidden="true"></span><h2 id="sheet-title">신청을 취소할까요?</h2>
        <div class="sheet-sum"><span><b>가는 편</b> ${DAY.go} ${S.signup.goLabel ? esc([S.signup.goLabel.route, S.signup.goLabel.time].filter(Boolean).join(' ')) : ''}</span>
        <span><b>오는 편</b> ${DAY.back} ${S.signup.backLabel ? esc([S.signup.backLabel.route, S.signup.backLabel.time].filter(Boolean).join(' ')) : ''}</span></div>
        <p>취소하면 잡아 둔 자리가 바로 다른 사람에게 열려요. 확인을 위해 연락처 뒷자리 4개를 넣어 주세요.</p>
        ${S.sheetMsg ? `<p class="msg" role="alert">${esc(S.sheetMsg)}</p>` : ''}
        ${digitBoxes('c', '연락처 뒷자리 4개')}
        <button type="submit" id="b-cancel" class="btn danger">신청 취소하기</button>
        ${btn('cancelClose', '그대로 둘게요', 'btn text')}</form>`;
  },
  lookup: () => `${topBar('내 신청 보기')}${h1('신청한 내용을<br>찾아볼게요')}${msgBox()}
    ${S.ambiguous ? `<div class="card form"><p>같은 이름과 뒷자리를 가진 사람이 여럿 있어요. 캠퍼스를 골라 주세요.</p>
      <div class="pills">${S.ambiguous.campuses.map(c => btn('campus', esc(c || '캠퍼스 없음'), 'btn pill-btn', c || ' ')).join('')}</div>${btn('retype', '다시 입력하기', 'link')}</div>`
    : `<form data-form="lookup" class="stack" novalidate><div class="card form">${input('name', '이름', 'autocomplete="name" maxlength="40" required')}
      ${digitBoxes('d', '연락처 뒷자리 4개')}<p class="hint">신청할 때 적은 연락처의 마지막 4자리예요</p></div>
      ${grow}<button type="submit" id="b-find" class="btn primary">내 신청 보기</button></form>`}`,
  survey: () => {
    const a = S.form, cant = a.attend === '못 가요';
    const C = Core.SURVEY_CHOICES;
    return `${topBar('탑승 여부 조사')}${h1('어떻게 오고 갈지<br>미리 알려 주세요', 'md')}
      <p class="lead">버스와 셔틀을 몇 대, 몇 시에 보낼지 정하는 데 써요.</p>${msgBox()}
      <form data-form="survey" class="stack" novalidate>
      <section class="card form"><h2>나는 누구예요</h2>
        <div class="row2">${campusField()}${input('name', '이름', 'autocomplete="name" maxlength="40"')}</div>
        ${pills('gender', '성별', C.gender)}
        <div class="row2 narrow">${input('hakbun', '학번', 'inputmode="numeric" maxlength="40" placeholder="예: 24"')}${input('phone', '연락처', 'type="tel" inputmode="numeric" autocomplete="tel" maxlength="20" placeholder="010-1234-5678"')}</div></section>
      <section class="card form"><h2>수련회와 이동</h2>
        ${pills('attend', '수련회에 참석하나요?', C.attend, { hint: '못 가요를 고르면 아래 질문은 건너뛰어요' })}
        ${cant ? '' : `<hr>${pills('go', '12/28(월) 가는 날', C.way)}
        ${a.go === '천안아산역 셔틀' ? pills('arrive', '천안아산역에 몇 시쯤 내려요?', C.arrive, { hint: '셔틀을 고른 분만 답해요' }) : ''}
        <hr>${pills('back', '12/30(수) 오는 날', C.way)}`}</section>
      <section class="card form"><h2>바뀌면 알려 주세요</h2>
        <p>교통편이 바뀌면 담당 간사에게 직접 알려 주시겠어요?</p>
        <div class="contact"><div><span class="k">담당 간사</span><b>홍지훈 간사</b></div><a href="tel:01044063787">010-4406-3787</a></div>
        ${pills('notify', '알려 주실 건가요?', C.notify, { cls: 'two' })}</section>
      <button type="submit" id="b-sendSurvey" class="btn primary">조사 보내기</button></form>`;
  },
  thanks: () => `${h1('고마워요!')}<p class="card pad">답을 잘 받았어요. 교통편이 바뀌면 홍지훈 간사(<a href="tel:01044063787">010-4406-3787</a>)에게 알려 주세요. 다시 보내면 앞의 답이 고쳐져요.</p>${grow}${primary('home', '처음으로')}`,
};

function infoFields() {
  return `${campusField(true)}${input('gubun', '구분', 'maxlength="40" placeholder="예: 학생" required')}
    ${pills('gender', '성별', Array.from(new Set(['남', '여', S.form.gender].filter(Boolean))), { req: true })}
    ${input('hakbun', '학번', 'inputmode="numeric" maxlength="40" placeholder="예: 24" required')}`;
}

// ===== 그리기와 이벤트 =====
const app = document.getElementById('app');
function busy(on) {
  const b = document.getElementById('busy');
  b.innerHTML = on ? '<div class="busy-card"><span class="spinner" aria-hidden="true"></span><span id="busy-text">잠시만 기다려 주세요</span></div>' : '';
  b.classList.toggle('on', on);
  app.setAttribute('aria-busy', on);
}
function focus(id) { const el = document.getElementById(id); if (el) el.focus(); }
// 10초 갱신·조회 결과로 다시 그려도 초점과 글자 위치를 잃지 않게 같은 id로 되돌린다
function render() {
  const a = document.activeElement, id = a && a.id, pos = a && typeof a.selectionStart === 'number' ? a.selectionStart : null;
  const page = (VIEW[S.screen] || VIEW.error)();
  app.innerHTML = S.msg ? `<div class="page" inert>${page}</div>${popup()}` : page;
  document.body.classList.toggle('is-home', S.screen === 'home');
  if (S.msg) return focus('b-noticeOk');
  const el = id && document.getElementById(id);
  if (el) { el.focus({ preventScroll: true }); if (pos != null && el.setSelectionRange) try { el.setSelectionRange(pos, pos); } catch (e) { /* 일부 입력은 지원 안 함 */ } }
}
function go(screen) { S.screen = screen; S.sheet = screen === 'ticket' && S.sheet; render(); scrollTo(0, 0); app.focus({ preventScroll: true }); }

app.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || S.pending || b.disabled) return;
  if (b.dataset.act !== 'cancelClose') { S.msg = ''; S.msgTitle = ''; }
  ACT[b.dataset.act](b.dataset.v && b.dataset.v.trim());
});
let idTimer = 0;
function spread(el, d) {
  const p = el.name[0], i = Number(el.name[1]);
  d.slice(0, 4 - i).split('').forEach((c, j) => { S.form[p + (i + j)] = c; document.getElementById('f-' + p + (i + j)).value = c; });
  focus('f-' + p + Math.min(3, i + d.length));
}
app.addEventListener('paste', e => {
  const el = e.target;
  if (!el.parentNode || !el.parentNode.classList.contains('digits')) return;
  const d = Core.digits(e.clipboardData && e.clipboardData.getData('text'));
  if (!d) return;
  e.preventDefault();
  spread(el, d);
});
app.addEventListener('input', e => {
  const el = e.target;
  if (!el.name) return;
  if (el.parentNode.classList.contains('digits')) {
    // 칸마다 숫자 하나. 채워진 칸에 치면 새 숫자로 바꾸고, 여러 자리(자동 완성 등)는 칸에 나눠 넣는다
    const typed = Core.digits(e.data || ''), i = Number(el.name[1]);
    const d = typed.length === 1 ? typed : Core.digits(el.value);
    if (d.length > 1) return spread(el, d);
    el.value = d; S.form[el.name] = d;
    if (d && i < 3) focus('f-' + el.name[0] + (i + 1));
    return;
  }
  S.form[el.name] = el.value;
  if (S.screen === 'passenger' && el.name === 'phone') {
    clearTimeout(idTimer);
    if (canIdentify()) idTimer = setTimeout(identifyPhone, 700);
  }
});
app.addEventListener('change', e => {
  const el = e.target;
  if (S.screen === 'passenger' && (el.name === 'name' || el.name === 'phone')) return identifyPhone();
  // 조사: 참석·가는 날·캠퍼스 '기타'에 따라 질문이 바뀐다
  if (el.type === 'radio' || el.tagName === 'SELECT') {
    S.form[el.name] = el.value;
    if (S.errField === el.name) { S.errField = ''; S.msg = ''; }
    render();
  }
});
app.addEventListener('keydown', e => {
  const el = e.target;
  if (e.key === 'Backspace' && !el.value && el.parentNode && el.parentNode.classList && el.parentNode.classList.contains('digits')) {
    const i = Number(el.name[1]);
    if (i > 0) { e.preventDefault(); focus('f-' + el.name[0] + (i - 1)); }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.msg && !S.pending) { S.msg = ''; S.msgTitle = ''; return ACT.noticeOk(); }
  if (e.key === 'Escape' && S.sheet && !S.pending) closeSheet();
});
app.addEventListener('submit', e => {
  e.preventDefault();
  if (S.pending && !(e.target.dataset.form === 'passenger' && idRun)) return; // 탑승자 확인 중에 누른 신청하기는 그 뒤에 이어서
  if (e.target.dataset.form === 'passenger' && !e.target.reportValidity()) return;
  if (e.target.dataset.form !== 'cancel') S.msg = '';
  FORM[e.target.dataset.form]();
});

if (MOCK) {
  const s = document.createElement('script');
  s.src = 'mock.js';
  s.onload = boot;
  document.head.appendChild(s);
} else boot();
