// 개발용 가짜 서버. app.js가 주소에 ?mock=1이 있을 때만 불러온다(실제 신청에는 쓰이지 않음).
// apps-script/server.gs의 action 표를 Core로 흉내 낸다. 처음엔 조사 열림·신청 꺼짐.
// ?mock=1&signup=1 신청 켜고 시작, ?mock=1&period=before|closed 기간 화면(신청 켜짐). 관리자 코드 000000.
// 시험용 손잡이(콘솔): MockServer.steal(id) 다른 사람이 자리 잡기, MockServer.expire() 임시 자리 만료, MockServer.busyNext = n,
//   MockServer.set({signupOn, surveyOn, start, end}) 설정 바꾸기(start/end는 Date 또는 '')
(function () {
  const QS = new URLSearchParams(location.search);
  const H = 3600000, t0 = Date.now(), period = QS.get('period');
  const cfg = {
    start: new Date(period === 'before' ? t0 + 30 * H : t0 - 24 * H),
    end: new Date(period === 'closed' ? t0 - H : t0 + 7 * 24 * H),
    signupOn: !!period || QS.get('signup') === '1', surveyOn: true,
  };

  const P = (campus, name, phone, reg) => ['', campus, name, '학생', name === '이미등' ? '여' : '남', '24', phone, '', '', '', reg, ''];
  const people = Core.parseRoster([[], [], [], [], [],
    ['', '캠퍼스', '이름', '구분', '성별', '학번', '연락처', '기도강의', '성서강해', '선택특강', '가등록', '완등록'],
    P('아주대', '김등록', '010-1111-2222', 1),      // 등록, 아직 신청 안 함
    P('경기대', '이미등', '010-3333-4444', ''),     // 명단에 있지만 미등록
    P('아주대', '박동명', '010-5555-7777', 1),      // 이름·뒷자리가 같은 두 사람
    P('성균관대', '박동명', '010-6666-7777', 'TRUE'),
    P('수원대', '윤신청', '010-8888-9999', 1),      // 이미 신청함
    P('수원대', '최가득', '010-1212-3434', 1),
    P('수원대', '정가득', '010-5656-7878', 1),
    P('수원대', '한가득', '010-9090-1010', 1),
  ]).people;

  // 배차 6줄부터 A..E (관리자 화면이 고친다)
  const slots = [
    ['왕복', '버스', '9:30', '수원', 20],
    ['수련회장으로', '셔틀', '10:00', '천안아산역', 2],
    ['수련회장으로', '셔틀', '11:00', '천안아산역', 2],
    ['수원역/천안아산역으로', '셔틀', '', '수원역', ''],
  ];
  const dispatch = () => Core.parseDispatch([
    ['신청 접수 시작', cfg.start, '', '이동 신청 열기', cfg.signupOn], ['신청 마감', cfg.end, '', '탑승 여부 조사 열기', cfg.surveyOn], ['자리 잡아 두는 시간(분)', 1], ['신청 시작 공지', cfg.notice || ''],
    ['방향', '수단', '출발 시각', '출발 장소', '정원'],
  ].concat(slots));
  let d = dispatch();
  const id = (dir, time) => d.options.find(o => o.dir === dir && (time == null || o.time === time)).id;
  const ROUND = id('round'), S10 = id('go', '10:00'), S11 = id('go', '11:00'), BACK = id('back');
  const person = name => people.find(p => p.name === name);
  const row = (name, go, back) => Object.assign({}, person(name), { status: '신청', go, back, note: '' });
  // 11:00은 만석, 10:00은 1자리 남음
  const signups = [row('윤신청', ROUND, ROUND), row('최가득', S11, BACK), row('정가득', S11, BACK), row('한가득', S10, BACK)];
  let holds = [];
  const fails = {};
  const SV = (campus, name, gender, phone, attend, go, arrive, back) => Core.surveyRow(Core.checkSurvey({ campus, name, gender, hakbun: '24', phone, attend, go, arrive, back, notify: '네, 알릴게요' }).v, '2026-12-20 10:00:00', null);
  const survey = [Core.SURVEY_HEAD,
    SV('아주대', '김등록', '남', '010-1111-2222', '참석해요', '수원역 버스', '', '수원역 버스'),
    SV('경기대', '이미등', '여', '010-3333-4444', '참석해요', '천안아산역 셔틀', '9~10시', '개별 이동'),
    SV('수원대', '윤신청', '남', '010-8888-9999', '아직 고민 중', '아직 몰라요', '', '아직 몰라요'),
    SV('기타캠', '조못가', '여', '010-2323-4545', '못 가요'),
  ];
  const TOKEN = /^[0-9a-f-]{36}$/;

  const open = now => Core.periodState(d.settings, new Date(now)) === 'open';
  const options = now => Core.statusView(d, signups, holds, now).options;

  function lookup(who) {
    who = who || {};
    const byLast4 = !String(who.phone || '').trim(), fk = String(who.name || '').trim();
    if (byLast4 && (fails[fk] || 0) >= 5) return { locked: true, retrySec: 600 };
    const f = Core.findPerson(people, signups, who);
    if (f.notFound && byLast4) fails[fk] = (fails[fk] || 0) + 1;
    return f;
  }

  const ACT = {
    submit(b, p, now) {
      if (!open(now)) return { closed: true };
      const c = Core.checkSubmit({ options: d.options, signups, holds }, p.key, b.go, b.back, now, b.token);
      if (!c.ok) return { ok: false, reason: c.reason, options: options(now) };
      const prev = signups.find(x => x.key === p.key);
      const next = Object.assign({}, p, b.info || {}, { status: '신청', go: b.go, back: b.back });
      if (prev) Object.assign(prev, next); else signups.push(next);
      holds = Core.dropHolds(holds, b.token, null);
      return { ok: true, signup: Core.mySignup(next, d.options) };
    },
    cancel(b, p, now) {
      if (!open(now)) return { closed: true };
      const prev = signups.find(x => x.key === p.key);
      if (prev) prev.status = '취소';
      return { ok: true };
    },
  };

  const ADMIN = {
    adminState: () => Object.assign(Core.adminView(d, slots.map(r => r.map(String)), signups, Core.parseSurvey(survey)), { sheetUrl: 'https://docs.google.com/spreadsheets/d/mock' }),
    adminSettings(b) {
      const c = Core.checkSettings(b, d.options.some(o => o.dir !== 'both'));
      if (!c.ok) return c;
      Object.assign(cfg, c.v);
      return { ok: true };
    },
    adminSlot(b) {
      const c = Core.checkSlot(b);
      if (!c.ok) return c;
      let i;
      if (b.row != null) { i = b.row - 6; if (!slots[i]) return { ok: false, reason: 'bad_row' }; }
      else { i = slots.findIndex(r => r.every(x => x === '')); if (i < 0) i = slots.length; }
      slots[i] = c.row;
      return { ok: true, row: i + 6 };
    },
    adminSlotDelete(b) {
      if (!slots[b.row - 6]) return { ok: false, reason: 'bad_row' };
      slots[b.row - 6] = ['', '', '', '', ''];
      return { ok: true };
    },
  };

  function route(b) {
    const now = Date.now(), a = b.action;
    d = dispatch();
    holds = Core.pruneHolds(holds, now);
    if (M.busyNext > 0) { M.busyNext--; return { busy: true }; }
    if (a === 'status') return Object.assign(Core.statusView(d, signups, holds, now), { campuses: Core.campusList(people) });
    if (a === 'identify') {
      const f = lookup(String(b.phone || '').trim() ? { name: b.name, phone: b.phone } : { name: b.name, last4: b.last4, campus: b.campus });
      if (f.locked) return f;
      if (f.notFound) return { notFound: true };
      if (f.ambiguous) return { ambiguous: true, campuses: f.campuses };
      const mine = signups.find(x => x.key === f.person.key);
      return Object.assign(Core.identifyView(f.person, mine, mine ? d.options : []), { inRoster: !!f.person.inRoster });
    }
    if (a === 'survey') {
      if (!d.settings.surveyOn) return { closed: true };
      const c = Core.checkSurvey(b.answers);
      if (!c.ok) return { ok: false, field: c.field };
      const key = Core.personKey(c.v.name, c.v.phone), prev = Core.parseSurvey(survey).find(x => x.key === key);
      const row = Core.surveyRow(c.v, new Date().toISOString().slice(0, 19).replace('T', ' '), prev);
      if (prev) survey[prev.row - 1] = row; else survey.push(row);
      return { ok: true };
    }
    if (ADMIN[a]) {
      if ((fails['fail:admin'] || 0) >= 5) return { locked: true, retrySec: 600 };
      if (b.code !== '000000') { fails['fail:admin'] = (fails['fail:admin'] || 0) + 1; return { badCode: true }; }
      return ADMIN[a](b);
    }
    if ((a === 'hold' || a === 'release' || a === 'submit') && !TOKEN.test(String(b.token))) return { error: 'bad_token' };
    if (a === 'hold') {
      if (!open(now)) return { closed: true };
      const t = Core.takeHold({ options: d.options, signups, holds }, b.token, b.id, b.side, now, d.settings.holdMin);
      if (!t.ok) return { ok: false, reason: t.reason, options: options(now) };
      holds = t.holds;
      return { ok: true, exp: t.exp, options: options(now) };
    }
    if (a === 'release') { holds = Core.dropHolds(holds, b.token, b.side == null ? null : b.side); return { ok: true }; }
    const fn = ACT[a];
    if (!fn) return { error: 'bad_action' };
    const w = b.who || {};
    const f = lookup(a === 'cancel' ? { name: w.name, last4: w.last4, campus: w.campus } : w);
    if (f.locked) return f;
    if (!f.person) return { notFound: true };
    return fn(b, f.person, now);
  }

  const M = window.MockServer = {
    busyNext: 0,
    // 서버처럼 JSON으로 오가고 조금 늦게 답한다
    call: body => new Promise(res => setTimeout(() => res(JSON.parse(JSON.stringify(route(JSON.parse(JSON.stringify(body)))))), 250)),
    steal(optId) {
      const o = Core.findOption(d.options, optId);
      const mk = side => ({ key: '다른사람|01000000000', side, id: optId, exp: Date.now() + 60000 });
      holds = holds.concat(o.dir === 'round' ? [mk('go'), mk('back')] : [mk(o.dir === 'back' ? 'back' : 'go')]);
    },
    expire() { holds = holds.map(h => Object.assign({}, h, { exp: Date.now() - 1 })); },
    set(o) { Object.assign(cfg, o); d = dispatch(); },
    signups, survey, slots, ids: { ROUND, S10, S11, BACK },
  };
})();
