process.env.TZ = 'Asia/Seoul';
const assert = require('assert');
const C = require('./core.js');
assert.strictEqual(C.personKey(' 홍길동 ', '010-1234 5678'), '홍길동|01012345678');
assert.strictEqual(C.personKey('홍길동', 1012345678), '홍길동|1012345678'); // 숫자 칸도 문자로
assert.strictEqual(C.isRegistered(1, 0), true);
assert.strictEqual(C.isRegistered('FALSE', true), true);
assert.strictEqual(C.isRegistered(0, '0'), false);
const sheet = [
  ['', '수원'], ['', '페이지를 수정하지 말아주세요.'], ['', '인터넷등록'], ['', 364], ['', '캠퍼스 순서대로'],
  ['', '캠퍼스', '이름', '구분', '성별', '학번', '연락처', '기도강의', '성서강해', '선택특강', '가등록', '완등록'],
  ['', '경기대', '김하늘', '순원', '여자', 26, '010-1234-1507', '', '', '', 1, 0],
  ['', '경기대', '이바다', '순원', '남자', 25, '010-5678-9119', '', '', '', 0, 0],
  ['신규', '아주대', '김신규', '순원', '남자', 26, '010-1111-2222', '', '', '', '', ''],
];
const r = C.parseRoster(sheet);
assert.strictEqual(r.ok, true);
assert.strictEqual(r.people.length, 2);              // 신규 줄 제외
assert.strictEqual(r.people[1].registered, false);
assert.strictEqual(r.people[0].registered, true);
assert.strictEqual(r.people[0].phone, '01012341507');
assert.strictEqual(r.people[0].key, '김하늘|01012341507');
assert.deepStrictEqual(C.matchPeople(r.people, '김하늘 ', '1507').map(p => p.campus), ['경기대']);
assert.strictEqual(C.matchPeople(r.people, '김하늘', '0000').length, 0);
assert.strictEqual(C.parseRoster(sheet.slice(0, 6)).ok, false);           // 학생 0명
assert.strictEqual(C.parseRoster([['#REF!']]).ok, false);
assert.strictEqual(C.parseRoster([]).ok, false);                           // 머리글 없음
assert.strictEqual(C.parseRoster([['', 'Loading...']].concat(sheet.slice(1))).ok, false);
assert.strictEqual(C.parseRoster(sheet.map((row, i) => i === 7 ? row.concat(['#N/A']) : row)).ok, false);
const disp = [
  ['신청 접수 시작', new Date('2026-12-22T10:00:00+09:00'), '', '이동 신청 열기', true], ['신청 마감', '', '', '탑승 여부 조사 열기', 'FALSE'], ['자리 잡아 두는 시간(분)', ''], [],
  ['방향', '수단', '출발 시각', '출발 장소', '정원'],
  ['왕복', '버스', '9:30', '수원', 45],
  ['수련회장으로', '셔틀', new Date(1899, 11, 30, 10, 0), '천안아산', 25],
  ['수원역/천안아산역으로', '셔틀', '', '천안아산', ''],
  ['이상한값', '셔틀', '11:00', '천안아산', 5],
];
const d = C.parseDispatch(disp);
assert.strictEqual(d.settings.holdMin, 5);
assert.strictEqual(d.settings.end, null);
assert.deepStrictEqual(d.options.map(o => o.id), ['왕복|버스|09:30|수원', '수련회장으로|셔틀|10:00|천안아산', '수원역/천안아산역으로|셔틀||천안아산', '자차']);
assert.strictEqual(d.options[2].cap, null);
assert.strictEqual(C.optionLabel(d.options[0], 'back').time, '시간 미정 (현지 상황에 따라 안내)');
assert.strictEqual(C.optionLabel(d.options[1], 'go').route, '천안아산 → 수련회장');
assert.strictEqual(C.optionLabel(d.options[2], 'back').route, '수련회장 → 천안아산');
assert.deepStrictEqual(C.optionLabel(d.options[3], 'go'), { mode: '개별 이동', time: '', route: '개별 이동' });
assert.strictEqual(C.hhmm('9:30'), '09:30');
assert.strictEqual(C.parseDispatch([['방향', '정원'], ['왕복', 0]]).options[0].cap, 0);
assert.strictEqual(C.periodState(d.settings, new Date('2026-12-22T09:59:00+09:00')), 'before');
assert.strictEqual(C.periodState(d.settings, new Date('2026-12-30T00:00:00+09:00')), 'open'); // 마감 빈칸 = 제한 없음
assert.strictEqual(C.periodState({ signupOn: true, start: null, end: new Date('2026-12-30T00:00:00+09:00') }, new Date('2026-12-30T00:00:00+09:00')), 'closed');
assert.strictEqual(C.findOption(d.options, '수련회장으로|셔틀|11:00|천안아산'), null);
assert.strictEqual(C.findOption(d.options, '자차').kind, '개별 이동');
// --- Task 3: 남은 자리·자리 잡기·신청 검증 ---
assert.strictEqual(C.parseDispatch([['방향', '정원'], ['왕복', ' ']]).options[0].cap, null); // 공백 정원 = 정원 없음
{
  const NOW = 1000000, MIN = 5;
  const R = { id: 'R', dir: 'round', kind: '버스', time: '09:30', place: '수원', cap: 2 };
  const G = { id: 'G', dir: 'go', kind: '셔틀', time: '10:00', place: '천안', cap: 2 };
  const B = { id: 'B', dir: 'back', kind: '셔틀', time: '', place: '천안', cap: 1 };
  const F = { id: 'F', dir: 'go', kind: '셔틀', time: '', place: '천안', cap: null };
  const S = { id: '자차', dir: 'both', kind: '자차', time: '', place: '', cap: null };
  const options = [R, G, B, F, S];
  const H = (key, side, id, exp) => ({ key, side, id, exp });
  const st = (signups, holds) => ({ options, signups: signups || [], holds: holds || [] });
  const su = (key, go, back, status) => ({ key, go, back, status: status || '신청' });
  const frozen = JSON.stringify;

  // 정원 2, 확정 1, 남의 유효 hold 1 -> 0, full
  let s = st([su('a', 'G', '자차')], [H('b', 'go', 'G', NOW + 1)]);
  assert.strictEqual(C.seatsLeft(options, s.signups, s.holds, NOW).G, 0);
  assert.deepStrictEqual(C.takeHold(s, 'c', 'G', 'go', NOW, MIN), { ok: false, reason: 'full' });
  // hold 만료 -> 1, 성공 (exp === now 도 만료)
  s = st([su('a', 'G', '자차')], [H('b', 'go', 'G', NOW)]);
  assert.strictEqual(C.seatsLeft(options, s.signups, s.holds, NOW).G, 1);
  let t = C.takeHold(s, 'c', 'G', 'go', NOW, MIN);
  assert.strictEqual(t.ok, true);
  assert.strictEqual(t.exp, NOW + MIN * 60000);
  // Review Focus 1: 같은 사람이 같은 side로 두 번(두 기기) -> hold 1개
  s = st();
  t = C.takeHold(s, 'a', 'G', 'go', NOW, MIN);
  t = C.takeHold(Object.assign({}, s, { holds: t.holds }), 'a', 'G', 'go', NOW + 10, MIN);
  assert.strictEqual(t.holds.filter(h => h.key === 'a' && h.side === 'go').length, 1);
  assert.strictEqual(t.holds.length, 1);
  assert.strictEqual(C.seatsLeft(options, [], t.holds, NOW + 10).G, 1);
  // Review Focus 3: 왕복 hold 뒤 편도 go -> 왕복 두 줄 모두 사라지고 go hold 하나
  t = C.takeHold(st(), 'a', 'R', 'go', NOW, MIN);
  assert.deepStrictEqual(t.holds.map(h => h.side).sort(), ['back', 'go']);
  assert.strictEqual(t.holds[0].exp, t.holds[1].exp);
  assert.strictEqual(C.seatsLeft(options, [], t.holds, NOW).R, 1); // 왕복 hold 두 줄도 1석
  t = C.takeHold(st([], t.holds), 'a', 'G', 'go', NOW, MIN);
  assert.deepStrictEqual(t.holds.map(h => [h.id, h.side]), [['G', 'go']]);
  // 반대: 편도 hold 뒤 왕복 -> 편도 hold 사라짐
  t = C.takeHold(st([], [H('a', 'back', 'B', NOW + 5), H('a', 'go', 'G', NOW + 5)]), 'a', 'R', 'back', NOW, MIN);
  assert.deepStrictEqual(t.holds.map(h => h.id), ['R', 'R']);
  // 다른 side hold는 유지
  t = C.takeHold(st([], [H('a', 'back', 'B', NOW + 5)]), 'a', 'G', 'go', NOW, MIN);
  assert.strictEqual(t.holds.length, 2);
  // 왕복 확정 1명은 1로만, 취소는 세지 않음
  s = st([su('a', 'R', 'R'), su('b', 'G', 'G', '취소'), su('c', 'G', 'B', '취소')]);
  let left = C.seatsLeft(options, s.signups, s.holds, NOW);
  assert.deepStrictEqual([left.R, left.G, left.B, left.F, left['자차']], [1, 2, 1, null, null]);
  // 이미 확정한 같은 id의 본인 hold는 세지 않음
  left = C.seatsLeft(options, [su('a', 'G', '자차')], [H('a', 'go', 'G', NOW + 5)], NOW);
  assert.strictEqual(left.G, 1);
  // 정원 초과 데이터도 음수 없이 0
  left = C.seatsLeft(options, [su('a', 'B', 'B'), su('b', 'B', 'B')], [], NOW);
  assert.strictEqual(left.B, 0);
  // 본인이 이미 확정한 자리는 가득 차도 다시 잡을 수 있음(hold 없이)
  s = st([su('a', 'G', 'B'), su('b', 'G', 'B')]);
  assert.deepStrictEqual(C.takeHold(s, 'a', 'G', 'go', NOW, MIN), { ok: true, holds: [], exp: null });
  // 본인 자기 hold는 가용 계산에서 제외 (정원 1, 본인 hold만 있어도 다시 잡힘)
  s = st([], [H('a', 'back', 'B', NOW + 5)]);
  assert.strictEqual(C.takeHold(s, 'a', 'B', 'back', NOW, MIN).ok, true);
  // 정원 없음/자차: hold 없이 ok
  assert.deepStrictEqual(C.takeHold(st(), 'a', 'F', 'go', NOW, MIN), { ok: true, holds: [], exp: null });
  assert.deepStrictEqual(C.takeHold(st(), 'a', '자차', 'back', NOW, MIN), { ok: true, holds: [], exp: null });
  // 방향 규칙
  assert.deepStrictEqual(C.takeHold(st(), 'a', 'G', 'back', NOW, MIN), { ok: false, reason: 'wrongSide' });
  assert.deepStrictEqual(C.takeHold(st(), 'a', 'B', 'go', NOW, MIN), { ok: false, reason: 'wrongSide' });
  assert.strictEqual(C.takeHold(st(), 'a', 'R', 'back', NOW, MIN).ok, true);
  assert.deepStrictEqual(C.takeHold(st(), 'a', '없음', 'go', NOW, MIN), { ok: false, reason: 'noOption' });
  // 정원 0 왕복은 full
  assert.strictEqual(C.takeHold({ options: [Object.assign({}, R, { cap: 0 })], signups: [], holds: [] }, 'a', 'R', 'go', NOW, MIN).reason, 'full');
  // 순수성: 입력 불변
  s = st([su('a', 'G', 'B')], [H('x', 'go', 'G', NOW + 5), H('a', 'go', 'G', NOW + 5)]);
  const before = frozen(s);
  C.takeHold(s, 'a', 'R', 'go', NOW, MIN); C.takeHold(s, 'a', 'G', 'go', NOW, MIN);
  C.checkSubmit(s, 'a', 'G', 'B', NOW); C.seatsLeft(options, s.signups, s.holds, NOW);
  C.dropHolds(s.holds, 'a', null); C.pruneHolds(s.holds, NOW + 99);
  assert.strictEqual(frozen(s), before);

  // dropHolds / pruneHolds
  const hs = [H('a', 'go', 'R', 9), H('a', 'back', 'R', 9), H('a', 'back', 'B', 9), H('b', 'go', 'G', 9)];
  assert.deepStrictEqual(C.dropHolds(hs, 'a', null), [hs[3]]);
  assert.deepStrictEqual(C.dropHolds(hs, 'a', 'go'), [hs[2], hs[3]]); // 왕복 두 줄 함께, back 편도 유지
  assert.deepStrictEqual(C.dropHolds(hs, 'a', 'back'), [hs[3]]);
  assert.deepStrictEqual(C.pruneHolds([H('a', 'go', 'G', 5), H('b', 'go', 'G', 6)], 5), [H('b', 'go', 'G', 6)]);

  // checkSubmit
  const why = r => ({ ok: false, reason: r });
  const hold = (key, side, id) => H(key, side, id, NOW + 1);
  // Review Focus 2: hold 만료 -> holdExpired
  assert.deepStrictEqual(C.checkSubmit(st([], [H('a', 'go', 'G', NOW), hold('a', 'back', 'B')]), 'a', 'G', 'B', NOW), why('holdExpired'));
  assert.deepStrictEqual(C.checkSubmit(st([], [hold('a', 'go', 'G'), hold('a', 'back', 'B')]), 'a', 'G', 'B', NOW), { ok: true });
  assert.deepStrictEqual(C.checkSubmit(st([], [hold('a', 'go', 'G')]), 'a', 'G', 'B', NOW), why('holdExpired')); // back hold 없음
  assert.deepStrictEqual(C.checkSubmit(st([], [hold('b', 'go', 'G'), hold('a', 'back', 'B')]), 'a', 'G', 'B', NOW), why('holdExpired')); // 남의 hold
  assert.deepStrictEqual(C.checkSubmit(st([], [hold('a', 'go', 'F'), hold('a', 'back', 'B')]), 'a', 'G', 'B', NOW), why('holdExpired')); // 다른 id hold
  // 이미 확정된 같은 id 재신청
  assert.deepStrictEqual(C.checkSubmit(st([su('a', 'G', 'B')]), 'a', 'G', 'B', NOW), { ok: true });
  assert.deepStrictEqual(C.checkSubmit(st([su('a', 'G', 'B', '취소')]), 'a', 'G', 'B', NOW), why('holdExpired')); // 취소분은 근거 아님
  assert.deepStrictEqual(C.checkSubmit(st([su('a', 'G', '자차')]), 'a', 'G', 'B', NOW), why('holdExpired')); // go만 같고 back은 새 선택
  assert.deepStrictEqual(C.checkSubmit(st([su('a', 'G', '자차')], [hold('a', 'back', 'B')]), 'a', 'G', 'B', NOW), { ok: true });
  // 자차/정원 없음
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', '자차', '자차', NOW), { ok: true });
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', 'F', '자차', NOW), { ok: true });
  // 왕복
  assert.deepStrictEqual(C.checkSubmit(st([], [hold('a', 'go', 'R'), hold('a', 'back', 'R')]), 'a', 'R', 'R', NOW), { ok: true });
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', 'R', 'B', NOW), why('wrongSide'));
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', 'G', 'R', NOW), why('wrongSide'));
  assert.deepStrictEqual(C.checkSubmit(st([], [hold('a', 'go', 'R')]), 'a', 'R', 'R', NOW), why('holdExpired'));
  // 누락·없는 선택지·방향 위반
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', 'G', '', NOW), why('missing'));
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', null, 'B', NOW), why('missing'));
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', '없음', 'B', NOW), why('noOption'));
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', 'G', '없음', NOW), why('noOption'));
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', 'B', 'B', NOW), why('wrongSide'));
  assert.deepStrictEqual(C.checkSubmit(st(), 'a', 'G', 'G', NOW), why('wrongSide'));
}
// --- Task 4: 서버용 core ---
assert.strictEqual(C.hhmm('오후 1:30:00'), '13:30');
assert.strictEqual(C.hhmm('오전 12:05:00'), '00:05');
assert.strictEqual(C.hhmm('오전 9:30:00'), '09:30');
assert.strictEqual(C.hhmm('PM 12:00'), '12:00');
assert.strictEqual(C.parseDispatch([['방향', '정원'], ['왕복', '20명']]).options[0].cap, 20);
assert.strictEqual(C.parseDispatch([['방향', '정원'], ['왕복', '']]).options[0].cap, null);
{
  const people = r.people; // 김하늘(등록, 1507), 이바다(미등록, 9119)
  const head = ['이름', '연락처', '열쇠', '가는 길', '가는 시간', '오는 길', '오는 시간', '신청 시각', '상태', '확인', '캠퍼스', '구분', '성별', '학번', '가는 id', '오는 id', '수정 시각'];
  const row = (name, phone, extra) => Object.assign([name, phone, C.personKey(name, phone), '', '', '', '', 'T0', '신청', '', '아주대', '순원', '남자', 26, '자차', '자차', 'T0'], extra || {});
  const sv = [head, row('김신규', '010-1111-2222'), row('김하늘', '01012341507'), ['', '', '', '']];
  const sg = C.parseSignups(sv);
  assert.strictEqual(sg.length, 2);
  assert.deepStrictEqual([sg[0].row, sg[0].key, sg[0].phone, sg[0].hakbun, sg[0].go], [2, '김신규|01011112222', '01011112222', '26', '자차']);
  // 명단 / 이전 신규 / 동명이인 / 없음
  assert.strictEqual(C.findPerson(people, sg, { name: ' 김하늘', last4: '1507' }).person.inRoster, true);
  const nw = C.findPerson(people, sg, { name: '김신규', last4: '2222' }).person;
  assert.deepStrictEqual([nw.inRoster, nw.registered, nw.campus, nw.key], [false, false, '아주대', '김신규|01011112222']);
  assert.deepStrictEqual(C.findPerson(people, sg, { name: '김하늘', last4: '0000' }), { notFound: true });
  assert.deepStrictEqual(C.findPerson(people, sg, { name: '', last4: '1507' }), { notFound: true });
  assert.deepStrictEqual(C.findPerson(people, sg, { name: '김하늘', last4: '15' }), { notFound: true });
  const twin = people.concat([Object.assign({}, people[0], { campus: '수원대', key: '김하늘|01099991507', phone: '01099991507' })]);
  assert.deepStrictEqual(C.findPerson(twin, [], { name: '김하늘', last4: '1507' }), { ambiguous: true, campuses: ['경기대', '수원대'] });
  assert.strictEqual(C.findPerson(twin, [], { name: '김하늘', last4: '1507', campus: '수원대' }).person.campus, '수원대');
  assert.deepStrictEqual(C.findPerson(twin, [], { name: '김하늘', last4: '1507', campus: '아주대' }), { notFound: true });
  // 신규 {name, phone}: 명단에 있으면 그 사람, 없으면 새 사람
  assert.strictEqual(C.findPerson(people, sg, { name: '이바다', phone: '010 5678 9119' }).person.inRoster, true);
  assert.deepStrictEqual(C.findPerson(people, sg, { name: '새사람', phone: '010-5555-6666' }).person.key, '새사람|01055556666');
  assert.strictEqual(C.findPerson(people, sg, { name: '김신규', phone: '01011112222' }).person.campus, '아주대');
  assert.deepStrictEqual(C.findPerson(people, sg, { name: '새사람', phone: '1234' }), { notFound: true });
  // 확인 칸
  const reg = C.findPerson(people, sg, { name: '김하늘', last4: '1507' }).person;
  const unreg = C.findPerson(people, sg, { name: '이바다', last4: '9119' }).person;
  assert.strictEqual(C.noteFor(reg, { hakbun: 99 }, people), '');
  assert.strictEqual(C.noteFor(unreg, { campus: '경기대', hakbun: '26', gender: '' }, people), '미등록; 수정: 학번 25→26');
  assert.strictEqual(C.noteFor(unreg, null, people), '미등록');
  assert.ok(C.noteFor(unreg, { hakbun: 'x'.repeat(500) }, people).length < 100, 'noteFor는 수정 값을 40자로 자른다');
  assert.strictEqual(C.noteFor(nw, {}, people), '신규');
  assert.strictEqual(C.noteFor(Object.assign({}, nw, { name: '이바다' }), {}, people), '신규; 금수 명단에 같은 이름 있음');
  // 시트 표시
  const opt = C.parseDispatch(disp).options; // 왕복 버스 09:30 수원 / 수련회장으로 셔틀 10:00 / 돌아오는 셔틀 시각 없음 / 자차
  assert.deepStrictEqual(C.sheetLabel(opt[1], 'go'), ['셔틀(천안아산)', '10:00']);
  assert.deepStrictEqual(C.sheetLabel(opt[0], 'go'), ['버스(수원)', '09:30']);
  assert.deepStrictEqual(C.sheetLabel(opt[0], 'back'), ['버스(수원)', '미정']);
  assert.deepStrictEqual(C.sheetLabel(opt[2], 'back'), ['셔틀(천안아산)', '미정']);
  assert.deepStrictEqual(C.sheetLabel(opt[3], 'go'), ['개별 이동', '']);
  // 줄 쓰기: 명단 사람은 K..N 비움, 신규는 info, 신청 시각 유지
  const a = C.signupRow(unreg, { hakbun: '26' }, opt[1], opt[3], '미등록', 'T1', null);
  assert.strictEqual(a.length, 17);
  assert.deepStrictEqual(a, ['이바다', '01056789119', '이바다|01056789119', '셔틀(천안아산)', '10:00', '개별 이동', '', 'T1', '신청', '미등록', '', '', '', '', opt[1].id, '자차', 'T1']);
  const b = C.signupRow(nw, { campus: '수원대', hakbun: '' }, opt[0], opt[0], '신규', 'T2', sg[0]);
  assert.deepStrictEqual(b.slice(7, 14), ['T0', '신청', '신규', '수원대', '순원', '남자', '26']);
  assert.strictEqual(b[16], 'T2');
  // 확인 칸 합치기: 간사 메모·이전 수정 기록 유지, 새 조각만 덧붙임
  assert.strictEqual(C.mergeNote('미등록; 수정: 학번 25→26; 간사: 전화함', '미등록'), '미등록; 수정: 학번 25→26; 간사: 전화함');
  assert.strictEqual(C.mergeNote('미등록; 수정: 학번 25→26', '미등록; 수정: 성별 남자→여자'), '미등록; 수정: 학번 25→26; 수정: 성별 남자→여자');
  assert.strictEqual(C.mergeNote('', '신규'), '신규');
  assert.strictEqual(C.mergeNote('간사 메모', ''), '간사 메모');
  assert.strictEqual(C.signupRow(unreg, null, opt[1], opt[3], '미등록', 'T3', { created: 'T0', note: '간사 메모' })[9], '간사 메모; 미등록');
  assert.strictEqual(C.parseSignups([head, row('김신규', '01011112222', { 9: ' 메모 ' })])[0].note, '메모');
  // 수식 주입 방지와 길이 제한
  const evil = Object.assign({}, nw, { name: '=IMPORTXML("x")', key: C.personKey('=IMPORTXML("x")', nw.phone) });
  const e = C.signupRow(evil, { campus: '+1', gubun: '-2', gender: '@a', hakbun: ' =3' }, opt[3], opt[3], '신규', 'T', null);
  assert.deepStrictEqual([e[0], e[10], e[11], e[12], e[13]], ["'=IMPORTXML(\"x\")", "'+1", "'-2", "'@a", "'=3"]);
  assert.strictEqual(e[2][0], "'"); // 열쇠도 글자로(저장값은 ' 없이 원래 열쇠)
  assert.strictEqual(C.signupRow(nw, { campus: 'ㄱ'.repeat(99) }, opt[3], opt[3], '신규', 'T', null)[10].length, 40);
  assert.strictEqual(a[0], '이바다'); // 평범한 값은 그대로
  // identify 응답: 연락처 없음, 미등록만 prefill, 사라진 선택지는 라벨 null
  const iv = C.identifyView(unreg, { go: '없어진|id||', back: '자차', status: '신청' }, opt);
  assert.deepStrictEqual(iv.prefill, { campus: '경기대', gubun: '순원', gender: '남자', hakbun: '25' });
  assert.strictEqual(iv.signup.goLabel, null);
  assert.strictEqual(iv.signup.backLabel.mode, '개별 이동');
  assert.ok(!/9119|5678/.test(JSON.stringify(iv)));
  assert.strictEqual(C.identifyView(reg, null, opt).prefill, undefined);
  assert.ok(!/1507|1234/.test(JSON.stringify(C.identifyView(reg, sg[1], opt))));
  // status
  const now = new Date('2026-12-23T00:00:00+09:00').getTime();
  const sv2 = C.statusView(C.parseDispatch(disp), [{ key: 'x', go: opt[1].id, back: '자차', status: '신청' }], [{ key: 'y', side: 'go', id: opt[1].id, exp: now + 1 }], now);
  assert.deepStrictEqual([sv2.period, sv2.deadline, sv2.start, sv2.holdMin], ['open', null, '2026-12-22T01:00:00.000Z', 5]);
  assert.deepStrictEqual([sv2.signupOpen, sv2.surveyOpen], [true, false]);
  assert.deepStrictEqual(sv2.options.map(o => o.left), [45, 23, null, null]);
  assert.strictEqual(sv2.options[1].labelBack, undefined);
  assert.strictEqual(sv2.options[2].labelGo, undefined);
  assert.strictEqual(sv2.options[0].labelBack.time, '시간 미정 (현지 상황에 따라 안내)');
}
// setup() 수식·머리글
{
  const URL0 = 'https://docs.google.com/spreadsheets/d/SOURCE_SHEET_ID/edit?gid=2033805111#gid=2033805111';
  const orig = '=IMPORTRANGE("' + URL0 + '", "수원!A:L")';
  assert.deepStrictEqual(C.importSource(orig), { url: URL0, range: '수원!A:L' });
  assert.strictEqual(C.importSource('=SUM(A2:A)'), null);
  assert.strictEqual(C.importSource(''), null);
  const f = C.rosterFormula(URL0, '수원!A:L');
  assert.deepStrictEqual(C.importSource(f), { url: URL0, range: '수원!A:L' }); // 다시 실행해도 원본을 찾는다
  assert.strictEqual(C.rosterFormula(URL0, '수원!A:L'), C.rosterFormula(C.importSource(f).url, C.importSource(f).range));
  assert.ok(f.startsWith('=ARRAYFORMULA(LET(src, IMPORTRANGE("' + URL0 + '", "수원!A:L")'));
  assert.ok(f.includes('REGEXREPLACE(CHOOSECOLS(src, 7)&"", "\\D", "")') && f.includes("'버스 신청'!A2:Q"));
  assert.ok(f.includes('CHOOSECOLS(s, 11, 1, 12, 13, 14), IFERROR(REGEXEXTRACT(k, "[0-9]+$"), "")')); // 캠퍼스, 이름, 구분, 성별, 학번, 연락처(열쇠 끝 숫자)
  assert.ok(!f.includes('CHOOSECOLS(s, 2)') && !/CHOOSECOLS\(s, [^)]*\b2\)/.test(f)); // B(연락처)는 쓰지 않는다
  const cols = f.match(/HSTACK\(IF\(k="", "", "신규"\), CHOOSECOLS\(s, ([\d, ]+)\), IFERROR\(REGEXEXTRACT\(k, "\[0-9\]\+\$"\), ""\), IF\(SEQUENCE\(ROWS\(s\), (\d+)\)/);
  assert.strictEqual(1 + cols[1].split(',').length + 1 + Number(cols[2]), 12);
  assert.strictEqual((f.match(/\(/g) || []).length, (f.match(/\)/g) || []).length);
  // 버스 신청 머리글이 signupRow 칸 수·위치와 맞는다
  assert.strictEqual(C.SIGNUP_HEAD.length, C.signupRow({ name: 'a', phone: '01000000000', key: 'a|01000000000', inRoster: true }, null, C.parseDispatch([]).options[0], C.parseDispatch([]).options[0], '', 'T', null).length);
  assert.deepStrictEqual([2, 8, 14, 15].map(i => C.SIGNUP_HEAD[i]), ['열쇠', '상태', '가는 id', '오는 id']);
  assert.ok(C.ROSTER_INFO_FORMULA.includes('REGEXREPLACE(G7:G&"","\\D","")') && C.ROSTER_INFO_FORMULA.includes("{'버스 신청'!C2:C,'버스 신청'!D2:J}, {2,3,4,5,6,7,8}"));
  assert.strictEqual(C.ROSTER_INFO_HEAD.length, 7);
  // 배차 머리글은 parseDispatch가 찾고, F의 id는 parseDispatch id와 같은 모양
  const dd = C.parseDispatch([[C.LABELS.hold, 5], [], [], [], C.DISPATCH_HEAD, ['왕복', '버스', '9:30', '수원', '']]);
  assert.strictEqual(dd.options[0].id, '왕복|버스|09:30|수원');
  assert.ok(C.DISPATCH_COUNT_FORMULA.includes('TRIM(A6:A)&"|"&TRIM(B6:B)&"|"&IF(C6:C="", "", IFERROR(TEXT(C6:C, "HH:mm"), ""))&"|"&TRIM(D6:D)'));
  assert.ok(C.DISPATCH_COUNT_FORMULA.includes("COUNTIFS('버스 신청'!O2:O, id, '버스 신청'!I2:I, \"<>취소\")+IF(TRIM(A6:A)=\"왕복\", 0, COUNTIFS('버스 신청'!P2:P"));
  for (const x of [C.ROSTER_INFO_FORMULA, C.DISPATCH_COUNT_FORMULA, C.DISPATCH_LEFT_FORMULA]) assert.strictEqual((x.match(/\(/g) || []).length, (x.match(/\)/g) || []).length);
  assert.deepStrictEqual(C.DIRS, ['왕복', '편도(가는 편)', '편도(오는 편)']);
  assert.equal(C.parseDispatch([['방향', '수단', '출발 시각', '출발 장소', '정원'], ['편도(가는 편)', '버스', '9:30', '수원역', ''], ['편도(오는 편)', '버스', '12:30', '수원역', '']]).options.map(o => o.dir).join(), 'go,back,both');
}
// 버스 신청 B가 숫자로 바뀌어도 연락처는 C 열쇠에서
assert.strictEqual(C.parseSignups([[], ['김신규', 1012345678, '김신규|01012345678']])[0].phone, '01012345678');
assert.strictEqual(C.parseSignups([[], ['a|b', '', 'a|b|01011112222']])[0].phone, '01011112222');
// --- Task 10: 열고 닫기·임시 번호 자리·조사 ---
{
  assert.strictEqual(d.settings.signupOn, true);
  assert.strictEqual(d.settings.surveyOn, false);
  assert.strictEqual(C.parseDispatch([['x', '', '', C.LABELS.surveyOn, '1']]).settings.surveyOn, true);
  assert.strictEqual(C.parseDispatch([['x', '', '', C.LABELS.signupOn, 'TRUE']]).settings.signupOn, true);
  assert.strictEqual(C.parseDispatch([]).settings.signupOn, false);
  assert.strictEqual(C.periodState({ signupOn: false, start: null, end: null }, new Date()), 'off');
  assert.strictEqual(C.periodState({ start: null, end: null }, new Date()), 'off');
  // holdKey: 임시 번호로 잡은 자리로 다른 personKey가 신청
  const opts = [{ id: 'G', dir: 'go', cap: 1 }, { id: 'B', dir: 'back', cap: 1 }];
  const T = 1e12, hh = (k, side, id) => ({ key: k, side, id, exp: T + 1000 });
  const stt = (signups, holds) => ({ options: opts, signups, holds: holds || [] });
  assert.deepStrictEqual(C.checkSubmit(stt([], [hh('tok', 'go', 'G'), hh('tok', 'back', 'B')]), '김|010', 'G', 'B', T, 'tok'), { ok: true });
  assert.deepStrictEqual(C.checkSubmit(stt([], [hh('tok', 'go', 'G'), hh('tok', 'back', 'B')]), '김|010', 'G', 'B', T), { ok: false, reason: 'holdExpired' });
  assert.deepStrictEqual(C.checkSubmit(stt([{ key: '김|010', go: 'G', back: 'B', status: '신청' }]), '김|010', 'G', 'B', T, 'tok'), { ok: true });
  // 조사
  assert.strictEqual(C.SURVEY_HEAD.length, 13);
  const base = { campus: '수원', name: ' 김철수 ', gender: '남', hakbun: '24', phone: '010-1234-5678', attend: '참석해요', go: '수원역 버스', back: '개별 이동', arrive: '', notify: '네, 알릴게요' };
  const A = o => Object.assign({}, base, o);
  const okv = C.checkSurvey(A({}));
  assert.strictEqual(okv.ok, true);
  assert.strictEqual(okv.v.name, '김철수');
  assert.strictEqual(okv.v.phone, '01012345678');
  assert.strictEqual(C.checkSurvey(A({ campus: '기타캠' })).ok, true);
  assert.strictEqual(C.checkSurvey(A({ campus: 'x'.repeat(50) })).v.campus.length, 40);
  for (const f of ['campus', 'name', 'gender', 'hakbun', 'phone', 'attend', 'notify']) assert.deepStrictEqual(C.checkSurvey(A({ [f]: '' })), { ok: false, field: f });
  assert.deepStrictEqual(C.checkSurvey(A({ phone: '123' })), { ok: false, field: 'phone' });
  assert.deepStrictEqual(C.checkSurvey(A({ gender: '기타' })), { ok: false, field: 'gender' });
  assert.deepStrictEqual(C.checkSurvey(A({ attend: '몰라' })), { ok: false, field: 'attend' });
  assert.deepStrictEqual(C.checkSurvey(A({ go: '' })), { ok: false, field: 'go' });
  assert.deepStrictEqual(C.checkSurvey(A({ back: '이상' })), { ok: false, field: 'back' });
  assert.deepStrictEqual(C.checkSurvey(A({ go: '천안아산역 셔틀', arrive: '' })), { ok: false, field: 'arrive' });
  assert.deepStrictEqual(C.checkSurvey(A({ go: '천안아산역 셔틀', arrive: '25시' })), { ok: false, field: 'arrive' });
  assert.strictEqual(C.checkSurvey(A({ go: '천안아산역 셔틀', arrive: '9~10시' })).v.arrive, '9~10시');
  assert.strictEqual(C.checkSurvey(A({ arrive: '9시 전' })).v.arrive, ''); // 셔틀 아니면 비움
  const no = C.checkSurvey(A({ attend: '못 가요' })).v;
  assert.deepStrictEqual([no.go, no.back, no.arrive], ['', '', '']);
  assert.strictEqual(C.checkSurvey(A({ attend: '못 가요', go: '', back: '' })).ok, true);
  // 시트 줄
  const row = C.surveyRow(okv.v, 'T1', null);
  assert.strictEqual(row.length, C.SURVEY_HEAD.length);
  assert.deepStrictEqual([row[0], row[2], row[5], row[11], row[12]], ['T1', '김철수', '01012345678', '김철수|01012345678', 'T1']);
  assert.strictEqual(C.surveyRow(okv.v, 'T2', { created: 'T1' })[0], 'T1');
  assert.strictEqual(C.surveyRow(C.checkSurvey(A({ name: '=x' })).v, 'T', null)[2], "'=x");
  const ps = C.parseSurvey([C.SURVEY_HEAD, row.slice(0, 5).concat([1012345678], row.slice(6))]);
  assert.strictEqual(ps.length, 1);
  assert.deepStrictEqual([ps[0].row, ps[0].key, ps[0].phone, ps[0].created, ps[0].attend, ps[0].go, ps[0].back], [2, '김철수|01012345678', '01012345678', 'T1', '참석해요', '수원역 버스', '개별 이동']);
  // 예전 이름 '자차': 열려 있던 옛 화면의 답과 시트에 남은 답 모두 '개별 이동'으로
  assert.strictEqual(C.checkSurvey(Object.assign({}, base, { back: '자차' })).v.back, '개별 이동');
  assert.strictEqual(C.parseSurvey([[], ['T', '수원', '김', '남', '24', '', '참석해요', '자차', '', '자차', '아니요', '김|01011112222', 'T']])[0].go, '개별 이동');
  const sm = C.surveySummary([{ attend: '참석해요', go: '수원역 버스', back: '개별 이동', arrive: '' }, { attend: '못 가요', go: '', back: '', arrive: '' }, { attend: '참석해요', go: '천안아산역 셔틀', back: '개별 이동', arrive: '9시 전' }]);
  assert.deepStrictEqual(sm, { total: 3, attend: { '참석해요': 2, '아직 고민 중': 0, '못 가요': 1 }, go: { '수원역 버스': 1, '천안아산역 셔틀': 1, '개별 이동': 0, '아직 몰라요': 0 }, back: { '수원역 버스': 0, '천안아산역 셔틀': 0, '개별 이동': 2, '아직 몰라요': 0 }, arrive: { '9시 전': 1, '9~10시': 0, '10~11시': 0, '11시 이후': 0 } });
  assert.deepStrictEqual(C.campusList([{ campus: '수원' }, { campus: '가' }, { campus: '수원' }, { campus: '' }]), ['가', '수원']);
}
// 관리자
{
  const S = o => C.checkSlot(Object.assign({ dir: '수련회장으로', kind: '셔틀', time: '9:30', place: '천안아산역', cap: '20' }, o));
  assert.deepStrictEqual(S({}), { ok: true, row: ['수련회장으로', '셔틀', '9:30', '천안아산역', 20] });
  assert.deepStrictEqual(S({ time: '', cap: '' }).row, ['수련회장으로', '셔틀', '', '천안아산역', '']);
  assert.strictEqual(S({ cap: 7 }).row[4], 7);
  assert.strictEqual(S({ place: '=x' }).row[3], "'=x");
  for (const [f, v] of [['dir', '어디로'], ['kind', '자차'], ['time', '25:00'], ['time', '9시'], ['place', ' '], ['cap', '20명'], ['cap', -1]]) assert.deepStrictEqual(S({ [f]: v }), { ok: false, reason: 'bad_' + f }, f + v);
  assert.deepStrictEqual(C.checkSettings({}, false), { ok: true, v: {} });
  const cs = C.checkSettings({ start: '2026-12-22T01:00:00.000Z', end: '', signupOn: true, surveyOn: false }, true);
  assert.deepStrictEqual([cs.v.start.getTime(), cs.v.end, cs.v.signupOn, cs.v.surveyOn], [Date.parse('2026-12-22T01:00:00.000Z'), '', true, false]);
  assert.deepStrictEqual(C.checkSettings({ signupOn: true }, false), { ok: false, reason: 'noSlots' });
  assert.strictEqual(C.checkSettings({ signupOn: false }, false).ok, true);
  assert.deepStrictEqual(C.checkSettings({ start: 'x' }, true), { ok: false, reason: 'bad_start' });
  // 신청 시작 공지: 글자만, 500자까지, 수식 막기, 비우면 '' 
  assert.deepStrictEqual(C.checkSettings({ notice: '  버스는 9시 20분까지 \n수원역 4번 출구 ' }, false), { ok: true, v: { notice: '버스는 9시 20분까지 \n수원역 4번 출구' } });
  assert.deepStrictEqual(C.checkSettings({ notice: '' }, false), { ok: true, v: { notice: '' } });
  assert.strictEqual(C.checkSettings({ notice: '=HYPERLINK("x")' }, false).v.notice, "'=HYPERLINK(\"x\")");
  assert.deepStrictEqual(C.checkSettings({ notice: 'ㄱ'.repeat(501) }, false), { ok: false, reason: 'bad_notice' });
  assert.deepStrictEqual(C.checkSettings({ notice: 5 }, false), { ok: false, reason: 'bad_notice' });
  const nd = C.parseDispatch([['신청 접수 시작', ''], ['신청 마감', ''], ['자리 잡아 두는 시간(분)', 5], ['신청 시작 공지', ' 공지예요 ']]);
  assert.strictEqual(nd.settings.notice, '공지예요');
  assert.strictEqual(C.statusView(nd, [], [], 0).notice, '공지예요');
  assert.strictEqual(C.adminView(nd, [], [], []).settings.notice, '공지예요');
  assert.strictEqual(C.parseDispatch([]).settings.notice, '');
  assert.deepStrictEqual(C.checkSettings({ surveyOn: 'true' }, true), { ok: false, reason: 'bad_surveyOn' });
  const d = C.parseDispatch([['신청 접수 시작', new Date('2026-12-22T01:00:00Z'), '', '이동 신청 열기', true], ['신청 마감', '', '', '탑승 여부 조사 열기', false], [], [],
    ['방향', '수단', '출발 시각', '출발 장소', '정원'], ['왕복', '버스', '9:30', '수원', 20], ['수련회장으로', '셔틀', '10:00', '천안아산역', '']]);
  const [R, S10] = d.options.map(o => o.id);
  const av = C.adminView(d, [['왕복', '버스', '9:30', '수원', '20명'], ['', '', '', '', ''], ['수련회장으로', '셔틀', '10:00', '천안아산역', '']],
    [{ go: R, back: R, status: '신청' }, { go: S10, back: '자차', status: '신청' }, { go: S10, back: '자차', status: '취소' }], []);
  assert.deepStrictEqual(av.settings, { start: '2026-12-22T01:00:00.000Z', end: null, signupOn: true, surveyOn: false, notice: '' });
  assert.deepStrictEqual(av.slots, [{ row: 6, dir: '왕복', kind: '버스', time: '09:30', place: '수원', cap: 20, count: 1 }, { row: 8, dir: '수련회장으로', kind: '셔틀', time: '10:00', place: '천안아산역', cap: null, count: 1 }]);
  assert.strictEqual(av.survey.total, 0);
}
console.log('check ok');
