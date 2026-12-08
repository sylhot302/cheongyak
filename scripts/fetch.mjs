// 오늘의 청약: 청약홈·LH·마이홈 공고를 모아 data/notices.json 으로 저장한다.
// 깃허브 자동 실행(매일 아침)에서 돈다. 인증키는 깃허브 비밀값 DATA_GO_KR_KEY.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';

// 인코딩된 키(%2B, %3D 등)를 넣어도 되게 한 번 풀어서 쓴다 (주소에 넣을 때 다시 인코딩됨).
const RAW = (process.env.DATA_GO_KR_KEY || '').trim();
const KEY = /%[0-9A-Fa-f]{2}/.test(RAW) ? decodeURIComponent(RAW) : RAW;
const OUT = new URL('../data/notices.json', import.meta.url);
const now = new Date(Date.now() + 9 * 3600e3); // 한국 시간
const ymd = (d) => d.toISOString().slice(0, 10);
const TODAY = ymd(now);
const daysAgo = (n) => ymd(new Date(now.getTime() - n * 86400e3));
const log = [];

const SIDO = ['서울', '경기', '인천', '부산', '대구', '광주', '대전', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
const LONG = { '서울특별시': '서울', '경기도': '경기', '인천광역시': '인천', '부산광역시': '부산', '대구광역시': '대구', '광주광역시': '광주', '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종', '강원도': '강원', '강원특별자치도': '강원', '충청북도': '충북', '충청남도': '충남', '전라북도': '전북', '전북특별자치도': '전북', '전라남도': '전남', '경상북도': '경북', '경상남도': '경남', '제주특별자치도': '제주' };
function region(...txt) {
  const s = txt.filter(Boolean).join(' ');
  for (const [k, v] of Object.entries(LONG)) if (s.includes(k)) return v;
  for (const v of SIDO) if (s.includes(v)) return v;
  if (s.includes('전국')) return '전국';
  return '기타';
}
function date(v) {
  if (!v) return '';
  const m = String(v).match(/(\d{4})[.\-/]?(\d{2})[.\-/]?(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}
// 공급 유형(누가 신청할 수 있는 칸인지) 태그. 이름·유형 글자에서 찾는다.
const WORDS = [['청년', /청년|대학생/], ['신혼부부', /신혼|신혼희망/], ['신생아', /신생아|신혼희망/], ['다자녀', /다자녀/], ['노부모', /노부모/], ['생애최초', /생애최초/], ['고령자', /고령자|영구임대/], ['저소득', /영구임대|기초생활|수급/]];
function tagsFrom(...txt) {
  const s = txt.filter(Boolean).join(' ');
  const t = WORDS.filter(([, re]) => re.test(s)).map(([k]) => k);
  if (/행복주택/.test(s)) t.push('청년', '신혼부부', '고령자');
  return [...new Set(t)];
}
const pick = (o, ...ks) => { for (const k of ks) if (o[k] != null && o[k] !== '') return o[k]; return ''; };

async function getJson(url) {
  const r = await fetch(url, { headers: { accept: 'application/json' } });
  const t = await r.text();
  try { return JSON.parse(t); } catch { throw new Error(`HTTP ${r.status} ${t.slice(0, 160)}`); }
}
// 응답 안에서 '공고처럼 생긴' 객체 배열을 찾아낸다 (기관마다 감싸는 모양이 달라서).
function findRows(j, test) {
  const out = [];
  (function walk(x) {
    if (Array.isArray(x)) { if (x.length && typeof x[0] === 'object' && x.some(test)) out.push(...x.filter(test)); else x.forEach(walk); }
    else if (x && typeof x === 'object') Object.values(x).forEach(walk);
  })(j);
  return out;
}

// 1) 청약홈 분양정보 (한국부동산원, 15098547)
async function applyhome() {
  const ops = [
    ['getAPTLttotPblancDetail', 'APT'],
    ['getUrbtyOfctlLttotPblancDetail', '오피스텔·도시형'],
    ['getRemndrLttotPblancDetail', '무순위·잔여세대'],
  ];
  const items = [];
  for (const [op, label] of ops) {
    const q = new URLSearchParams({ page: '1', perPage: '300', serviceKey: KEY });
    q.set('cond[RCRIT_PBLANC_DE::GTE]', daysAgo(45));
    const j = await getJson(`https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/${op}?${q}`);
    const rows = findRows(j, (o) => o && o.HOUSE_NM);
    log.push(`청약홈 ${label}: ${rows.length}건`);
    for (const o of rows) {
      const hm = o.HOUSE_MANAGE_NO, pn = o.PBLANC_NO;
      items.push({
        id: `ah-${hm}-${pn}`,
        src: '청약홈',
        name: o.HOUSE_NM,
        region: region(o.SUBSCRPT_AREA_CODE_NM, o.HSSPLY_ADRES),
        kind: /임대/.test(pick(o, 'HOUSE_SECD_NM', 'RENT_SECD_NM')) ? '임대' : '분양',
        type: [label === 'APT' ? pick(o, 'HOUSE_DTL_SECD_NM', 'HOUSE_SECD_NM') || 'APT' : label].join(''),
        posted: date(o.RCRIT_PBLANC_DE),
        start: date(pick(o, 'SPSPLY_RCEPT_BGNDE', 'RCEPT_BGNDE', 'SUBSCRPT_RCEPT_BGNDE', 'GNRL_RCEPT_BGNDE')),
        end: date(pick(o, 'RCEPT_ENDDE', 'SUBSCRPT_RCEPT_ENDDE', 'GNRL_RCEPT_ENDDE', 'GNRL_RNK2_ETC_AREA_RCPTDE_PD')),
        units: Number(o.TOT_SUPLY_HSHLDCO) || null,
        addr: o.HSSPLY_ADRES || '',
        tags: [],
        url: o.PBLANC_URL || `https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetail.do?houseManageNo=${hm}&pblancNo=${pn}`,
      });
    }
  }
  // APT는 주택형별 정보에서 특별공급 유형별 세대수를 받아 태그로 (필드명 확인 필요)
  const SP = [['MNYCH', '다자녀'], ['NWWDS', '신혼부부'], ['LFE_FRST', '생애최초'], ['OLD_PARNTS', '노부모'], ['YGMN', '청년'], ['NWBB', '신생아']];
  for (const it of items.filter((i) => i.type !== '오피스텔·도시형')) {
    const [, hm, pn] = it.id.split('-');
    try {
      const q = new URLSearchParams({ page: '1', perPage: '50', serviceKey: KEY });
      q.set('cond[HOUSE_MANAGE_NO::EQ]', hm); q.set('cond[PBLANC_NO::EQ]', pn);
      const rows = findRows(await getJson(`https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancMdl?${q}`), (o) => o && o.HOUSE_MANAGE_NO);
      const t = new Set();
      for (const r of rows) for (const [k, v] of Object.entries(r)) for (const [p, name] of SP) if (k.startsWith(p) && Number(v) > 0) t.add(name);
      it.tags = [...t, ...tagsFrom(it.name)];
    } catch (e) { it.tags = tagsFrom(it.name); }
  }
  log.push(`청약홈 특별공급 태그: ${items.filter((i) => i.tags.length).length}건`);
  return items;
}

// 2) LH 분양임대공고문 (15058530)
async function lh() {
  let rows = [];
  for (let page = 1; page <= 6; page++) {
    const q = new URLSearchParams({ serviceKey: KEY, PG_SZ: '300', PAGE: String(page), PAN_NT_ST_DT: daysAgo(60).replaceAll('-', '.'), CLSG_DT: ymd(new Date(now.getTime() + 120 * 86400e3)).replaceAll('-', '.') });
    const r = findRows(await getJson(`https://apis.data.go.kr/B552555/lhLeaseNoticeInfo1/lhLeaseNoticeInfo1?${q}`), (o) => o && o.PAN_NM);
    rows.push(...r);
    if (r.length < 300) break;
  }
  const all = rows.length;
  // 집 공고만 (토지·상가·어린이집 등 제외)
  rows = rows.filter((o) => !/토지|상가|어린이집|용지/.test(`${o.UPP_AIS_TP_NM || ''} ${o.AIS_TP_CD_NM || ''}`));
  log.push(`LH: ${all}건 중 주택 ${rows.length}건`);
  return rows.map((o) => ({
    id: `lh-${pick(o, 'PAN_ID') || o.PAN_NM}`,
    src: 'LH',
    name: o.PAN_NM,
    region: region(o.CNP_CD_NM, o.PAN_NM),
    kind: /분양/.test(o.UPP_AIS_TP_NM || '') ? '분양' : '임대',
    type: o.AIS_TP_CD_NM || o.UPP_AIS_TP_NM || '',
    status: o.PAN_SS || '',
    tags: tagsFrom(o.PAN_NM, o.AIS_TP_CD_NM, o.UPP_AIS_TP_NM),
    posted: date(pick(o, 'PAN_NT_ST_DT', 'PAN_DT')),
    start: '',
    end: date(o.CLSG_DT),
    units: null,
    addr: '',
    url: o.DTL_URL || 'https://apply.lh.or.kr',
  }));
}

// 3) 마이홈포털 공공주택 모집공고 (15108420) — SH·GH·iH 등 지방공사 공고 포함 여부 확인 필요
async function myhome() {
  const base = 'https://apis.data.go.kr/1613000/HWSPR02';
  const paths = ['/rsdtRcritNtcList', '/ltRsdtRcritNtcList']; // 임대, 분양 (2026-12-08 실제 호출로 확인)
  const items = [];
  for (const p of paths.slice(0, 2)) {
    let rows = [];
    try {
      for (let page = 1; page <= 5; page++) {
        const q = new URLSearchParams({ serviceKey: KEY, numOfRows: '300', pageNo: String(page), _type: 'json' });
        const r = findRows(await getJson(`${base}${p}?${q}`), (o) => o && (o.pblancNm || o.pblancId));
        rows.push(...r);
        if (r.length < 300) break;
      }
    }
    catch (e) { log.push(`마이홈 ${p || '/'}: 실패 ${e.message.slice(0, 80)}`); continue; }
    log.push(`마이홈 ${p || '/'}: ${rows.length}건`);
    for (const o of rows) items.push({
      id: `mh-${pick(o, 'pblancId', 'pblancNm')}-${pick(o, 'houseSn')}`,
      src: '마이홈',
      inst: o.suplyInsttNm || '',
      name: pick(o, 'pblancNm', 'hsmpNm'),
      region: region(o.brtcNm, o.fullAdres, o.pblancNm),
      kind: /분양/.test(pick(o, 'suplyTyNm', 'houseTyNm', 'pblancNm')) && !/임대/.test(pick(o, 'suplyTyNm')) ? '분양' : '임대',
      type: [o.suplyInsttNm, pick(o, 'suplyTyNm', 'houseTyNm')].filter(Boolean).join(' '),
      status: o.sttusNm || '',
      tags: tagsFrom(o.pblancNm, o.suplyTyNm, o.houseTyNm),
      posted: date(o.rcritPblancDe),
      start: date(o.beginDe),
      end: date(o.endDe),
      units: Number(pick(o, 'suplyHoCo', 'totHshldCo')) || null,
      addr: o.fullAdres || '',
      url: pick(o, 'pcUrl', 'url', 'mobileUrl') || 'https://www.myhome.go.kr',
    });
  }
  return items;
}

let prev = { items: [] };
if (existsSync(OUT)) try { prev = JSON.parse(readFileSync(OUT, 'utf8')); } catch {}

const result = { updated: new Date().toISOString(), today: TODAY, ok: {}, log, items: [] };
if (!KEY) {
  log.push('인증키 없음: 깃허브 비밀값 DATA_GO_KR_KEY 연결 전');
  result.items = prev.items || [];
  result.ok = { 청약홈: false, LH: false, 마이홈: false };
} else {
  const all = [];
  for (const [name, fn] of [['청약홈', applyhome], ['LH', lh], ['마이홈', myhome]]) {
    try { const r = await fn(); all.push(...r); result.ok[name] = true; }
    catch (e) {
      result.ok[name] = false; log.push(`${name} 실패: ${e.message.slice(0, 200)}`);
      all.push(...(prev.items || []).filter((i) => i.src === name)); // 실패하면 어제 것 유지
    }
  }
  // 마감 지난 공고 제외, 같은 공고 중복 제거, 마감 임박 순
  const seen = new Set();
  result.items = all
    .map((i) => ({ ...i, url: /^https?:\/\//.test(i.url || '') ? i.url : '' }))
    .filter((i) => i.name && (i.end ? i.end >= TODAY : i.posted >= daysAgo(30)))
    .filter((i) => { const k = i.name.replace(/\s/g, '') + i.end; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (a.end || '9999').localeCompare(b.end || '9999'));
}
writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(log.join('\n'), `\n총 ${result.items.length}건`);
