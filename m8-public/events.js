;(() => {
  'use strict'
  // 只解析已公開的兩市報表。網址不接收外部輸入，網路與快取政策由呼叫端的 get 管理。
  const twNews = 'https://openapi.twse.com.tw/v1/opendata/t187ap04_L'
  const otNews = 'https://mopsfin.twse.com.tw/opendata/t187ap04_O.csv'
  const otc = 'https://www.tpex.org.tw/openapi/v1/'
  const twDaily = d => 'https://www.twse.com.tw/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999&date=' + d
  const otDaily = d => 'https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=' +
    String(d).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1%2F$2%2F$3') + '&type=Daily&sect=EW&response=json'

  const plain = x => String(x ?? '').trim()
  const stock = s => /^[1-9]\d{3}$/.test(s)
  function date(x) {
    const a = /^(\d{3,4})(?:[-/年]?)(\d\d)(?:[-/月]?)(\d\d)日?$/.exec(plain(x))
    if (!a) return null
    const year = +a[1] + (a[1].length === 3 ? 1911 : 0), n = year * 10000 + +a[2] * 100 + +a[3]
    if (year < 1990 || year > 2200) return null
    return +new Date(Date.UTC(year, +a[2] - 1, +a[3])).toISOString().slice(0, 10).replaceAll('-', '') === n ? n : null
  }
  function time(x) {
    const v = plain(x).replace(/^(\d{1,2}):(\d{2}):(\d{2})$/, '$1$2$3')
    return /^\d{1,6}$/.test(v) && +v < 240000 && +v % 100 < 60 && Math.trunc(+v / 100) % 100 < 60 ? +v : null
  }
  function shares(x) {
    const v = plain(x).replace(/^[−－]/, '-')
    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(v)) return null
    const n = Number(v.replaceAll(',', ''))
    return Number.isSafeInteger(n) ? n : null
  }
  const lots = n => n == null ? null : n / 1000

  // 三大法人合計採外陸資（不含外資自營商）、投信、自營商合計。不把缺欄當成零。
  function institution(s, day, total, foreign, trust, dealer) {
    const [a,b,c,d] = [total,foreign,trust,dealer].map(shares)
    const mismatch = [a,b,c,d].every(Number.isFinite) && a !== b + c + d
    return {s,day,corp:lots(a),foreign:mismatch?null:lots(b),trust:mismatch?null:lots(c),dealer:mismatch?null:lots(d)}
  }
  function daily(j, market, day) {
    const tw = market === 'TW', t = tw ? j : j?.tables?.[0]
    if (plain(j?.stat).toLowerCase() !== 'ok' || date(j.date) !== day ||
        !Array.isArray(t?.fields) || !Array.isArray(t.data) ||
        (t.totalCount != null && shares(t.totalCount) !== t.data.length)) return []
    const names = t.fields.map(f => plain(f).replaceAll('（','(').replaceAll('）',')').replace(/\s/g,''))
    let idx
    if (tw) {
      idx = ['證券代號','三大法人買賣超股數','外陸資買賣超股數(不含外資自營商)','投信買賣超股數','自營商買賣超股數'].map(n=>names.indexOf(n))
      if (idx[0] < 0 || idx[1] < 0) return []
    } else {
      // 櫃買日報的數欄同名，先確認表頭格式。第 5 欄排除外資自營商，第 23 欄為自營商合計。
      if ((t.date && date(t.date) !== day) || names.length !== 24 || names[0] !== '代號' ||
          names[23] !== '三大法人買賣超股數合計' || ![4,7,10,13,16,19,22].every(i => names[i] === '買賣超股數')) return []
      idx = [0,23,4,13,22]
    }
    const seen = new Set(), rows = []
    for (const r of t.data) {
      if (!Array.isArray(r)) return []
      const s = plain(r[idx[0]])
      if (!stock(s)) continue
      if (seen.has(s)) return []
      seen.add(s)
      rows.push(institution(s, day, ...idx.slice(1).map(i => i < 0 ? null : r[i])))
    }
    return rows
  }
  function latestOTC(data) {
    if (!Array.isArray(data)) return []
    const seen = new Set(), rows = []
    let day = null
    for (const r of data) {
      const d = date(r?.Date), s = plain(r?.SecuritiesCompanyCode)
      if (!d || (day && d !== day)) return []
      day = d
      if (!stock(s)) continue
      if (seen.has(s)) return []
      seen.add(s)
      rows.push(institution(s,d,r.TotalDifference,
        r['Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Difference'],
        r['SecuritiesInvestmentTrustCompanies-Difference'],r['Dealers-Difference']))
    }
    return rows
  }

  // 公開資訊觀測站 CSV 內文可含換行、逗點及成對雙引號。殘缺列或截斷回應不作無公告的證據。
  function csv(text) {
    if (typeof text !== 'string') return []
    const raw = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n'
    const data = []
    let quoted = false, end = false, field = '', row = [], headers
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i]
      if (quoted) {
        if (c !== '"') field += c
        else if (raw[i + 1] === '"') { field += '"'; i++ }
        else { quoted = false; end = true }
      } else if (c === ',' || c === '\n') {
        row.push(field)
        field = ''
        end = false
        if (c !== '\n') continue
        if (row.length === 1 && !row[0].trim()) { row = []; continue }
        if (!headers) headers = row.map(plain)
        else {
          if (row.length !== headers.length) return []
          const r = {}
          for (const key of ['出表日期','發言日期','發言時間','公司代號','主旨']) r[key] = row[headers.indexOf(key)]
          data.push(r)
        }
        row = []
      } else if (c === '"' && !field && !end) quoted = true
      else if (end || c === '"') return []
      else field += c
    }
    return quoted ? [] : data
  }
  function news(data, source, market, asof, clock) {
    if (!Array.isArray(data) || !data.length) return null
    const days = new Set(), rows = [], seen = new Set()
    let published = null
    for (const r of data) {
      const print = date(r?.出表日期 ?? r?.Date), day = date(r?.發言日期), at = time(r?.發言時間)
      const s = plain(r?.公司代號 ?? r?.SecuritiesCompanyCode)
      const title = plain(r?.['主旨 '] ?? r?.主旨).replace(/\s+/g,' ')
      if (!print || !day || !s || at == null || !title || print > asof || day > print ||
          (published != null && published !== print)) return null
      published = print
      // 當日未結束只能證明已發言，不能證明其他股票今天沒有公告。
      if (day < asof) days.add(day)
      if (!stock(s) || (day === asof && at > clock)) continue
      const id = [s,day,at,title].join('/')
      if (seen.has(id)) continue
      seen.add(id)
      rows.push({s,day,time:at,title})
    }
    if (!rows.length) return null
    rows.sort((a,b)=>b.day-a.day || b.time-a.time || a.s.localeCompare(b.s))
    return {source,market,kind:'news',days:[...days].sort((a,b)=>b-a),published,rows}
  }
  async function load({get, asof, tradeDay, previousTradeDay, clock, markets = ['TW','OTC']} = {}) {
    if (typeof get !== 'function' || date(asof) !== asof || date(tradeDay) !== tradeDay ||
        !Number.isInteger(asof) || !Number.isInteger(tradeDay) || tradeDay > asof || !Array.isArray(markets)) return []
    const targets = [tradeDay]
    if (Number.isInteger(previousTradeDay) && date(previousTradeDay) === previousTradeDay && previousTradeDay < tradeDay)
      targets.push(previousTradeDay)
    const read = async fn => { try {return await fn()} catch {return null} }
    const jobs = []
    for (const market of ['TW','OTC']) {
      if (!markets.includes(market)) continue
      const tw = market === 'TW'
      jobs.push(read(async()=>{
        const data = await Promise.all(targets.map(d => read(async()=>daily(await get(tw ? twDaily(d) : otDaily(d)),market,d))))
        let usedLatest = false
        if (!tw && data.some(a=>!a?.some(r=>r.corp!=null))) {
          const fallback = await read(async()=>latestOTC(await get(otc + 'tpex_3insti_daily_trading')))
          const i = targets.indexOf(fallback?.[0]?.day)
          if (i >= 0 && !data[i]?.some(r=>r.corp!=null) && fallback.some(r=>r.corp!=null)) {
            data[i] = fallback
            usedLatest = true
          }
        }
        const ok = data.filter(a=>a?.some(r=>r.corp!=null))
        const source = tw ? '證交所 T86 三大法人買賣超' : '櫃買中心三大法人買賣明細' + (usedLatest?'（含 OpenAPI）':'')
        return ok.length ? {source,market,kind:'corp',days:ok.map(a=>a[0].day),published:null,rows:ok.flat()} : null
      }))
      if (!Number.isInteger(clock) || time(clock) == null) continue
      if (tw) jobs.push(read(async()=>news(await get(twNews),'證交所上市公司每日重大訊息',market,asof,clock)))
      else jobs.push(read(async()=>{
        const main = await read(async()=>news(csv(await get(otNews,'text')),'公開資訊觀測站上櫃公司每日重大訊息',market,asof,clock))
        if (main?.days.includes(tradeDay)) return main
        const alt = await read(async()=>news(await get(otc+'mopsfin_t187ap04_O'),'櫃買中心上櫃公司每日重大訊息',market,asof,clock))
        return !main || alt?.published > main.published ? alt : main
      }))
    }
    return (await Promise.all(jobs)).filter(Boolean)
  }
  globalThis.M8Events = Object.freeze({load})
})()
