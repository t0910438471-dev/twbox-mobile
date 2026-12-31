;(() => {
  'use strict'

  // 整個函式會被序列化附在既有裝置 Worker 末端，不依賴網頁閉包、儲存空間或網路。
  function attachFilterData() {
    'use strict'
    const snapshot = self.m8Snapshot
    if (typeof snapshot !== 'function' || snapshot.withFilterRows) return
    const finite = Number.isFinite
    const pos = v => finite(v) && v > 0
    const bit = v => v === 0 || v === false ? 0 : v === 1 || v === true ? 1 : null

    // 延用原 KD 的九日 RSV 與 1/3 平滑。技術資料中斷時從 50 重新起算。
    function crossedKD(bars) {
      let k = 50, d = 50, count = 0, crossed = false
      for (let i = 20; i < bars.length; i++) {
        const x = bars[i]
        let high = -Infinity, low = Infinity
        if (x?.features && pos(x.c)) {
          for (let j = i; j > i - 9; j--) {
            const b = bars[j]
            if (!pos(b?.h) || !pos(b.l) || b.h < b.l) { high = -Infinity; break }
            high = Math.max(high, b.h)
            low = Math.min(low, b.l)
          }
        }
        if (!finite(high)) { k = d = 50; count = 0; continue }
        const below = k <= d
        k = (k * 2 + 100 * (x.c - low) / (high - low || 1)) / 3
        d = (2 * d + k) / 3
        crossed = below && k > d
        ++count
      }
      return count >= 9 ? +crossed : null
    }
    function atr(bars) {
      let total = 0
      for (let i = bars.length - 1; i >= bars.length - 14; --i) {
        const b = bars[i], prev = bars[i - 1]?.c
        if (!pos(prev) || !pos(b?.l) || !pos(b.h) || b.h < b.l) return null
        total += Math.max(b.h - b.l, Math.abs(b.h - prev), Math.abs(b.l - prev))
      }
      return total / 14 / bars.at(-1).c * 100
    }
    // 與既有篩選共用同一份逐檔序列。市場排名只在當天兩市都核對完整時產生。
    function scenarios(st, scan, result, quotes) {
      const m = st.market, date = result.date, dates = m.dates, t = dates.length - 1
      if (t < 20 || !Number.isInteger(date) || dates[t]?.[0] !== date) return
      for (let i = Math.max(t - 60, 0); i <= t; i++) {
        const p = dates[i]
        if (!Number.isInteger(p?.[0]) || !pos(p[1]) || (i && p[0] <= dates[i-1][0])) return
      }
      const pct = (x,y) => (x / y - 1) * 100
      const market = t >= 60 ? pct(dates[t][1],dates[t-60][1]) : null
      const market20 = pct(dates[t][1],dates[t-20][1])
      const tri = {date,market,universe:null,rows:{},ranges:{}}, rank = [], seen = new Set()
      let complete = market !== null && scan.complete === true && scan.date === date &&
        result.catalog?.complete === true && result.catalog.asof === date &&
        m.audit?.兩市?.[date] === true && m.audit?.增量?.[date] === result.list.length &&
        quotes.size === result.list.length && scan.list.length === m.codes?.length
      let tw = 0, otc = 0

      function add(q,a) {
        const {s} = q, x = a?.at(-1), src = quotes.get(s)
        if (!/^\d{4}$/.test(s) || seen.has(s) || !src || !pos(q.c) || src.c !== q.c ||
            x?.s !== s || x.d !== date || x.t !== t || x.raw !== q.c || x.v !== src.v ||
            a.length < Math.min(61,st.rows?.[s]?.length || 0)) { complete = false; return }
        seen.add(s)
        if (q.market === 'TW') tw++
        else if (q.market === 'OTC') otc++
        else complete = false

        // 連續性由市場索引與還原價格共同檢查，缺報不以前收代填。
        let n = 0
        for (let i = a.length-1; i >= 0 && n < 61; i--) {
          const b = a[i]
          if (!b || !Number.isInteger(b.t) || dates[b.t]?.[0] !== b.d ||
              !pos(b.c) || !pos(b.l) || !pos(b.h) || b.h < b.c || b.l > b.c ||
              !pos(b.v) || !Number.isSafeInteger(b.v) || !pos(b.f) || !pos(b.raw) ||
              Math.abs(b.c*b.f-b.raw) > 1e-6) { complete = false; return }
          if (b.t !== t-n || (n && Math.abs(a[i+1].c/b.c-1) > .115)) break
          n++
        }
        if (n < 21) return
        const bars = a.slice(-21)
        let hi = -Infinity, lo = Infinity, sum = 0, cash = 0, tr = 0
        for (let j = 0; j < 20; j++) {
          const b = bars[j], y = bars[j+1]
          hi = Math.max(hi,b.c); lo = Math.min(lo,b.c); sum += b.v
          cash += Math.round(y.raw*100)*y.v
          if (j >= 6) tr += (Math.max(y.h,b.c)-Math.min(y.l,b.c))/b.c
        }
        const amount = Math.round(x.raw*100)*x.v, r20 = pct(x.c,bars[0].c)
        // 點位與價格皆換回本日元。寬度看含今日的 21 筆收盤，前緣排除今日。
        const edge = p => pos(p?.price) && Number.isInteger(p.on) && p.on < p.confirm &&
          Number.isInteger(p.confirm) && p.confirm <= date ? p.price*x.f : null
        const row = tri.rows[s] = {
          date,c:x.raw,high:edge(x.H),low:edge(x.L),vol:x.v*20/sum,amount:amount/1e10,
          rank:null,hot:null,atr:tr*100/14,width:pct(Math.max(hi,x.c),Math.min(lo,x.c)),r20,
          clv:x.h === x.l ? 50 : 100*(x.c-x.l)/(x.h-x.l),r1:pct(x.c,bars[19].c),
          rs:r20-market20,top:hi*x.f,bottom:lo*x.f
        }
        if (n < 61) return
        // 用當下已確認的上下緣覆核近 21 根日線。單日兩側皆觸及不推斷先後。
        if (row.high > row.low && row.low > 0) {
          let turns=0,inside=0,last=0
          const w=(row.high-row.low)*.2,upper=row.high-w,lower=row.low+w
          for (const bar of bars) {
            const c=bar.c*x.f
            if (c<row.low-1e-8 || c>row.high+1e-8)continue
            inside++
            const top=bar.h*x.f>=upper-1e-8, bottom=bar.l*x.f<=lower+1e-8
            if (top===bottom)continue
            const side=top?1:-1
            if (last&&side!==last)turns++
            last=side
          }
          tri.ranges[s]={turns,inside}
        }
        if (!Number.isSafeInteger(cash) || !Number.isSafeInteger(sum)) { complete = false; return }
        rank.push({s,row,cash,active:amount >= 5e9 && x.v*40 >= sum*3})
      }
      return {
        add(q,a) { try { add(q,a) } catch { complete = false } },
        finish() {
          if (complete && seen.size === quotes.size && tw && otc) {
            rank.sort((a,b)=>b.cash-a.cash || (a.s < b.s ? -1 : 1))
            tri.universe = rank.length
            const cap = Math.ceil(rank.length/5)
            rank.forEach(({row,active},i)=>{ row.rank = i+1; row.hot = i < cap && active })
          }
          return tri
        }
      }
    }
    function row(st, quote, item, date, extra) {
      const s = quote.s
      const out = {
        s, price: pos(quote.c) ? quote.c : null,
        change: finite(item?.change) ? item.change : finite(quote.change) ? quote.change : null,
        volume: pos(item?.v) ? item.v / 1000 : null,
        br: null, fake: null, newhi: null, bull: null, macd: null, kd: null,
        hold: null, box: null, vol: null, rs: null, rsi: null, atr: null
      }
      try {
        const bars = self.m8Series(st, s)
        extra?.add(quote,bars)
        const x = bars?.at(-1), y = bars?.at(-2)
        if (!x || x.d !== date || (x.s != null && x.s !== s) ||
            !pos(x.c) || (pos(x.raw) && x.raw !== out.price)) return out
        if (finite(x.r)) out.change = x.r * 100
        if (pos(x.v)) out.volume = x.v / 1000
        const h = x.H?.price, l = x.L?.price
        if (typeof x.sig === 'string') {
          out.fake = +(x.sig === '假突破')
          if (pos(h) && pos(l)) out.br = +x.sig.includes('B')
        }
        if (pos(l) && pos(x.l)) out.hold = +(x.l <= l * 1.01 && x.c >= l)
        if (finite(x.ratio)) out.vol = x.ratio
        if (finite(x.rs)) out.rs = x.rs * 100
        if (finite(x.rsi)) out.rsi = x.rsi
        if (bars.length < 21 || !x.features) return out
        // 僅回傳計算盤中暫估需要的統計量，不影響既有訊號或權重。
        const prior=bars.slice(-20),scale=x.f
        if(pos(scale)&&prior.every((b,i)=>pos(b.v)&&pos(b.c)&&pos(b.h)&&b.t===x.t-19+i)){
          const sum=n=>prior.slice(-n).reduce((s,b)=>s+b.c*scale,0)
          let gain=0,loss=0
          for(let j=7;j<20;j++){
            const diff=(prior[j].c-prior[j-1].c)*scale
            gain+=Math.max(diff,0);loss+=Math.max(-diff,0)
          }
          out.seed={avg:prior.reduce((s,b)=>s+b.v,0)/20000,
            top:pos(h)?h*scale:null,bottom:pos(l)?l*scale:null,max:Math.max(...prior.map(b=>b.h))*scale,
            sum4:sum(4),sum19:sum(19),gain,loss}
        }
        out.newhi = bit(x.features[0])
        out.bull = bit(x.features[3])
        if ([x.dif, x.dea, y?.dif, y?.dea].every(finite)) out.macd = +(x.dif > x.dea && y.dif <= y.dea)
        if (pos(x.high) && pos(x.low) && x.high >= x.low)
          out.box = +(x.high / x.low <= 1.1 && x.c >= x.low && x.c <= x.high)
        out.atr = atr(bars)
        out.kd = crossedKD(bars)
      } catch {
        // 單檔資料不足不影響已驗證的快照，也不把未知條件當成未通過。
      }
      return out
    }
    function withFilters(st, scan, now) {
      const result = snapshot.apply(this, arguments)
      try {
        const sameDay = new Map()
        for (const q of scan.list) if (q.d === result.date) sameDay.set(q.s, q)
        let extra
        try { extra = scenarios(st,scan,result,sameDay) } catch {}
        result.filterRows = result.list.map(q => row(st,q,sameDay.get(q.s),result.date,extra))
        if (extra) result.tri = extra.finish()
      } catch {
        // 附加篩選失敗時仍傳回原快照，原有掃描錯誤則照常拋出。
      }
      return result
    }
    withFilters.withFilterRows = true
    self.m8Snapshot = withFilters
  }

  window.M8Filters = Object.assign(window.M8Filters || {}, {attachFilterData})
})()
