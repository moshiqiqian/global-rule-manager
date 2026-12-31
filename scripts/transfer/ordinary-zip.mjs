import {crc32,inflateRawSync} from 'node:zlib'
import {protectedSource} from './material-scope.mjs'

// PKWARE APPNOTE §§4.3.7–16、4.4、D。单卷 ZIP32，仅读取文件字节，不落盘、不解释脚本。
// index 从 0 起，沿用中央目录次序。错误消息不含原始成员名或正文。
const MiB=1024*1024,entryLimit=16*MiB,totalLimit=128*MiB
const requireZip=(value,why='普通 ZIP 结构不完整或不唯一')=>{if(!value)throw Error(why)}
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
const flagUTF=0x800,descriptor=8
const issue=(row,why)=>{row.reason??=why}
const equivalent=s=>s.normalize('NFKC').toUpperCase().normalize('NFKC')
const reserved=/^(?:CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|COM\d+|LPT\d+) *(?:\.|$)/
// 只给冲突检测生成等价键。绝不把清理过的名字当作输出路径。
function claimPath(row,input){
 const normalized=equivalent(input).replaceAll('\\','/').split('/')
 const parts=[]
 for(let part of normalized){
  const base=part.split(/[:\0]/,1)[0].replace(/[. ]+$/,'')
  requireZip(!/^(?:SNAPSHOT|MANIFEST)\.JSON$/.test(base.replace(/^\uFEFF/,'')),'含离线专用成员，须完整校验原包')
  if(part==='..'){parts.pop();continue}
  if(base)parts.push(base)
 }
 if(!parts.length||parts.length>64)return issue(row,'路径层级待核')
 const key=parts.join('/')
 row.keys.add(key)
 if(input.length>1024||/[\\:\p{Cc}\p{Cf}*?"<>|]/u.test(input)||
    input.replace(/\/$/,'').split('/').some(p=>{
     const s=equivalent(p)
     return !s||s.length>255||/~\d+(?:\.|$)/.test(s)||/[. ]$|[\\/:*?"<>|]/.test(s)||reserved.test(s)
    }))issue(row,'名称或相对路径待核')
}
function nameOf(row,bytes,flags){
 let s
 try{s=utf8.decode(bytes)}catch{
  issue(row,'名称编码待核')
  // 不替换原名。仍拦 ASCII 路径中的离线专用成员。
  claimPath(row,bytes.toString('latin1'))
  return
 }
 claimPath(row,s)
 if(!(flags&flagUTF)&&/[^\x00-\x7f]/.test(s))issue(row,'缺明确 UTF-8 标记')
 return s
}
function checkExtra(row,extra,raw){
 let p=0
 const ids=new Set()
 while(p<extra.length){
  if(p+4>extra.length)return issue(row,'扩展字段不完整')
  const id=extra.readUInt16LE(p),len=extra.readUInt16LE(p+2)
  p+=4
  if(p+len>extra.length)return issue(row,'扩展字段不完整')
  if(ids.has(id))issue(row,'扩展字段重复')
  ids.add(id)
  const b=extra.subarray(p,p+len)
  if(id===0x7075){
   if(len>5)nameOf(row,b.subarray(5),flagUTF)
   if(len<=5||b[0]!==1||b.readUInt32LE(1)!==crc32(raw)||!raw.equals(b.subarray(5)))issue(row,'备用路径待核')
  }else if(id===0x000a){
   if(len!==32||b.readUInt16LE(4)!==1||b.readUInt16LE(6)!==24)issue(row,'NTFS 扩展待核')
  }else if(id!==0x5455&&id!==0x7875)issue(row,'不支持的扩展字段')
  p+=len
 }
}
function directory(b){
 // 注释可含签名字节，只接受唯一且恰好抵达文件尾的一条结束记录。
 const ends=[]
 for(let i=b.length-22;i>=Math.max(0,b.length-22-65535);i--)
  if(b.readUInt32LE(i)===0x06054b50&&i+22+b.readUInt16LE(i+20)===b.length)ends.push(i)
 requireZip(ends.length===1)
 const end=ends[0],count=b.readUInt16LE(end+10),start=b.readUInt32LE(end+16)
 requireZip(!b.readUInt32LE(end+4)&&b.readUInt16LE(end+8)===count&&count<=4096&&
  start+b.readUInt32LE(end+12)===end,'卷、目录数量或位置不可核')
 let p=start,totalNames=0
 const rows=[]
 for(let index=0;index<count;index++){
  requireZip(p+46<=end&&b.readUInt32LE(p)===0x02014b50&&!b.readUInt16LE(p+34))
  const n=b.readUInt16LE(p+28),x=b.readUInt16LE(p+30),c=b.readUInt16LE(p+32)
  requireZip(p+46+n+x+c<=end&&n<=4096&&(totalNames+=n)<=2*MiB)
  const raw=b.subarray(p+46,p+46+n)
  const row={index,raw,offset:b.readUInt32LE(p+42),flags:b.readUInt16LE(p+8),
   method:b.readUInt16LE(p+10),crc:b.readUInt32LE(p+16),size:b.readUInt32LE(p+24),
   packed:b.readUInt32LE(p+20),keys:new Set()}
  requireZip(row.offset<start&&row.size!==0xffffffff&&row.packed!==0xffffffff,'不支持跨卷或 ZIP64 布局')
  row.name=nameOf(row,raw,row.flags)
  checkExtra(row,b.subarray(p+46+n,p+46+n+x),raw)
  row.dir=!!row.name?.endsWith('/')
  const attr=b.readUInt32LE(p+38),type=(attr>>>16)&0xf000
  if((attr&0x448)||(type&&type!==(row.dir?0x4000:0x8000))||(!row.dir&&(attr&16)))issue(row,'链接或文件类型待核')
  if(![0,8].includes(row.method)||(row.flags&~(flagUTF|descriptor|(row.method===8?6:0))))issue(row,'压缩、加密或标志不支持')
  if(row.size>entryLimit||row.packed>entryLimit+65536)issue(row,'成员超限')
  rows.push(row)
  p+=46+n+x+c
 }
 requireZip(p===end)
 return {rows,start}
}
function local(b,row,end){
 const p=row.offset
 requireZip(p+30<=end&&b.readUInt32LE(p)===0x04034b50,'本地记录位置不可核')
 const flags=b.readUInt16LE(p+6),method=b.readUInt16LE(p+8),crc=b.readUInt32LE(p+14),
  packed=b.readUInt32LE(p+18),size=b.readUInt32LE(p+22),n=b.readUInt16LE(p+26),x=b.readUInt16LE(p+28)
 const data=p+30+n+x
 requireZip(data<=end&&n<=4096)
 const raw=b.subarray(p+30,p+30+n)
 nameOf(row,raw,flags)
 checkExtra(row,b.subarray(p+30+n,data),raw)
 if(!row.raw.equals(raw)||flags!==row.flags||method!==row.method)issue(row,'中央与本地名称、标记或方式不一致')
 const tail=(length,f)=>length===0&&!(f&descriptor)||!!(f&descriptor)&&(length===12||length===16)
 const rest=end-data-row.packed
 if(!tail(rest,row.flags)){
  // 无一方可证明本地记录边界则整包停止，不能留下未检查的隐藏成员。
  requireZip(tail(end-data-packed,flags),'本地记录重叠或长度不可核')
  issue(row,'压缩长度或描述符不符')
 }
 const identical=crc===row.crc&&packed===row.packed&&size===row.size
 if(!identical&&(!(flags&descriptor)||crc||size||packed))issue(row,'中央与本地大小或校验值不符')
 if(row.flags&descriptor&&tail(rest,row.flags)){
  if(rest===16&&b.readUInt32LE(end-16)!==0x08074b50||b.readUInt32LE(end-12)!==row.crc||
   b.readUInt32LE(end-8)!==row.packed||b.readUInt32LE(end-4)!==row.size)issue(row,'数据描述符不符')
 }
 row.data=b.subarray(data,end-rest)
}
function checkCollisions(rows){
 const paths=new Map()
 for(const row of rows)for(const k of row.keys){
  if(!paths.has(k))paths.set(k,[])
  paths.get(k).push(row)
 }
 for(const [path,items] of paths){
  if(items.length>1)for(const r of items)issue(r,'同名或等价路径冲突')
  for(let i=path.indexOf('/');i>=0;i=path.indexOf('/',i+1)){
   const parents=paths.get(path.slice(0,i))
   if(!parents||parents.every(p=>p.dir&&!p.reason))continue
   for(const r of [...parents,...items])issue(r,'目录与文件路径冲突')
  }
 }
}
export function readOrdinaryZip(bytes){
 requireZip(Buffer.isBuffer(bytes)&&bytes.length<=256*MiB,'普通 ZIP 输入无效或超限')
 const {rows,start}=directory(bytes)
 const sorted=[...rows].sort((a,b)=>a.offset-b.offset)
 requireZip((sorted[0]?.offset??start)===0,'不允许前置数据')
 for(let i=0;i<sorted.length;){
  let next=i+1
  while(next<sorted.length&&sorted[next].offset===sorted[i].offset)next++
  for(let j=i;j<next;j++){
   if(next!==i+1)issue(sorted[j],'多个目录项指向同一本地成员')
   local(bytes,sorted[j],sorted[next]?.offset??start)
  }
  i=next
 }
 let budget=totalLimit
 const files=[],skipped=[]
 for(const row of rows){
  // Structural and name checks still cover every record. Skip private members
  // before decompression, CRC of their payload, or stripping a routing prefix.
  if(!row.reason&&protectedSource(row.name))issue(row,'分域资料不作普通来源')
  if(!row.reason&&row.size>budget)issue(row,'累计解压超限')
  if(!row.reason){
   budget-=row.size
   try{
    let data=row.data
    if(row.method===8){
     const result=inflateRawSync(data,{info:true,maxOutputLength:Math.max(row.size,1)})
     requireZip(result.engine.bytesWritten===row.packed)
     data=result.buffer
    }
    requireZip(data.length===row.size&&crc32(data)===row.crc&&(!row.dir||!row.size))
    row.plain=data
   }catch{issue(row,'解压长度、压缩流或 CRC 不符')}
  }
 }
 checkCollisions(rows)
 for(const row of rows){
  if(row.reason)skipped.push({index:row.index,reason:row.reason})
  else if(!row.dir)files.push({name:row.name,data:Buffer.from(row.plain)})
 }
 return {files,skipped}
}
