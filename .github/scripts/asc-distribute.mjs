// TestFlight 외부 그룹 자동 배포(2026-12-04 사용자 "자동 배포해 줘"):
// 업로드한 빌드가 애플 처리(VALID)를 마치면 → 수출 규정(암호화 없음) → 테스트할 내용(한국어) → 외부 그룹에 추가 → 베타 앱 심사 제출.
// 외부 그룹(공개 링크 · 이메일 초대 지인)은 빌드를 그룹에 넣고 심사를 통과해야 받을 수 있음(내부 테스터는 처리 뒤 자동).
// 환경 값: ASC_KEY_ID · ASC_ISSUER_ID · ASC_KEY_PATH(.p8 경로) · APP_ID(App Store Connect 앱 번호) · BUILD_NUMBER · GROUP(그룹 이름)
//          WHAT_TO_TEST(선택) · WAIT_MIN(선택, 처리 기다리는 최대 분, 기본 60)
import crypto from 'node:crypto';
import fs from 'node:fs';

const E = (k, d) => { const v = process.env[k]; if (v === undefined || v === '') { if (d !== undefined) return d; throw new Error(`환경 값 ${k} 없음`); } return v; };
const KEY_ID = E('ASC_KEY_ID'), ISSUER = E('ASC_ISSUER_ID'), KEY = fs.readFileSync(E('ASC_KEY_PATH'), 'utf8');
const APP_ID = E('APP_ID'), BUILD = E('BUILD_NUMBER'), GROUP = E('GROUP');
const WHAT = E('WHAT_TO_TEST', '새 빌드예요. 로비 · 전투 · 상점 · 뽑기 화면이 잘 보이는지, 이상한 점이 있으면 알려 주세요.');
const WAIT_MIN = Number(E('WAIT_MIN', '60'));

function jwt() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', kid: KEY_ID, typ: 'JWT' }), body = b64({ iss: ISSUER, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' });
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: KEY, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${body}.${sig}`;
}
async function api(method, path, body) {
  const r = await fetch('https://api.appstoreconnect.apple.com' + path, { method, headers: { Authorization: 'Bearer ' + jwt(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = text ? JSON.parse(text) : null; } catch { }
  return { status: r.status, json, text };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = encodeURIComponent;

// 1) 빌드 찾기 · 처리 끝날 때까지
let build = null; const until = Date.now() + WAIT_MIN * 60000;
for (;;) {
  const r = await api('GET', `/v1/builds?filter[app]=${APP_ID}&filter[version]=${q(BUILD)}&limit=5`);
  if (r.status !== 200) throw new Error('빌드 조회 실패 ' + r.status + ' ' + r.text.slice(0, 300));
  build = (r.json.data || [])[0];
  const st = build?.attributes?.processingState;
  console.log(`빌드 ${BUILD}: ${build ? st : '아직 안 보임'}`);
  if (st === 'VALID') break;
  if (st === 'FAILED' || st === 'INVALID') throw new Error('애플 처리 실패: ' + st);
  if (Date.now() > until) throw new Error(`${WAIT_MIN}분 안에 처리가 끝나지 않음`);
  await sleep(60000);
}
const bid = build.id;

// 2) 수출 규정(표준 암호화만 씀 = 면제) — 이미 답했으면 넘어감
if (build.attributes.usesNonExemptEncryption == null) {
  const r = await api('PATCH', `/v1/builds/${bid}`, { data: { type: 'builds', id: bid, attributes: { usesNonExemptEncryption: false } } });
  console.log('수출 규정:', r.status);
}

// 3) 테스트할 내용(한국어)
{
  const r = await api('GET', `/v1/builds/${bid}/betaBuildLocalizations`);
  const ko = (r.json?.data || []).find(x => (x.attributes.locale || '').startsWith('ko'));
  const w = ko
    ? await api('PATCH', `/v1/betaBuildLocalizations/${ko.id}`, { data: { type: 'betaBuildLocalizations', id: ko.id, attributes: { whatsNew: WHAT } } })
    : await api('POST', '/v1/betaBuildLocalizations', { data: { type: 'betaBuildLocalizations', attributes: { locale: 'ko', whatsNew: WHAT }, relationships: { build: { data: { type: 'builds', id: bid } } } } });
  console.log('테스트할 내용:', w.status);
}

// 4) 외부 그룹에 추가
const g = await api('GET', `/v1/betaGroups?filter[app]=${APP_ID}&filter[name]=${q(GROUP)}`);
const group = (g.json?.data || [])[0];
if (!group) throw new Error(`그룹 '${GROUP}'을 찾지 못함 ` + g.status);
{
  const r = await api('POST', `/v1/betaGroups/${group.id}/relationships/builds`, { data: [{ type: 'builds', id: bid }] });
  console.log(`그룹 '${GROUP}'에 추가:`, r.status, r.status >= 300 ? r.text.slice(0, 300) : '');
}

// 5) 베타 앱 심사 제출(이미 냈으면 409 → 넘어감)
{
  const r = await api('POST', '/v1/betaAppReviewSubmissions', { data: { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: bid } } } } });
  if (r.status === 201) console.log('베타 앱 심사 제출 완료');
  else if (r.status === 409) console.log('이미 심사에 냈거나 심사가 필요 없음:', r.text.slice(0, 300));
  else throw new Error('심사 제출 실패 ' + r.status + ' ' + r.text.slice(0, 500));
}
const s = await api('GET', `/v1/builds/${bid}/betaAppReviewSubmission`);
console.log('심사 상태:', s.json?.data?.attributes?.betaReviewState ?? s.status);
