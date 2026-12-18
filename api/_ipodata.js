// 신규상장 분석용 데이터 수집 공통 함수 (38커뮤니케이션 · 네이버 증권 · Open DART)
import zlib from 'node:zlib';
import { fetchText, toNum, UA } from './_util.js';

export const BASE38 = 'https://www.38.co.kr';
const ENC = 'euc-kr';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const strip = (s) => String(s || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  .replace(/\s+/g, ' ').trim();
const num = (s) => { if (s == null) return null; const t = String(s).replace(/[^0-9.\-]/g, ''); if (!t || t === '-' || t === '.') return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
const rowsOf = (tblHtml) => tblHtml.split(/<tr[\s>]/i).slice(1).map((r) => r.split(/<td\b/i).slice(1).map((c) => strip(c.slice(c.indexOf('>') + 1))));

export async function get38(path, referer) {
  return fetchText(BASE38 + path, { encoding: ENC, headers: { Referer: referer || BASE38 + '/' }, timeout: 8000 });
}

// 신규상장 목록 (o=nw&page=N)
export function parseNwPage(html) {
  const i = html.indexOf('summary="신규상장종목"');
  if (i < 0) throw new Error('신규상장 표를 찾지 못했습니다');
  const tbl = html.slice(i, html.indexOf('</table>', i));
  const out = [];
  for (const r of tbl.split(/<tr[\s>]/i).slice(1)) {
    const cells = r.split(/<td\b/i).slice(1).map((c) => strip(c.slice(c.indexOf('>') + 1)));
    if (cells.length < 9) continue;
    const m = cells[1].match(/(\d{4})\/(\d{2})\/(\d{2})/);
    if (!m) continue;
    const no = (r.match(/[?&;]no=(\d+)/) || [])[1] || null;
    let name = cells[0]; let market = '코스닥';
    if (/\(유가\)/.test(name)) { market = '코스피'; name = name.replace(/\(유가\)/, '').trim(); }
    out.push({
      no, name, market, listDate: `${m[1]}-${m[2]}-${m[3]}`,
      price: num(cells[4]), open: num(cells[6]), close1: num(cells[8]),
      spac: /스팩|기업인수목적/.test(name),
    });
  }
  return out;
}

// 유통가능물량 표에서 매도가능 주체별 수량 계산
function parseFloat38(html) {
  // '유통가능물량'과 '총계'를 모두 가진 표 중 가장 짧은 것
  const tbls = []; let k = 0;
  while ((k = html.indexOf('<table', k)) >= 0) {
    const e = html.indexOf('</table>', k); if (e < 0) break;
    const seg = html.slice(k, e); if (/유통\s*가능/.test(seg) && /(총\s*계|합\s*계)/.test(seg) && /매각\s*제한|보호\s*예수/.test(seg)) tbls.push(seg); k = e + 8;
  }
  if (!tbls.length) return null;
  // 중첩 표가 있으면 가장 안쪽(짧은) 것을 사용
  const tbl = tbls.sort((a, b) => a.length - b.length)[0];
  const rows = rowsOf(tbl);
  const g = { major: { name: '최대주주 등', lock: 0, free: 0 }, fi: { name: '기존주주 · 벤처금융/기관투자자', lock: 0, free: 0 }, etc: { name: '기존주주 · 기타(임직원·소액·우리사주)', lock: 0, free: 0 }, ipo: { name: '공모주주', lock: 0, free: 0 }, esop: { name: '우리사주(공모)', lock: 0, free: 0 }, under: { name: '상장주선인 의무인수', lock: 0, free: 0 } };
  let cat = ''; let total = null, totalFree = null, totalAfter = null;
  const FI = /벤처|신기술|투자조합|전문투자자|창업투자|PEF|사모|기관|자산운용|증권|캐피탈|은행|보험|펀드|투자/;
  for (const c of rows) {
    if (!c.length) continue;
    if (/^(총\s*계|합\s*계)$/.test(c[0])) { totalAfter = num(c[3]); total = num(c[5]); totalFree = num(c[7]); continue; }
    if (c.some((x) => /^소\s*계$/.test(x))) continue;
    if (c.length < 11) continue;
    const L = c.length;
    if (L >= 12 && c[0]) cat = c[0];
    const name = c[L - 11], rel = c[L - 10];
    const after = num(c[L - 7]) || 0, lock = num(c[L - 5]) || 0, free = num(c[L - 3]) || 0;
    let key;
    if (/공모\s*주주/.test(name)) key = 'ipo';
    else if (/우리사주조합\(공모\)|우리사주.*공모/.test(name)) key = 'esop';
    else if (/상장주선인|의무인수/.test(name + cat + rel)) key = 'under';
    else if (/최대주주/.test(cat)) key = 'major';
    else if (FI.test(rel)) key = 'fi';
    else key = 'etc';
    // 공모 행은 '공모후' 열에만 수량이 있고 제한/유통 열이 비어 있을 수 있음
    if (key === 'esop' || key === 'under') { g[key].lock += lock || after; continue; }
    if (key === 'ipo') { g.ipo.free += free || after; continue; }
    g[key].lock += Math.max(0, after - free); g[key].free += free;
  }
  return { groups: g, postShares: totalAfter, lockTotal: total, freeTotal: totalFree };
}

// 38 상세 페이지 파싱
export function parseDetail38(html) {
  const t = strip(html);
  const g = (re) => { const m = t.match(re); return m ? m[1] : null; };
  const d = (s) => (s ? s.replace(/\./g, '-') : null);
  const band = t.match(/희망공모가액\s*:?\s*([\d,]+)\s*~\s*([\d,]+)\s*원/);
  const grpIdx = t.search(/그\s*룹\s*별\s*배\s*정/);
  const grp = grpIdx >= 0 ? t.slice(grpIdx, grpIdx + 400) : t;
  const gg = (re) => { const m = grp.match(re); return m ? num(m[1]) : null; };
  const newShares = num(g(/신주모집\s*:\s*([\d,]+)\s*주/));
  const oldShares = num(g(/구주매출\s*:\s*([\d,]+)\s*주/));
  const total = num(g(/총공모주식수\s+([\d,]+)\s*주/));
  const fl = parseFloat38(html);
  const instC = g(/기관경쟁률\s+([\d,.]+)\s*:\s*1/);
  const subC = g(/청약경쟁률\s+([\d,.]+)\s*(?::\s*1|\(|비례|$)/m);
  const subProp = g(/청약경쟁률[^\n]{0,40}?비례\s*([\d,.]+)\s*:\s*1/);
  return {
    name: g(/종목명\s+(.+?)\s+진행상황/),
    code: g(/종목코드\s+([0-9A-Z]{6})/),
    market: (g(/시장구분\s+(코스닥|유가증권|거래소|코넥스|코스피)/) || '').replace(/유가증권|거래소/, '코스피') || null,
    industry: g(/업종\s+(.+?)\s+대표자/),
    corpType: g(/기업구분\s+(\S+)/),
    price: num(g(/확정공모가\s+([\d,]+)\s*원/)),
    bandLow: band ? num(band[1]) : null, bandHigh: band ? num(band[2]) : null,
    offerShares: total, newShares, oldShares: oldShares || 0,
    offerAmt: num(g(/공모금액\s*:?\s*([\d,]+)\s*\(백만원\)/)),
    instComp: instC ? num(instC) : null,
    subComp: subC ? num(subC) : null,
    subProp: subProp ? num(subProp) : null,
    lockApply: num(g(/의무보유확약\s+([\d.]+)\s*%/)),
    allotInst: gg(/기관투자자\s*등?\s+([\d,]+)\s*주/), allotRetail: gg(/일반청약자\s+([\d,]+)\s*주/), allotEsop: gg(/우리사주조합\s+([\d,]+)\s*주/),
    leads: g(/주간사\s+(.+?)\s+주식수\s*:/),
    demand: g(/수요예측일\s+([\d.]+)\s*~/) ? d(g(/수요예측일\s+([\d.]+)\s*~/)) : null,
    subStart: d(g(/공모청약일\s+([\d.]+)\s*~/)),
    listDate: d(g(/상장일\s+(\d{4}\.\d{2}\.\d{2})/)),
    float: fl,
  };
}

// 네이버 증권 일별 시세 (상장일 시가/고가/저가/종가)
export async function dayOHLC(code, ymd) {
  const k = ymd.replace(/-/g, '');
  try {
    const txt = await fetchText(`https://api.finance.naver.com/siseJson.naver?symbol=${code}&requestType=1&startTime=${k}&endTime=${k}&timeframe=day`, { timeout: 6000 });
    const m = txt.match(/\[\s*"(\d{8})"\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
    if (m && m[1] === k) return { open: +m[2], high: +m[3], low: +m[4], close: +m[5], src: 'naver-sise' };
  } catch (e) { /* 다음 방법 */ }
  try {
    const txt = await fetchText(`https://m.stock.naver.com/api/stock/${code}/price?pageSize=60&page=1`, { timeout: 6000 });
    const arr = JSON.parse(txt);
    const row = (Array.isArray(arr) ? arr : arr.result || []).find((x) => String(x.localTradedAt || '').slice(0, 10) === ymd);
    if (row) return { open: toNum(row.openPrice), high: toNum(row.highPrice), low: toNum(row.lowPrice), close: toNum(row.closePrice), src: 'naver-m' };
  } catch (e) { /* 실패 */ }
  return null;
}

/* ---------- Open DART ---------- */
function unzip(buf) {
  // 중앙 디렉터리 기반 최소 unzip (stored / deflate)
  const b = Buffer.from(buf); const out = {};
  let eocd = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) { if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) throw new Error('zip 형식이 아닙니다');
  const n = b.readUInt16LE(eocd + 10); let p = b.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) break;
    const method = b.readUInt16LE(p + 10), csize = b.readUInt32LE(p + 20), nlen = b.readUInt16LE(p + 28), xlen = b.readUInt16LE(p + 30), clen = b.readUInt16LE(p + 32), loff = b.readUInt32LE(p + 42);
    const name = b.slice(p + 46, p + 46 + nlen).toString('utf8');
    const ln = b.readUInt16LE(loff + 26), lx = b.readUInt16LE(loff + 28);
    const data = b.slice(loff + 30 + ln + lx, loff + 30 + ln + lx + csize);
    out[name] = method === 0 ? data : zlib.inflateRawSync(data);
    p += 46 + nlen + xlen + clen;
  }
  return out;
}
async function fetchBin(url, timeout = 15000) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeout);
  try { const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); } finally { clearTimeout(t); }
}
const DART = 'https://opendart.fss.or.kr/api';
let CORP = null, corpAt = 0;
const normCorp = (s) => String(s || '').replace(/\(주\)|㈜|주식회사|\s+/g, '').toUpperCase();
async function corpMap(key) {
  if (CORP && Date.now() - corpAt < 6 * 3600e3) return CORP;
  const files = unzip(await fetchBin(`${DART}/corpCode.xml?crtfc_key=${key}`, 20000));
  const xml = Object.values(files)[0].toString('utf8');
  const m = new Map(); const re = /<corp_code>(\d+)<\/corp_code>\s*<corp_name>([^<]*)<\/corp_name>(?:\s*<corp_eng_name>[^<]*<\/corp_eng_name>)?\s*<stock_code>([^<]*)<\/stock_code>\s*<modify_date>(\d+)/g; let x;
  while ((x = re.exec(xml))) { const k = normCorp(x[2]); const arr = m.get(k) || []; arr.push({ corp: x[1], stock: x[3].trim(), mod: x[4] }); m.set(k, arr); }
  CORP = m; corpAt = Date.now(); return m;
}
const docText = (buf) => {
  let s = buf.toString('utf8'); if (/�/.test(s.slice(0, 5000))) s = new TextDecoder('euc-kr').decode(buf);
  return s.replace(/[\r\n]+/g, ' ').replace(/<\/(TR|tr|P|p|TITLE|title|SECTION-1|SECTION-2)>/g, '\n').replace(/<(TD|td|TH|th|TE|te|TU|tu)\b[^>]*>/g, ' | ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ');
};
const lineNums = (line) => (line.match(/-?[\d,]+(?:\.\d+)?/g) || []).map((v) => Number(v.replace(/,/g, ''))).filter((v) => Number.isFinite(v));

export async function dartAllot({ name, code, listDate, debug }) {
  const key = process.env.DART_API_KEY; if (!key) return { error: 'no-key' };
  const base = new Date((listDate || new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)) + 'T00:00:00Z');
  const fmt = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
  const bgn = fmt(new Date(base.getTime() - 21 * 864e5)), end = fmt(new Date(Math.min(base.getTime() + 2 * 864e5, Date.now() + 9 * 3600e3)));
  const target = normCorp(name);
  const corpTried = () => false;
  let rpt = null;
  try {
    const map = await corpMap(key);
    let cands = map.get(target) || [];
    if (code) { const c2 = cands.filter((c) => c.stock === code); if (c2.length) cands = c2; }
    cands.sort((a, b) => b.mod.localeCompare(a.mod));
    const bgn2 = fmt(new Date(base.getTime() - 60 * 864e5));
    for (const c of cands.slice(0, 3)) {
      const j = JSON.parse(await fetchText(`${DART}/list.json?crtfc_key=${key}&corp_code=${c.corp}&bgn_de=${bgn2}&end_de=${end}&page_count=100`, { timeout: 8000 }));
      rpt = (j.list || []).filter((x) => /증권발행실적보고서/.test(x.report_nm)).sort((a, b) => b.rcept_no.localeCompare(a.rcept_no))[0] || null;
      if (rpt) break;
    }
  } catch (e) { /* 기업코드 파일을 못 받으면 공시 목록 검색으로 */ }
  for (let page = 1; page <= 8 && !rpt && !corpTried(); page++) {
    const j = JSON.parse(await fetchText(`${DART}/list.json?crtfc_key=${key}&bgn_de=${bgn}&end_de=${end}&pblntf_ty=C&page_no=${page}&page_count=100`, { timeout: 8000 }));
    if (j.status && j.status !== '000') { if (j.status === '013') break; return { error: 'dart-' + j.status + ' ' + (j.message || '') }; }
    rpt = (j.list || []).filter((x) => /증권발행실적보고서/.test(x.report_nm) && (normCorp(x.corp_name) === target || (code && x.stock_code === code))).sort((a, b) => b.rcept_no.localeCompare(a.rcept_no))[0] || null;
    if (!j.total_page || page >= j.total_page) break;
  }
  const corp = rpt ? { corp: rpt.corp_code } : null;
  if (!rpt) return { error: 'report-not-found' };
  const files = unzip(await fetchBin(`${DART}/document.xml?crtfc_key=${key}&rcept_no=${rpt.rcept_no}`));
  const txt = Object.values(files).map(docText).join('\n');
  const lines = txt.split('\n').map((s) => s.trim()).filter(Boolean);
  // 기관 의무보유확약 기간별 배정현황 — '미확약'과 '계' 행의 마지막 (수량, 비중)
  const si = lines.findIndex((l) => /의무보유확약\s*기간별\s*배정/.test(l.replace(/\s*\|\s*/g, ' ')));
  const res = { rcept_no: rpt.rcept_no, report: rpt.report_nm, corp: corp.corp };
  if (debug) { const k = txt.search(/확약/); res.debug = { files: Object.keys(files), len: txt.length, si, around: txt.slice(Math.max(0, k - 1500), k + 2500), head: txt.slice(0, 600) }; }
  if (si >= 0) {
    const seg = lines.slice(si, si + 60);
    const pick = (re) => { const l = seg.find((x) => re.test(x.replace(/[|\s]/g, ''))); if (!l) return null; const n = lineNums(l.replace(/^[^|]*\|/, '')); return n.length >= 2 ? n[n.length - 2] : null; };
    res.lock = { m6: pick(/^6개월/), m3: pick(/^3개월/), m1: pick(/^1개월/), d15: pick(/^15일/), none: pick(/^미확약/), total: pick(/^(계|합계)/) };
    if (res.lock.total) res.lockAfter = Math.round((1 - (res.lock.none || 0) / res.lock.total) * 1000) / 10;
  }
  // 청약 및 배정현황 — 최종 배정 수량 (뒤에서 3번째 숫자)
  const fin = (re) => { const l = lines.find((x) => re.test(x.replace(/[|\s]/g, ''))); if (!l) return null; const n = lineNums(l.replace(/^[^|]*\|/, '')); return n.length >= 4 ? n[n.length - 3] : null; };
  res.final = { esop: fin(/^우리사주조합\d/), inst: fin(/^기관투자자\d/), retail: fin(/^일반(투자자|청약자)\d/) };
  return res;
}

/* ================= 테마 =================
   종목 테마: DART 증권신고서(투자설명서) 본문에서 키워드 빈도로 추정
   주도 테마: 네이버 증권 '테마별 시세' 등락률 */
export const THEME_KW = [
  ['AI', /인공지능|\bAI\b|딥러닝|머신러닝|생성형|LLM/g, /인공지능|AI|챗봇|생성형|온디바이스/],
  ['우주·위성', /위성|우주|발사체|지구관측/g, /우주|위성|항공/],
  ['방산', /방산|방위산업|국방|무기체계|감시정찰/g, /방위산업|방산|전쟁/],
  ['로봇', /로봇/g, /로봇/],
  ['반도체', /반도체|웨이퍼|파운드리|HBM/g, /반도체|HBM|CXL|유리기판/],
  ['2차전지', /2차전지|이차전지|배터리|양극재|음극재|전해질/g, /2차전지|리튬|전고체/],
  ['바이오', /신약|임상시험|항체|바이오|치료제/g, /바이오|제약|신약|항암|비만/],
  ['보안', /정보보안|사이버|해킹|보안솔루션|화이트해커/g, /보안/],
  ['드론', /드론|무인기|UAM/g, /드론|UAM/],
  ['자율주행', /자율주행|라이다|ADAS/g, /자율주행|라이다/],
  ['디스플레이', /OLED|디스플레이/g, /OLED|디스플레이/],
  ['전력·원전', /원전|원자력|SMR|변압기|전력기기|전력망/g, /원자력|원전|SMR|전력|변압기/],
  ['조선', /조선|선박/g, /조선/],
  ['게임·콘텐츠', /게임|콘텐츠|웹툰|엔터테인먼트/g, /게임|웹툰|엔터|콘텐츠/],
];
export async function dartThemes({ name, code, listDate }) {
  const key = process.env.DART_API_KEY; if (!key) return { error: 'no-key' };
  const base = new Date((listDate || new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)) + 'T00:00:00Z');
  const fmt = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
  const bgn = fmt(new Date(base.getTime() - 200 * 864e5)), end = fmt(new Date(Math.min(base.getTime() + 2 * 864e5, Date.now() + 9 * 3600e3)));
  const target = normCorp(name);
  let rpt = null;
  const pickRpt = (list) => (list || []).filter((x) => /투자설명서|증권신고서\(지분증권\)/.test(x.report_nm) && !/일괄|채무/.test(x.report_nm))
    .sort((a, b) => (/투자설명서/.test(b.report_nm) - /투자설명서/.test(a.report_nm)) || b.rcept_no.localeCompare(a.rcept_no))[0] || null;
  try {
    const map = await corpMap(key);
    let cands = map.get(target) || [];
    if (code) { const c2 = cands.filter((c) => c.stock === code); if (c2.length) cands = c2; }
    cands.sort((a, b) => b.mod.localeCompare(a.mod));
    for (const c of cands.slice(0, 3)) {
      const j = JSON.parse(await fetchText(`${DART}/list.json?crtfc_key=${key}&corp_code=${c.corp}&bgn_de=${bgn}&end_de=${end}&page_count=100`, { timeout: 8000 }));
      rpt = pickRpt(j.list); if (rpt) break;
    }
  } catch (e) { /* 아래에서 종목명 검색 */ }
  if (!rpt) return { error: 'report-not-found' };
  const files = unzip(await fetchBin(`${DART}/document.xml?crtfc_key=${key}&rcept_no=${rpt.rcept_no}`, 25000));
  const txt = Object.values(files).map(docText).join('\n');
  // '사업의 내용' 부분이 있으면 그 구간만 (위험요소·재무 서술의 잡음을 줄이려고)
  const bi = txt.search(/사업의\s*내용/); const body = bi >= 0 ? txt.slice(bi, bi + 400000) : txt;
  const counts = THEME_KW.map(([k, re]) => [k, (body.match(re) || []).length]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const top = counts[0] ? counts[0][1] : 0;
  const themes = counts.filter(([, n]) => n >= 15 && n >= top * 0.25).slice(0, 3).map(([k, n]) => ({ k, n }));
  return { rcept_no: rpt.rcept_no, report: rpt.report_nm, len: body.length, themes, counts: counts.slice(0, 8) };
}
export async function naverThemes(pages = 8) {
  const out = [];
  for (let p = 1; p <= pages; p++) {
    const html = await fetchText(`https://finance.naver.com/sise/theme.naver?&page=${p}`, { encoding: 'euc-kr', headers: { Referer: 'https://finance.naver.com/' }, timeout: 8000 });
    const rows = html.split(/<tr[\s>]/i).slice(1);
    let got = 0;
    for (const r of rows) {
      const m = r.match(/sise_group_detail\.naver\?type=theme&(?:amp;)?no=(\d+)"[^>]*>([^<]+)</);
      if (!m) continue;
      const tds = r.split(/<td\b/i).slice(1).map((c) => strip(c.slice(c.indexOf('>') + 1)));
      const pcts = tds.map((s) => s.match(/^[+-]?[\d.]+%$/) ? parseFloat(s) : null).filter((v) => v != null);
      const ints = tds.map((s) => /^\d+$/.test(s) ? +s : null).filter((v) => v != null);
      out.push({ no: +m[1], name: strip(m[2]), d1: pcts[0] ?? null, d3: pcts[1] ?? null, up: ints[0] ?? null, flat: ints[1] ?? null, down: ints[2] ?? null });
      got++;
    }
    if (!got) break;
  }
  // 오늘 등락률 순위(1=가장 강함)
  const byD1 = out.slice().sort((a, b) => (b.d1 ?? -99) - (a.d1 ?? -99));
  byD1.forEach((t, i) => { t.rank = i + 1; });
  return { n: out.length, themes: out };
}
