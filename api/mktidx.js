// 시장 지수 일봉(종가): /api/mktidx?sym=KOSDAQ|KOSPI|NASDAQ|SP500&from=20241101
// 상장일 예상 모델의 '전일 미국장·코스닥 흐름' 분석용. 출처: 네이버 증권 공개 시세(비공식)
import { fetchText, fetchJSON, send, toNum } from './_util.js';

const WORLD = { NASDAQ: '.IXIC', SP500: '.INX' };
const ymd = (s) => String(s).replace(/[^0-9]/g, '').slice(0, 8);

async function domestic(sym, from) {
  // 1) siseJson
  try {
    const to = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
    const txt = await fetchText(`https://api.finance.naver.com/siseJson.naver?symbol=${sym}&requestType=1&startTime=${from}&endTime=${to}&timeframe=day`, { timeout: 8000 });
    const rows = [...txt.matchAll(/\["(\d{8})",\s*([\d.]+),\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/g)].map((m) => ({ d: m[1], c: +m[5] }));
    if (rows.length > 5) return { src: 'siseJson', rows };
  } catch (e) { /* 다음 방법 */ }
  // 2) fchart
  const xml = await fetchText(`https://fchart.stock.naver.com/sise.nhn?symbol=${sym}&timeframe=day&count=800&requestType=0`, { encoding: 'euc-kr', timeout: 8000 });
  const rows = [...xml.matchAll(/data="(\d{8})\|[^|]*\|[^|]*\|[^|]*\|([\d.]+)/g)].map((m) => ({ d: m[1], c: +m[2] })).filter((r) => r.d >= from);
  return { src: 'fchart', rows };
}

async function world(code, from) {
  const out = [];
  for (let page = 1; page <= 15; page++) {
    const j = await fetchJSON(`https://api.stock.naver.com/index/${code}/price?page=${page}&pageSize=60`, { headers: { Referer: 'https://m.stock.naver.com/' }, timeout: 8000 });
    const arr = Array.isArray(j) ? j : (j.result || j.datas || []);
    if (!arr.length) break;
    for (const x of arr) {
      const d = ymd(x.localTradedAt || x.localDate || x.date || '');
      const c = toNum(x.closePrice || x.close);
      if (d && c) out.push({ d, c });
    }
    if (ymd(arr[arr.length - 1].localTradedAt || arr[arr.length - 1].localDate || '') < from) break;
  }
  const rows = out.filter((r) => r.d >= from).sort((a, b) => a.d.localeCompare(b.d));
  return { src: 'stock.naver', rows: rows.filter((r, i) => !i || r.d !== rows[i - 1].d) };
}

export default async function handler(req, res) {
  const sym = String(req.query.sym || 'KOSDAQ').toUpperCase();
  const from = /^\d{8}$/.test(req.query.from || '') ? req.query.from : '20241101';
  try {
    const r = WORLD[sym] ? await world(WORLD[sym], from) : (/^(KOSDAQ|KOSPI)$/.test(sym) ? await domestic(sym, from) : null);
    if (!r) return send(res, 400, { error: 'unknown sym' });
    if (!r.rows.length) return send(res, 502, { error: 'no data', src: r.src });
    send(res, 200, { sym, src: r.src, n: r.rows.length, rows: r.rows }, 6 * 3600);
  } catch (e) {
    send(res, 502, { error: 'fetch failed', detail: String(e.message || e).slice(0, 200) });
  }
}
