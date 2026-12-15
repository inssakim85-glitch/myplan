// 과거 신규상장 목록: /api/ipohist?page=N  (38커뮤니케이션 신규상장, 페이지당 20개)
import { send } from './_util.js';
import { get38, parseNwPage } from './_ipodata.js';

export default async function handler(req, res) {
  try {
    const page = Math.max(1, Math.min(40, parseInt(req.query.page, 10) || 1));
    const html = await get38(`/html/fund/index.htm?o=nw&page=${page}`);
    const rows = parseNwPage(html);
    send(res, 200, { page, rows }, 3600, 21600);
  } catch (e) {
    send(res, 502, { error: '신규상장 목록을 가져오지 못했습니다', detail: String(e.message || e) });
  }
}
