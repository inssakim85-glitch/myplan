// 네이버 증권 테마별 시세: /api/themes  (주도 테마 판단용, 1시간 캐시)
import { naverThemes } from './_ipodata.js';
import { send } from './_util.js';
export default async function handler(req, res) {
  try {
    if (req.query.debug) { const { fetchText } = await import('./_util.js'); const h = await fetchText('https://finance.naver.com/sise/theme.naver?&page=1', { encoding: 'euc-kr', headers: { Referer: 'https://finance.naver.com/' }, timeout: 8000 }); const i = h.indexOf('type=theme'); return send(res, 200, { len: h.length, i, around: h.slice(Math.max(0, i - 600), i + 1500), head: h.slice(0, 300) }); }
    const r = await naverThemes(+req.query.pages || 8);
    if (!r.n) return send(res, 502, { error: 'no themes parsed' });
    send(res, 200, { at: new Date().toISOString(), ...r }, 3600, 600);
  } catch (e) { send(res, 502, { error: 'fetch failed', detail: String(e.message || e).slice(0, 200) }); }
}
