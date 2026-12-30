'use strict'
// 只保留指定交易日的兩市行情。工作流程只需既有接收端公開金鑰。
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib')
const quotes=require('./quotes.cjs'),{next,prior,validDate}=quotes
const file=path.join(__dirname,'latest.bin'),archive=path.join(__dirname,'days'),magic='M8QTE001',anchor=20261230
const dated=d=>path.join(archive,d+'.bin')
const check=(ok,msg='行情檢核未通過')=>{if(!ok)throw new Error(msg)}
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
function taipei(t=new Date()){
 const local=new Date(+t+8*3600000),hhmm=local.getUTCHours()*100+local.getUTCMinutes()
 if(hhmm>=1430)local.setUTCDate(local.getUTCDate()+1)
 return prior(Number(local.toISOString().slice(0,10).replaceAll('-','')))
}
function validate(q,d,prev=prior(d)){
 check(q&&q.date===d&&q.previousDate===prev&&next(prev)===d&&q.index>0&&q.previousIndex>0&&Number.isFinite(q.index+q.previousIndex))
 check(Array.isArray(q.list)&&q.list.length>1500&&q.list.length<=5000)
 const seen=new Set(),count={TW:0,OTC:0}
 const list=q.list.map(({s,name,c,o,h,l,v,market,change,factor=1,factorBase})=>{
  check(typeof s==='string'&&/^[1-9]\d{3}$/.test(s)&&!seen.has(s)&&typeof name==='string'&&name.trim()&&name.length<=60)
  check(['TW','OTC'].includes(market)&&[c,o,h,l,v,factor].every(x=>x>0&&Number.isFinite(x))&&Number.isSafeInteger(v))
  check(h>=Math.max(o,c)&&l<=Math.min(c,o)&&(change===null||Number.isFinite(change)))
  const out={s,name,c,o,h,l,v,market,change,factor}
  if(factor!==1||factorBase!==undefined){
   check(market==='TW'&&Number.isFinite(factorBase)&&factorBase>0)
   out.factorBase=factorBase
  }
  seen.add(s);count[market]++
  return out
 })
 check(count.TW>=850&&count.OTC>=650)
 return {date:d,previousDate:prev,index:q.index,previousIndex:q.previousIndex,list}
}
function encrypt(q){
 const publicKey=fs.readFileSync(path.join(__dirname,'reader.pem'))
 const key=crypto.randomBytes(32),iv=crypto.randomBytes(12)
 const wrapped=crypto.publicEncrypt({key:publicKey,padding:crypto.constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key)
 const header=Buffer.concat([Buffer.from(magic+q.date,'ascii'),wrapped,iv])
 const enc=crypto.createCipheriv('aes-256-gcm',key,iv);enc.setAAD(header)
 const plain=zlib.gzipSync(Buffer.from(JSON.stringify(q)),{level:9})
 const b=Buffer.concat([header,enc.update(plain),enc.final(),enc.getAuthTag()])
 key.fill(0)
 return b
}
function binary(pathname){
 check(fs.lstatSync(pathname).isFile(),'非一般檔案')
 const data=fs.readFileSync(pathname),header=data.subarray(0,16).toString('latin1')
 const d=Number(header.slice(8))
 check(data.length>430&&header.startsWith(magic)&&validDate(d)&&d>=anchor&&next(prior(d))===d,'行情封包標記無效')
 return {date:d,digest:hash(data)}
}
function previous(){return binary(file).date}
function verify(manifest,old){
 check(manifest.start===old.date&&manifest.base===old.digest&&Array.isArray(manifest.days))
 const paths=[]
 let prev=old.date,tip=old.digest
 for(const row of manifest.days){
  check(validDate(row.date)&&row.previousDate===prev&&next(prev)===row.date&&row.date<=manifest.target,'日檔日期不連續')
  const b=binary(dated(row.date))
  check(b.date===row.date&&b.digest===row.digest,'日檔內容變動')
  paths.push('m8-daily/days/'+row.date+'.bin')
  prev=row.date;tip=row.digest
 }
 const end=binary(file)
 check(end.date===prev&&end.digest===tip,'最新檔與最後日檔不一致')
 if(paths.length)paths.push('m8-daily/latest.bin')
 return paths
}
async function collect(target=taipei(),source=quotes){
 check(validDate(target),'無效日期')
 const old=binary(file)
 if(fs.existsSync(archive))check(fs.lstatSync(archive).isDirectory())
 if(old.date>anchor)check(binary(dated(old.date)).digest===old.digest,'既有最新檔沒有對應日檔')
 const manifest={start:old.date,base:old.digest,target,days:[]}
 const batch=[]
 if(target===old.date&&process.env.GITHUB_EVENT_NAME==='push'){
  const q=await source(target)
  if(q){encrypt(validate(q,target));console.error('已複核同日官方日報與加密格式，保留原檔。')}
  else console.error('同日官方日報尚未齊備，保留原檔。')
 }
 let prev=old.date,lastIndex
 while(next(prev)<=target){
  const d=next(prev)
  check(!fs.existsSync(dated(d)),'日檔已存在，停止覆蓋')
  const q=await source(d)
  if(!q){console.error('官方行情尚未齊備，從 '+d+' 停止，未略過交易日。');break}
  const checked=validate(q,d,prev)
  if(lastIndex!==undefined)check(checked.previousIndex===lastIndex,'指數前收不一致')
  lastIndex=checked.index
  const b=encrypt(checked)
  batch.push([d,b])
  manifest.days.push({date:d,previousDate:prev,digest:hash(b)})
  prev=d
 }
 if(!batch.length)return manifest
 check(binary(file).digest===old.digest,'最新檔已變更')
 fs.mkdirSync(archive,{recursive:true})
 const created=[],temporary=file+'.new'
 let temp=false
 try{
  for(const [d,body] of batch){
   fs.writeFileSync(dated(d),body,{flag:'wx'});created.push(dated(d))
   check(binary(dated(d)).date===d)
  }
  fs.writeFileSync(temporary,batch.at(-1)[1],{flag:'wx'});temp=true
  check(binary(temporary).digest===manifest.days.at(-1).digest&&binary(file).digest===old.digest)
  fs.renameSync(temporary,file);temp=false
 }catch(e){
  if(temp)fs.unlinkSync(temporary)
  for(const name of created)fs.unlinkSync(name)
  throw e
 }
 verify(manifest,old)
 return manifest
}
async function run(target=taipei(),source=quotes){return (await collect(target,source)).days.length>0}
async function cli(){
 const [command,priorFile]=process.argv.slice(2)
 if(command==='--verify'){
  const m=JSON.parse(fs.readFileSync(0,'utf8'))
  check(validDate(m.target)&&m.target<=taipei())
  for(const name of verify(m,binary(priorFile)))console.log(name)
 }else{
  check(command===undefined||command==='--manifest')
  const m=await collect()
  if(command==='--manifest')console.log(JSON.stringify(m))
  else console.log('已完成 '+m.days.length+' 日，最新行情 '+previous())
 }
}
if(require.main===module)cli().catch(()=>{console.error('行情取得或檢核失敗，停止發布。');process.exitCode=1})
module.exports={run,collect,verify,validate,taipei,previous,encrypt}
