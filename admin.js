// 관리자 화면. 서버 판단은 Apps Script, 여기는 입력·표시만 한다. docs/design/Admin.dc.html
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwgu-Kp5jvgkETIz5VVpurGGZ52HNSiInAqxmnv9R9CEKBucYiGljMNNSo1ros40TnH/exec'; // app.js와 같은 웹 앱 주소(배포 뒤 둘 다 채움)
const MOCK = new URLSearchParams(location.search).get('mock') === '1';
const KEY = 'adminCode';
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MSG = { bad: '관리자 코드가 맞지 않아요', locked: '여러 번 틀려서 10분 동안 잠겼어요', net: '연결이 불안정해요. 잠시 뒤 다시 해 주세요', server: '서버에 문제가 있어요. 잠시 뒤 다시 해 주세요', noSlots: '배차 편을 먼저 넣어 주세요', order: '마감은 시작보다 늦어야 해요' };
const DIRLABEL = { '왕복': '왕복', '편도(가는 편)': '편도 · 가는 편', '편도(오는 편)': '편도 · 오는 편', '수련회장으로': '편도 · 가는 편', '수원역/천안아산역으로': '편도 · 오는 편' };
const WAYS = ['수원역 버스', '천안아산역 셔틀', '개별 이동', '아직 몰라요'], ARRIVE = ['9시 전', '9~10시', '10~11시', '11시 이후'], ATTEND = ['참석해요', '아직 고민 중', '못 가요'];
let S = { st: null, side: 'go', msg: '', errs: {}, typed: null, pending: false };
let focusSel = ''; // 다시 그린 뒤 키보드 초점을 돌려줄 곳

// app.js의 send/api와 같은 방식(복사): {busy}·네트워크 오류면 2~5초 간격으로 최대 4분 다시 보낸다
async function send(body) {
  if (MOCK) return window.MockServer.call(body);
  const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify(body) }); // 머리글 없이: CORS 사전 요청 없음
  return res.json();
}
async function api(body) {
  const until = Date.now() + 240000;
  S.pending = true; busy(true);
  try {
    for (;;) {
      try {
        const r = await send(Object.assign({ code: sessionStorage.getItem(KEY) }, body));
        if (r && r.error) return { netFail: true, server: true }; // 서버 예외({error})는 연결 실패와 같이 다룬다
        if (r && !r.busy) return r;
      } catch (e) { /* 다시 보낸다 */ }
      if (Date.now() > until) return { netFail: true };
      await sleep(2000 + Math.random() * 3000);
    }
  } finally { S.pending = false; busy(false); }
}
// 기다리는 동안 가운데 스피너, 저장이 끝나면 아래 알림(2.5초)
function busy(on) {
  const b = $('busy');
  b.classList.toggle('on', on);
  b.innerHTML = on ? '<span class="busy-card"><span class="spinner" aria-hidden="true"></span><span>잠시만 기다려 주세요</span></span>' : '';
}
let toastTimer;
function toast(text) {
  const el = $('toast');
  el.textContent = text; el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.classList.remove('on'); el.textContent = ''; }, 2500);
}
const failMsg = r => (r.locked ? MSG.locked : r.badCode ? MSG.bad : r.server ? MSG.server : MSG.net);

// 접수 시각: 서버 ISO <-> datetime-local(한국 시각 고정)
const toLocal = iso => (iso ? new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(0, 16) : '');
const toIso = v => (v ? v + ':00+09:00' : '');

async function load() {
  const r = await api({ action: 'adminState' });
  if (r.badCode || r.locked) { sessionStorage.removeItem(KEY); S.st = null; S.msg = failMsg(r); }
  else if (r.netFail) S.msg = failMsg(r); // 이전 화면(S.st)은 그대로 둔다
  else { S.st = r; S.msg = ''; }
  render();
}

// 저장 뒤엔 항상 다시 불러온다. 실패 사유는 화면 위 메시지로. 성공(ok)일 때만 true
async function save(body) {
  const r = await api(body);
  if (r.badCode || r.locked) { sessionStorage.removeItem(KEY); S.st = null; S.msg = failMsg(r); render(); return false; }
  let msg = '';
  if (r.netFail) msg = failMsg(r);
  else if (r.ok !== true) msg = r.reason === 'noSlots' ? MSG.noSlots : '저장하지 못했어요 (' + (r.reason || '알 수 없음') + ')';
  if (r.netFail) { S.msg = msg; render(); return false; }
  await load();
  if (msg) { S.msg = msg; render(); } else toast(body.action === 'adminSlotDelete' ? '지웠어요' : '저장했어요');
  return !msg;
}

function bars(list, obj, amber) {
  const max = Math.max(1, ...list.map(k => obj[k] || 0));
  return list.map(k => `<div class="brow${amber ? ' amber' : ''}"><span>${esc(k)}</span><i><b style="width:${Math.round((obj[k] || 0) / max * 100)}%"></b></i><b>${Number(obj[k] || 0)}</b></div>`).join('');
}
const sw = (key, label, on, sub) => `<div class="sw-row"><div><b>${label}</b><span class="hint ${on ? 'ok' : ''}">${sub}</span></div><button class="sw" role="switch" aria-checked="${on}" aria-label="${label}" data-sw="${key}"><span></span></button></div>`;

function render() {
  draw();
  const el = focusSel && document.querySelector(focusSel);
  if (el && !dlg.open) el.focus();
}
function draw() {
  const app = $('app');
  if (!S.st) {
    app.innerHTML = `<div class="head"><div><p class="eyebrow">수원지구 이동 · 관리자</p><h1>신청 관리</h1></div></div>
<form class="card" id="login"><label class="fld ${S.msg ? 'bad' : ''}"><span>관리자 코드</span><input id="code" type="password" inputmode="numeric" autocomplete="off" required>${S.msg ? `<em role="alert">${esc(S.msg)}</em>` : ''}</label><button class="btn main big">들어가기</button></form>`;
    return;
  }
  const { settings: g, slots, survey: sv, sheetUrl } = S.st, side = S.side;
  const way = sv[side];
  app.innerHTML = `<div class="head"><div><p class="eyebrow">수원지구 이동 · 관리자</p><h1>신청 관리</h1></div><button class="btn pill" id="out">나가기</button></div>
${S.msg ? `<p class="err" role="alert">${esc(S.msg)}</p>` : ''}
<section class="card"><h2>열고 닫기</h2>
${sw('surveyOn', '탑승 여부 조사', g.surveyOn, (g.surveyOn ? '열림' : '닫힘') + ' · ' + sv.total + '명 응답')}<hr>
${sw('signupOn', '이동 신청', g.signupOn, g.signupOn ? '열림' : '닫힘 · 학생 화면에서 잠겨 보여요')}
<div class="two"><label class="fld ${S.errs.dates ? 'bad' : ''}"><span>접수 시작</span><input id="d-start" type="datetime-local" value="${S.errs.dates && S.typed ? S.typed[0] : toLocal(g.start)}"></label>
<label class="fld ${S.errs.dates ? 'bad' : ''}"><span>마감</span><input id="d-end" type="datetime-local" value="${S.errs.dates && S.typed ? S.typed[1] : toLocal(g.end)}"></label></div>
${S.errs.dates ? `<em class="err" role="alert">${MSG.order}</em>` : ''}
<span class="hint">시작·마감을 넣어 두면 그 시간에 저절로 열리고 닫혀요(비우면 제한 없음). 스위치로 언제든 바로 열거나 닫을 수 있어요. 신청은 배차 편이 하나 이상 있어야 열려요.</span></section>
<section class="card"><h2>신청 시작 공지</h2>
<span class="hint">학생이 '이동 신청하기'를 누르면 팝업으로 먼저 보여요. 비우면 기본 안내가 나가요.</span>
<label class="fld"><span>공지 내용 (${Core.NOTICE_MAX}자까지)</span><textarea id="notice" maxlength="${Core.NOTICE_MAX}" rows="5" placeholder="기본 안내: ${esc(Core.DEFAULT_NOTICE)}">${esc(g.notice || '')}</textarea></label>
<button class="btn main" id="saveNotice">공지 저장</button></section>
<section class="card"><div class="row"><h2>탑승 여부 조사 결과</h2><button class="btn link" id="flip">${side === 'go' ? '오는 날 보기' : '가는 날 보기'}</button></div>
<span class="hint">${sv.total}명 응답 · ${side === 'go' ? '가는 날' : '오는 날'} 기준</span>${bars(WAYS, way)}
${side === 'go' ? `<b style="font-size:13px">셔틀 타는 분의 천안아산역 도착 시간</b>${bars(ARRIVE, sv.arrive, true)}` : ''}
<b style="font-size:13px">수련회 참석 여부</b>${bars(ATTEND, sv.attend)}</section>
<section class="card"><div class="row"><h2>배차 편</h2><span class="hint">${slots.length}개</span></div>
${slots.map(x => `<div class="slot"><div class="t"><b>${esc(x.time || '시간 미정')}</b><span class="tag ${x.kind === '버스' ? 'bus' : ''}">${esc(x.kind)}</span><span class="hint">${esc(DIRLABEL[x.dir] || x.dir)}</span></div>
<div class="btns"><button class="btn" data-edit="${x.row}">고치기</button><button class="btn del" data-del="${x.row}" aria-label="지우기">지우기</button></div>
${DIRLABEL[x.dir] ? '' : '<em class="bad-dir" role="alert">학생 화면에 안 보여요. [고치기]에서 방향을 다시 골라 주세요</em>'}<span class="hint">수원 쪽 ${esc(x.place)} · ${x.cap == null ? '정원 제한 없음' : '정원 ' + x.cap} · 신청 ${x.count}</span></div>`).join('')}
<button class="btn add big" id="add">+ 편 추가</button></section>
<section class="card"><h2>신청한 사람</h2><span class="hint">신청이 열리면 여기와 구글 시트에 함께 쌓여요.</span>
<a class="btn big" href="${esc(sheetUrl)}" target="_blank" rel="noopener">구글 시트 열기</a></section>`;
}

// ----- 창 -----
const dlg = $('dlg');
function slotDialog(x, errs, vals) {
  const v = vals || x || { dir: '편도(가는 편)', kind: '버스', time: '', place: '', cap: null };
  const f = (k, label, inner) => `<label class="fld ${errs && errs[k] ? 'bad' : ''}"><span>${label}</span>${inner}${errs && errs[k] ? '<em role="alert">값을 확인해 주세요</em>' : ''}</label>`;
  const opt = (val, cur, t) => `<option value="${esc(val)}" ${val === cur ? 'selected' : ''}>${t}</option>`;
  dlg.innerHTML = `<form method="dialog" id="slotf" data-row="${x ? x.row : ''}" data-count="${x ? x.count : 0}"><h2 id="dt">${x ? '편 고치기' : '편 추가'}</h2>
${f('dir', '방향', `<select name="dir" required>${DIRLABEL[v.dir] ? '' : '<option value="" selected disabled>방향을 골라 주세요</option>'}${opt('왕복', v.dir, '왕복 (28일 가고 30일 와요)')}${opt('편도(가는 편)', ['편도(가는 편)', '수련회장으로'].includes(v.dir) ? '편도(가는 편)' : '', '편도 · 가는 편 (28일 수련회장으로)')}${opt('편도(오는 편)', ['편도(오는 편)', '수원역/천안아산역으로'].includes(v.dir) ? '편도(오는 편)' : '', '편도 · 오는 편 (30일 수련회장에서)')}</select>`)}
${f('kind', '수단', `<select name="kind">${opt('버스', v.kind, '버스')}${opt('셔틀', v.kind, '셔틀')}</select>`)}
${f('time', '출발 시각 (비워 두면 시간 미정)', `<input name="time" type="time" value="${esc(v.time)}">`)}
${f('place', '수원 쪽 장소 (가는 편은 타는 곳, 오는 편은 내리는 곳)', `<input name="place" value="${esc(v.place)}" required>`)}
${f('cap', '정원 (비우면 제한 없음)', `<input name="cap" type="number" inputmode="numeric" value="${v.cap == null ? '' : esc(v.cap)}">`)}
<div class="acts"><button type="button" class="btn" data-close>취소</button><button class="btn main">저장</button></div></form>`;
  dlg.setAttribute('aria-labelledby', 'dt');
  if (!dlg.open) dlg.showModal();
}
function confirmDialog(text, ok) {
  dlg.innerHTML = `<form method="dialog"><p id="cmsg">${esc(text)}</p><div class="acts"><button type="button" class="btn" data-close>취소</button><button class="btn main" id="cok" type="button">계속</button></div></form>`;
  dlg.setAttribute('aria-labelledby', 'cmsg');
  dlg.showModal();
  $('cok').onclick = () => { dlg.close(); ok(); };
}
const warn = n => `이미 신청한 ${n}명은 다시 골라야 해요. 계속할까요?`;
const findSlot = row => S.st.slots.find(x => x.row === Number(row));

const FIELDS = ['dir', 'kind', 'time', 'place', 'cap'];
async function saveSlot(form, row) {
  const d = Object.fromEntries(new FormData(form));
  const body = { action: 'adminSlot', dir: d.dir, kind: d.kind, time: d.time, place: d.place, cap: d.cap };
  if (row) body.row = Number(row);
  if (dlg.open) dlg.close(); // 창은 화면 맨 위층이라 열어 두면 스피너가 가려진다. 칸 오류면 아래에서 다시 연다
  const r = await api(body);
  const f = r.reason && r.reason.slice(4);
  if (r.ok === false && FIELDS.includes(f)) { slotDialog(row ? { row: Number(row), count: Number(form.dataset.count) } : null, { [f]: 1 }, { dir: d.dir, kind: d.kind, time: d.time, place: d.place, cap: d.cap === '' ? null : d.cap }); return; }
  if (r.badCode || r.locked) { sessionStorage.removeItem(KEY); S.st = null; S.msg = failMsg(r); return render(); }
  if (r.netFail) { S.msg = failMsg(r); return render(); }
  if (r.ok !== true) { S.msg = '저장하지 못했어요 (' + (r.reason || '알 수 없음') + ')'; return load().then(() => { S.msg = '저장하지 못했어요 (' + (r.reason || '알 수 없음') + ')'; render(); }); }
  await load();
  toast('저장했어요');
}

document.addEventListener('submit', async e => {
  e.preventDefault();
  if (S.pending) return;
  if (e.target.id === 'login') {
    focusSel = '#code';
    sessionStorage.setItem(KEY, $('code').value.trim());
    await load();
  } else if (e.target.id === 'slotf') {
    const row = e.target.dataset.row, n = Number(e.target.dataset.count);
    const go = () => saveSlot(e.target, row);
    if (row && n > 0) { const form = e.target; dlg.close(); confirmDialog(warn(n), () => saveSlot(form, row)); } else go();
  }
});
document.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.close != null) return dlg.close();
  if (S.pending) return;
  if (t.id === 'out') { sessionStorage.removeItem(KEY); S = { st: null, side: 'go', msg: '', errs: {} }; return render(); }
  if (t.id === 'flip') { focusSel = '#flip'; S.side = S.side === 'go' ? 'back' : 'go'; return render(); }
  if (t.id === 'add') { focusSel = '#add'; return slotDialog(); }
  if (t.id === 'saveNotice') { focusSel = '#saveNotice'; return save({ action: 'adminSettings', notice: $('notice').value }); }
  if (t.dataset.edit) { focusSel = `[data-edit="${t.dataset.edit}"]`; return slotDialog(findSlot(t.dataset.edit)); }
  if (t.dataset.del) {
    focusSel = '#add'; // 지운 줄은 사라지므로 다음 누를 곳으로
    const x = findSlot(t.dataset.del), run = () => save({ action: 'adminSlotDelete', row: x.row });
    return x.count > 0 ? confirmDialog(warn(x.count), run) : run();
  }
  if (t.dataset.sw) { // 스위치는 누르는 즉시 저장
    const key = t.dataset.sw; focusSel = `[data-sw="${key}"]`;
    return save({ action: 'adminSettings', [key]: t.getAttribute('aria-checked') !== 'true' });
  }
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'd-start' && e.target.id !== 'd-end') return;
  if (S.pending) return;
  focusSel = '#' + e.target.id;
  S.errs = {};
  const a = $('d-start').value, b = $('d-end').value;
  if (a && b && a >= b) { S.errs.dates = 1; S.typed = [a, b]; S.msg = ''; return render(); }
  await save({ action: 'adminSettings', start: toIso(a), end: toIso(b) });
});

function boot() {
  if (MOCK) $('badge').hidden = false;
  if (sessionStorage.getItem(KEY)) load(); else render();
}
if (MOCK) { const s = document.createElement('script'); s.src = 'mock.js'; s.onload = boot; document.head.appendChild(s); } else boot();
dlg.addEventListener('close', () => { const el = focusSel && document.querySelector(focusSel); if (el) el.focus(); });
