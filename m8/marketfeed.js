;(function () {
  'use strict'
  // 公開盤後報表。全部日期用臺北曆日，資料時間以實際交易日為準。
  const api = 'https://openapi.twse.com.tw/v1/'
  const twse = 'https://www.twse.com.tw/rwd/zh/'
  const cache = new Map()
  const next = new Map()
  const positive = n => Number.isFinite(n) && n > 0
  function num(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null
    const s = String(v ?? '').trim()
    if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s)) return null
    const n = Number(s.replace(/,/g, ''))
    return Number.isFinite(n) ? n : null
  }
  function day(value) {
    const s = String(value).replace(/[/-]/g, '')
    if (!/^\d{7,8}$/.test(s)) return 0
    const d = +s + (s.length === 7 ? 19110000 : 0)
    if (d < 20000101 || d > 21001231) return 0
    const a = new Date(Date.UTC(Math.floor(d / 10000), Math.floor(d / 100) % 100 - 1, d % 100))
    return dayOf(a) === d && a.getUTCDay() !== 6 && a.getUTCDay() !== 0 ? d : 0
  }
  const dayOf = t => t.getUTCFullYear()*10000 + (t.getUTCMonth()+1)*100 + t.getUTCDate()
  const prevMonth = ym => ym % 100 === 1 ? ym - 89 : ym - 1
  const month = d => Math.floor(d / 100)
  function valid(r) {
    return [r.o,r.h,r.l,r.c,r.v].every(positive) &&
      r.l <= Math.min(r.o,r.c) && r.h >= Math.max(r.o,r.c)
  }
  function prior(c, diff) {
    const delta = num(diff)
    if (delta === null || !positive(c)) return null // 無比價、除權息等不猜昨收
    const p = Math.round((c - delta) * 1e6) / 1e6
    return positive(p) ? p : null
  }

  // 同網址合併請求，每站錯開；只在本頁記憶體快取，不保存查詢記錄。
  function read(url, historical = false) {
    const now = Date.now()
    const hit = cache.get(url)
    if (hit && hit.expires > now) return hit.promise
    const host = url.startsWith(api) ? api : twse
    const start = Math.max(now, next.get(host) || 0)
    next.set(host, start + (host === api ? 250 : 450))
    const entry = {expires: Infinity}
    entry.promise = (async () => {
      if (start > now) await new Promise(resolve => setTimeout(resolve, start-now))
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 8000)
      try {
        const res = await fetch(url, {signal: controller.signal, credentials: 'omit',
          referrerPolicy: 'no-referrer', redirect: 'error', cache: historical ? 'default' : 'no-cache'})
        if (!res.ok) return null
        const body = await res.json()
        const ok = Array.isArray(body) ? body.length : body?.stat === 'OK' && body.data?.length
        if (!ok) return null
        entry.expires = Date.now() + (historical ? 21600000 : 180000)
        return body
      } catch { return null }
      finally {
        clearTimeout(timer)
        if (entry.expires === Infinity) entry.expires = Date.now() + 30000
      }
    })()
    if (cache.size >= 96) cache.delete(cache.keys().next().value)
    cache.set(url, entry)
    return entry.promise
  }
  function keyed(list, transform) {
    const result = new Map()
    if (Array.isArray(list)) for (const a of list) {
      if (!a) continue
      const r = transform(a)
      if (!r?.d) continue
      if (!result.has(r.d)) result.set(r.d, r)
      else if (JSON.stringify(result.get(r.d)) !== JSON.stringify(r)) return new Map()
    }
    return result
  }
  const asc = (x,y) => x.d - y.d
  // 加權日 K 與成交金額需同日、同收盤，不能因來源更新時間不同而錯位。
  async function indexBars(cut, ym, historical = true) {
    const suffix = '?date=' + ym + '01&response=json'
    const [series, total] = await Promise.all(ym ? [
      read(twse+'TAIEX/MI_5MINS_HIST'+suffix, historical),
      read(twse+'afterTrading/FMTQIK'+suffix, historical)
    ] : [read(api+'indicesReport/MI_5MINS_HIST'), read(api+'exchangeReport/FMTQIK')])
    const amounts = keyed(ym ? total?.data : total, a => ym ?
      {d:day(a[0]),v:num(a[2]),c:num(a[4]),diff:a[5]} :
      {d:day(a.Date),v:num(a.TradeValue),c:num(a.TAIEX),diff:a.Change})
    const prices = keyed(ym ? series?.data : series, a => ym ?
      {d:day(a[0]),o:num(a[1]),h:num(a[2]),l:num(a[3]),c:num(a[4])} :
      {d:day(a.Date),o:num(a.OpeningIndex),h:num(a.HighestIndex),l:num(a.LowestIndex),c:num(a.ClosingIndex)})
    const rows = []
    for (const r of [...prices.values()].sort(asc)) {
      if (r.d > cut || (ym && month(r.d) !== ym)) continue
      const trade = amounts.get(r.d)
      if (!trade || trade.c !== r.c || !positive(trade.v)) break
      const bar = {...r, v:trade.v / 1e8, prev:prior(r.c, trade.diff)}
      if (!valid(bar)) break
      rows.push(bar)
    }
    return rows
  }
  function breadth(list, date) {
    if (!Array.isArray(list) || !date) return {}
    const seen = new Set(), universe = []
    let up = 0, down = 0, flat = 0
    for (const a of list) {
      const s = String(a?.Code ?? '')
      if (!/^[1-9]\d{3}$/.test(s) || s.startsWith('91')) continue
      if (day(a.Date) !== date || seen.has(s)) return {}
      seen.add(s)
      const r = {o:num(a.OpeningPrice),h:num(a.HighestPrice),l:num(a.LowestPrice),
        c:num(a.ClosingPrice),v:num(a.TradeVolume)/1000}
      const p = prior(r.c, a.Change)
      if (!valid(r) || !p || !a.Name) continue
      const change = 100 * (r.c-p) / p
      if (change > 0) up++
      else if (change < 0) down++
      else flat++
      universe.push({s,name:String(a.Name).trim(),c:r.c,change,v:r.v})
    }
    return universe.length >= 850 ? {breadth:{up,down,flat,date}, universe} : {}
  }
  async function index(cut, current) {
    const all = read(api+'exchangeReport/STOCK_DAY_ALL')
    let rows = await indexBars(cut)
    if (!rows.length) rows = await indexBars(cut,current,false)
    let ym = rows.length ? month(rows[0].d) : current
    // 月初或開放資料尚未發佈時，先取前一月。不跨越查詢失敗的歷史月份。
    for (let i=0; rows.length < 61 && i<4; ++i) {
      ym = prevMonth(ym)
      const group = await indexBars(cut,ym)
      if (!group.length) break
      rows = group.concat(rows)
    }
    // 若中間漏掉一個交易日，不能直接相接冒充連續 60 日。
    for (let i=rows.length-1; i>0; --i) {
      if (rows[i].prev == null || Math.abs(rows[i].prev - rows[i-1].c) > 1e-6) {
        rows = rows.slice(i)
        break
      }
    }
    return {rows, ...breadth(await all, rows.at(-1)?.d), source:'臺灣證券交易所 · 加權指數日線'}
  }
  async function stockMonth(symbol, ym, current, cut) {
    const data = await read(twse+'afterTrading/STOCK_DAY?response=json&stockNo='+symbol+'&date='+ym+'01',ym < current)
    if (!data || !String(data.title).split(/\s+/).includes(symbol)) return []
    const byDay = keyed(data.data, a => ({d:day(a[0]),o:num(a[3]),h:num(a[4]),l:num(a[5]),
      c:num(a[6]),v:num(a[1])/1000,prev:prior(num(a[6]),a[7])}))
    return [...byDay.values()].filter(r => r.d <= cut && month(r.d) === ym && valid(r)).sort(asc)
  }
  async function load(symbol, venue = 'tse') {
    const s = String(symbol)
    const now = new Date(Date.now() + 8*3600000)
    const today = dayOf(now), current = month(today)
    const cut = today - (now.getUTCHours()*60 + now.getUTCMinutes() < 810 ? 1 : 0)
    if (s === 'IX0001') return index(cut,current)
    if (venue !== 'tse' || !/^\d{4}$/.test(s)) return {rows:[],source:'暫無可用的公開日線'}
    const prev = prevMonth(current)
    const [latest, older] = await Promise.all([stockMonth(s,current,current,cut),stockMonth(s,prev,current,cut)])
    const extra = !latest.length && older.length ? await stockMonth(s,prevMonth(prev),current,cut) : []
    return {rows:extra.concat(older,latest),source:'臺灣證券交易所 · 上市個股日線'}
  }
  window.MarketFeed = Object.freeze({load})
})()
