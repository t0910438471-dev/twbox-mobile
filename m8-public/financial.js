// M8.29.5　交易所／櫃買中心財務彙總。只解析傳入 get 的官方資料，無網路或儲存相依。
// 出表日期是這份彙總的可用日，並非個別公司的首次公告時間。EPS 是截至該季的財報累計數。
;(() => {
  'use strict'
  const sources = {
    TW:{base:'https://openapi.twse.com.tw/v1/opendata/', suffix:'L', name:'證交所'},
    OTC:{base:'https://www.tpex.org.tw/openapi/v1/mopsfin_', suffix:'O', name:'櫃買中心'}
  }
  const kinds=['ci','basi','bd','fh','ins','mim']
  const clean=x=>String(x??'').normalize('NFKC').trim()
  const year=s=>/^\d{4}$/.test(s)?+s:/^\d{2,3}$/.test(s)?1911+(+s):0
  const validYear=y=>y>=1912&&y<=9999
  function date(v){
    const t=clean(v)
    const match=/^(\d{3,4})(\d\d)(\d\d)$/.exec(t)||/^(\d{2,4})[./年-](\d{1,2})[./月-](\d{1,2})日?$/.exec(t)
    if(!match)return 0
    const y=year(match[1]),m=+match[2],d=+match[3]
    if(!validYear(y)||!(m>=1&&m<=12&&d>=1&&d<=31)||new Date(Date.UTC(y,m-1,d)).getUTCDate()!==d)return 0
    return y*10000+m*100+d
  }
  function number(v){
    if(typeof v==='number')return Number.isFinite(v)?v:null
    if(typeof v!=='string')return null
    let s=clean(v).replace(/−/g,'-').replace(/\s*%$/,'')
    if(/^\(.*\)$/.test(s))s='-'+s.slice(1,-1).trim()
    if(!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(s))return null
    const value=Number(s.replaceAll(',',''))
    return Number.isFinite(value)?value:null
  }
  function parse(r,asof,kind){
    if(!r||typeof r!=='object')return null
    const s=clean(r.公司代號??r.SecuritiesCompanyCode), day=date(r.出表日期??r.Date)
    if(!/^[1-9]\d{3}$/.test(s)||!day||day>asof)return null
    // 僅收已結束的月或季，且不得將日後出表數字回填至較早的分析日。
    const ym=Math.floor(day/100)
    if(kind==='revenue'){
      const text=clean(r.資料年月)
      const p=/^(\d{3,4})(\d\d)$/.exec(text)||/^(\d{2,4})[./年-](\d{1,2})月?$/.exec(text)
      if(!p)return null
      const y=year(p[1]), m=Number(p[2])
      if(!validYear(y)||m<1||m>12||y*100+m>=ym)return null
      // 彙總表單位為千元。兩個百分比欄位直接沿用官方數字，不把空白或零分母推成零。
      const v=number(r['營業收入-當月營收'])
      return {s,day,period:y+'/'+String(m).padStart(2,'0'),rev:v===null?null:v/100000,
        yoy:number(r['營業收入-去年同月增減(%)']),mom:number(r['營業收入-上月比較增減(%)'])}
    }
    const y=year(clean(r.年度??r.Year)), p=/^(?:第|Q)?0?([1-4])季?$/i.exec(clean(r.季別??r.Season))
    if(!p||!validYear(y)||y*100+Number(p[1])*3>=ym)return null
    return {s,day,period:y+' Q'+p[1],eps:number(r['基本每股盈餘（元）']??r['基本每股盈餘(元)'])}
  }
  async function read(get,asof,market){
    const {base,suffix,name}=sources[market], out=[]
    // 一個市場一次只讀一個端點。一表不可用時保留其他成功項目。
    for(const kind of ['revenue','eps']){
      const index=new Map(), used=[]
      for(const part of kind==='revenue'?['']:kinds){
        const table=kind==='revenue'?'t187ap05_'+suffix:'t187ap06_'+suffix+'_'+part
        try{
          const body=await get(base+table)
          const raw=Array.isArray(body)?body:body?.data
          if(!Array.isArray(raw))continue
          let accepted=0
          for(const item of raw){
            const row=parse(item,asof,kind)
            if(!row)continue
            accepted++
            const prev=index.get(row.s)
            if(!prev||row.period>prev.period||row.period===prev.period&&row.day>prev.day)index.set(row.s,row)
          }
          if(accepted)used.push(part)
        }catch{/* 資料源失敗不產生填補值。 */}
      }
      if(index.size){
        const source=name+' OpenAPI · '+(kind==='revenue'?'月營收 t187ap05_'+suffix:'綜合損益表 t187ap06_'+suffix+' ('+used.join(', ')+')')
        out.push({source,market,kind,rows:[...index.values()]})
      }
    }
    return out
  }
  async function load({get,asof,markets=['TW','OTC']}={}){
    if(typeof get!=='function'||!Number.isInteger(asof)||asof<19120101||date(asof)!==asof)return []
    const keys=[...new Set(Array.isArray(markets)?markets:[markets])].filter(k=>k==='TW'||k==='OTC')
    return (await Promise.all(keys.map(m=>read(get,asof,m)))).flat()
  }
  globalThis.M8Financial=Object.freeze({load})
})()
