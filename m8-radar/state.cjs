'use strict'
// 僅用於公開三榜的日線運算狀態。每次封存均使用獨立隨機資料金鑰。
const crypto=require('node:crypto'),z=require('node:zlib')
const prefix=Buffer.from('M8RADAR1')
const opts=key=>({key,oaepHash:'sha256',padding:crypto.constants.RSA_PKCS1_OAEP_PADDING})
function seal(data,pub){
  const k=crypto.randomBytes(32)
  try{
    const iv=crypto.randomBytes(12),block=crypto.publicEncrypt(opts(pub),k)
    if(block.length!==384)throw Error('設定不符')
    const head=Buffer.concat([prefix,block,iv])
    const cipher=crypto.createCipheriv('aes-256-gcm',k,iv)
    cipher.setAAD(head)
    const body=cipher.update(z.gzipSync(JSON.stringify(data),{level:9}))
    return Buffer.concat([head,body,cipher.final(),cipher.getAuthTag()])
  }finally{k.fill(0)}
}
function open(bytes,privateKey){
  const head=bytes.subarray(0,404)
  if(bytes.length<421||bytes.length>3000000||!head.subarray(0,8).equals(prefix))throw Error('狀態格式錯誤')
  const k=crypto.privateDecrypt(opts(privateKey),head.subarray(8,392))
  try{
    const c=crypto.createDecipheriv('aes-256-gcm',k,head.subarray(392),{authTagLength:16})
    c.setAAD(head)
    c.setAuthTag(bytes.subarray(-16))
    const packed=Buffer.concat([c.update(bytes.subarray(404,-16)),c.final()])
    return JSON.parse(z.gunzipSync(packed,{maxOutputLength:8000000}))
  }finally{k.fill(0)}
}
module.exports={open,seal}
