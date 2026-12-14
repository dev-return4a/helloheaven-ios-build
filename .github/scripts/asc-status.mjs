// TestFlight 상태 보기(읽기만, 2026-12-04 사용자 "ios 상태 보고 싶은데"): 최근 빌드 · 처리 상태 · 베타 심사 · 외부 그룹 · 공개 링크.
// 환경 값: ASC_KEY_ID · ASC_ISSUER_ID · ASC_KEY_PATH · APP_ID
import crypto from 'node:crypto';
import fs from 'node:fs';
const E = k => { const v = process.env[k]; if (!v) throw new Error('환경 값 ' + k + ' 없음'); return v; };
const KEY_ID = E('ASC_KEY_ID'), ISSUER = E('ASC_ISSUER_ID'), KEY = fs.readFileSync(E('ASC_KEY_PATH'), 'utf8'), APP_ID = E('APP_ID');
function jwt() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'); const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'ES256', kid: KEY_ID, typ: 'JWT' }), b = b64({ iss: ISSUER, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' });
  return `${h}.${b}.${crypto.sign('sha256', Buffer.from(`${h}.${b}`), { key: KEY, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
const api = async p => { const r = await fetch('https://api.appstoreconnect.apple.com' + p, { headers: { Authorization: 'Bearer ' + jwt() } }); return r.json(); };
const builds = await api(`/v1/builds?filter[app]=${APP_ID}&sort=-uploadedDate&limit=6&include=preReleaseVersion,betaAppReviewSubmission,buildBetaDetail`);
const inc = {}; for (const x of builds.included || []) inc[x.type + ':' + x.id] = x;
console.log('== 최근 빌드 ==');
for (const b of builds.data || []) {
  const pv = inc['preReleaseVersions:' + b.relationships?.preReleaseVersion?.data?.id]?.attributes?.version;
  const rv = inc['betaAppReviewSubmissions:' + b.relationships?.betaAppReviewSubmission?.data?.id]?.attributes?.betaReviewState;
  const bd = inc['buildBetaDetails:' + b.relationships?.buildBetaDetail?.data?.id]?.attributes;
  console.log(`빌드 ${b.attributes.version} (${pv}) · 올린 때 ${b.attributes.uploadedDate} · 처리 ${b.attributes.processingState} · 베타 심사 ${rv ?? '-'} · 외부 ${bd?.externalBuildState ?? '-'} · 내부 ${bd?.internalBuildState ?? '-'} · 만료 ${b.attributes.expired}`);
}
const groups = await api(`/v1/betaGroups?filter[app]=${APP_ID}`);
console.log('== 테스트 그룹 ==');
for (const g of groups.data || []) {
  const gb = await api(`/v1/betaGroups/${g.id}/builds?limit=10`);
  const t = await api(`/v1/betaGroups/${g.id}/betaTesters?limit=200`);
  console.log(`${g.attributes.name} · 외부 ${!g.attributes.isInternalGroup} · 공개 링크 ${g.attributes.publicLinkEnabled ? '켜짐' : '꺼짐'} · 테스터 ${(t.data || []).length}명 · 들어간 빌드 ${(gb.data || []).map(x => x.attributes.version).join(', ') || '없음'}`);
}
