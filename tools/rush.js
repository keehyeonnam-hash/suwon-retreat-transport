// 몰림 시험: node tools/rush.js <SCRIPT_URL> <optionId> <n>   (도움말: 인자 없이 실행)
// 가짜 신규 n명(시험01…)이 각자 기기 번호(token)로 동시에 hold -> 이름+연락처로 submit 한다. 성공 수가 정원을 넘으면 종료 코드 1.
const SELF = '자차';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// post(body) -> 응답 객체. busy면 조금씩 무작위로 쉬었다가 최대 4분까지 다시 보낸다(앱과 같게).
async function rush(post, optionId, n, opt = {}) {
  const maxMs = opt.maxMs || 240000, nap = opt.nap == null ? 300 : opt.nap;
  const call = async body => {
    const t0 = Date.now();
    for (;;) {
      const r = await post(body);
      if (!r || !r.busy) return r;
      if (Date.now() - t0 > maxMs) return { busy: true };
      await sleep(Math.random() * nap + 50);
    }
  };
  const st = await call({ action: 'status' });
  const o = (st.options || []).find(x => x.id === optionId);
  if (!o) throw new Error('배차 줄을 찾지 못했습니다: ' + optionId);
  const cap = o.cap;
  const sides = o.dir === 'round' ? ['go', 'back'] : [o.dir];
  const people = Array.from({ length: n }, (_, i) => {
    const nn = String(i + 1).padStart(2, '0');
    return {
      token: crypto.randomUUID(),
      who: { name: '시험' + nn, phone: '0100000' + String(i + 1).padStart(4, '0') },
      info: { campus: '시험', gubun: '시험', gender: '', hakbun: '' },
    };
  });
  const out = { success: 0, full: 0, other: {}, cap };
  const bump = k => { out.other[k] = (out.other[k] || 0) + 1; };
  await Promise.all(people.map(async p => {
    const h = await call({ action: 'hold', token: p.token, id: optionId, side: sides[0] });
    if (!h.ok) return h.reason === 'full' ? out.full++ : bump(h.reason || Object.keys(h).join(',') || 'unknown');
    const go = o.dir === 'back' ? SELF : optionId, back = o.dir === 'go' ? SELF : optionId;
    const s = await call({ action: 'submit', token: p.token, who: p.who, go, back, info: p.info });
    if (s.ok) out.success++; else bump('submit:' + (s.reason || Object.keys(s).join(',')));
  }));
  return out;
}

module.exports = { rush };

if (require.main === module) {
  const [url, id, n] = process.argv.slice(2);
  if (!url || !id || !(Number(n) > 0)) { console.log('사용법: node tools/rush.js <SCRIPT_URL> <optionId> <n>'); process.exit(2); }
  // 동시 실행 한도(약 30)를 넘으면 구글이 JSON 대신 오류 페이지를 준다. 앱처럼 busy로 보고 다시 보낸다
  const post = body => fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(r => r.json()).catch(() => ({ busy: true }));
  rush(post, id, Number(n), { nap: 3000 }).then(r => {
    console.log(`성공 ${r.success} / 정원 ${r.cap == null ? '무제한' : r.cap}`);
    console.log(`full ${r.full}, 그 밖: ${JSON.stringify(r.other)}`);
    console.log('시험이 끝났으면 버스 신청 탭에서 이름이 시험01, 시험02… 인 줄을 지워 주세요.');
    process.exit(r.cap != null && r.success > r.cap ? 1 : 0);
  }).catch(e => { console.error(e.message); process.exit(1); });
}
