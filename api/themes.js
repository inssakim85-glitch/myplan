// 네이버 증권 테마별 시세: /api/themes  (주도 테마 판단용, 1시간 캐시)
import { naverThemes } from './_ipodata.js';
import { send } from './_util.js';
export default async function handler(req, res) {
  try {
    if (req.query.debug) { // 점검용: 네이버 페이지 일부 확인 (네이버 도메인만)
      const { fetchText } = await import('./_util.js');
      const u = String(req.query.u || 'https://finance.naver.com/sise/theme.naver?&page=1');
      if (!/^https:\/\/([a-z0-9-]+\.)*(naver\.com|pstatic\.net)\//.test(u)) return send(res, 400, { error: 'naver only' });
      const h = await fetchText(u, { encoding: req.query.enc || 'utf-8', headers: { Referer: 'https://finance.naver.com/' }, timeout: 8000 });
      const q = String(req.query.q || 'theme'); const idx = []; let k = -1; while ((k = h.indexOf(q, k + 1)) >= 0 && idx.length < 12) idx.push(k);
      return send(res, 200, { len: h.length, idx, snips: idx.slice(0, +req.query.n || 6).map((i) => h.slice(Math.max(0, i - 150), i + 250)) });
    }
    const r = await naverThemes(+req.query.pages || 8);
    if (!r.n) return send(res, 502, { error: 'no themes parsed' });
    send(res, 200, { at: new Date().toISOString(), ...r }, 3600, 600);
  } catch (e) { send(res, 502, { error: 'fetch failed', detail: String(e.message || e).slice(0, 200) }); }
}
