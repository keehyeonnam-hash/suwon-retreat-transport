// node build.js — core.js + apps-script/server.gs -> apps-script/Code.gs (시트 Apps Script에 붙여넣는 파일)
const fs = require('fs');
const read = f => fs.readFileSync(__dirname + '/' + f, 'utf8');
const header = `/**
 * 수원지구 이동 신청 ↔ 구글 시트 ("수원지구 수송")
 * 이 파일은 build.js가 core.js와 apps-script/server.gs를 이어 붙여 만듭니다. 여기서 직접 고치지 마세요.
 *
 * 붙여넣는 법:
 *  1. 시트에서 [확장 프로그램 > Apps Script]를 열고 Code.gs 내용을 모두 지운 뒤 이 파일 전체를 붙여넣고 저장
 *  2. 처음 한 번: 함수 목록에서 setup 을 골라 [실행] → 권한 허용
 *  3. [배포 > 새 배포] 유형: 웹 앱, 실행: 나, 액세스: 모든 사용자 → 웹 앱 URL 복사
 *  4. 코드를 다시 붙여넣은 뒤에는 [배포 > 배포 관리 > 수정(연필) > 버전: 새 버전]으로 다시 배포해야 반영됩니다
 */

`;
fs.writeFileSync(__dirname + '/apps-script/Code.gs', header + read('core.js') + '\n' + read('apps-script/server.gs'));
console.log('built apps-script/Code.gs');
