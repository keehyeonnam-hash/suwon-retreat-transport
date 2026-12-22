// Pure logic shared by browser, node check.js and Apps Script. No DOM, no require.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Core = api; // Apps Script: concatenated global script, `this` is global
})(this, function () {
  const digits = v => String(v == null ? '' : v).replace(/\D/g, '');
  const personKey = (name, phone) => String(name == null ? '' : name).trim() + '|' + digits(phone);
  const isRegistered = (ga, wan) => [ga, wan].some(v => v === true || /^(1|true)$/i.test(String(v).trim()));
  const bad = v => typeof v === 'string' && /^(#REF!|#N\/A|#ERROR!|Loading)/.test(v.trim());

  function parseRoster(values) {
    const fail = { ok: false, people: [] };
    if (!Array.isArray(values)) return fail;
    if (values.some(row => row.some(bad))) return fail;
    const h = values.findIndex(row => row.map(c => String(c).trim()).includes('이름') && row.map(c => String(c).trim()).includes('연락처'));
    if (h < 0) return fail;
    const head = values[h].map(c => String(c).trim());
    const col = n => head.indexOf(n);
    const people = [];
    for (const row of values.slice(h + 1)) {
      if (String(row[0]).trim() === '신규') continue;
      const name = String(row[col('이름')] == null ? '' : row[col('이름')]).trim();
      const phone = digits(row[col('연락처')]);
      if (!name || !phone) continue;
      const g = n => (row[col(n)] == null ? '' : row[col(n)]);
      people.push({
        key: personKey(name, phone), name, phone,
        campus: String(g('캠퍼스')).trim(), gubun: String(g('구분')).trim(),
        gender: String(g('성별')).trim(), hakbun: String(g('학번')).trim(),
        registered: isRegistered(g('가등록'), g('완등록')),
      });
    }
    return people.length ? { ok: true, people } : fail;
  }

  const matchPeople = (people, name, last4) =>
    people.filter(p => p.name === String(name).trim() && p.phone.slice(-4) === digits(last4));

  const pad = n => String(n).padStart(2, '0');
  function hhmm(v) {
    if (v instanceof Date) return isNaN(v) ? '' : pad(v.getHours()) + ':' + pad(v.getMinutes());
    // 시트 표시값은 '오후 1:30:00'처럼 올 수 있다
    const m = String(v == null ? '' : v).trim().match(/^(오전|오후|AM|PM)?\s*(\d{1,2}):(\d{2})/i);
    if (!m) return '';
    const h = m[1] ? Number(m[2]) % 12 + (/오후|pm/i.test(m[1]) ? 12 : 0) : Number(m[2]);
    return pad(h) + ':' + m[3];
  }

  // 시트 방향 칸에 쓰는 이름(DIRS). 예전 이름도 계속 읽는다
  const DIRS = ['왕복', '편도(가는 편)', '편도(오는 편)'];
  const DIR = { '왕복': 'round', '편도(가는 편)': 'go', '편도(오는 편)': 'back', '수련회장으로': 'go', '수원역/천안아산역으로': 'back' };
  const LABELS = { start: '신청 접수 시작', end: '신청 마감', hold: '자리 잡아 두는 시간(분)', notice: '신청 시작 공지', signupOn: '이동 신청 열기', surveyOn: '탑승 여부 조사 열기' };
  // id '자차'는 시트 O/P열에 이미 저장된 값이라 그대로 두고, 보이는 이름만 '개별 이동'
  const SELF = { id: '자차', dir: 'both', kind: '개별 이동', time: '', place: '', cap: null };

  function parseDispatch(values) {
    const cell = v => (v == null ? '' : v);
    const row0 = n => (values.find(r => String(cell(r[0])).trim() === n) || [])[1];
    const dt = v => (v instanceof Date && !isNaN(v) ? v : null);
    const hold = Number(row0(LABELS.hold));
    // 스위치는 D열 라벨 옆 E열 체크박스
    const sw = n => /^(1|true)$/i.test(String((values.find(r => String(cell(r[3])).trim() === n) || [])[4]).trim());
    const settings = { notice: String(cell(row0(LABELS.notice))).trim(), signupOn: sw(LABELS.signupOn), surveyOn: sw(LABELS.surveyOn), start: dt(row0(LABELS.start)), end: dt(row0(LABELS.end)), holdMin: hold > 0 ? hold : 5 };
    const options = [];
    const h = values.findIndex(r => r.map(c => String(c).trim()).includes('방향') && r.map(c => String(c).trim()).includes('정원'));
    if (h >= 0) {
      const head = values[h].map(c => String(c).trim());
      for (const r of values.slice(h + 1)) {
        const g = n => cell(r[head.indexOf(n)]);
        const raw = String(g('방향')).trim();
        if (!DIR[raw]) continue;
        const kind = String(g('수단')).trim(), time = hhmm(g('출발 시각')), place = String(g('출발 장소')).trim();
        const cap = digits(g('정원')); // '20명' -> 20
        options.push({ id: [raw, kind, time, place].join('|'), dir: DIR[raw], kind, time, place, cap: cap === '' ? null : Number(cap) });
      }
    }
    options.push(Object.assign({}, SELF));
    return { settings, options };
  }

  function optionLabel(o, side) {
    if (o.dir === 'both') return { mode: o.kind, time: '', route: '개별 이동' };
    const route = side === 'go' ? o.place + ' → 수련회장' : '수련회장 → ' + o.place;
    const time = !o.time || (o.dir === 'round' && side === 'back') ? '시간 미정 (현지 상황에 따라 안내)' : o.time;
    return { mode: o.kind, time, route };
  }

  const periodState = (s, now) => (!s.signupOn ? 'off' : s.start && now < s.start ? 'before' : s.end && now >= s.end ? 'closed' : 'open');
  const findOption = (options, id) => options.find(o => o.id === id) || null;

  // --- 남은 자리·자리 잡기·신청 검증: 모두 순수 함수, 시간은 now(ms)만 쓴다 ---
  const pruneHolds = (holds, now) => holds.filter(h => h.exp > now);
  const occupies = (s, id) => s.status !== '취소' && (s.go === id || s.back === id);

  // 왕복 hold는 같은 id가 go/back 두 줄로 존재한다(편도 id는 한 side에만 나타남).
  function dropHolds(holds, key, side) {
    if (side == null) return holds.filter(h => h.key !== key);
    const round = id => holds.some(h => h.key === key && h.id === id && h.side === 'go') && holds.some(h => h.key === key && h.id === id && h.side === 'back');
    return holds.filter(h => h.key !== key || (h.side !== side && !round(h.id)));
  }

  function seatsLeft(options, signups, holds, now) {
    const out = {};
    for (const o of options) {
      if (o.cap == null) { out[o.id] = null; continue; }
      const mine = new Set(signups.filter(s => occupies(s, o.id)).map(s => s.key));
      const held = new Set(pruneHolds(holds, now).filter(h => h.id === o.id && !mine.has(h.key)).map(h => h.key));
      out[o.id] = Math.max(0, o.cap - signups.filter(s => occupies(s, o.id)).length - held.size);
    }
    return out;
  }

  const sideOk = (o, side) => o.dir === 'both' || o.dir === 'round' || o.dir === side;

  function takeHold(state, key, id, side, now, holdMin) {
    const o = findOption(state.options, id);
    if (!o) return { ok: false, reason: 'noOption' };
    if (!sideOk(o, side)) return { ok: false, reason: 'wrongSide' };
    const base = pruneHolds(dropHolds(state.holds, key, o.dir === 'round' ? null : side), now);
    if (o.cap == null || state.signups.some(s => s.key === key && occupies(s, id))) return { ok: true, holds: base, exp: null };
    if (seatsLeft(state.options, state.signups, base, now)[id] < 1) return { ok: false, reason: 'full' };
    const exp = now + holdMin * 60000;
    const mk = sd => ({ key, side: sd, id, exp });
    return { ok: true, holds: base.concat(o.dir === 'round' ? [mk('go'), mk('back')] : [mk(side)]), exp };
  }

  function checkSubmit(state, key, goId, backId, now, holdKey) {
    holdKey = holdKey || key; // 임시 자리는 기기 번호(holdKey), 기존 신청은 사람 열쇠로 찾는다
    const fail = reason => ({ ok: false, reason });
    if (!goId || !backId) return fail('missing');
    const go = findOption(state.options, goId), back = findOption(state.options, backId);
    if (!go || !back) return fail('noOption');
    if (go.dir === 'back' || back.dir === 'go' || ((go.dir === 'round' || back.dir === 'round') && goId !== backId)) return fail('wrongSide');
    const mine = state.signups.find(s => s.key === key && s.status !== '취소');
    const live = pruneHolds(state.holds, now);
    const ok = (o, side) => o.cap == null || (mine && mine[side] === o.id) || live.some(h => h.key === holdKey && h.side === side && h.id === o.id);
    return ok(go, 'go') && ok(back, 'back') ? { ok: true } : fail('holdExpired');
  }

  // --- 서버(Apps Script)용: 시트 줄 ⇄ 객체, 본인 찾기, 화면·시트 표시 ---
  const str = v => String(v == null ? '' : v).trim();
  const FIELDS = [['campus', '캠퍼스'], ['gubun', '구분'], ['gender', '성별'], ['hakbun', '학번']];

  // 버스 신청 탭 값(1줄 머리글) -> 신청 목록. 연락처는 B가 숫자로 바뀌어 앞 0이 빠질 수 있어 C 열쇠에서 읽는다. row는 이번 실행에서만 쓰는 시트 줄 번호
  const parseSignups = values => values.slice(1).map((r, i) => ({
    row: i + 2, name: str(r[0]), phone: digits(str(r[2]) ? str(r[2]).slice(str(r[2]).lastIndexOf('|') + 1) : r[1]), key: str(r[2]), created: r[7], status: str(r[8]), note: str(r[9]),
    campus: str(r[10]), gubun: str(r[11]), gender: str(r[12]), hakbun: str(r[13]), go: str(r[14]), back: str(r[15]),
  })).filter(x => x.key);

  const fromRow = x => ({ key: x.key, name: x.name, phone: x.phone, campus: x.campus, gubun: x.gubun, gender: x.gender, hakbun: x.hakbun, registered: false, inRoster: false });

  // who: {name,last4,campus?} 또는 신규 {name,phone}. -> {person} / {ambiguous,campuses} / {notFound}
  function findPerson(people, signups, who) {
    who = who || {};
    const name = str(who.name);
    if (!name) return { notFound: true };
    if (str(who.phone)) {
      const phone = digits(who.phone), key = personKey(name, phone);
      if (phone.length < 10) return { notFound: true };
      const p = people.find(x => x.key === key), old = signups.find(x => x.key === key);
      if (p) return { person: Object.assign({ inRoster: true }, p) };
      return { person: old ? fromRow(old) : fromRow({ key, name, phone, campus: '', gubun: '', gender: '', hakbun: '' }) };
    }
    if (digits(who.last4).length !== 4) return { notFound: true };
    const roster = new Set(people.map(p => p.key));
    let c = matchPeople(people, name, who.last4).map(p => Object.assign({ inRoster: true }, p))
      .concat(matchPeople(signups.filter(x => !roster.has(x.key)), name, who.last4).map(fromRow));
    if (str(who.campus)) c = c.filter(p => p.campus === str(who.campus));
    if (!c.length) return { notFound: true };
    if (c.length > 1 && !str(who.campus)) return { ambiguous: true, campuses: Array.from(new Set(c.map(p => p.campus))) };
    return { person: c[0] };
  }

  // 확인 칸: 등록 '' / 미등록(+고친 값) / 신규(+같은 이름 경고)
  function noteFor(p, info, people) {
    if (p.inRoster) {
      if (p.registered) return '';
      return '미등록' + FIELDS.filter(([f]) => info && str(info[f]) && str(info[f]) !== p[f])
        .map(([f, label]) => '; 수정: ' + label + ' ' + p[f] + '→' + cap(info[f])).join('');
    }
    return '신규' + (people.some(x => x.name === p.name) ? '; 금수 명단에 같은 이름 있음' : '');
  }

  // 시트 D~G 표시: ['셔틀(천안아산)', '10:00' 또는 '미정'], 개별 이동은 ['개별 이동', '']
  function sheetLabel(o, side) {
    if (o.dir === 'both') return [o.kind, ''];
    return [o.kind + '(' + o.place + ')', !o.time || (o.dir === 'round' && side === 'back') ? '미정' : o.time];
  }

  // 시트에 쓰는 글자가 수식이 되지 않게: = + - @ 로 시작하면 ' 를 붙인다(setValues는 사용자 입력처럼 해석)
  const NOTICE_MAX = 500;
  const DEFAULT_NOTICE = "이미 신청한 적이 있다면 새로 신청하지 말고, 첫 화면의 '내 신청 보기'에서 바꾸거나 취소해 주세요.";
  const safe = v => (typeof v === 'string' && /^[=+\-@]/.test(v.trim()) ? "'" + v : v);
  const cap = v => str(v).slice(0, 40);

  // 확인 칸: 기존 글(간사 메모·이전 수정 기록)은 두고, 없는 새 조각만 '; '로 덧붙인다
  const mergeNote = (old, fresh) => str(fresh).split('; ').filter(x => x && !str(old).includes(x)).reduce((a, x) => (a ? a + '; ' + x : x), str(old));

  // 버스 신청 탭 한 줄(A..Q). 명단에 있는 사람은 K..N을 비운다. 신청 시각은 처음 값 유지
  function signupRow(p, info, go, back, note, nowText, prev) {
    const g = sheetLabel(go, 'go'), b = sheetLabel(back, 'back');
    const own = f => (p.inRoster ? '' : cap(info && str(info[f]) ? info[f] : p[f]));
    const created = prev && str(prev.created) ? prev.created : nowText;
    return [cap(p.name), p.phone, p.key, g[0], g[1], b[0], b[1], created, '신청', mergeNote(prev && prev.note, note)]
      .concat(FIELDS.map(([f]) => own(f)), [go.id, back.id, nowText]).map(safe);
  }

  const sideLabel = (options, id, side) => { const o = findOption(options, id); return o ? optionLabel(o, side) : null; };
  const mySignup = (s, options) => ({ go: s.go, back: s.back, status: s.status, goLabel: sideLabel(options, s.go, 'go'), backLabel: sideLabel(options, s.back, 'back') });

  // identify 응답. 연락처는 절대 넣지 않는다
  function identifyView(p, signup, options) {
    const out = { found: true, who: { name: p.name, campus: p.campus, registered: p.registered } };
    if (p.inRoster && !p.registered) out.prefill = { campus: p.campus, gubun: p.gubun, gender: p.gender, hakbun: p.hakbun };
    if (signup) out.signup = mySignup(signup, options);
    return out;
  }

  const iso = v => (v ? v.toISOString() : null);

  // status 응답(개인정보 없음). d = parseDispatch 결과, now(ms)
  function statusView(d, signups, holds, now) {
    const left = seatsLeft(d.options, signups, holds, now);
    const period = periodState(d.settings, new Date(now));
    return {
      period, signupOpen: period === 'open', surveyOpen: !!d.settings.surveyOn, notice: d.settings.notice || '', deadline: iso(d.settings.end), start: iso(d.settings.start), holdMin: d.settings.holdMin,
      options: d.options.map(o => Object.assign({}, o, {
        labelGo: sideOk(o, 'go') ? optionLabel(o, 'go') : undefined,
        labelBack: sideOk(o, 'back') ? optionLabel(o, 'back') : undefined,
        left: left[o.id],
      })),
    };
  }

  // --- setup()용 시트 머리글·수식(문자열만 만든다) ---
  const SIGNUP_HEAD = ['이름', '연락처', '열쇠', '가는 길', '가는 시간', '오는 길', '오는 시간', '신청 시각', '상태', '확인', '캠퍼스', '구분', '성별', '학번', '가는 id', '오는 id', '수정 시각'];

  // 시트1 A1 수식(원래 IMPORTRANGE든 이미 바꾼 수식이든)에서 원본 URL·범위를 꺼낸다
  function importSource(formula) {
    const m = String(formula || '').match(/IMPORTRANGE\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)/i);
    return m ? { url: m[1], range: m[2] } : null;
  }

  // 원본 1~6줄 그대로 + 7줄부터 이름 있는 줄 + 버스 신청 중 원본에 열쇠 없는 사람(신규, 12칸). 한 번의 FILTER라 신규가 없어도 오류 줄이 없다
  const q = s => '"' + String(s).replace(/"/g, '""') + '"';
  const rosterFormula = (url, range) => '=ARRAYFORMULA(LET(' +
    'src, IMPORTRANGE(' + q(url) + ', ' + q(range) + '), ' +
    'n, SEQUENCE(ROWS(src)), ' +
    'nm, TRIM(CHOOSECOLS(src, 3)&""), ' +
    'srcKey, IF(n>6, nm&"|"&REGEXREPLACE(CHOOSECOLS(src, 7)&"", "\\D", ""), ""), ' +
    "s, '버스 신청'!A2:Q, " +
    'k, TRIM(CHOOSECOLS(s, 3)&""), ' +
    // 연락처는 B가 아니라 C 열쇠 끝 숫자에서(B가 숫자·' 붙은 글자로 저장돼도 맞게)
    'cand, HSTACK(IF(k="", "", "신규"), CHOOSECOLS(s, 11, 1, 12, 13, 14), IFERROR(REGEXEXTRACT(k, "[0-9]+$"), ""), IF(SEQUENCE(ROWS(s), 5), "")), ' +
    'keep, VSTACK((n<=6)+(nm<>""), (k<>"")*ISNA(MATCH(k, srcKey, 0))), ' +
    'FILTER(VSTACK(src, cand), keep)))';

  const ROSTER_INFO_HEAD = ['가는 길', '가는 시간', '오는 길', '오는 시간', '신청 시각', '상태', '확인'];
  const ROSTER_INFO_FORMULA = '=ARRAYFORMULA(IF(C7:C="",, IFERROR(VLOOKUP(TRIM(C7:C)&"|"&REGEXREPLACE(G7:G&"","\\D",""), ' +
    "{'버스 신청'!C2:C,'버스 신청'!D2:J}, {2,3,4,5,6,7,8}, FALSE), \"\")))";

  // 배차 F6/G6. id는 parseDispatch와 같은 '방향|수단|HH:mm|출발장소'
  const DISPATCH_HEAD = ['방향', '수단', '출발 시각', '출발 장소', '정원', '신청 인원', '남은 자리(임시 제외)'];
  const live = col => "COUNTIFS('버스 신청'!" + col + '2:' + col + ", id, '버스 신청'!I2:I, \"<>취소\")";
  const DISPATCH_COUNT_FORMULA = '=ARRAYFORMULA(IF(A6:A="",, LET(id, TRIM(A6:A)&"|"&TRIM(B6:B)&"|"&IF(C6:C="", "", IFERROR(TEXT(C6:C, "HH:mm"), ""))&"|"&TRIM(D6:D), ' +
    live('O') + '+IF(TRIM(A6:A)="왕복", 0, ' + live('P') + '))))';
  const DISPATCH_LEFT_FORMULA = '=ARRAYFORMULA(IF((A6:A="")+(REGEXREPLACE(E6:E&"", "\\D", "")=""),, VALUE(REGEXREPLACE(E6:E&"", "\\D", ""))-F6:F))';

  // --- 탑승 여부 조사 ---
  const SURVEY_HEAD = ['제출 시각', '캠퍼스', '이름', '성별', '학번', '연락처', '참석 여부', '가는 날', '셔틀 도착 시간', '오는 날', '변경 시 알림', '열쇠', '수정 시각'];
  const SURVEY_CHOICES = { attend: ['참석해요', '아직 고민 중', '못 가요'], way: ['수원역 버스', '천안아산역 셔틀', '개별 이동', '아직 몰라요'], arrive: ['9시 전', '9~10시', '10~11시', '11시 이후'], notify: ['네, 알릴게요', '아니요'], gender: ['남', '여'] };
  const SHUTTLE = '천안아산역 셔틀';
  // 예전 이름 '자차'(이미 열려 있던 화면에서 보낸 답, 시트에 남은 답)는 '개별 이동'으로 읽는다
  const way = v => (str(v) === '자차' ? '개별 이동' : str(v));

  function checkSurvey(a) {
    a = a || {};
    const no = field => ({ ok: false, field }), inn = (list, v) => list.includes(v);
    const v = { campus: cap(a.campus), name: cap(a.name), gender: str(a.gender), hakbun: cap(a.hakbun), phone: digits(a.phone), attend: str(a.attend), go: '', back: '', arrive: '', notify: str(a.notify) };
    for (const f of ['campus', 'name']) if (!v[f]) return no(f);
    if (!inn(SURVEY_CHOICES.gender, v.gender)) return no('gender');
    if (!v.hakbun) return no('hakbun');
    if (v.phone.length < 10 || v.phone.length > 11) return no('phone');
    if (!inn(SURVEY_CHOICES.attend, v.attend)) return no('attend');
    if (v.attend !== '못 가요') {
      for (const f of ['go', 'back']) { const w = way(a[f]); if (!inn(SURVEY_CHOICES.way, w)) return no(f); v[f] = w; }
      if (v.go === SHUTTLE) { if (!inn(SURVEY_CHOICES.arrive, str(a.arrive))) return no('arrive'); v.arrive = str(a.arrive); }
    }
    if (!inn(SURVEY_CHOICES.notify, v.notify)) return no('notify');
    return { ok: true, v };
  }

  // 조사 탭 한 줄. 제출 시각은 처음 값 유지
  const surveyRow = (v, nowText, prev) => [prev && str(prev.created) ? prev.created : nowText, v.campus, v.name, v.gender, v.hakbun, v.phone, v.attend, v.go, v.arrive, v.back, v.notify, personKey(v.name, v.phone), nowText].map(safe);

  // 연락처 칸은 숫자로 바뀌어 앞 0이 빠질 수 있어 열쇠에서 읽는다
  const parseSurvey = values => values.slice(1).map((r, i) => ({ // 예전 답 '자차'도 '개별 이동'으로 센다
    row: i + 2, created: r[0], campus: str(r[1]), name: str(r[2]), gender: str(r[3]), hakbun: str(r[4]), key: str(r[11]), phone: digits(str(r[11]).slice(str(r[11]).lastIndexOf('|') + 1)),
    attend: str(r[6]), go: way(r[7]), arrive: str(r[8]), back: way(r[9]), notify: str(r[10]),
  })).filter(x => x.key);

  function surveySummary(rows) {
    const zero = list => list.reduce((o, k) => (o[k] = 0, o), {});
    const out = { total: rows.length, attend: zero(SURVEY_CHOICES.attend), go: zero(SURVEY_CHOICES.way), back: zero(SURVEY_CHOICES.way), arrive: zero(SURVEY_CHOICES.arrive) };
    for (const r of rows) for (const f of ['attend', 'go', 'back', 'arrive']) if (r[f] in out[f]) out[f][r[f]]++;
    return out;
  }

  // --- 관리자 ---
  // 배차 편 한 줄 값 검증 -> 시트 A..E 값
  function checkSlot(b) {
    b = b || {};
    const no = f => ({ ok: false, reason: 'bad_' + f });
    const dir = str(b.dir), kind = str(b.kind), time = str(b.time), place = cap(b.place), c = str(b.cap);
    if (!DIR[dir]) return no('dir');
    if (!['버스', '셔틀'].includes(kind)) return no('kind');
    if (time && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) return no('time');
    if (!place) return no('place');
    if (c && !/^\d+$/.test(c)) return no('cap');
    return { ok: true, row: [dir, kind, time, place, c === '' ? '' : Number(c)].map(safe) };
  }

  // 설정 바꾸기: 준 값만. start/end는 ISO 글자 또는 ''(지움) -> Date/'' , 스위치는 boolean
  function checkSettings(b, hasSlots) {
    const out = {}, no = f => ({ ok: false, reason: 'bad_' + f });
    for (const f of ['start', 'end']) {
      if (b[f] == null) continue;
      const t = new Date(b[f]);
      if (b[f] !== '' && (typeof b[f] !== 'string' || isNaN(t))) return no(f);
      out[f] = b[f] === '' ? '' : t;
    }
    for (const f of ['signupOn', 'surveyOn']) {
      if (b[f] == null) continue;
      if (typeof b[f] !== 'boolean') return no(f);
      out[f] = b[f];
    }
    if (b.notice != null) {
      if (typeof b.notice !== 'string' || b.notice.length > NOTICE_MAX) return no('notice');
      out.notice = safe(b.notice.trim());
    }
    if (out.signupOn && !hasSlots) return { ok: false, reason: 'noSlots' };
    return { ok: true, v: out };
  }

  // adminState 응답(sheetUrl 빼고). slotRows = 배차 6줄부터 A..E(시각은 표시값)
  const adminView = (d, slotRows, signups, surveyRows) => ({
    settings: { start: iso(d.settings.start), end: iso(d.settings.end), signupOn: d.settings.signupOn, surveyOn: d.settings.surveyOn, notice: d.settings.notice || '' },
    slots: slotRows.map((r, i) => {
      const dir = str(r[0]), kind = str(r[1]), time = hhmm(r[2]), place = str(r[3]), c = digits(r[4]), id = [dir, kind, time, place].join('|');
      return { row: i + 6, dir, kind, time, place, cap: c === '' ? null : Number(c), count: signups.filter(s => occupies(s, id)).length };
    }).filter(x => x.dir || x.kind || x.time || x.place || x.cap != null),
    survey: surveySummary(surveyRows),
  });

  const campusList = people => Array.from(new Set(people.map(p => str(p.campus)).filter(Boolean))).sort();

  return { DEFAULT_NOTICE, NOTICE_MAX, checkSlot, checkSettings, adminView, safe, SURVEY_HEAD, SURVEY_CHOICES, checkSurvey, surveyRow, parseSurvey, surveySummary, campusList, DIRS, LABELS, SIGNUP_HEAD, importSource, rosterFormula, ROSTER_INFO_HEAD, ROSTER_INFO_FORMULA, DISPATCH_HEAD, DISPATCH_COUNT_FORMULA, DISPATCH_LEFT_FORMULA, mergeNote, parseSignups, findPerson, noteFor, sheetLabel, signupRow, mySignup, identifyView, statusView, seatsLeft, takeHold, dropHolds, checkSubmit, pruneHolds, digits, personKey, isRegistered, parseRoster, matchPeople, hhmm, parseDispatch, optionLabel, periodState, findOption };
});
