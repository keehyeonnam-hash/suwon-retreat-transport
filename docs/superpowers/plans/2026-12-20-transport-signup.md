# 금식수련회 수원지구 이동 신청 — 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 수원지구 학생이 금식수련회(12/28~12/30) 가는 길·오는 길 이동 수단을 신청하는 모바일 페이지. 정원이 있는 선택지는 고르는 순간 자리를 잡는 예매 방식.

**Architecture:** 정적 페이지(GitHub Pages)가 Apps Script 웹 앱 하나에만 POST한다. 판단 로직(본인 확인, 남은 자리, 자리 잡기, 신청 검증)은 DOM·Apps Script에 의존하지 않는 `core.js` 하나에 모아 node로 테스트하고, `build.js`가 `core.js`와 `apps-script/server.gs`를 이어 붙여 붙여넣기용 `apps-script/Code.gs`를 만든다(리트릿 앱 `~/jeju-retreat-2026`와 같은 방식). 실제 값은 '버스 신청' 탭에, 화면용 표시는 시트 수식으로 만든다.

**Tech Stack:** 순수 JS(빌드 도구·의존성 없음), Google Apps Script(SpreadsheetApp, LockService, PropertiesService, CacheService), node 22 `assert`로 자체 검사, GitHub Pages. 푸시는 Firebase Cloud Messaging(Task 9).

**Spec:** `docs/superpowers/specs/2026-12-19-transport-signup-design.md`

## Global Constraints

- 시트 id `TRANSPORT_SHEET_ID`. 탭: `시트1`(명단, 수식만), `버스 신청`(실제 값), `배차`(간사 입력).
- 시트1 A1 원래 수식: `=IMPORTRANGE("https://docs.google.com/spreadsheets/d/SOURCE_SHEET_ID/edit?gid=2033805111#gid=2033805111", "수원!A:L")`. 1~5줄 요약, 6줄 머리글(B 캠퍼스, C 이름, D 구분, E 성별, F 학번, G 연락처, H 기도강의, I 성서강해, J 선택특강, K 가등록, L 완등록), 7줄부터 학생.
- 등록 여부: 가등록 또는 완등록이 `1`/`TRUE`/`true`이면 등록.
- 사람 열쇠 = `trim(이름) + '|' + 연락처 숫자만`. 줄 번호는 어디에도 저장하지 않는다.
- 선택지 id = `방향|수단|출발시각(HH:mm 또는 '')|출발장소`.
- 방향 값: `왕복`, `수련회장으로`, `수원역/천안아산역으로`. 자차는 배차 탭에 없고 항상 선택지(id `자차`)로 나온다.
- 날짜 표시는 고정: `12/28(월) 가는 길`, `12/30(수) 오는 길`. 빈 시각은 `시간 미정 (현지 상황에 따라 안내)`, 왕복의 복귀는 항상 미정.
- 자리 잡기 기본 5분(배차 탭 설정 칸). 선택 화면은 10초마다 남은 자리 갱신.
- 학생에게 돌려주는 개인정보는 이름, 캠퍼스, 내 신청뿐(연락처 전체·명단 목록 금지).
- 가는 길과 오는 길 둘 다 골라야 신청 가능. 신규 신청자도 바로 확정.
- 화면 문구·문서·커밋 메시지 모두 한국어.

## Review Focus

1. 같은 학생이 두 기기(또는 두 탭)에서 동시에 자리를 잡으려 함 → 한 방향당 임시 자리는 하나뿐, 나중 것이 앞의 것을 대체 (Task 3 테스트).
2. 신청 버튼을 누르는 사이 5분이 지나 임시 자리가 만료됨 → `holdExpired`로 실패하고 입력 내용은 유지, 최신 남은 자리로 다시 고르게 함 (Task 3, Task 6).
3. 왕복을 골랐다가 편도로 바꿈(또는 반대) → 두 방향 임시 자리가 함께 풀리고 새로 잡힘 (Task 3 테스트).
4. 신청 뒤 간사가 배차 줄의 시각을 바꿔 원래 id가 사라짐 → 내 신청에 "배차가 바뀌었어요, 다시 골라 주세요"로 보이고 서버가 죽지 않음 (Task 2 테스트).
5. 연락처 형식이 섞임(`010-1234-5678`, `01012345678`, 공백, 숫자 칸) 및 이름 앞뒤 공백 → 같은 사람으로 인식 (Task 1 테스트).

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `core.js` | 순수 로직(UMD: 브라우저 `window.Core`, node `require`, Apps Script 전역). 시트 값 → 객체 변환, 본인 확인, 선택지·라벨, 남은 자리, 자리 잡기/풀기, 신청 검증, 접수 기간 |
| `check.js` | `node check.js` — core.js 자체 검사(assert) |
| `apps-script/server.gs` | 시트 읽기·쓰기, `doPost` 라우터, 잠금, 임시 자리 저장(PropertiesService), 시도 제한·상태 캐시(CacheService), `setup()`, `onOpen()` 메뉴 |
| `apps-script/Code.gs` | build.js 산출물(core.js + server.gs). 시트 Apps Script에 붙여넣는 파일 |
| `build.js` | Code.gs 생성 |
| `index.html`, `app.js`, `style.css` | 학생 화면. app.js는 상태·요청·화면 전환, 판단은 서버 |
| `tools/rush.js` | 배포된 웹 앱에 동시 요청을 보내 정원 초과가 없는지 확인 |
| `README.md` | 간사용 설정·운영 안내 |

---

### Task 1: 저장소 + 사람 판별 로직

**Files:**
- Create: `core.js`, `check.js`, `.gitignore`(빈 `node_modules/` 정도)
- Commit: 이미 있는 `docs/`

**Interfaces:**
- Produces:
  - `digits(v: any) -> string` 숫자만
  - `personKey(name: string, phone: any) -> string` → `'홍길동|01012345678'`
  - `isRegistered(ga: any, wan: any) -> boolean`
  - `parseRoster(values: any[][]) -> {ok: boolean, people: Person[]}` — 시트1 `getValues()` 전체를 받는다. 머리글 줄은 '이름'과 '연락처'가 있는 줄로 찾는다. A열이 `신규`인 줄은 제외. 학생이 0명이거나 어느 칸이든 `#REF!`, `#N/A`, `Loading...`로 시작하면 `ok:false`.
  - `Person = {key, name, phone, campus, gubun, gender, hakbun, registered}`
  - `matchPeople(people: Person[], name: string, last4: string) -> Person[]` 이름(trim) 같고 연락처 끝 4자리 같은 사람들

- [ ] **Step 1: 실패하는 테스트 작성** (`check.js`)

```js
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
assert.deepStrictEqual(C.matchPeople(r.people, '김하늘 ', '1507').map(p => p.campus), ['경기대']);
assert.strictEqual(C.matchPeople(r.people, '김하늘', '0000').length, 0);
assert.strictEqual(C.parseRoster(sheet.slice(0, 6)).ok, false);           // 학생 0명
assert.strictEqual(C.parseRoster([['#REF!']]).ok, false);
console.log('check ok');
```

- [ ] **Step 2: 실행해서 실패 확인** — `node check.js` → `Cannot find module './core.js'`
- [ ] **Step 3: `core.js` 구현** — 리트릿 앱 `logic.js`의 UMD 머리말(`module.exports` / `root.Core`)을 그대로 쓴다.
- [ ] **Step 4: 통과 확인** — `node check.js` → `check ok`
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "이동 신청 핵심 로직: 사람 판별"`

---

### Task 2: 배차 선택지·라벨·접수 기간

**Files:** Modify `core.js`, `check.js`

**Interfaces:**
- Produces:
  - `hhmm(v: any) -> string` Date·`'9:30'`·`'09:30'` → `'09:30'`, 빈값 → `''`
  - `parseDispatch(values: any[][]) -> {settings: {start: Date|null, end: Date|null, holdMin: number}, options: Option[]}` — 배차 탭 `getValues()`. 설정은 A열 라벨 `신청 접수 시작`/`신청 마감`/`자리 잡아 두는 시간(분)`의 B열 값(빈칸이면 null / 5). 표 머리글은 '방향'과 '정원'이 있는 줄. 방향이 비었거나 세 값 밖이면 그 줄은 건너뛴다.
  - `Option = {id, dir: 'round'|'go'|'back', kind, time, place, cap: number|null}`. 자차 `{id:'자차', dir:'both', kind:'자차', cap:null}`을 항상 마지막에 덧붙인다.
  - `optionLabel(o: Option, side: 'go'|'back') -> {mode: string, time: string, route: string}` 예: 셔틀 go → `{mode:'셔틀', time:'10:00', route:'천안아산 → 수련회장'}`, back → `route:'수련회장 → 천안아산'`, 왕복 back은 time `'시간 미정 (현지 상황에 따라 안내)'`
  - `periodState(s, now: Date) -> 'before'|'open'|'closed'`
  - `findOption(options, id) -> Option|null` (없으면 null — Review Focus 4)

- [ ] **Step 1: 실패하는 테스트 추가**

```js
const disp = [
  ['신청 접수 시작', new Date('2026-12-22T10:00:00+09:00')], ['신청 마감', ''], ['자리 잡아 두는 시간(분)', ''], [],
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
assert.strictEqual(C.periodState(d.settings, new Date('2026-12-22T09:59:00+09:00')), 'before');
assert.strictEqual(C.periodState(d.settings, new Date('2026-12-30T00:00:00+09:00')), 'open'); // 마감 빈칸 = 제한 없음
assert.strictEqual(C.findOption(d.options, '수련회장으로|셔틀|11:00|천안아산'), null);
```

- [ ] **Step 2: 실패 확인** — `node check.js`
- [ ] **Step 3: 구현** (`core.js`)
- [ ] **Step 4: 통과 확인** — `node check.js` → `check ok`
- [ ] **Step 5: 커밋** — `"배차 선택지와 접수 기간 해석"`

---

### Task 3: 남은 자리·자리 잡기·신청 검증 (순수 상태 계산)

**Files:** Modify `core.js`, `check.js`

**Interfaces:**
- Consumes: `Option`, `personKey`
- Produces:
  - `Signup = {key, go: optionId, back: optionId, status: '신청'|'취소'}` (왕복이면 go=back=같은 id)
  - `Hold = {key, side: 'go'|'back', id, exp: number(ms)}`
  - `seatsLeft(options, signups, holds, now) -> {[id]: number|null}` — 정원 없음은 null. 확정은 `status!=='취소'`. 왕복 신청은 한 번만 센다. 만료된 hold 무시. 같은 사람의 hold가 이미 확정한 같은 id면 세지 않는다.
  - `takeHold(state: {options, signups, holds}, key, id, side, now, holdMin) -> {ok: true, holds: Hold[], exp} | {ok: false, reason: 'full'|'noOption'|'wrongSide'}` — 그 사람의 같은 side hold(왕복이면 양쪽)와 왕복 hold를 먼저 지운 뒤 계산. 왕복은 side 'go'와 'back' 두 hold를 같은 exp로 만든다. 정원 없는 선택지는 hold 없이 ok.
  - `dropHolds(holds, key, side|null) -> Hold[]`
  - `checkSubmit(state, key, goId, backId, now) -> {ok: true} | {ok: false, reason: 'missing'|'holdExpired'|'noOption'|'wrongSide'}` — 정원 있는 선택지는 유효한 본인 hold가 있거나 이미 같은 id로 확정돼 있어야 한다. 왕복은 go=back 이어야 한다.
  - `pruneHolds(holds, now) -> Hold[]`

- [ ] **Step 1: 실패하는 테스트 추가** — 아래 상황을 각각 assert:
  - 정원 2, 확정 1, 남의 유효 hold 1 → `seatsLeft` 0, `takeHold` → `{ok:false, reason:'full'}`
  - 같은 hold가 만료(now > exp) → 남은 자리 1, `takeHold` 성공
  - 같은 사람이 같은 side로 두 번 `takeHold`(두 기기) → hold는 1개만 남음 (Review Focus 1)
  - 왕복 hold 뒤 편도 go `takeHold` → 왕복 hold 두 개 모두 사라지고 go hold 하나 (Review Focus 3)
  - 왕복 확정 1명은 `seatsLeft`에서 1로만 셈
  - 취소된 신청은 세지 않음
  - `checkSubmit`: hold 만료 → `holdExpired` (Review Focus 2); 이미 확정된 같은 id로 재신청 → ok; 자차/정원 없음 → hold 없이 ok; 오는 길 비어 있음 → `missing`; 왕복 go와 다른 back → `wrongSide`
- [ ] **Step 2: 실패 확인** — `node check.js`
- [ ] **Step 3: 구현** — 모두 새 배열을 돌려주는 순수 함수. 시간은 인자 `now`만 쓴다.
- [ ] **Step 4: 통과 확인** — `node check.js` → `check ok`
- [ ] **Step 5: 커밋** — `"자리 잡기·남은 자리·신청 검증"`

---

### Task 4: Apps Script 서버

**Files:** Create `apps-script/server.gs`, `build.js`; 생성물 `apps-script/Code.gs`

**Interfaces:**
- Consumes: Task 1~3의 core 함수 전부
- Produces: `doPost(e)` — 본문은 `text/plain` JSON `{action, ...}`(CORS preflight 회피), 응답은 JSON. 공통 실패: `{busy:true}`(잠금 10초 내 못 얻음), `{closed:true}`, `{rosterDown:true}`.

| action | 입력 | 출력 |
|---|---|---|
| `status` | — | `{period, deadline, holdMin, options:[{...Option, labelGo, labelBack, left}]}` (개인정보 없음, CacheService 5초) |
| `identify` | `{name, last4, campus?}` | `{found:true, who:{name, campus, registered}, signup?}` / `{ambiguous:true, campuses}` / `{notFound:true}` / `{locked:true, retrySec}` |
| `hold` | `{who, id, side}` | `{ok:true, exp, options}` / `{ok:false, reason, options}` |
| `release` | `{who, side?}` | `{ok:true}` (sendBeacon용, 잠금 짧게) |
| `submit` | `{who, go, back, info?}` | `{ok:true, signup}` / `{ok:false, reason, options}` |
| `cancel` | `{who}` | `{ok:true}` |

  - `who`는 등록·미등록 학생은 `{name, last4, campus?}`, 명단에 없는 신규는 `{name, phone}`. 서버는 매 요청마다 시트1과 버스 신청 탭으로 다시 확인해서 `key`를 정한다(클라이언트가 준 key는 믿지 않는다).
  - `identify`는 시트1 명단에서 못 찾으면 버스 신청 탭(이전에 신청한 신규)에서도 이름 + 연락처 끝 4자리로 찾는다.
  - `info`(신규·미등록): `{campus, gubun, gender, hakbun, phone}`. 미등록 학생이 미리 채워진 값을 고쳤으면 왼쪽 칸 대신 `확인` 칸에 `미등록; 수정: 학번 25→26` 식으로 남긴다. 명단에 없으면 `확인`=`신규`, 시트1에 같은 이름이 있으면 `신규; 금수 명단에 같은 이름 있음`.
  - **버스 신청 탭 열 순서(고정)** — 설계 문서의 칸 목록에 표시용 칸(가는 길·가는 시간·오는 길·오는 시간)과 열쇠 칸을 더했다. 시트1 M~S가 이 탭의 연속된 칸을 그대로 보여 주게 하려는 것: A 이름, B 연락처, C 열쇠, D 가는 길, E 가는 시간, F 오는 길, G 오는 시간, H 신청 시각, I 상태, J 확인, K 캠퍼스, L 구분, M 성별, N 학번, O 가는 id, P 오는 id, Q 수정 시각. D~J가 시트1 M~S에 그대로 보인다(Task 5). D~G는 `optionLabel`로 채운다.
  - 임시 자리: PropertiesService script properties, 키 `h:{key}:{side}`, 값 JSON `{id, exp}`. 읽기·쓰기 모두 `LockService.getScriptLock()` 안에서. 잠금 안 작업은 신청·배차 읽기 + 계산 + 한 줄 쓰기만.
  - `identify` 실패 시 CacheService `fail:{trim(name)}` 증가, 5회면 10분 `locked`.
  - `hold`/`submit`/`cancel`은 `periodState`가 `open`이 아니면 `{closed:true}`.
  - `submit`은 `checkSubmit` 통과 시 열쇠로 줄을 찾아 고치거나 맨 아래 추가하고, 그 사람 hold를 지우고, status 캐시를 지운다.
  - 시트1 읽기가 `parseRoster().ok===false`면 `identify`는 `{rosterDown:true}`.
- `build.js`: `core.js` + `server.gs` → `apps-script/Code.gs` (맨 위 붙여넣기 안내 주석 포함).

- [ ] **Step 1: server.gs 작성 후 `node build.js`** → `apps-script/Code.gs` 생성
- [ ] **Step 2: 문법 확인** — `node -e "new Function(require('fs').readFileSync('apps-script/Code.gs','utf8'))"` → 오류 없음
- [ ] **Step 3: 커밋** — `"Apps Script 서버"`

(실제 동작 확인은 Task 5의 시험 시트와 Task 7에서 한다.)

---

### Task 5: 시트 설정 `setup()`과 수식

**Files:** Modify `apps-script/server.gs`(→ `node build.js`)

**Interfaces:**
- Produces: `setup()` (한 번 실행), `onOpen()` 메뉴 `이동 신청 > 남은 자리 새로고침`. 반복 실행해도 안전(있으면 건너뜀, 수식은 다시 씀).

`setup()`이 하는 일:
1. `버스 신청` 탭: Task 4의 머리글 17칸, C·O·P·Q열 숨김, 1줄 고정.
2. `배차` 탭: A1:B3 설정 라벨·값(B1·B2에 날짜 데이터 확인, B3=5), 5줄 머리글 `방향|수단|출발 시각|출발 장소|정원|신청 인원|남은 자리(임시 제외)`, A열 방향에 드롭다운(세 값), 예시 줄 하나(`왕복|버스|09:30|수원|`). F·G열은 수식: 신청 인원 = 버스 신청 O열 일치 + (왕복이 아니면) P열 일치, 상태≠취소.
3. `시트1` A1을 아래 뜻의 수식으로 교체(원본 URL은 기존 A1에서 읽어 재사용):
   `LET(src, IMPORTRANGE(url,"수원!A:L"), top, 1~6줄, body, 7줄 이후 C열이 빈 줄 제외, newRows, 버스 신청 중 열쇠가 body 열쇠에 없는 사람을 12칸 {"신규", 캠퍼스, 이름, 구분, 성별, 학번, 연락처, "", "", "", "", ""}로, IFERROR(VSTACK(top, body, newRows), VSTACK(top, body)))`
4. `시트1` M6:S6 머리글 `가는 길|가는 시간|오는 길|오는 시간|신청 시각|상태|확인`, M7 = `ARRAYFORMULA(IF(C7:C="",, IFERROR(VLOOKUP(TRIM(C7:C)&"|"&REGEXREPLACE(G7:G&"","\D",""), {'버스 신청'!C2:C,'버스 신청'!D2:J}, {2,3,4,5,6,7,8}, FALSE), "")))`
5. `시트1` 전체 보호(편집자: 소유자만), 1줄에 안내 문구.

- [ ] **Step 1: 구현 후 `node build.js`**
- [ ] **Step 2: 시험 시트에서 확인** — 사용자 시트의 **사본**에 Code.gs를 붙이고 `setup` 실행. 확인 항목:
  - 시트1에 원래 명단이 그대로 보이고 `#REF!`가 없다
  - 버스 신청 탭에 명단 학생 1명(키 `이름|숫자`)과 명단에 없는 1명을 손으로 적으면: 명단 학생 옆 M~S에 값이 보이고, 없는 사람은 맨 아래 A열 `신규` 줄로 나온다
  - 버스 신청의 신규 사람을 원본 명단에도 있는 사람 이름·번호로 바꾸면 신규 줄이 사라지고 위쪽 줄 옆에 값이 보인다
  - 배차 F·G열 숫자가 맞다
- [ ] **Step 3: 커밋** — `"시트 설정과 수식"`

---

### Task 6: 학생 화면 (기능 우선, 기본 스타일)

**Files:** Create `index.html`, `app.js`, `style.css`; `index.html`은 `core.js`도 불러온다(라벨·남은 시간 표시용).

**Interfaces:**
- Consumes: Task 4의 action 표. `SCRIPT_URL` 상수는 `app.js` 맨 위.
- Produces: 화면 상태 `intro → identify → (newInfo) → choose → confirm → done/mine`, 기간 상태 화면 `before`/`closed`.

동작 규칙(디자인은 Task 8에서 입힌다):
- `api(action, body)`: `{busy:true}`나 네트워크 오류면 1~3초 무작위 간격으로 최대 60초 재시도하며 "처리 중이에요" 표시. 학생 입력은 보존.
- identify 화면: 이름 + 뒷자리 4칸(숫자 키패드). `ambiguous`면 캠퍼스 고르기, `notFound`면 신규 입력(캠퍼스, 이름, 구분, 성별, 학번, 연락처 전체), 미등록이면 받은 값으로 미리 채운 신규 입력, `rosterDown`이면 "잠시 후 다시 시도해 주세요".
- 이미 신청한 학생은 `mine`(내 신청 + 변경 + 취소)부터.
- choose 화면: `12/28(월) 가는 길`과 `12/30(수) 오는 길` 두 묶음. 정원 있는 선택지를 누르면 즉시 `hold`; 실패면 "방금 만석이 됐어요"와 새 목록. 왕복을 고르면 오는 길이 자동 채워지고 잠김. 남은 시간 카운트다운(`mm:ss 안에 신청을 마쳐 주세요`), 0이 되면 "자리가 풀렸어요, 다시 골라 주세요". 10초마다 `status`로 갱신.
- 뒤로/취소 → `release`; `pagehide` → `navigator.sendBeacon(SCRIPT_URL, JSON {action:'release', who})`.
- submit 실패 `holdExpired` → choose로 돌아가 해당 묶음만 비움(Review Focus 2).
- 내 신청의 id가 `findOption`으로 안 찾아지면 "배차가 바뀌었어요, 다시 골라 주세요"(Review Focus 4).
- `closed`면 내 신청 조회만, "변경은 담당 간사님께 연락해 주세요".

- [ ] **Step 1: 구현**
- [ ] **Step 2: 로컬 확인** — `python3 -m http.server 8000` 후 `SCRIPT_URL`을 Task 5 시험 시트 배포 URL로 두고 휴대폰 크기(390px) 브라우저에서: 등록 학생 신청 → 시트에 한 줄, 변경 → 같은 줄 수정, 취소 → 상태 `취소`, 신규 신청 → 시트1 맨 아래 `신규` 줄
- [ ] **Step 3: 커밋** — `"학생 신청 화면"`

---

### Task 7: 배포와 몰림 시험

**Files:** Create `tools/rush.js`, `README.md`

**Interfaces:**
- `node tools/rush.js <SCRIPT_URL> <optionId> <n>` — 시험 시트에서 가짜 신규 n명(`시험01`…, 번호 `0100000xxxx`)을 동시에 `hold`→`submit`. 성공 수와 배차 정원을 출력하고 `성공 ≤ 정원`을 assert.

- [ ] **Step 1: rush.js 작성**
- [ ] **Step 2: 시험 시트에서 정원 5인 셔틀 줄로 `n=40` 실행** → `성공 5 / 정원 5`, 버스 신청 탭에 5줄, 나머지는 `full`. 시험 줄은 지운다.
- [ ] **Step 3: README 작성** — 간사용: 시트 공유 '제한됨', Apps Script 붙여넣기 → `setup` → 웹 앱 배포(실행: 나, 액세스: 모든 사용자) → URL 전달, 배차 탭 쓰는 법, 신청 뒤 배차 줄 수정 금지(시각 변경은 새 줄 + 원래 줄 정원 0), 대신 취소하는 법(버스 신청 탭 상태 `취소`), 시트1은 수식이라 직접 입력 금지.
- [ ] **Step 4: GitHub 저장소 `keehyeonnam-hash/suwon-retreat-transport` 만들고 Pages 공개** (사용자 확인 후) → 실제 시트 URL로 `SCRIPT_URL` 교체, push
- [ ] **Step 5: 커밋** — `"배포 안내와 몰림 시험"`

---

### Task 8: 디자인 입히기 (사용자 레퍼런스 받은 뒤) — 2026-12-21 Task 12로 대체

**Gate:** 사용자가 디자인 레퍼런스를 준 뒤 시작한다.

**Files:** Modify `style.css`, `index.html`(마크업 구조), `app.js`(렌더 부분만)

- [ ] **Step 1: `frontend-design:frontend-design` 스킬을 불러 레퍼런스를 바탕으로 방향을 정하고, 사용자에게 화면 시안(디자인 캔버스)을 먼저 보여 승인받는다**
- [ ] **Step 2: 승인된 시안대로 적용** — 로직·요청 흐름은 바꾸지 않는다. 터치 영역 44px 이상, 글자 대비 4.5:1 이상, 만석·임시 자리·카운트다운이 색만이 아니라 글자로도 구분되게
- [ ] **Step 3: Task 6 Step 2의 확인을 다시 돌려 기능 그대로인지 확인**
- [ ] **Step 4: 커밋** — `"디자인 적용"`

---

### Task 9: 푸시 알림

**Gate:** 신청 기능(Task 1~7)이 실제 시트에서 열린 뒤. 사용자가 Firebase 프로젝트와 서비스 계정 키를 만든다(README에 방법 추가).

**Files:** Create `manifest.webmanifest`, `firebase-messaging-sw.js`, `push.js`; Modify `apps-script/server.gs`, `index.html`, `README.md`

**Interfaces:**
- action `subscribe {who, token}` → `알림 토큰` 숨김 탭(열쇠, 토큰, 수단, 등록 시각)에 저장
- 알림 받기 버튼 옆에 아이폰 안내 한 줄: "아이폰은 공유 → 홈 화면에 추가 후 그 아이콘으로 열어야 알림을 받을 수 있어요"
- `sendPush(tokens: string[], title, body)` — 서비스 계정 JSON(스크립트 속성 `FCM_SA`)으로 RS256 JWT(`Utilities.computeRsaSha256Signature`) → OAuth 토큰 → FCM HTTP v1. 404/`UNREGISTERED` 토큰은 지운다.
- 신청 완료 시 1건, 시간 트리거 `12/27 19:00`(가는 길 안내)·`12/29 19:00`(오는 길 안내), 메뉴 `이동 신청 > 알림 보내기`(대상: 전체 / 수단별, 문구 입력)

- [ ] **Step 1: 구현 후 `node build.js`**
- [ ] **Step 2: 안드로이드 크롬과 아이폰(홈 화면 추가) 각각에서 알림 받기 → 메뉴로 시험 발송 수신 확인**
- [ ] **Step 3: 커밋** — `"푸시 알림"`

---

## 2026-12-21 추가 (spec §10)

시안 파일(정답 모양): `docs/design/` 에 캔버스 보드 HTML(Main, Search, Results, Review, Ticket, Lookup, Cancel, Survey, Admin)을 넣어 둔다. 인라인 스타일이라 그대로 CSS로 옮겨 쓴다.

### Task 10: core — 임시 번호 자리, 열고 닫기, 조사

**Files:** Modify `core.js`, `check.js`

**Interfaces (Produces):**
- `parseDispatch` settings에 `signupOn: boolean`, `surveyOn: boolean` 추가. 배차 탭 `D1`=`이동 신청 열기`, `E1` 체크박스, `D2`=`탑승 여부 조사 열기`, `E2` 체크박스(라벨로 찾고 값 `true`/`TRUE`/`1`이면 켜짐). `LABELS.signupOn`, `LABELS.surveyOn`.
- `periodState(settings, now)` → `signupOn`이 거짓이면 `'off'`(새 상태), 아니면 기존 `before/open/closed`.
- `checkSubmit(state, personKey, goId, backId, now, holdKey)` — 임시 자리는 `holdKey`(없으면 personKey)로 찾고, 기존 신청 좌석 유지 판단은 `personKey`로 한다.
- `SURVEY_HEAD = ['제출 시각','캠퍼스','이름','성별','학번','연락처','참석 여부','가는 날','셔틀 도착 시간','오는 날','변경 시 알림','열쇠','수정 시각']`, `SURVEY_CHOICES = {attend:['참석해요','아직 고민 중','못 가요'], way:['수원역 버스','천안아산역 셔틀','자차','아직 몰라요'], arrive:['9시 전','9~10시','10~11시','11시 이후'], notify:['네, 알릴게요','아니요'], gender:['남','여']}`
- `checkSurvey(a) -> {ok:true, v} | {ok:false, field}` — 필수: 캠퍼스·이름·성별·학번·연락처(숫자 10~11자리)·참석·변경 시 알림. 참석이 '못 가요'가 아니면 가는 날·오는 날 필수, 가는 날이 셔틀이면 도착 시간 필수, 아니면 도착 시간 비움. '못 가요'면 이동 칸 모두 비움. 모든 값은 보기 안의 값이어야 한다(캠퍼스·이름·학번은 40자 자르기).
- `surveyRow(v, nowText, prev)` — 시트 한 줄(수식 방지 `'` 규칙 동일, 제출 시각은 처음 값 유지). `parseSurvey(values)` → `[{row, key, ...}]`.
- `surveySummary(rows)` → `{total, attend:{보기:n}, go:{보기:n}, back:{보기:n}, arrive:{보기:n}}`(모든 보기 키를 0으로 채움).
- `campusList(people)` → 명단 캠퍼스 중복 없는 정렬 목록.

- [ ] Step 1: check.js에 위 모든 함수 테스트(예: 셔틀인데 도착 시간 없음 → `{ok:false, field:'arrive'}`, '못 가요' + 가는 날 값 → 이동 칸 비움, holdKey로 잡은 자리로 다른 personKey 신청 성공, signupOn 거짓 → 'off')
- [ ] Step 2: 구현, `node check.js` → `check ok`
- [ ] Step 3: 커밋 `"조사·열고 닫기·임시 번호 자리 로직"`

### Task 11: 서버 — 새 action과 관리자

**Files:** Modify `apps-script/server.gs`, `mock.js`, `tools/rush.js`(새 hold 방식), 산출 `apps-script/Code.gs`

**Interfaces:**
- 탭 `SURVEY_TAB='탑승 여부 조사'`.
- `status` 응답에 `signupOpen`(period==='open'), `surveyOpen`, `campuses`(명단 캠퍼스 목록, 10분 캐시) 추가. period 값에 `'off'` 추가.
- `hold {token, id, side}`, `release {token, side?}` — token은 `/^[0-9a-f-]{36}$/`, 아니면 `{error:'bad_token'}`. 본인 확인 없이 잠금 안에서 처리.
- `submit {token, who, go, back, info}` — who는 `{name, phone}`(새 신청) 또는 `{name, last4, campus?}`(내 신청 보기 뒤 바꾸기). 사람 찾기는 기존 `lookup_`. 임시 자리는 token으로 확인(`checkSubmit(..., holdKey=token)`), 성공 후 token 자리 지움.
- `identify {name, last4, campus?}` 그대로(내 신청 보기). `identify {name, phone}` 추가 → `{found:true, inRoster, who:{name,campus,registered}, prefill?, signup?}` (탑승자 정보 단계 표시용, 연락처는 돌려주지 않음).
- `cancel {who:{name,last4,campus?}}` — 뒷자리 확인(실패 횟수 기존 규칙).
- `survey {answers}` — 조사가 닫혔으면 `{closed:true}`; `checkSurvey` 실패면 `{ok:false, field}`; 잠금 안에서 열쇠로 찾아 있으면 그 줄 고치고 없으면 추가. `{ok:true}`.
- 관리자 action(모두 `code` 필요, 틀리면 `fail:admin` 횟수, 5번 → `{locked:true}`): `adminState {code}` → `{settings:{start,end,signupOn,surveyOn}, slots:[{row, dir, kind, time, place, cap, count}], survey: surveySummary, sheetUrl}`; `adminSettings {code, start?, end?, signupOn?, surveyOn?}` (signupOn=true인데 배차 편 0개면 `{ok:false, reason:'noSlots'}`); `adminSlot {code, row?, dir, kind, time, place, cap}`(row 없으면 다음 빈 줄에 추가; 값 검증: dir∈DIRS, kind∈['버스','셔틀'], time HH:mm 또는 빈칸, cap 숫자 또는 빈칸); `adminSlotDelete {code, row}`(A..E 비움). 쓰기 action은 잠금 + flush + status 캐시 지움.
- `setup()` 추가: 조사 탭(머리글, B·F 글자 형식, 열쇠·수정 시각 숨김), 배차 D1:E2 라벨+체크박스(처음엔 꺼짐), `ADMIN_CODE` 없으면 6자리 만들고 `SpreadsheetApp.getUi().alert`로 보여 줌.
- mock.js는 위 action을 모두 흉내 낸다(`?mock=1`, 관리자 코드 `000000`).

- [ ] Step 1: 구현, `node build.js`, Code.gs 문법 확인(`node --check` 방식 기존과 같게), `node check.js`, `node tools/rush.test.js`
- [ ] Step 2: 커밋 `"조사·관리자·임시 번호 서버"`

### Task 12: 학생 화면 다시 만들기 (확정 시안)

**Files:** Modify `index.html`, `app.js`, `style.css`; 풍경 SVG는 `index.html` 안 또는 `bg.svg`

- 화면: home(버튼 셋, 닫힘 표시) → survey → (signup) depart(가는 길 출발지 고르기: 수원/천안아산역/자차, 해당 방향 선택지가 없으면 그 버튼 숨김) → times(시간표, 남은 자리 막대·"N석 남음"·선택·만석, 잡힌 편 주황 카운트다운) → 오는 길 같은 두 화면(왕복 고르면 건너뜀) → passenger(남은 시간 띠, 이름·연락처, 입력 끝나면 identify{name,phone}로 명단 표시, 명단에 없으면 캠퍼스(목록)·구분·성별·학번 추가 칸, 가는 편·오는 편 요약, 신청하기) → ticket(탑승권, 알림 받기 자리 표시는 Task 9 전까지 숨김, 신청 바꾸기, 신청 취소) / lookup(이름+뒷자리 4칸) → ticket / cancel 확인 창(뒷자리 4칸 다시) / 단계 막대 4칸.
- token: `crypto.randomUUID()`를 sessionStorage에 두고 hold·release·submit에 쓴다. pagehide 때 sendBeacon release{token}.
- 기존 규칙 유지: busy 재시도, holdExpired 처리, 배차 바뀜 처리, 10초 갱신, `period` `off/before/closed` 화면.
- 모양은 `docs/design/` 시안 그대로(spec §10-5). 390px·700px에서 가로 스크롤 없음, 터치 44px, 대비 4.5:1, prefers-reduced-motion.
- [ ] Step 1: 구현
- [ ] Step 2: `?mock=1` 브라우저 흐름 시험(Task 6 흐름 스크립트를 새 화면에 맞게 고쳐 `.superpowers/.../task-12-flow.js`): 조사 제출, 신청(등록·신규), 만석, 시간 초과, 내 신청 보기, 바꾸기, 취소(뒷자리 틀림 포함), 닫힘 상태. 화면 캡처.
- [ ] Step 3: 커밋 `"확정 디자인과 새 신청 흐름"`

### Task 13: 관리자 화면

**Files:** Create `admin.html`, `admin.js`(style.css 공유 또는 `admin.css`)

- 관리자 코드 입력 → sessionStorage 보관 → `adminState`. 시안 Admin 보드 그대로: 열고 닫기 스위치 둘(role=switch), 접수 시작·마감(`datetime-local`), 조사 결과 막대(가는 날/오는 날 전환), 배차 편 목록·추가·고치기(시트 같은 칸 입력 창)·지우기(신청 있으면 경고), 구글 시트 열기. 저장 뒤 다시 불러오기.
- [ ] Step 1: 구현, `admin.html?mock=1` 흐름 시험(코드 틀림 → 잠김, 편 추가 → 학생 화면에 보임, 신청 열기 → home 버튼 열림)
- [ ] Step 2: 커밋 `"관리자 화면"`

### Task 14: 안내 문서

**Files:** Modify `README.md`, `docs/시험-체크리스트.md`

- 관리자 코드 확인 방법, admin.html 주소, 열고 닫기, 조사 탭, 새 신청 흐름, 알려진 한계(이름 없이 자리 잡기)를 반영.
- [ ] Step 1: 수정, 커밋 `"안내 문서 갱신"`
