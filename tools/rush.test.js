// node tools/rush.test.js — 가짜 서버(Core 사용)로 rush를 시험한다. 정원 5에 40명 -> 성공 5.
const assert = require('assert');
const C = require('../core.js');
const { rush } = require('./rush.js');
function fake(opts) {
  const d = C.parseDispatch([['신청 접수 시작', new Date(Date.now() - 1e6)], ['신청 마감', ''], ['자리 잡아 두는 시간(분)', 5], [],
    ['방향', '수단', '출발 시각', '출발 장소', '정원']].concat(opts));
  let signups = [], holds = [], busy = 0;
  return { d, post: async b => {
    if (busy++ % 3 === 0) return { busy: true };
    const now = Date.now();
    if (b.action === 'status') return C.statusView(d, signups, holds, now);
    if (!/^[0-9a-f-]{36}$/.test(b.token)) return { error: 'bad_token' };
    if (b.action === 'hold') {
      const t = C.takeHold({ options: d.options, signups, holds }, b.token, b.id, b.side, now, 5);
      if (!t.ok) return { ok: false, reason: t.reason }; holds = t.holds; return { ok: true };
    }
    const key = C.personKey(b.who.name, b.who.phone), p = { key, name: b.who.name, phone: b.who.phone };
    const c = C.checkSubmit({ options: d.options, signups, holds }, key, b.go, b.back, now, b.token);
    if (!c.ok) return { ok: false, reason: c.reason };
    signups.push(Object.assign(p, { status: '신청', go: b.go, back: b.back })); holds = C.dropHolds(holds, b.token, null); return { ok: true };
  } };
}
(async () => {
  for (const [row, dir] of [[['편도(가는 편)', '셔틀', '10:00', '천안아산', 5], 'go'], [['왕복', '버스', '9:30', '수원', 5], 'round'], [['수원역/천안아산역으로', '셔틀', '11:00', '수원', 5], 'back']]) {
    const f = fake([row]);
    const r = await rush(f.post, f.d.options.find(o => o.dir === dir).id, 40, { nap: 5 });
    assert.deepStrictEqual([r.success, r.full, r.cap], [5, 35, 5], dir + ' ' + JSON.stringify(r));
  }
  console.log('rush ok');
})();
