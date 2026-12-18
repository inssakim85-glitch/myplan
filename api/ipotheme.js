// 종목 테마(DART 증권신고서·투자설명서 키워드): /api/ipotheme?name=&code=&listDate=   (7일 캐시)
import { dartThemes } from './_ipodata.js';
import { send } from './_util.js';
export default async function handler(req, res) {
  const { name, code, listDate } = req.query;
  if (!name) return send(res, 400, { error: 'name required' });
  try {
    const r = await dartThemes({ name: String(name), code: code ? String(code) : '', listDate: listDate ? String(listDate) : '' });
    send(res, r.error ? 404 : 200, r, r.error ? 600 : 7 * 86400);
  } catch (e) { send(res, 502, { error: 'fetch failed', detail: String(e.message || e).slice(0, 200) }); }
}
