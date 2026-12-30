import fs from 'node:fs'
import {localRecord} from '../engine/local-records.mjs'
import path from 'node:path'
import {sha,ordinary,checked,ensure} from '../engine/roots.mjs'
import {desktop} from '../transfer/snapshot.mjs'
import {taskLedger,ledgerInfo,readLedger} from './ledger.mjs'
import {jobs,nightGuide} from './catalog.mjs'
import {tasks,schedule,status,ledgerRows,matchesPeriod} from './tasks.mjs'

const fileName='定时任务清单.md'
const indexName='迁移范围.json'
const pending='待重接'
const key=x=>x.endpoint+'/'+x.id
const digest=x=>sha(JSON.stringify(x))
const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x))
const fields=(x,keys)=>ensure(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),'任务字段不受支持')
const categories={script:/\.(mjs|js|py|ps1|sh)$/,dependency:/\.(mjs|js|py|ps1|sh|json|txt)$/,config:/\.json$/,receipt:/\.json$/,dedupe:/\.json$/}
const scope=/^[\p{L}\p{N}_. -]+$/u
function safeName(n){
 ensure(typeof n==='string'&&n.length<=160&&n.split('/').every(s=>scope.test(s)&&!s.startsWith('.')&&!/[ .]$/.test(s)&&
 !/^(?:con|prn|aux|nul|com\d|lpt\d|auth|cache|logs?|history|node_modules|backup)(?:$|\.)/i.test(s))&&
 !/账号|密钥|授权|凭据|业务|原文|登录|聊天|飞书|secret|passw|credential|token|cookie|session|\.zip/i.test(n),'任务文件范围异常')
}
export function safeText(b){
 const s=new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(b)
 ensure(!localRecord(s),'任务资料含本机台账或核准记录')
 ensure(b.length<=2**20&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]|-----BEGIN |(?:https?|ssh|file):|(?:[a-z]:[\\/]|\\\\|\/(?:home|Users|root|etc|tmp)\/)|(?:^|[\\/])\.\.[\\/]|[^\s]+@[a-z0-9-]+\.[a-z]+|(?:gh[pousr]_|github_pat_|AKIA|sk-)[\w-]{6,}|Bearer\s+\S|orca_session_id:|msg_[0-9a-f]{8,}|[a-z0-9+/_=-]{48,}|密码|口令|密钥|验证码|令牌|用户原文|聊天原文|业务正文|旧授权|旧权限|登录态|凭据值|私钥|飞书|(?:^|\\n|\n)\s*(?:user|assistant|system|用户|助理)\s*[:：]/i.test(s)&&
 !/(?:token|secret|pass(?:word|wd)?|authorization|cookie|api[_-]?key|access[_-]?key|private[_-]?key|credential|session[_-]?id|body|message|payload|permission|approved|grant|auth|login|user(?:name)?|chat|transcript|refresh[_-]?token|原文|正文|授权|凭据)["']?\s*[:=：]/i.test(s),'任务资料需脱敏')
 // 拒绝来自脚本和 JSON 的外部路径、越界引用和未解析的主机变量。
 ensure(!/(?:^|[\s"'\x60:=,(\[])(?:~[\\/]|\/(?![*/])[^\s"'\r\n]|\.\.(?:[\\/]|$))|(?:%[a-z_][a-z_0-9]*%|\$(?:env:|HOME\b|USERPROFILE\b))|(?:[\/\\])\.\.(?:[\/\\]|["'\s]|$)/im.test(s),'任务引用须在核准范围内')
 return s
}
function validateFile(f,b){
 safeName(f.name)
 ensure(Object.hasOwn(categories,f.kind)&&categories[f.kind].test(f.name)&&sha(b)===f.sha256,'任务实件类型或摘要不符')
 const text=safeText(b)
 if(f.name.endsWith('.json')){
  const x=JSON.parse(text)
  safeText(Buffer.from(JSON.stringify(x)))
  if(f.kind==='receipt'){
   fields(x,['at','status','exit'])
   ensure(date(x.at)&&['completed','failed','running','retry','skipped','missing'].includes(x.status)&&
    (x.exit===undefined||Number.isInteger(x.exit)),'回执不可携带正文')
  }
  if(f.kind==='dedupe'){
   fields(x,['period','count'])
   ensure(/^\d{4}-\d\d-\d\d$/.test(x.period)&&Number.isSafeInteger(x.count)&&x.count>=0,'去重记录不可携带原始标识')
  }
 }
 return text
}
export function definitions(){
 return schedule([]).map(({id,name,time,timezone,host,dependencies,source},i)=>({
  id,name:tasks[id]?.[0]||name,host,timezone,time:time||tasks[id]?.[1]||null,dependencies,
  endpoint:host==='Windows'?'windows':host==='Codex 自动化'?'codex':'cron',source,period:jobs[i][1]
 }))
}
export function blankLedger(){
 return Buffer.from(['# 定时任务清单 T01','','| 任务 | 计划 | 标识 | 运行端 | 说明 |','| --- | --- | --- | --- | --- |',
  ...definitions().map(d=>'| '+d.name+' | '+d.period+' | '+d.id+' | '+d.endpoint+' | '+(d.id==='memory'?nightGuide:'')+' |'),''].join('\n'))
}
function lookup(file){
 const st=fs.lstatSync(checked(file),{throwIfNoEntry:false})
 if(!st)return null
 return ordinary(file)
}
function ledgerSource(root,legacy){
 const found=lookup(taskLedger(root))
 if(legacy&&ledgerInfo(desktop,true,true)){
  ensure(!found,'多份 T01 需要先确认正本')
  return readLedger(desktop,true)
 }
 if(found)return found
 return null
}
function config(r){
 fields(r,['id','endpoint','version','enabled','entry','cwd','time','timezone','exceptions','requires','args','files'])
 ensure(/^[a-z][a-z0-9_-]{0,39}$/.test(r.id)&&typeof r.id==='string'&&['windows','codex','cron'].includes(r.endpoint)&&
  typeof r.enabled==='boolean'&&typeof r.version==='string'&&/^[\w.-]{1,40}$/.test(r.version)&&
  typeof r.time==='string'&&r.time.length<=60&&r.time.length>0&&typeof r.timezone==='string'&&/^[A-Za-z_/0-9+-]{1,48}$/.test(r.timezone),'任务计划缺证')
 safeName(r.entry)
 // cwd 属于该端的任务子目录；省略表示旧资料未声明，不由当前进程目录补造。
 if(Object.hasOwn(r,'cwd')&&r.cwd!=='.')safeName(r.cwd)
 for(const a of [r.exceptions,r.args,r.requires])ensure(Array.isArray(a)&&a.every(t=>typeof t==='string'&&t.length<=90&&!/[;&|<>$%\r\n]/.test(t)),'参数或重配项异常')
 ensure(!r.args.some(a=>/secret|token|password|auth|key|口令|凭据|密钥|^\.\./i.test(a)),'敏感参数')
 const {files,...head}=r
 safeText(Buffer.from(JSON.stringify(head)))
 for(const part of [...r.args,...r.exceptions,...r.requires,r.time])ensure(!/^(?:[.][.]|[\\/])|[a-z]:|\\\\|(?:^|[\\/])\.\.[\\/]/i.test(part),"参数越界")
 ensure(Array.isArray(files)&&new Set(files.map(f=>f.name.toLowerCase())).size===files.length,'文件清单重复')
 return head
}
export function windows(){
 try{return status()}catch{return null}
}
function registration(d,local){
 if(d.endpoint!=='windows'||!local)return '不可查'
 const found=local.filter(x=>x.id===d.id&&(!x.endpoint||x.endpoint==='windows'))
 if(found.length>1)return '同名冲突'
 const r=found[0]
 if(!r)return '未登记'
 if(r.matches===0)return '未登记'
 if(r.matches!==1)return '同名冲突'
 if(r.state==='Running')return '运行中'
 if(r.observed)return '待核'
 if(!r.verified||r.issues.some(i=>i!=='已停用'))return '配置不一致'
 return r.state==='Ready'?'已登记':r.state==='Disabled'?'停用':'待核'
}
function knownCwd(row){
 return row.cwd==='.'&&row.files.length>0||!!row.cwd&&row.files.some(f=>f.name.startsWith(row.cwd+'/'))
}
function gaps(row){
 const def=definitions().find(d=>key(d)===key(row)),issues=[]
 const names=new Set(row.files.map(f=>f.name))
 for(const file of row.files.filter(f=>/\.(?:mjs|js)$/.test(f.name))){
  for(const hit of Buffer.from(file.data,'base64').toString().matchAll(/(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["'](\.\.?\/[^"']+)["']/g)){
   if(!names.has(path.posix.join(path.posix.dirname(file.name),hit[1])))issues.push('声明未覆盖脚本相对依赖')
  }
 }
 if(!knownCwd(row))issues.push('缺可核工作目录，待重接')
 if(!def)issues.push('额外部署，须独立复核')
 else if(def.timezone!==row.timezone||def.time!==row.time)issues.push('定义与计划不一致')
 if(!row.files.some(f=>f.name===row.entry&&f.kind==='script'))issues.push('缺执行脚本')
 if(!row.files.some(f=>f.kind==='dependency'))issues.push('未列依赖文件，核是否自包含')
 if(!row.files.some(f=>f.kind==='config'))issues.push('缺分项配置')
 if(!row.files.some(f=>f.kind==='receipt'))issues.push('缺来源回执')
 if(!row.files.some(f=>f.kind==='dedupe'))issues.push('缺去重记录')
 return issues
}
export function captureJobs(root,local=windows(),legacy=false){
 const raw=lookup(path.join(root,indexName)),index=raw?JSON.parse(raw):{schema:1,items:[]}
 ensure(index.schema===1&&Array.isArray(index.items),'任务迁移范围异常')
 const defs=definitions(),seen=new Set(),rows=[],issues=[],ledger=ledgerSource(root,legacy)
 let t01=null
 if(!ledger)issues.push('T01 缺失')
 else if(sha(ledger)!==index.ledgerSha256)issues.push('T01 未核准或发生变化，保留原件')
 else try{t01={text:safeText(ledger),sha256:sha(ledger)}}catch{issues.push('T01 含受限内容，须人工分离')}
 if(t01)issues.push(...ledgerIssues(t01.text))
 for(const item of index.items){
  const {approved,...r}=item
  const k=key(r)
  ensure(!seen.has(k),'同一端任务重复')
  seen.add(k)
  if(approved!==true){issues.push('未获准任务已排除');continue}
  let head
  try{head=config(r)}catch{issues.push("任务配置或参数被排除，需重配");continue}
  const files=[]
  for(const f of r.files){
   fields(f,['name','kind','sha256'])
   safeName(f.name)
   const b=lookup(path.join(root,'jobs',k,f.name))
   if(!b){issues.push(k+' 缺声明文件');continue}
   ensure(sha(b)===f.sha256,'核准后任务实件改变，请重新核验')
   try{validateFile(f,b)}catch{issues.push(k+' 排除不安全或无效文件，须重配');continue}
   files.push({...f,data:b.toString('base64')})
  }
  ensure(['receipt','dedupe'].every(k=>files.filter(f=>f.kind===k).length<=1),'回执或去重记录不唯一')
  const row={...head,files,origin:registration(r,local)}
  issues.push(...gaps(row).map(i=>k+' '+i))
  if(row.origin!=='已登记'&&row.origin!=='停用')issues.push(k+' 来源端'+row.origin)
  if(row.origin===(row.enabled?'停用':'已登记'))issues.push(k+' 启停意图与登记不符')
  rows.push(row)
 }
 for(const d of defs)if(!rows.some(r=>key(r)===key(d)))issues.push(key(d)+' 缺核准资料')
 if(lookup(path.join(root,pending,'来源.json')))issues.push('待重接资料不自动获准，须另核本机范围')
 if(!local)issues.push('Windows 查询不可用，实际部署待核')
 const observed=observations(local)
 for(const d of observed)if(!rows.some(r=>key(r)===key(d)))issues.push(key(d)+' 仅运行端有，缺核准资料，来源'+d.origin)
 const data={schema:1,t01,rows,issues,observed}
 data.issues=taskIssues(data)
 return {...data,sha256:digest(data)}
}
function observations(local){
 const ids=[...new Set((local||[]).filter(r=>r.matches>0&&(!r.endpoint||r.endpoint==='windows')).map(r=>r.id))].sort()
 return ids.map(id=>({id,endpoint:'windows',origin:registration({id,endpoint:'windows'},local)}))
}
function validateObserved(list){
 ensure(Array.isArray(list)&&new Set(list.map(key)).size===list.length,'来源部署重复')
 for(const d of list){
  fields(d,['id','endpoint','origin'])
  ensure(typeof d.id==='string'&&/^[a-z][a-z0-9_-]{0,39}$/.test(d.id)&&d.endpoint==='windows'&&
   ['同名冲突','运行中','配置不一致','已登记','停用','待核'].includes(d.origin),'来源部署未知')
 }
 return list
}
export function verifyJobs(bundle){
 const {sha256,...raw}=bundle
 ensure(raw.schema===1&&digest(raw)===sha256,'任务总摘要不符')
 fields(raw,['schema','rows','t01','issues','observed'])
 validateObserved(raw.observed??[])
 ensure(Array.isArray(raw.rows)&&Array.isArray(raw.issues)&&raw.issues.every(i=>typeof i==='string'),'任务记录异常')
 if(raw.t01){
  fields(raw.t01,['text','sha256'])
  const b=Buffer.from(raw.t01.text)
  ensure(sha(b)===raw.t01.sha256,'T01 摘要不符')
  safeText(b)
 }
 const keys=new Set()
 for(const {origin,...r} of raw.rows){
  config(r)
  ensure(['receipt','dedupe'].every(k=>r.files.filter(f=>f.kind===k).length<=1),'回执或去重记录不唯一')
  ensure(!keys.has(key(r))&&['不可查','未登记','同名冲突','运行中','配置不一致','已登记','停用','待核'].includes(origin),'重复或未知运行端状态')
  keys.add(key(r))
  for(const f of r.files){
   fields(f,['name','kind','sha256','data'])
   ensure(typeof f.data==='string'&&Buffer.from(f.data,'base64').toString('base64')===f.data,'任务内容编码异常')
   validateFile(f,Buffer.from(f.data,'base64'))
  }
 }
 return raw
}

export function review(text,rows,local,evidence={},observed=[]){
 const defs=definitions(),current=schedule(local||[],evidence)
 const map=new Map([...observed,...observations(local),...defs,...rows].map(d=>[key(d),d]))
 const ledger=ledgerRows(text)
 const unknown=ledger.unknown.map(line=>({status:'T01 行未识别',lineSha256:sha(line)}))
 for(const [k,g] of ledger.groups)if(!map.has(k)&&g.rows.length){
  const {id,endpoint}=g.rows[0]
  map.set(k,{id,endpoint})
 }
 return [...map].map(([k,d])=>{
  const def=defs.find(a=>key(a)===k),r=rows.find(a=>key(a)===k),fact=def&&current.find(x=>x.id===d.id)
  const target=d.endpoint==='windows'?registration(d,local):fact?.checked?fact.state:'不可查'
  const g=ledger.groups.get(k),lines=g?.rows||[],issues=r?gaps(r):['缺核准任务材料']
  issues.push(...g?.issues??[])
  if(!lines.length)issues.push(['未登记','不可查'].includes(target)?'T01 缺行':'仅运行端登记，T01 缺行')
  else if(lines.length===1){
   if(target==='未登记')issues.push('清单有，目标未登记')
   const t=lines[0].period||''
   if(def&&(def.endpoint==='windows'?!matchesPeriod(def.id,t,def.time):t!==def.period))issues.push('T01 计划与定义不一致')

  }
  if(target==='不可查')issues.push('运行端待核')
  const origin=r?.origin??observed.find(x=>key(x)===k)?.origin
  if(target==='运行中')issues.push('目标在跑，禁止重复执行')
  if(['同名冲突','待核'].includes(target))issues.push('映射或配置待核，禁止接入')
  if(origin==='运行中')issues.push('旧机在跑，禁止重复执行')
  const receipt=r?.files.find(f=>f.kind==='receipt')
  const registered=d.endpoint==='windows'?local?.find(x=>x.id===d.id):null
  return {...def,id:d.id,endpoint:d.endpoint,taskPath:registered?.taskPath,taskPaths:registered?.taskPaths,origin,originReceipt:receipt?JSON.parse(Buffer.from(receipt.data,'base64')):null,
   version:r?.version,enabledIntent:r?.enabled,requires:r?.requires,exceptions:r?.exceptions,
   time:r?.time??def?.time,timezone:r?.timezone??def?.timezone,
   entry:r?.files.some(f=>f.kind==='script'&&f.name===r.entry)?pending+'/'+k+'/'+r.entry:null,
   cwd:r&&knownCwd(r)?pending+'/'+k+(r.cwd==='.'?'':'/'+r.cwd):null,
   files:r?.files.map(f=>f.name),target,
   reconnect:{cron:'原服务器核 cron，不在本机注册',codex:'核原自动化及新身份',windows:'核目标计划、入口和执行权限'}[d.endpoint],
   status:'待核，未自动接入',issues}
 }).concat(unknown)
}
const summary=b=>({...b,rows:b.rows.map(r=>({...r,files:r.files.map(({data,...f})=>f)})),t01:b.t01?.sha256||null})
export function planTasks(b,root,add,source,local=windows()){
 verifyJobs(b)
 if(b.t01)add(root,fileName,Buffer.from(b.t01.text))
 if(b.rows.length||b.t01||b.observed?.length){
  for(const r of b.rows)for(const f of r.files)add(root,pending+'/'+key(r)+'/'+f.name,Buffer.from(f.data,'base64'))
  const record={source,bundle:summary({...b,issues:taskIssues(b)})}
  add(root,pending+'/来源.json',Buffer.from(JSON.stringify({...record,digest:digest(record)})))
 }
 return withRefs(review(b.t01?.text||'',b.rows,local,{},b.observed),true)
}
export function taskReport(root,local,evidence={},legacy=false){
 const bytes=ledgerSource(root,legacy),text=bytes?.toString()||''
 const old=lookup(path.join(root,pending,'来源.json'))
 let rows=[],issues=[],source=null,observed=[]
 if(old){
  const {digest:hash,...record}=JSON.parse(old)
  ensure(hash===digest(record),'任务来源记录已改变')
  source=record.source
  const b=record.bundle
  observed=validateObserved(b.observed??[])
  issues=[...b.issues]
  if(b.t01&&(!bytes||sha(bytes)!==b.t01))issues.push('T01 与原迁移版本不同，保留当前值')
  rows=b.rows.map(r=>{
   const {origin,...head}=r
   config(head)
   return {...r,files:r.files.map(f=>{
    safeName(f.name)
    const raw=ordinary(path.join(root,pending,key(r),f.name))
    validateFile(f,raw)
    return {...f,data:raw.toString('base64')}
   })}
  })
  issues=[...new Set([...issues,...taskIssues({...b,rows,t01:bytes?{text}:null})])]
 }else if(lookup(path.join(root,indexName))){
  const b=captureJobs(root,local,legacy)
  rows=b.rows
  issues=b.issues
 }
 if(!old&&!lookup(path.join(root,indexName)))issues.push('缺迁移范围.json，任务资料未经核准')
 if(!bytes)issues.push('T01 缺失')
 if(!local&&!issues.includes('Windows 查询不可用，实际部署待核'))issues.push('Windows 查询不可用，实际部署待核')
 const list=review(text,rows,local,evidence,observed)
 return {source,t01:bytes?sha(bytes):null,ledgerRef:'{{tasks}}/'+fileName,issues,list:withRefs(list,!!old)}
}
function withRefs(list,fromBackup){
 for(const row of list){
  for(const field of ['entry','cwd'])if(row[field]){
   if(!fromBackup)row[field]=row[field].replace(pending+'/','jobs/')
   row[field+'Ref']='{{tasks}}/'+row[field]
  }
 }
 return list
}

export function ledgerIssues(text){
 const parsed=ledgerRows(text),issues=[]
 for(const [k,g] of parsed.groups)for(const reason of g.issues)issues.push(k+' '+reason)
 if(parsed.unknown.length)issues.push('T01 含未识别行，待核')
 return issues
}

// 不以来源自报的 issues 或重算后的容器摘要代替完整性核验。
export function taskIssues(b,{materialsOnly=false}={}){
 if(!b)return ['未含任务资料']
 const text=b.t01?.text||'',issues=new Set(ledgerIssues(text))
 if(!text)issues.add('T01 缺失')
 const lines=ledgerRows(text).groups
 const defs=new Map(definitions().map(d=>[key(d),d]))
 const materials=new Map(b.rows.map(r=>[key(r),r]))
 const seen=new Map((b.observed||[]).map(r=>[key(r),r]))
 for(const k of new Set([...defs.keys(),...lines.keys(),...materials.keys(),...seen.keys()])){
  const row=materials.get(k),def=defs.get(k),obs=seen.get(k),g=lines.get(k)
  const add=msg=>issues.add(k+' '+msg)
  if(!row)add('缺核准资料')
  if(!def)add('额外部署，须独立复核')
  if(g?.rows.length!==1)add('T01 缺行或不唯一')
  else if(def){
   const p=g.rows[0].period
   if(def.endpoint==='windows'?!matchesPeriod(def.id,p,def.time):p!==def.period)add('T01 周期或时刻不符')
  }
  if(!row)continue
  for(const message of gaps(row))add(message)
  if(materialsOnly)continue
  if(!obs)add('缺独立部署观测')
  else if(obs.origin!==row.origin)add('来源部署冲突')
  if(row.origin!==(row.enabled?'已登记':'停用'))add('来源端'+row.origin)
  for(const f of row.files.filter(f=>f.kind==='receipt')){
   const receipt=JSON.parse(Buffer.from(f.data,'base64'))
   if(receipt.status!=='completed'||receipt.exit!==0)add('来源回执未证成功')
  }
 }
 if(materialsOnly)return [...issues]
 return [...b.issues,...[...issues].filter(m=>!b.issues.includes(m))]
}
