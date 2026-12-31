;(() => {
  'use strict'

  const WS = 'wss://api.fugle.tw/marketdata/v1.0/stock/streaming'
  const REST = 'https://api.fugle.tw/marketdata/v1.0/stock/intraday/candles/'
  const QUOTE = 'https://api.fugle.tw/marketdata/v1.0/stock/intraday/quote/'
  const date = ms => new Date(ms + 28800000).toISOString().slice(0, 10)
  const minute = ms => Math.floor((ms + 28800000) / 60000) % 1440
  const valid = s => typeof s === 'string' && /^(?:\d{4,6}[A-Z]?|IX0001|IX0043)$/.test(s)
  const price = n => Number.isFinite(n) && n > 0
  const trading = day => {
    const d = Number(day.replaceAll('-', ''))
    return (window.M8Insight?.sessionOpen?.(d) ?? window.M8Track?.isSession?.(d)) === true
  }
  const stamp = d => d?.lastUpdated || d?.closeTime || d?.lastTrade?.time || d?.total?.time || 0
  const idOK = id => (typeof id === 'string' && id.length > 0) || Number.isSafeInteger(id)

  // 基本方案無市場快照。只在使用者指定候選後使用日內單檔報價。
  // 同頁共用額度，換股、重連或重新建立 feed 不會歸零。每分鐘保留 40 次給其他操作。
  const snapStarts = [], snapMax = 20, snapWindow = 60000, snapFresh = 90000
  let snapUntil = 0, snapBusy = null
  function snapWait(n,now) {
    while(snapStarts.length && now-snapStarts[0]>=snapWindow) snapStarts.shift()
    const need = snapStarts.length + n - snapMax
    const until = Math.max(snapUntil, need>0 ? snapStarts[need-1]+snapWindow : 0)
    return Math.max(0,Math.ceil((until-now)/1000))
  }
  const snapTime = now => minute(now)>=540 && minute(now)<805 && trading(date(now))
  function intradayRow(d,code,day,now) {
    const {s,market}=code
    if(d?.symbol!==s || d.type!=='EQUITY' || d.date!==day || day!==date(now) ||
       d.market!==(market==='TW'?'TSE':'OTC') ||
       String(d.exchange).toUpperCase()!==(market==='TW'?'TWSE':'TPEX')) return null
    if(d.isTrial || d.isClose || d.isDelayedOpen || d.isDelayedClose || d.isLimitDownHalt ||
       d.isLimitUpHalt || d.isHalted || (d.tradingHalt!=null && d.tradingHalt.isHalted!==false)) return null
    // lastPrice、changePercent 可含試撮。只信當日真成交價、成交時間與當日參考價，委託簿更新不能延長有效期。
    const trade=d.lastTrade, t=d.closeTime??trade?.time, px=d.closePrice??trade?.price
    const inDay=u=>Number.isSafeInteger(u)&&u>=1e15&&Math.floor(u/1000)<=now&&date(u/1000)===day
    if(!inDay(t) || (trade?.time!=null && t!==trade.time) ||
       (trade?.price!=null && trade.price!==px) || (trade?.size!=null && !price(trade.size)) ||
       (d.lastTrial?.time!=null && (!inDay(d.lastTrial.time) || d.lastTrial.time>=t)) ||
       (d.lastUpdated!=null && (!inDay(d.lastUpdated) || d.lastUpdated<t)) ||
       (d.tradingHalt?.time!=null && (!inDay(d.tradingHalt.time) || d.tradingHalt.time>t))) return null
    const ms=Math.floor(t/1000), volume=d.total?.tradeVolume
    if(now-ms>=snapFresh || minute(ms)<540 || minute(ms)>=805 ||
       !Number.isSafeInteger(volume) || volume<=0) return null
    const {referencePrice:ref,highPrice:high,lowPrice:low,openPrice:open}=d
    if(![px,ref,high,low,open].every(price) || high<Math.max(px,open) || low>Math.min(px,open)) return null
    const change=(px-ref)/ref*100
    if(!Number.isFinite(change)) return null
    return {s,market,price:px,volume,change,ms,ref,high,low,open}
  }

  // 行情只在這條連線的記憶體中存在。收棒與盤中提示由既有 m8Intra / M8Insight 判讀。
  function make({onAuth = () => {}, onFail = () => {}, onUpdate = () => {}} = {}) {
    let symbol = 'IX0001', secret = '', ws = null, auth = false
    let session = date(Date.now()), opened = 0, heard = 0, lastSent = 0
    let tick, paint, errorTimer, restTimer, abortTimer, pending
    let quoteRequest, quoteTimeout, quoteSince = 0, quoteTried = false
    let tried = false, lastRequest = -Infinity, checkedThrough = 539, lastRepair = -Infinity
    let activeFrom = 0, candleProgress = 0, newestMinute = 0, tradeProgress = 0
    const points = new Map(), wanted = new Map(), channels = new Map(), bars = new Map(), quotes = new Map()

    // 單檔依序請求，僅傳股票代號。無輪詢、背景重試或額外 WebSocket 訂閱。
    let snapJob=null
    function cancelSnapshot() {
      const job=snapJob
      if(!job) return
      snapJob=null
      if(snapBusy===job) snapBusy=null
      job.request?.abort()
      job.wake?.()
    }
    async function snapshot(codes,onRow) {
      const batch=Array.isArray(codes)?codes:[], count=batch.length
      const seen=new Set(), items=[], rows=[]
      for(const item of batch.slice(0,snapMax)){
        const s=item?.s, market=item?.market
        if(typeof s!=='string'||!/^\d{4,6}[A-Z]?$/.test(s)||!['TW','OTC'].includes(market)||seen.has(s)) continue
        seen.add(s)
        items.push({s,market})
      }
      let requested=0
      function result(fail='',include=false) {
        const now=Date.now()
        const out=include?rows.filter(r=>now>=r.ms&&now-r.ms<snapFresh):[]
        const retryAfter=snapWait(items.length,now)
        return {rows:out,fail:fail||(out.length<count?'部分候選缺有效成交或未查詢':''),requested,skipped:count-out.length,retryAfter}
      }
      if(!items.length) return result('未指定有效候選')
      if(!auth||!secret||!ws) return result('富果尚未連線')
      if(typeof fetch!=='function'||typeof AbortController!=='function') return result('瀏覽器無法查詢盤中報價')
      const start=Date.now(), day=date(start)
      if(day!==session||!snapTime(start)) return result('目前非盤中連續交易時段')
      if(snapBusy) return result('盤中查詢進行中')
      if(snapWait(items.length,start)>0) return result('盤中查詢額度待恢復')
      const job=snapJob=snapBusy={}
      const active=()=>snapJob===job&&auth&&!!secret&&!!ws
      const current=()=>active()&&session===day&&date(Date.now())===day&&snapTime(Date.now())
      let fail=''
      try {
        for(const code of items) {
          if(!current()) break
          const wait=(snapStarts.at(-1)??0)+220-Date.now()
          if(wait>0) await new Promise(resolve=>{
            const done=()=>{clearTimeout(timer);job.wake=null;resolve()}
            const timer=setTimeout(done,wait)
            job.wake=done
          })
          if(!current()) break
          const now=Date.now()
          if(now-start>=30000) {fail='本輪查詢逾時';break}
          if(snapWait(1,now)>0) {fail='盤中查詢額度待恢復';break}
          const ctl=job.request=new AbortController()
          const timeout=setTimeout(()=>ctl.abort(),Math.min(6000,30000-(now-start)))
          try {
            snapStarts.push(now)
            requested++
            const response=await fetch(QUOTE+code.s,{method:'GET',mode:'cors',credentials:'omit',
              redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
              signal:ctl.signal,headers:{'X-API-KEY':secret}})
            if(!current()) break
            if(ctl.signal.aborted) {fail='盤中報價逾時';break}
            if(response.redirected) {fail='報價來源異常';break}
            if(response.status===429) {
              snapUntil=Date.now()+snapWindow
              fail='富果查詢次數已達限制'
              break
            }
            if(response.status===401||response.status===403) {fail='富果報價未授權';break}
            if(response.status===404) continue
            if(!response.ok) {fail='富果盤中報價暫不可用';break}
            const body=await response.json()
            if(!current()) break
            if(ctl.signal.aborted) {fail='盤中報價逾時';break}
            const row=intradayRow(body,code,day,Date.now())
            if(row) {
              rows.push(row)
              if(typeof onRow==='function') {
                try { Promise.resolve(onRow({...row})).catch(()=>{}) } catch {}
              }
            }
          } catch {
            fail=ctl.signal.aborted?'盤中報價逾時':'無法取得盤中報價，請檢查網路或跨來源限制'
            break
          } finally {
            clearTimeout(timeout)
            job.request=null
          }
        }
        if(!active()) return result('已取消盤中查詢')
        if(!current()) return result('盤中交易時段已結束')
        return result(fail,true)
      } finally {
        if(snapJob===job) snapJob=null
        if(snapBusy===job) snapBusy=null
      }
    }

    // 只在現有日線不足時補查已選標的，使用同一富果授權，不保存歷史報價。
    let dayRequest=null,dayQueryAt=-Infinity,dayFlight=null
    const dayCache=new Map()
    const historyEnd=ms=>date(ms-(minute(ms)<990?86400000:0))
    async function history(code){
      if(!auth||!secret||code!==symbol||!/^\d{4,6}[A-Z]?$/.test(code)||
         typeof fetch!=='function'||typeof AbortController!=='function')return []
      const now=Date.now(),today=date(now),from=date(now-125*86400000),end=historyEnd(now),k=code+'@'+end
      const saved=dayCache.get(k)
      if(saved&&now>=saved.at&&now-saved.at<900000)return saved.rows.map(r=>({...r}))
      // 同一個股重繪共用在途請求。第二次呼叫不會搶先拿到空結果而遮掉第一次回應。
      if(dayFlight?.key!==k||dayFlight.today!==today){
        dayRequest?.abort()
        const task={key:k,today}
        dayFlight=task
        task.promise=readHistory(code,now,today,from,end,k).finally(()=>{if(dayFlight===task)dayFlight=null})
      }
      const rows=await dayFlight.promise
      return auth&&symbol===code&&today===date(Date.now())&&historyEnd(Date.now())===end?rows.map(r=>({...r})):[]
    }
    async function readHistory(code,now,today,from,end,k){
      const job=dayRequest=new AbortController()
      const current=()=>auth&&symbol===code&&dayRequest===job&&!job.signal.aborted&&
        date(Date.now())===today&&historyEnd(Date.now())===end
      const timeout=setTimeout(()=>job.abort(),10000)
      try{
        const wait=dayQueryAt+1800-now
        if(wait>0)await new Promise(ok=>setTimeout(ok,wait))
        if(!current())return []
        dayQueryAt=Date.now()
        const url='https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/'+code+
          '?from='+from+'&to='+end+'&timeframe=D&sort=asc&adjusted=false&fields=open,high,low,close,volume,change'
        const r=await fetch(url,{method:'GET',mode:'cors',redirect:'error',credentials:'omit',cache:'no-store',
          referrerPolicy:'no-referrer',signal:job.signal,headers:{'X-API-KEY':secret}})
        if(!current()||!r.ok||r.redirected)return []
        const body=await r.json()
        if(!current()||body.symbol!==code||body.timeframe!=='D'||(body.adjusted!=null&&body.adjusted!==false)||
           (body.sort!=null&&body.sort!=='asc')||!Array.isArray(body.data))return []
        let rows=[],gap=false,last=0
        for(const row of body.data){
          if(!/^\d{4}-\d\d-\d\d$/.test(row?.date)||row.date<from||row.date>end||date(Date.parse(row.date+'T00:00:00Z'))!==row.date||!trading(row.date))return []
          const d=+row.date.replaceAll('-','')
          if(d<=last)return []
          last=d
          const {open:o,high:h,low:l,close:c,volume,change}=row
          // 日線缺量仍可分析完整價格，明確零成交或價量矛盾則斷開，不推算未知量比。
          if(![o,h,l,c].every(price)||(volume!=null&&(!Number.isSafeInteger(volume)||volume<=0))||
            h<Math.max(o,c)||l>Math.min(o,c)){gap=true;continue}
          const prev=Number.isFinite(change)&&price(c-change)?c-change:null
          rows.push({d,o,h,l,c,v:volume==null?null:volume/1000,prev,breakBefore:gap||!!rows.length&&prev!=null&&Math.abs(prev-rows.at(-1).c)>.005})
          gap=false
        }
        if(rows.length){if(dayCache.size>=24)dayCache.delete(dayCache.keys().next().value);dayCache.set(k,{at:Date.now(),rows:rows.map(r=>({...r}))})}
        return rows
      }catch{return []}
      finally{clearTimeout(timeout);if(dayRequest===job)dayRequest=null}
    }
    function resetSeries() {
      dayRequest?.abort();dayRequest=null;dayFlight=null
      clearTimeout(quoteTimeout)
      quoteRequest?.abort()
      quoteRequest = null
      quoteSince = 0
      quoteTried = false
      clearTimeout(restTimer)
      clearTimeout(abortTimer)
      restTimer = null
      pending?.abort()
      pending = null
      tried = false
      checkedThrough = 539
      lastRepair = -Infinity
      activeFrom = candleProgress = newestMinute = tradeProgress = 0
      bars.clear(); points.clear()
    }
    function roll() {
      const today = date(Date.now())
      if (session === today) return false
      cancelSnapshot()
      session = today
      dayCache.clear()
      resetSeries()
      quotes.clear()
      for (const v of channels.values()) v.early.length = 0
      return true
    }
    function publish() {
      paint = null
      if (!auth) return
      roll()
      lastSent = Date.now()
      onUpdate({symbol, session, a: quotes.get(symbol) || {}, quotes: new Map(quotes), repairing: !!pending,
        points: [...points.values()], rows: [...bars.values()].sort((x, y) => x.minute - y.minute)})
    }
    function queue() {
      if (auth && paint == null) paint = setTimeout(publish, 100)
    }
    function close() {
      cancelSnapshot()
      const old = ws
      auth = false
      ws = null
      secret = ''
      dayCache.clear()
      clearInterval(tick)
      clearTimeout(paint)
      clearTimeout(errorTimer)
      paint = errorTimer = null
      resetSeries()
      quotes.clear()
      channels.clear()
      if (old) {
        old.onopen = old.onmessage = old.onerror = old.onclose = null
        try { old.close() } catch {}
      }
    }
    function fail(code) {
      close()
      onFail(code)
    }

    // 指數可只有收盤與成交金額。成交金額缺收盤的分鐘不補造點位。
    function candles(d, fillOnly, fromRest = false) {
      if (!symbol || d?.symbol !== symbol || (d.timeframe != null && String(d.timeframe) !== '1')) return
      if (!trading(session) || (Array.isArray(d.data) && d.date && d.date !== session)) return
      const isIndex = symbol.startsWith('IX')
      for (const k of Array.isArray(d.data) ? d.data : [d]) {
        if (!k || k.isTrial || k.isDelayedOpen || k.isDelayedClose || (k.symbol && k.symbol !== symbol)) continue
        if (typeof k.date !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(k.date)) continue
        const ms = Date.parse(k.date)
        if (!price(ms) || ms > Date.now() || date(ms) !== session) continue
        const m = minute(ms)
        if (m < 540 || m > 810 || (!isIndex && m >= 805 && m < 810)) continue
        let {open, high, low, close, volume} = k
        if (!price(close) || !Number.isFinite(volume) || volume < 0 || (!isIndex && volume === 0)) continue
        if (open != null && !price(open)) continue
        if (high != null && (!price(high) || high < Math.max(open ?? close, close))) continue
        if (low != null && (!price(low) || low > Math.min(open ?? close, close))) continue
        const old = bars.get(m)
        // 同股、同分鐘、同收盤及同成交量才可合併欄位，不用後到快照改寫較新成交。
        if (old && !isIndex && volume === old.volume && close === old.close) {
          if (old.open != null && open != null && open !== old.open) continue
          if (old.high != null && high != null && high !== old.high) continue
          if (old.low != null && low != null && low !== old.low) continue
          open ??= old.open
          high ??= old.high
          low ??= old.low
          if (high != null && high < (open ?? close) || low != null && low > (open ?? close)) continue
        } else if (old && (fillOnly || volume < old.volume)) continue
        // 補查有助於補齊舊資料，但不能證明串流還在前進。
        if (!fromRest && (ms > newestMinute || (ms === newestMinute && old && volume > old.volume))) {
          newestMinute = ms
          candleProgress = Math.min(Date.now(), ms + 59999)
        }
        bars.set(m, {minute: m, open, high, low, close, volume, isIndex})
      }
    }

    // 指數頻道只含 index、time，與總表分開合併，避免晚到的總表退回舊點位。
    function market(d, snapshot, tickOnly) {
      if (!symbol || d.symbol !== symbol || !symbol.startsWith('IX') || !trading(session)) return
      const now=Date.now(), px=tickOnly?d.index:d.closePrice
      const t=tickOnly?d.time:(d.closeTime||d.lastUpdated)
      const validTime=x=>Number.isSafeInteger(x)&&x>=1e15&&Math.floor(x/1000)<=now&&date(x/1000)===session
      if(!tickOnly&&(!t||validTime(t))&&d.date===session&&px==null){
        const prev=quotes.get(symbol)||{symbol,date:session}
        for(const k of ['referencePrice','previousClose'])if(!price(prev[k])&&price(d[k]))prev[k]=d[k]
        quotes.set(symbol,prev)
        return
      }
      if (!validTime(t)||!price(px)||(d.date&&d.date!==session)||(!tickOnly&&d.lastUpdated&&!validTime(d.lastUpdated))) return
      const at=Math.floor(t/1000), min=minute(at)
      if(min<540||min>810||d.isTrial||d.isDelayedOpen||d.isDelayedClose)return
      const prev=quotes.get(symbol)||{}, last=prev.closeTime||0
      const newer=t>last||(!snapshot&&t===last&&px===prev.closePrice)
      const merged={...prev,symbol,date:session}
      if(!tickOnly){
        // 晚到的參考資料只補缺欄，不變更較新的日統計或當日有效時間。
        const updated=d.lastUpdated||t
        const fresh=updated>(prev.statsAt||0)||(!snapshot&&updated===prev.statsAt)
        for(const k of ['referencePrice','previousClose','openPrice','highPrice','lowPrice']){
          if(price(d[k])&&(!price(prev[k])||fresh))merged[k]=d[k]
        }
        if(Number.isFinite(d.total?.tradeValue)&&d.total.tradeValue>=0&&(!prev.total||fresh))merged.total={tradeValue:d.total.tradeValue}
        if(fresh)merged.statsAt=updated
        if(t>=last&&d.isClose&&min===810)merged.isClose=true
        if(fresh&&d.tradingHalt)merged.tradingHalt=d.tradingHalt
      }
      if(newer){
        merged.closePrice=px;merged.closeTime=t;merged.lastUpdated=t
        merged.seenHigh=Math.max(prev.seenHigh||0,px)
        merged.seenLow=Math.min(prev.seenLow||Infinity,px)
        if(!merged.isClose)tradeProgress=Math.max(tradeProgress,at)
        // 保留實際收到的每分鐘最後點位供繪圖，不當作已收 K 棒。
        points.set(min,{minute:min,close:px})
      }
      if(price(merged.highPrice))merged.highPrice=Math.max(merged.highPrice,merged.seenHigh,prev.highPrice||0)
      if(price(merged.lowPrice))merged.lowPrice=Math.min(merged.lowPrice,merged.seenLow,prev.lowPrice||Infinity)
      quotes.set(symbol,merged)
    }
    function aggregate(d, snapshot, fromRest = false) {
      const now = Date.now(), t = stamp(d)
      if (t && (!Number.isSafeInteger(t) || t < 1e15 || Math.floor(t / 1000) > now)) return
      if (!t && (price(d.closePrice) || price(d.lastPrice) || price(d.lastTrade?.price))) return
      const day = t ? date(t / 1000) : d.date
      if (day !== session || (d.date && d.date !== day) || !trading(day)) return
      for (const time of [d.closeTime, d.lastTrade?.time]) {
        if (time && (!Number.isSafeInteger(time) || time < 1e15 || Math.floor(time / 1000) > now || date(time / 1000) !== day)) return
      }
      const prev = quotes.get(d.symbol)
      if (prev) {
        // 委託簿、成交與基本欄位各自有時序。新委託不能擋住晚到的有效成交。
        const status = window.M8Insight?.status
        const old = status?.(prev, now), latest = status?.(d, now)
        const staleBook = t < stamp(prev) || (t === stamp(prev) && (snapshot || d.serial < prev.serial))
        const staleTrade = old?.ready && (!latest?.ready || latest.tradeMicros < old.tradeMicros ||
          (latest.tradeMicros === old.tradeMicros && (snapshot || d.serial < prev.serial)))
        const keepBook = staleBook || (snapshot && staleTrade)
        const source = keepBook ? d : prev
        const merged = {...(keepBook ? prev : d)}
        const newerTrade = latest?.ready && !paused(d) && (!old?.ready || latest.tradeMicros > old.tradeMicros)
        const trade = keepBook ? (newerTrade ? d : null) : (staleTrade ? prev : null)
        if (trade) {
          const q = trade === d ? latest : old
          Object.assign(merged, {closePrice:q.price, closeTime:q.tradeMicros,
            lastTrade:trade.lastTrade, total:trade.total})
        }
        for (const k of ['referencePrice','previousClose','openPrice']) {
          if (!price(merged[k]) && price(source[k])) merged[k] = source[k]
        }
        // 日高低保留已知邊界。沒有官方日高低時，不把單筆成交當成全日高低。
        const px = status?.(merged, now)?.price
        if (!paused(source)) {
          if (price(source.highPrice)) merged.highPrice = Math.max(merged.highPrice || 0, source.highPrice)
          if (price(source.lowPrice)) merged.lowPrice = Math.min(merged.lowPrice || Infinity, source.lowPrice)
        }
        if (price(px) && price(merged.highPrice)) merged.highPrice = Math.max(px, merged.highPrice)
        if (price(px) && price(merged.lowPrice)) merged.lowPrice = Math.min(px, merged.lowPrice)
        d = merged
      }
      quotes.set(d.symbol, d)
      if (!fromRest && d.symbol === symbol) {
        const q = window.M8Insight?.status(d, now)
        if (q?.ready && !paused(d)) tradeProgress = Math.max(tradeProgress, q.time)
      }
    }

    const paused = a => a?.tradingHalt?.isHalted || a?.isTrial || a?.isDelayedOpen || a?.isDelayedClose || a?.isClose
    function subscribed(channel) {
      const v = channels.get(channel + '/' + symbol)
      return v?.id != null && !v.leaving
    }
    // 只看當前個股成交或指數點位與分鐘串流。心跳、委託簿或其他標的不延後逾時。
    function stalled(now) {
      const m = minute(now)
      if (!auth || !symbol || !subscribed('aggregates') || !subscribed('candles') ||
          !trading(session) || m < 540 || m >= 805 || paused(quotes.get(symbol))) {
        activeFrom = 0
        return false
      }
      if (!activeFrom) activeFrom = now
      return now - Math.max(activeFrom, tradeProgress) >= 120000 ||
        now - Math.max(activeFrom, candleProgress) >= 120000
    }
    // 第一次補當日快照。往後只檢查已過寬限期的分鐘，同一舊缺格不觸發無止境的查詢。
    function gaps(from, end) {
      for (let m = from; m <= end; ++m) {
        if (!symbol.startsWith('IX') && m >= 805 && m < 810) continue
        const k = bars.get(m)
        if (!k || (!symbol.startsWith('IX') && (k.high == null || k.low == null))) return true
      }
      return false
    }
    // 富果短時間重訂可能不再發快照。只補當前個股一次，原成交時間不變，不代替串流心跳。
    async function repairQuote(now) {
      if (!auth || !symbol || symbol.startsWith('IX') || quoteTried || !subscribed('aggregates') ||
          !trading(session) || minute(now) < 540 || (minute(now) >= 805 && minute(now) < 810) ||
          typeof fetch !== 'function' || typeof AbortController !== 'function') return
      const q = quotes.get(symbol)
      if (window.M8Insight?.status(q, now)?.ok) { quoteTried = true; return }
      if (paused(q)) return
      if (!quoteSince) quoteSince = now
      if (now - quoteSince < 3000 || now - lastRequest < 2500 || restTimer != null) return
      const s = symbol, controller = quoteRequest = new AbortController()
      quoteTried = true
      lastRequest = now
      quoteTimeout = setTimeout(() => controller.abort(), 8500)
      try {
        const response = await fetch(QUOTE + s, {
          method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store',
          referrerPolicy: 'no-referrer', signal: controller.signal, headers: {'X-API-KEY': secret}
        })
        if (!response.ok || response.redirected || controller !== quoteRequest) return
        const d = await response.json()
        if (controller !== quoteRequest || controller.signal.aborted || roll() || s !== symbol ||
            d?.symbol !== s || d.date !== session || !subscribed('aggregates') ||
            window.M8Insight?.status(quotes.get(s), Date.now())?.ok || paused(quotes.get(s))) return
        aggregate(d, true, true)
        queue()
      } catch {
        // 無法確認成交就保留缺報，原有逾時判斷繼續運作。
      } finally {
        if (controller === quoteRequest) {
          clearTimeout(quoteTimeout)
          quoteRequest = null
        }
      }
    }
    function schedule() {
      if (!auth || !symbol || !subscribed('candles') || restTimer != null || pending ||
          !trading(session) || minute(Date.now()) < 541 || typeof fetch !== 'function' ||
          typeof AbortController !== 'function') return
      const sub = channels.get('candles/' + symbol)
      const now = Date.now(), m = minute(now)
      const end = Math.min(810, m - (now % 60000 < 15000 ? 2 : 1))
      if (tried) {
        if (end <= checkedThrough || now - lastRepair < 60000 ||
            m >= 805 || paused(quotes.get(symbol))) return
        if (!gaps(checkedThrough + 1, end)) { checkedThrough = end; return }
      }
      restTimer = setTimeout(async () => {
        restTimer = null
        if (roll() || !auth || sub.leaving || sub.symbol !== symbol || !trading(session)) return
        const first = !tried
        if (!first && (minute(Date.now()) >= 805 || paused(quotes.get(symbol)))) return
        tried = true
        const from = checkedThrough + 1
        checkedThrough = Math.max(checkedThrough, end)
        if (!gaps(from, first ? Math.min(810, minute(Date.now()) - 1) : end)) return
        const controller = pending = new AbortController()
        lastRepair = lastRequest = Date.now()
        queue()
        abortTimer = setTimeout(() => controller.abort(), 8500)
        try {
          const response = await fetch(REST + sub.symbol, {
            method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store',
            referrerPolicy: 'no-referrer', signal: controller.signal, headers: {'X-API-KEY': secret}
          })
          if (!response.ok || response.redirected || pending !== controller) return
          const body = await response.json()
          if (pending !== controller || controller.signal.aborted || roll() || !Array.isArray(body?.data)) return
          candles(body, true, true)
        } catch {
          // 不補造分鐘。持續停更交由獨立的串流檢查處理。
        } finally {
          if (pending === controller) {
            clearTimeout(abortTimer)
            pending = null
            queue()
          }
        }
      }, Math.max(1500, lastRequest + 2500 - Date.now()))
    }

    function send(event, data) {
      try { ws.send(JSON.stringify({event, data})) }
      catch { fail('offline'); return false }
      return true
    }
    function sync() {
      if (!auth) return
      // 訂閱額度以頻道計。退訂確認前不搶先加訂，包含剛送出仍在等 id 的標的。
      let waiting = false
      for (const [key, v] of channels) {
        if (wanted.has(key) && !v.leaving) continue
        waiting = true
        if (v.id != null && !v.leaving) {
          v.leaving = true
          v.since = Date.now()
          if (!send('unsubscribe', {id: v.id})) return
        }
      }
      if (waiting) return
      for (const [key, data] of wanted) {
        if (channels.has(key)) continue
        channels.set(key, {...data, since: Date.now(), early: []})
        if (!send('subscribe', data)) return
      }
      schedule()
    }
    function select(next = 'IX0001', others = []) {
      if (next !== null && !valid(next)) return fail('format')
      roll()
      if (next !== symbol) {cancelSnapshot();resetSeries()}
      symbol = next
      wanted.clear()
      const add = (channel, code) => {
        if (valid(code) && wanted.size < 5) wanted.set(channel + '/' + code, {channel, symbol: code})
      }
      if (symbol) {
        add('aggregates', symbol)
        add('candles', symbol)
        if(symbol.startsWith('IX')) add('indices',symbol)
      }
      if (Array.isArray(others)) for (const code of others) add('aggregates', code)
      for (const code of quotes.keys()) if (!wanted.has('aggregates/' + code)) quotes.delete(code)
      sync()
      queue()
    }
    function packet(m) {
      const d = m.data
      if (!valid(d?.symbol)) return
      const key = m.channel + '/' + d.symbol
      const sub = channels.get(key)
      if (!sub || sub.leaving || !wanted.has(key) || !idOK(m.id)) return
      if (sub.id == null) {
        // data 可早於 subscribed，先留在本次請求內，等確認 id 再使用。
        if (sub.early.length === 256) sub.early.shift()
        sub.early.push(m)
        return
      }
      if (sub.id !== m.id) return
      if ((m.channel === 'aggregates'||m.channel === 'indices') && d.symbol.startsWith('IX')) {
        market(d, m.event==='snapshot', m.channel==='indices')
      } else if (m.channel === 'aggregates') aggregate(d, m.event === 'snapshot')
      if (m.channel === 'candles') candles(d, m.event === 'snapshot')
      queue()
    }
    function receive(m) {
      if (!m || typeof m.event !== 'string') return fail('format')
      if (m.event === 'error') {
        const code = Number(m.code ?? m.data?.code)
        if (code === 1001 || (code === 1003 && /maximum number of connections/i.test(m.data?.message))) return fail('limit')
        if (code === 1000 || code === 1002) return fail('auth')
        if (code === 1004) return fail('timeout')
        return fail(code === 1003 ? 'format' : 'offline')
      }
      if (m.event === 'authenticated' && !auth) {
        auth = true
        onAuth()
        sync()
        queue()
        return
      }
      if (!auth) return
      if (m.event === 'subscribed' || m.event === 'unsubscribed') {
        for (const ack of Array.isArray(m.data) ? m.data : [m.data]) {
          if (!idOK(ack?.id)) return fail('format')
          if (m.event === 'unsubscribed') {
            for (const [key, v] of channels) if (v.leaving && v.id === ack.id) channels.delete(key)
            continue
          }
          const v = channels.get(ack.channel + '/' + ack.symbol)
          if (!v || v.leaving || v.id != null) continue
          v.id = ack.id
          for (const saved of v.early.splice(0)) packet(saved)
        }
        sync()
        if (auth && stalled(Date.now())) return fail('stale')
      } else if (m.event === 'snapshot' || m.event === 'data') packet(m)
    }
    function connect(value) {
      if (ws) return
      if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) return fail('auth')
      secret = value.trim()
      session = date(Date.now())
      opened = heard = Date.now()
      let socket
      try { socket = ws = new WebSocket(WS) } catch { return fail('offline') }
      socket.onopen = () => { if (ws === socket) send('auth', {apikey: secret}) }
      socket.onclose = e => {
        if (ws === socket) fail(e.code === 1013 ? 'limit' : /auth/i.test(e.reason || '') ? 'auth' : 'offline')
      }
      socket.onerror = () => {
        if (ws === socket && errorTimer == null) errorTimer = setTimeout(() => {
          if (ws === socket) fail('offline')
        }, 500)
      }
      socket.onmessage = e => {
        if (ws !== socket) return
        heard = Date.now()
        if (roll()) queue()
        let m
        try { m = JSON.parse(e.data) } catch { return fail('format') }
        receive(m)
      }
      tick = setInterval(() => {
        if (ws !== socket) return
        const now = Date.now()
        if ((!auth && now - opened >= 15000) || now - heard >= 68000) return fail('timeout')
        for (const v of channels.values()) {
          if ((v.id == null || v.leaving) && now - v.since >= 18000) return fail('timeout')
        }
        if (roll() || now - lastSent >= 4000) queue()
        if (stalled(now)) return fail('stale')
        schedule()
        repairQuote(now)
      }, 1000)
    }
    select()
    return Object.freeze({connect, select, close, history, snapshot, cancelSnapshot})
  }
  window.M8Feed = Object.freeze({make})
})()
