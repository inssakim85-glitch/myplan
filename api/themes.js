// 네이버 증권 테마별 시세: /api/themes  (주도 테마 판단용, 1시간 캐시)
import { naverThemes } from './_ipodata.js';
import { send } from './_util.js';
export default async function handler(req, res) {
  try {
    const r = await naverThemes(+req.query.pages || 4);
    if (!r.n) return send(res, 502, { error: 'no themes parsed' });
    send(res, 200, { at: new Date().toISOString(), ...r }, 3600, 600);
  } catch (e) { send(res, 502, { error: 'fetch failed', detail: String(e.message || e).slice(0, 200) }); }
}
