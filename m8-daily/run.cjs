'use strict'
// Only public TWSE and TPEx end-of-day quotes. The recipient can decrypt on a paired device.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib')
const file=path.join(__dirname,'latest.bin'),magic='M8QTE001'
function taipei(t=new Date()){
 const local=new Date(+t+8*3600000),hhmm=local.getUTCHours()*100+local.getUTCMinutes()
 if(hhmm<1430)local.setUTCDate(local.getUTCDate()-1)
 while([0,6].includes(local.getUTCDay()))local.setUTCDate(local.getUTCDate()-1)
 return Number(local.toISOString().slice(0,10).replaceAll('-',''))
}
function validate(q,d){
 if(!q||q.date!==d||!(q.index>0&&q.previousIndex>0&&Number.isFinite(q.index+q.previousIndex))||!Array.isArray(q.list)||q.list.length<1500||q.list.length>5000)throw Error('Invalid coverage or trading day')
 const seen=new Set(),count={TW:0,OTC:0}
 const list=q.list.map(({s,name,c,o,h,l,v,market,change})=>{
  if(!/^[1-9]\d{3}$/.test(s)||typeof s!=='string'||seen.has(s)||typeof name!=='string'||!name.trim()||name.length>60||!['TW','OTC'].includes(market)||![c,o,h,l,v].every(x=>x>0&&Number.isFinite(x))||h<Math.max(o,c)||l>Math.min(c,o)||!(change===null||Number.isFinite(change)))throw Error('Quote validation failed')
  seen.add(s);count[market]++
  return {s,name,c,o,h,l,v,market,change}
 })
 if(count.TW<850||count.OTC<650)throw Error('Missing exchange coverage')
 return {date:d,index:q.index,previousIndex:q.previousIndex,list}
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
function previous(){
 if(!fs.existsSync(file))return 0
 const p=fs.readFileSync(file),s=p.subarray(0,16).toString('ascii')
 if(p.length<430||!/^M8QTE00120\d{6}$/.test(s))throw Error('Unknown previous file')
 return Number(s.slice(8))
}
async function run(target=taipei(),source=require('./quotes.cjs')){
 const prior=previous()
 const verifyOnly=target===prior&&process.env.GITHUB_EVENT_NAME==='push'
 if(target<=prior&&!verifyOnly){console.log('Already current for '+target);return false}
 const q=await source(target)
 if(!q){console.log('No complete session for '+target+'. Previous file retained.');return false}
 const checked=validate(q,target),out=encrypt(checked)
 if(verifyOnly){console.log('Verified exchanges and encryption on runner: '+target+' ('+checked.list.length+' stocks).');return false}
 if(prior!==previous())throw Error('Concurrent update')
 fs.writeFileSync(file+'.new',out,{flag:'wx'})
 fs.renameSync(file+'.new',file)
 console.log('Published validated quotes for '+target+' ('+checked.list.length+' stocks).')
 return true
}
if(require.main===module)run().catch(()=>{console.error('Quote request or validation failed. Previous file retained.');process.exitCode=1})
module.exports={run,validate,taipei,previous,encrypt}