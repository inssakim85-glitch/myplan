// 신규상장 종목 상세 지표: /api/ipodetail?no=38번호[&name=&listDate=&code=&ohlc=1&dart=1]
// 38커뮤니케이션 상세(경쟁률·확약·유통가능물량) + 네이버 상장일 시세 + Open DART 증권발행실적보고서(배정 후 확약)
import { send } from './_util.js';
import { get38, parseDetail38, dayOHLC, dartAllot } from './_ipodata.js';

export default async function handler(req, res) {
  const q = req.query || {};
  const no = String(q.no || '').replace(/\D/g, '');
  try {
    let d = {};
    if (no) {
      const html = await get38(`/html/fund/?o=v&no=${no}`, 'https://www.38.co.kr/html/fund/index.htm?o=nw');
      if (!html || html.length < 2000) throw new Error('상세 페이지가 비어 있습니다 (잠시 후 다시 시도)');
      d = parseDetail38(html);
    }
    const name = q.name || d.name || '';
    const code = (q.code || d.code || '').toUpperCase();
    const listDate = q.listDate || d.listDate || '';
    const out = { no, name, ...d, code: code || d.code || null, listDate: listDate || d.listDate || null };
    if (q.ohlc === '1' && code && listDate && listDate <= new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)) {
      out.ohlc = await dayOHLC(code, listDate);
    }
    if (q.dart === '1' && name) {
      try { out.dart = await dartAllot({ name, code, listDate, debug: q.debug === '1' }); } catch (e) { out.dart = { error: String(e.message || e) }; }
    }
    const listed = out.ohlc && out.ohlc.high;
    send(res, 200, out, listed ? 86400 : 1800, listed ? 604800 : 3600);
  } catch (e) {
    send(res, 502, { error: '상세 정보를 가져오지 못했습니다', detail: String(e.message || e) });
  }
}
