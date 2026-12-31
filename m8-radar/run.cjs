'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {isDeepStrictEqual}=require('node:util')
const {advance,build}=require('./engine.cjs'),feed=require('./feed.cjs'),{seal,open}=require('./state.cjs')
const check=(ok,why)=>{if(!ok)throw Error(why)}
const only=(x,keys)=>check(x&&Object.keys(x).sort().join(' ')===keys.split(' ').sort().join(' '),'不允許其他公開欄位')
function output(s){
  const d=build(s)
  only(d,'version date zone market index previous eligible listed otc up down flat')
  for(const k of ['up','down','flat']){
    check(d[k].length<=5,'超出榜單上限')
    for(const x of d[k]){
      only(x,'s name c reason risk venue f')
      only(x.f,'date c high low hot atr width r20 vol top bottom')
      check(x.name.length<=24&&!/[<>#/\\:]/.test(x.name)&&!/[<>#:]/.test(x.reason+x.risk),'公告欄位不符')
    }
  }
  const bytes=Buffer.from(JSON.stringify(d))
  check(bytes.length<24000,'榜單過長')
  return {d,bytes}
}
async function update({stateFile,boardFile,key,due=feed.target(),get=feed.load}){
  for(const p of [stateFile,boardFile])check(fs.lstatSync(p).isFile(),'非一般檔案')
  let s=open(fs.readFileSync(stateFile),key)
  const old=fs.readFileSync(boardFile),last=JSON.parse(old).date,start=s.date
  check(Number.isInteger(last)&&start<=last&&last<=due&&feed.next(feed.prior(due))===due,'日期不符，不得倒退或發布未來資料')
  let result=output(s),steps=0
  if(start===last)check(old.equals(result.bytes),'榜單與加密狀態不符')
  for(;s.date<due&&steps<5;steps++){
    const day=feed.next(s.date)
    check(day>s.date&&day<=due,'非連續交易日')
    const q=await get(day)
    if(!q)break
    check(q.date===day&&q.previousDate===s.date,'日報日期不符')
    s=advance(s,q)
    result=output(s)
    if(s.date===last)check(old.equals(result.bytes),'同日榜單有差異，停止更新')
  }
  const {bytes,d}=result
  const info={start,due,date:d.date,days:steps,listed:d.listed,otc:d.otc,eligible:d.eligible,up:d.up.length,down:d.down.length,flat:d.flat.length}
  if(!steps||s.date<last)return {...info,action:start===due?'current':'waiting'}
  const packed=seal(s,crypto.createPublicKey(key))
  check(isDeepStrictEqual(open(packed,key),s),'封存回讀不符')
  fs.writeFileSync(stateFile,packed)
  if(s.date>last)fs.writeFileSync(boardFile,bytes)
  check(fs.readFileSync(stateFile).equals(packed)&&fs.readFileSync(boardFile).equals(bytes),'輸出核對失敗')
  return {...info,action:s.date===last?'verified':'update'}
}
async function main(){
  let raw=process.env.M8_RADAR_STATE_V1
  delete process.env.M8_RADAR_STATE_V1
  check(typeof raw==='string'&&/^[0-9a-f]{3000,4200}$/.test(raw),'缺少三榜加密設定')
  const buf=Buffer.from(raw,'hex');raw=null
  const key=crypto.createPrivateKey({key:buf,format:'der',type:'pkcs8'})
  buf.fill(0)
  check(key.asymmetricKeyType==='rsa'&&key.asymmetricKeyDetails.modulusLength===3072,'三榜加密設定不符')
  const info=await update({key,stateFile:path.join(__dirname,'state.bin'),boardFile:path.join(__dirname,'../m8/radar.json')})
  console.log('M8 三榜核對',JSON.stringify(info))
  if(info.date!==info.due)console.log('::warning::官方日報尚未齊備或仍在補日，沿用最近完整榜單，下一輪重試。')
  if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'mode='+info.action+'\nday='+info.date+'\n')
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '### 三向掃描 '+info.date+'（目標 '+info.due+'）\n上市 '+info.listed+'、上櫃 '+info.otc+'、可排名 '+info.eligible+'。\n\n起漲 '+info.up+'、跌落 '+info.down+'、反向箱型 '+info.flat+'。本次驗證 '+info.days+' 個新交易日。'+
    ({current:'無新交易日。',verified:'一致，僅更新加密狀態。',waiting:'待更新，保留榜單。',update:'已通過檢查，待提交。'}[info.action])+'\n')
}
if(require.main===module)main().catch(e=>{
  const text=String(e.message)
  console.error('::error::'+(/^[\u3400-\u9fff A-Za-z0-9_、，。／或：]{1,62}$/.test(text)&&/[\u3400-\u9fff]/.test(text)?text:'無法驗證三榜運算狀態，已保留前次榜單。'))
  process.exitCode=1
})
module.exports={output,update}
