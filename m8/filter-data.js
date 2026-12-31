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
    function row(st, quote, item, date) {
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
        result.filterRows = result.list.map(q => row(st, q, sameDay.get(q.s), result.date))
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
