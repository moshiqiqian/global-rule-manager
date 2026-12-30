import {planTasks,blankLedger,taskIssues as checkTasks} from '../automation/bundle.mjs'
import {idFor} from '../engine/core.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {checked,sha,ordinary,ensure,select,defaults,same,validate,insideRoot} from '../engine/roots.mjs'
import {home,verify} from './snapshot.mjs'
import {starter} from './bootstrap.mjs'
import {reviewEntry} from './coordination.mjs'
import {helperEntry} from './helper-plan.mjs'
import {capability} from './offline-platform.mjs'
import {createRequire} from 'node:module'
const load=createRequire(import.meta.url)
import {resolveReference} from './portable-links.mjs'
import {inspect,capture,projectNames} from './portable.mjs'
import {pack,unpack} from './offline-zip.mjs'
import {planFiles,publish,state} from './offline-io.mjs'
import {recoveryInput,verifyMaterials} from './recovery-input.mjs'
import {materialCoverage,planMaterials} from './recovery-plan.mjs'
import {association,approvedRead,reviewItem} from './recovery-access.mjs'
import {remember,undo} from './recovery-undo.mjs'



const adapter=method=>capability(()=>load('./offline-codex.mjs').codex,'codex',method)
const json=x=>Buffer.from(JSON.stringify(x,null,2))
const name=x=>x.project+'/'+x.name
function folders(r){
 return [...new Set([...Object.values(r),...projectNames.map(n=>path.join(r.workspace,n)),
  ...'conversations global management memory plugins reports state 外置记忆'.split(' ').map(n=>path.join(r.center,n))])]
}
export function materialize(s,roots){return preview(s,roots,false,null,null,(_,r,entries,source,report)=>({entries,report})).plan}
function preview(s,roots,blank,map,inputs,planner=planFiles,request=null,inputType=null,associate=null){
 const loose=s.body.kind==='keeper-files'
 const files=blank?verify(s):loose?new Map():inspect(s),entries=[],bindings=[],pending=[]
 const source=blank?'starter-'+sha(json(s.body.items)):s.sha256
 const base=path.join(roots.center,'state/offline',source)
 const add=(root,n,b)=>{
  const p=path.join(root,n)
  ensure(insideRoot(root,p),'目标越界')
  entries.push([p,b])
 }
 const rows=s.body.sessions??[],history=s.body.history||[]
 ensure(!loose||!map,'目录无可信旧身份依据，不能代填新端绑定')
 ensure(!request||loose,'改名计划仅适用于逐件核验的目录材料，不改变已封存的身份范围')
 const catalog=json({source,rows,history:history.map(({text,...i})=>i)})
 ensure(!associate||loose&&Array.isArray(associate)&&associate.length>0,'逐件关联需要有内容的目录材料清单')
 const live=map||associate?adapter('current')():null
 if(live){
  ensure(!blank&&same(roots.center,defaults(home).center)&&same(roots.workspace,defaults(home).workspace),'必须先核新机现行根')
 }
 if(map){
  ensure(Array.isArray(map)&&map.length&&map.every(m=>rows.some(x=>x.key===m.source))&&
   ['source','target'].every(k=>new Set(map.map(x=>x[k])).size===map.length),'映射重复或无来源')
 }
 for(const row of rows){
  const link=map?.find(x=>x.source===row.key)
  if(!link){pending.push({source:row.key,session:name(row),reason:'需新机身份及权限'});continue}
  const target=live.people.find(x=>x.key===link.target)
  ensure(!rows.some(r=>r.key===target?.key||r.id===target?.id),'目标不能复用来源身份')
  ensure(target&&target.id!==row.id&&target.key!==row.key&&name(target)===name(row)&&
   target.duty===row.duty&&target.nonBusiness===row.nonBusiness&&target.manager===row.manager&&target.group===row.group&&target.pair===row.pair,'身份、直属或配对不符')
  active(roots,source,target.key)
  const docs={}
  for(const f of ['RULES.md','memory.md']){
   const b=files.get('sessions/'+row.key+'/'+f)
   if(b)docs[f]=sha(b)
  }
  ensure(Object.keys(docs).length,'无可接续材料')
  const chain=live.people.filter(x=>['综合/综合',name(target),target.manager,target.pair].includes(name(x))).map(x=>x.source).sort()
  const record={source,from:row.key,target:target.key,chain,docs,catalog:sha(catalog),history:history.filter(x=>x.key===row.key).map(x=>x.sha256)}
  add(roots.center,'state/offline-links/'+target.key+'.json',json(record))
  bindings.push({session:name(row),target:target.key,files:Object.keys(docs)})
 }
 const links=entries.splice(0)
 const retained=[],watched=[],projectFiles=[]
 const materials=loose?planMaterials(s,roots,request,add,watched,retained):null
 const references=[],checks=[]
 if(associate){
  const chosen=new Set(),reviews=new Map(),groups=new Map()
  for(const row of associate){
   const groupItem=['advice','shared'].includes(row?.area)
   ensure(row&&Object.keys(row).sort().join(',')===(groupItem?'area,file,reviewGroup,sha256,target':'area,file,sha256,target'),
    '请按件指定目标、类别、路径及版本，静态组资料须明确新端组')
   const item=materials.mapping.find(x=>x.id===row.area+'/'+row.file&&x.sha256===row.sha256)
   const k=groupItem?row.target+':'+item?.id:item?.id
   ensure(item&&!chosen.has(k),'材料缺失、歧义或重复指派')
   if(groupItem){
    const target=live.people.find(x=>x.key===row.target)
    ensure(target?.group&&target.group===row.reviewGroup&&!target.nonBusiness,
     '目标当前组与独立复核范围不符')
    const review=reviewItem(item,target.group)
    ensure(!groups.has(review.sourceGroup)||groups.get(review.sourceGroup)===target.group,'原组复核范围冲突')
    groups.set(review.sourceGroup,target.group)
    reviews.set(row,review)
   }else ensure(item.status==='原资料，不授予新端权限'&&!item.references.length,'材料歧义或仍有依赖')
   chosen.add(k)
  }
  for(const key of new Set(associate.map(r=>r.target))){
   const target=live.people.find(x=>x.key===key)
   ensure(target,'未核准的目标成员')
   const items=associate.filter(r=>r.target===key).map(r=>({area:r.area,file:r.file,sha256:r.sha256,
    ...(reviews.has(r)?{review:reviews.get(r)}:{})}))
   const chain=live.people.filter(x=>['综合/综合',name(target),target.manager,target.pair].includes(name(x))).map(x=>x.source).sort()
   active(roots,source,key)
   const current=()=>association(home,roots,source,target,chain,items)
   const reference=current()
   references.push(reference)
   checks.push(()=>{active(roots,source,key);ensure(reference.approval&&json(current()).equals(json(reference)),'缺独立逐件核准，或核准发生变化')})
   if(!reference.approval)continue
   links.push([path.join(roots.center,'state/offline-links',key+'.json'),json({source,target:key,chain,reference})])
   bindings.push({session:name(target),target:key,files:items.map(r=>r.file)})
  }
 }
 for(const x of s.body.extras||[]){
  const ref='{{'+x.root+'}}/'+x.file
  const file=x.root==='workspace'?resolveReference(roots,ref,source).path:path.join(roots[x.root],x.file)
  const old=state(file)
  if(x.root==='workspace')projectFiles.push({ref,path:file,action:!old?'拟建':old.at(-1)===x.sha256?'复用':'保留差异，待核'})
  if(!old||old.at(-1)===x.sha256)add(roots[x.root],x.file,Buffer.from(x.text))
  else{
   watched.push([file,old])
   retained.push({file,incoming:x.sha256,existing:old.at(-1)})
   add(base,'differences/'+x.root+'/'+x.file,Buffer.from(x.text))
  }
 }
 for(const [n,b] of files){
  if(n.startsWith('projects/'))add(roots.workspace,n.slice(9),b)
  else if(n.startsWith('tasks/')){if(!s.body.automation)add(roots.tasks,'pending/'+source+'/'+n.slice(6),b)}
  else add(base,n,b)
 }
 for(const x of history)add(roots.history,'independent/'+source+'/'+x.key+'/'+x.sha256+'.md',Buffer.from(x.text))
 if(!loose)add(base,'catalog.json',catalog)
 else if(associate)add(base,'catalog.json',json({source,items:materials.materials}))
 entries.push(...links)
 const tasks=files.has('tasks/schedule.json')?JSON.parse(files.get('tasks/schedule.json')):[]
 if(blank&&!state(path.join(roots.tasks,'定时任务清单.md')))add(roots.tasks,'定时任务清单.md',blankLedger())
 const audit=s.body.automation?planTasks(s.body.automation,roots.tasks,add,source):null
 const plan=planner(home,roots,entries,source,{inputs,inputType,intent:blank?'initialize':'recover',recovery:materials,references,retained,watched,projectFiles,
  folders:loose?[...new Set(entries.map(([f])=>path.dirname(f)))]:folders(roots),missing:s.body.missing,skipped:s.body.skipped,
  bindings,pending,workspaceStatus:projectNames.map(name=>({name,folder:path.join(roots.workspace,name),host:'未创建，需核宿主绑定'})),
  coordination:{manager:'综合/调度',entry:'coordinate --file',review:reviewEntry,helpers:helperEntry,status:'复杂任务默认交调度分工，先核在办与直属。个人台账和权限不随迁，恢复须按新身份核查。按新端项目代码与原回执重核，缺证不续办。',enabled:false},
  sharedIndex:'未授予。按当前身份和批准范围独立重建',independentHistory:history.length,nativeImport:'未提供原生导入，不写原生库',
  authorization:'不继承授权。全局及共享资料隔离待核，不自动执行',tasks:audit||tasks.map(({id,host,dependencies,timezone,time})=>({id,host,dependencies,timezone,time,status:'未注册，依赖与权限待核'}))})
 if(s.body.automation||loose)Object.assign(plan,coverage(s))
 return {plan,live,approvals:()=>checks.forEach(fn=>fn())}
}
function marker(roots,source,key){
 ensure(/^[a-f0-9]{64}$/.test(source)&&(key==='all'||/^[a-f0-9]{20}$/.test(key)),'撤销范围错误')
 return path.join(home,'.codex/keeper-layout/denied',source,key+'.json')
}
function active(roots,source,key){
 for(const k of ['all',key])ensure(!state(marker(roots,source,k)),'该批次或关联已撤销')
}
function revoke(opt,args){
 ensure(args.includes('--confirmed'),'撤销须明确确认')
 const roots=defaults(home),batch=opt('source'),key=opt('target'),file=marker(roots,batch,key)
 const live=adapter('current')()
 if(key!=='all'){
  const link=JSON.parse(ordinary(path.join(roots.center,'state/offline-links',key+'.json')))
  ensure(live.people.some(x=>x.key===key)&&link.target===key&&link.source===batch,'批次不符')
 }
 live.recheck()
 // A denial is monotonic. Never roll it back because an optional archive read failed.
 if(!state(file)){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
  const fd=fs.openSync(checked(file),'wx',0o600)
  try{fs.writeFileSync(fd,json({batch,key,at:new Date().toISOString()}));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 }
 ensure(state(file),'撤销记录缺失')
 let catalog
 try{catalog=JSON.parse(ordinary(path.join(roots.center,'state/offline',batch,'catalog.json')))}catch{throw Error('撤销已保留，来源不可读待核')}
 ensure(catalog.source===batch,'撤销已保留，来源待核')
 live.recheck()
 return {disabled:true,batch,key}
}
export function offlineContext(){
 const roots=defaults(home)
 const key=idFor('codex\0'+process.env.CODEX_THREAD_ID)
 const link=path.join(roots.center,'state/offline-links',key+'.json')
 if(!fs.existsSync(link))return null
 const record=JSON.parse(ordinary(link))
 const {key:verified,target,chain,authority}=adapter('self')(roots)
 ensure(verified===key&&record.target===key&&/^[a-f0-9]{64}$/.test(record.source)&&(record.reference||/^[a-f0-9]{20}$/.test(record.from))&&
  JSON.stringify(chain)===JSON.stringify(record.chain),'绑定不符')
 active(roots,record.source,key)
 const check=(file,h)=>{ensure(sha(ordinary(file))===h,'接续原件已改变');return file}
 const origin=path.join(roots.center,'state/offline',record.source,'catalog.json')
 const bytes=ordinary(origin),catalog=JSON.parse(bytes)
 if(record.reference){
  ensure(catalog.source===record.source&&record.reference.scope.items.every(i=>catalog.items.filter(r=>json({area:i.area,file:i.file,sha256:i.sha256}).equals(json(r))).length===1),'逐件清单异常')
  const report=approvedRead(home,roots,record,target,chain)
  const final=adapter('self')(roots)
  ensure(final.key===verified&&final.authority===authority&&ordinary(link).equals(json(record))&&
   ordinary(origin).equals(bytes)&&same(defaults(home).center,roots.center),'身份或逐件清单已变化')
  approvedRead(home,roots,record,final.target,final.chain)
  active(roots,record.source,key)
  return report
 }
 ensure((!record.catalog||sha(bytes)===record.catalog)&&catalog.source===record.source&&catalog.rows.filter(r=>r.key===record.from).length===1&&
  catalog.rows.some(r=>r.key===record.from&&name(r)===name(target)&&r.manager===target.manager&&r.pair===target.pair&&
   r.group===target.group&&r.nonBusiness===target.nonBusiness&&r.duty===target.duty),'来源清单不匹配')
 const files=Object.entries(record.docs).map(([n,h])=>{
  ensure(['RULES.md','memory.md'].includes(n),'非法资料')
  return check(path.join(roots.center,'state/offline',record.source,'sessions',record.from,n),h)
 })
 const history=record.history.map(h=>{
  ensure(/^[a-f0-9]{64}$/.test(h),'非法历史')
  return check(path.join(roots.history,'independent',record.source,record.from,h+'.md'),h)
 })
 active(roots,record.source,key)
 const final=adapter('self')(roots)
 ensure(final.authority===authority&&final.key===key&&JSON.stringify(final.chain)===JSON.stringify(chain)&&ordinary(link).equals(json(record)),'读取期间权限或关联变化')
 ensure(bytes.equals(ordinary(origin))&&same(defaults(home).center,roots.center),'来源清单或路径已变化')
 active(roots,record.source,key)
 return {files,history,manager:target.manager,groups:[],common:[],rights:false}
}
function options(command,args){
 const paths='parent root center history output backup-output skill tasks external'
 const allowed=({
  prepare:'output from include', 'local-backup':'',verify:'file include',paths:paths+' rollback apply expect',
  init:paths+' blank file map apply expect include plan associate',recover:paths+' file map apply expect include plan associate undo',
  'offline-revoke':'source target confirmed'
 })[command].split(' ')
 const seen=new Set()
 for(let i=0;i<args.length;i++){
  if(command==='verify'&&args.length===1&&!args[i].startsWith('--'))break
  const k=args[i].slice(2)
  ensure(args[i].startsWith('--')&&allowed.includes(k)&&!seen.has(k),'未知或重复参数')
  seen.add(k)
  if(!['blank','rollback','apply','confirmed'].includes(k))ensure(args[++i]&&!args[i].startsWith('--'),'参数缺少值')
 }
 ensure(!seen.has('rollback')||!paths.split(' ').some(k=>seen.has(k)),'回退不接受路径覆盖')
 ensure(seen.has('apply')===seen.has('expect'),'应用须同时指定预演摘要')
}
function coverage(s){
 if(s.body.kind==='keeper-files')return materialCoverage(s)
 const {automation:a,missing,skipped}=s.body
 const taskItems=a?.rows?.length??0,t01=a?.t01?.sha256??null
 const taskIssues=checkTasks(a)
 const taskComplete=!!(taskItems&&t01&&taskIssues.length===0)
 const taskMaterialsComplete=!!(taskItems&&t01&&!checkTasks(a,{materialsOnly:true}).length)
 return {readable:true,taskItems,t01,taskComplete,taskMaterialsComplete,taskIssues,executionVerified:false,
  complete:taskComplete&&!missing.length&&!skipped.some(n=>/^(?:sessions|projects|global|advice|tasks)\//.test(n))}
}
export function offline(command,opt,args){
 options(command,args)
 if(command==='offline-revoke')return revoke(opt,args)
 const input=opt('file')||(command==='verify'?args[0]:null)
 const blank=args.includes('--blank'),apply=args.includes('--apply'),rollback=args.includes('--rollback')
 const overrides={parent:opt('parent'),workspace:opt('root'),center:opt('center'),history:opt('history'),output:opt('output'),
  backup:opt('backup-output'),skill:opt('skill'),tasks:opt('tasks'),external:opt('external'),rollback}
 ensure(!rollback||command==='paths','仅 paths 可回退路径')
 const include=opt('include')
 if(opt('from')){
  const from=checked(opt('from')),output=checked(overrides.output)
  ensure(!insideRoot(from,output)&&!insideRoot(output,from),'制包位置须在本次来源外')
  const data=recoveryInput(from,include),s=data.snapshot
  ensure(data.input==='directory'&&s.body.kind==='keeper-files','只从授权资料目录制包')
  const bytes=pack(s),file=path.join(output,'materials-'+s.sha256+'.zip')
  verifyMaterials(unpack(bytes))
  const guard=()=>ensure(recoveryInput(from,include).stamp===data.stamp,'资料来源已变化')
  if(state(file)){ensure(ordinary(file).equals(bytes),'输出已有不同内容');guard()}
  else publish([[file,bytes]],guard)
  return {file,sha256:sha(bytes),...coverage(s)}
 }
 ensure(!include||input,'附加根必须与目录来源一起核实')
 if(['prepare','local-backup'].includes(command)){
  const roots=defaults(home)
  const output=command==="prepare"?overrides.output||roots.output:roots.backup
  if(overrides.output&&!same(output,roots.output))ensure(!insideRoot(roots.backup,output)&&!insideRoot(output,roots.backup)&&!insideRoot(roots.output,output)&&!insideRoot(output,roots.output),'禁止临时输出覆盖专用根或嵌套')
  validate({...roots,output},home)
  const source=adapter('current')(),s=capture(roots,source),bytes=pack(s)
  inspect(unpack(bytes))
  const file=path.join(output,'keeper-'+s.sha256+'.zip')
  publish([[file,bytes]],made=>{if(made.length)source.recheck()})
  return {file,sha256:sha(bytes),version:s.sha256,time:s.body.time,items:s.body.items.length,sessions:s.body.sessions.length,history:s.body.history.length,...coverage(s),taskDigest:s.body.automation.sha256,missing:s.body.missing,skipped:s.body.skipped}
 }
 let plan,live,guard=()=>{},approvals=()=>{}
 if(command==='paths'){
  const roots=select(home,overrides)
  plan=planFiles(home,roots,[],'paths',{folders:rollback?[]:folders(roots)})
 }else{
  const map=opt('map'),file=opt('plan'),associate=opt('associate')
  ensure(blank?command==='init'&&!input&&!file&&!map&&!associate:input,'请选择原资料目录、解压目录、离线 ZIP 或明确空白初始化')
  const read=()=>blank?null:recoveryInput(input,include)
  const data=read(),s=blank?starter():data.snapshot
  const stamp=d=>sha(JSON.stringify([input,d?.stamp,map,map&&state(map),file,file&&state(file),associate,associate&&state(associate)]))
  const before=stamp(data)
  if(command==='verify')return {inputType:data.input,archiveIssues:data.archiveIssues,version:s.sha256,items:s.body.items?.length,
   ...coverage(s),taskDigest:s.body.automation?.sha256,missing:s.body.missing,ok:true}
  const roots=select(home,overrides)
  const parseFile=(file,isList)=>{
   if(!file)return null
   const data=JSON.parse(ordinary(file))
   ensure(data&&typeof data==='object'&&Array.isArray(data)===isList,'清单或计划格式不正确')
   return data
  }
  ;({plan,live,approvals}=preview(s,roots,blank,parseFile(map,true),before,planFiles,
   parseFile(file,false),data?.input??'blank',parseFile(associate,true)))
  plan.archiveIssues=data?.archiveIssues??[]

  guard=()=>{
   if(apply)approvals()
   for(const [f,old] of plan.watched)ensure(JSON.stringify(state(f))===JSON.stringify(old),'外改冲突')
   for(const b of plan.bindings)active(roots,plan.source,b.target)
   ensure(before===stamp(read()),'迁移输入发生变化')
  }
  guard()
 }
 const {apply:write,...report}=plan
 if(opt('undo'))return undo(home,report,opt('undo'),opt('expect'),guard)
 if(apply){
  live?.recheck()
  report.applied=write(opt('expect'),guard,(stage,file)=>{
   if(stage==='before'&&(file.endsWith('catalog.json')||file.includes(path.sep+'offline-links'+path.sep)||file.includes(path.sep+'keeper-layout'+path.sep))){
    guard();live?.recheck()
   }
   if(live&&stage==='after'&&file===report.write.at(-1))live.recheck()
  },made=>{report.undo=remember(home,report,made)})
  report.result={written:report.applied.length,projects:report.projects.map(x=>({name:x.name,directory:x.directory==='拟建'?'已准备目录':x.directory,registeredHere:false})),
   t01:report.provisioning.t01==='拟建'?'已落盘，未启用':report.provisioning.t01,scheduled:false,permissionsGranted:false}
 }
 return report
}
