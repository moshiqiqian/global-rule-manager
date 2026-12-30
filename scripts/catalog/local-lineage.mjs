// 只核本机既有登记。签名覆盖原始登记、环境、公开基线和每一项精确变化。
// 适配不增加节点，不改变路由、范围、远程白名单或任何审批权限。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createPublicKey,verify} from 'node:crypto'
import {checked,ensure,sha,insideRoot} from '../engine/roots.mjs'

const digest=x=>sha(JSON.stringify(x))
const fields={M01:'locator',F01:'locator',S04:'name',S05:'name',S06:'name'}
const plain=(file,optional=false)=>{
 const stat=()=>fs.lstatSync(checked(file),{throwIfNoEntry:false,bigint:true})
 const a=stat()
 if(!a&&optional)return null
 ensure(a?.isFile()&&a.nlink===1n&&a.size>0n&&a.size<=1048576n,'本机适配独立文件缺失或异常')
 const bytes=fs.readFileSync(file),b=stat()
 ensure(b&&['dev','ino','birthtimeNs','ctimeNs','mtimeNs','nlink','size'].every(k=>a[k]===b[k]),'适配读取期间文件变化')
 return {bytes,proof:digest([String(a.dev),String(a.ino),String(a.birthtimeNs),sha(bytes)])}
}
const parse=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))
function requestFor(center,standard,saved){
 const changes=[],nodes=standard.nodes.map((s,i)=>{
  const row=saved.nodes[i],field=fields[s.id]
  if(!field||row?.[field]===s[field])return s
  const value=row?.[field]
  ensure(typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=180,'本机来源字段异常')
  if(field==='name')ensure(/^[\p{L}\p{N}][\p{L}\p{N} .·/_-]*$/u.test(value)&&!value.includes('..'),'插件显示名不在受控格式内')
  changes.push({id:s.id,field,digest:digest(value)})
  return {...s,[field]:value}
 })
 ensure(changes.length&&digest(nodes)===digest(saved.nodes),'登记的来源与安全范围不符')
 const byID=id=>nodes.find(s=>s.id===id)
 const dir=byID('M01').locator
 ensure(/^server:\.claude\/projects\/-home-[\w-]+\/memory\/$/.test(dir)&&
  byID('F01').locator===dir+'feishu-conversation-rules.md','记忆目录和专用规则位置不一致')
 ensure(new Set(['S04','S05','S06'].map(id=>byID(id).name)).size===3,'外部插件名称冲突')
 const st=fs.lstatSync(checked(center),{bigint:true})
 ensure(st.isDirectory()&&st.ino>0n,'资料中心身份待核')
 const environment=digest([os.homedir(),center,String(st.dev),String(st.ino),String(st.birthtimeNs)])
 const reg=name=>plain(path.join(center,'global',name+'.json'),true)
 const source=reg('sources'),allow=reg('memory-allowlist'),server=reg('server')
 ensure(source&&allow&&saved.schema===1&&digest(parse(source.bytes))===digest(saved),'本机来源或记忆登记变化')
 const request={schema:1,purpose:'codex-local-lineage',environment,base:digest(standard),
  registration:digest([source.proof,allow.proof,server?.proof??null]),changes}
 return {request,nodes}
}
const validTime=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
function signed(center,request){
 const trust=path.join(os.homedir(),'.codex','keeper-trust')
 ensure(!insideRoot(center,trust)&&!insideRoot(trust,center),'本机适配信任目录不能放在资料中心')
 const pub=plain(path.join(trust,'lineage.pub')),key=createPublicKey(pub.bytes)
 const folder=path.join(trust,'lineage')
 const approval=plain(path.join(folder,request.environment+'.json'))
 const event=parse(approval.bytes)
 const {issuedAt,until,signature}=event
 const data={...request,decision:'approve',issuedAt,until}
 ensure(JSON.stringify(event)===JSON.stringify({...data,signature})&&validTime(issuedAt)&&validTime(until)&&
  Date.parse(issuedAt)<=Date.now()&&Date.now()<Date.parse(until),'本机适配范围、版本或时效待核')
 ensure(typeof signature==='string'&&key.asymmetricKeyType==='ed25519'&&
  /^-----BEGIN PUBLIC KEY-----/.test(pub.bytes.toString('utf8'))&&
  Buffer.from(signature,'base64').toString('base64')===signature&&
  verify(null,Buffer.from(JSON.stringify(data)),key,Buffer.from(signature,'base64')),'本机适配独立签名不符')
 const grant=digest(data)
 ensure(!fs.lstatSync(checked(path.join(folder,grant+'.revoked')),{throwIfNoEntry:false}),'本机适配已撤销')
 return {grant,proof:digest([pub.proof,approval.proof])}
}
export function localLineage(center,standard,saved,preview=false){
 if(!saved||digest(standard.nodes)===digest(saved.nodes))return {nodes:standard.nodes,adaptation:null}
 ensure(Array.isArray(saved.nodes),'登记的来源与安全范围不符')
 const {request,nodes}=requestFor(center,standard,saved)
 try{
  const verified=signed(center,request)
  return {nodes,adaptation:{state:'verified',request,...verified}}
 }catch(e){
  const issue=e.code||e instanceof SyntaxError?'本机适配文件不可用，保持待核':e.message
  if(!preview)throw Error('登记的来源与安全范围不符，'+issue)
  return {nodes:null,adaptation:{state:'blocked',request,issue}}
 }
}
