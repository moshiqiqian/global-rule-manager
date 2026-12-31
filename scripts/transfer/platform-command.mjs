import {parseArgs} from 'node:util'
import {dirname,isAbsolute,normalize} from 'node:path'
import {ensure,sha,insideRoot} from '../engine/roots.mjs'
import {load,decode} from '../engine/codex-local.mjs'
import {catalogPlan,catalogState} from '../memory/platform-catalog.mjs'
import {platforms,detect,platformAdapter,verifiedScope,anchor,describe,demand} from '../engine/platform-scope.mjs'
import {publish} from './offline-io.mjs'

const options={
 roster:['role','apply','expect'],training:['role'],
 brief:['role','file','handoff','apply','expect'],evidence:['role','file','apply','expect'],
 find:['role','handoff','reply','summary','expect'],
 status:[],init:['apply','expect','roles','blank','hosted','binding-only','native'],read:['item','expect','summary'],coordinate:['file'],backup:['batch','apply','expect'],
 verify:['archive'],restore:['archive','batch','apply','expect'],undo:['receipt','batch','archive','apply','expect'],tasks:[]
}
export function initialize(ctx,o){
 const {scope,recheck}=ctx
 const plan=catalogPlan(scope)
 const sign=p=>sha(JSON.stringify(['init',scope.version,p.layoutVersion,p.create,p.directories,p.ids]))
 const token=sign(plan)
 const {create,directories,index}=plan
 const report={...describe(scope),token,create,directories,index,applied:0,filesWritten:0}
 recheck()
 ensure(sign(catalogPlan(scope))===token,'初始化目标发生变化')
 if(!o.apply)return report
 ensure(token===o.expect,'初始化预演已变化')
 const changed=create.length>0||directories.length>0
 if(changed)publish(plan.entries,recheck,()=>{},plan.folders,()=>{},()=>{
  const done=catalogPlan(scope)
  ensure(!done.create.length&&!done.directories.length,'目录或索引回读不符')
  recheck()
 })
 return {...report,initialized:true,applied:Number(changed),filesWritten:create.length}
}

export async function platformCommand([action='status',...args]){
 ensure(Object.hasOwn(options,action),'请选择 platform '+Object.keys(options).join('、'))
 const keys=['platform','manager','workspace','sandbox',...options[action]]
 const spec=Object.fromEntries(keys.map(k=>[k,{type:['apply','summary','roles','blank','hosted','binding-only','native'].includes(k)?'boolean':'string'}]))
 const {values:o,tokens}=parseArgs({args,options:spec,strict:true,tokens:true})
 ensure(tokens.every(t=>t.kind==='option')&&tokens.length===Object.keys(o).length,'参数不完整或重复')
 ensure(Object.values(o).every(v=>v===true||typeof v==='string'&&v.length>0&&v.trim()===v&&!/[\u0000-\u001f]/.test(v)),
  '不接受空参数或控制字符')
 if(options[action].includes('apply'))ensure(!!o.apply===!!o.expect,'应用必须使用同一次预演的 --expect')
 if(action==='init'){
  ensure(!o['binding-only']||!(o.roles||o.native||o.blank),'单独绑定不能与六岗操作合用')
  if(!o['binding-only']&&(o.hosted||o.blank||o.native))o.roles=true
  ensure(!o.roles||!o.sandbox,'六岗须使用已核实的本端项目根，不接受替代目录')
 }
 let hint,ctx
 const pending=reason=>{
  ensure(action==='status',reason+'，待接入')
  return {platform:hint?.platform??null,identity:'pending',access:false,reason,
   initialized:false,createdSessions:0,permissionsGranted:false,scheduled:false}
 }
 ensure(!o.platform||platforms.includes(o.platform),'未知平台')
 try{hint=detect(o.platform)}catch{return pending('请核实本机 Orca 当前对话及唯一工作区')}
 if(hint.reason)return pending(hint.reason)
 const personnel=options[action].includes('role')
 ensure(hint.platform==='codex'||personnel||['status','init','read','coordinate'].includes(action),'本工具未接入任务、归档或迁移权限')
 if(personnel)ensure(!o.sandbox&&(hint.platform!=='codex'||action==='find'&&o.summary&&!o.handoff&&!o.reply&&!o.expect),
  '请在本端原对话核查，Codex 仅支持 platform find --role 岗位 --summary，派单沿用原入口')
 try{ctx=verifiedScope(await platformAdapter(hint.platform,o,personnel?'find':action))}
 catch(error){
  const reason=['当前宿主登记不符','当前原生句柄工具待核','原生号字段缺失','当前原生会话不符','宿主目录冲突','需明确宿主工作区存放根与管家根',
   '工具、工作区存放根与管家根不一致','现装入口不能改用其他管家根','当前工作区不在明示的项目根'].includes(error.message)?
   error.message:'当前工具、项目实例、目录或登记待核'
  return pending(reason+'。请从原项目对话核实宿主当前记录和两根后重试')
 }
 if(action==='status'){
  const view={...describe(ctx.scope),index:catalogState(ctx.scope),capabilities:{
   files:'platform init --roles',binding:'platform init',native:'platform init --native',
   read:'platform read --summary',coordinate:'platform coordinate --file 仅分级，不派发',
   ...(hint.platform==='codex'?{}:{formal:'正式协调缺本端受管派单与在岗授权适配',
    roster:'platform roster --role 岗位，按现行授权登记直属主岗，不授职',find:'platform find --role 岗位 --summary，核本端职责、接续依据与正式派单资格',
    brief:'platform brief 核原交代文件，不发送',training:'platform training 查本端当期要求和凭据',
    evidence:'platform evidence 由本端直属登记已有送达、直接复述和验收原证'})}}
  ctx.recheck()
  return view
 }
 if(personnel){
  const {findRole}=await import('./platform-find.mjs')
  return findRole(ctx,o,action)
 }
 if(action==='init'&&o.roles){
  const {initializeRoles}=await import('./platform-init.mjs')
  return initializeRoles(ctx,o)
 }
 if(action==='init')return initialize(ctx,o)
 if(action==='coordinate'){
  const file=o.file
  ensure(file&&isAbsolute(file)&&normalize(file)===file&&insideRoot(ctx.scope.workspace,file)&&
   /\.json$/i.test(file),'仅接受当前已核项目下的分级 JSON 绝对路径')
  const {verification}=await import('./coordination-verify.mjs')
  ctx.recheck()
  const input=load(file,131072)
  const view=verification(JSON.parse(decode(input)))
  ctx.recheck()
  ensure(load(file,131072).equals(input),'分级输入有变化')
  return {...view,changed:false,permissionsGranted:false}
 }
 if(action==='read'){
  if(o.summary&&!o.item){
   ensure(!o.expect,'具体资料请逐件核对版本')
   return overview(ctx,true)
  }
  const result=await lookup(ctx,o)
  if(!o.summary)return result
  const ok=!result.pending
  return {platform:ctx.scope.platform,identity:'verified',readable:ok,
   ...(o.item==='preference'&&ok?{publicVersion:result.sha256}:{}),
   ...(ok?{}:{reason:result.reason??'原件缺失或未核'}),permissionsGranted:false}
 }
 demand(ctx.scope)
 if(['backup','restore','verify','undo'].includes(action)){
  const {transfer}=await import('./platform-recovery.mjs')
  return transfer(ctx,action,o)
 }
 const {taskView}=await import('../automation/platform-tasks.mjs')
 return taskView(ctx)
}

async function lookup(ctx,o){
 const s=ctx.scope
 ensure(o.item,'请指定 --item')
 if(o.item==='index')return overview(ctx,false,o.expect)
 if(o.item==='personal')o={...o,item:s.platform==='codex'&&!s.sandbox?'M02':'memory'}
 anchor(s)
 if(s.platform!=='codex'&&o.item.startsWith('group:')){
  const {groupView}=await import('../memory/platform-roles.mjs')
  return groupView(ctx,o.item,o.expect)
 }
 if(s.platform==='codex'&&!s.sandbox&&/^(C01|M02|D0[12]|TS0[12]|CG0[12]|group:[a-z]+)$/.test(o.item)){
  const {localLessons}=await import('../memory/local-lessons.mjs')
  const group=o.item.startsWith('group:')
  const {document,version,groups}=localLessons({lessons:true,document:group?undefined:o.item,expect:o.expect},
   {workspace:dirname(ctx.scope.workspace),manager:ctx.scope.manager},{partial:true})
  const selected=group?groups.find(g=>g.id===o.item.slice(6)):document
  ensure(selected,'当前组或原件不在可读范围')
  ctx.recheck()
  return {platform:'codex',source:'existing',document:selected,version,permissionsGranted:false,
   ...(group&&selected.sharedRead===false?{pending:true,reason:'共享来源待核'}:{})}
 }
 const {readItem}=await import('../memory/platform-read.mjs')
 return readItem(ctx,o.item,o.expect)
}

// Only aggregate facts cross the handoff. Do not return a member ID,
// personal digest, locator, access token or any text from the originals.
async function overview(ctx,summary,expect){
 const s=ctx.scope
 anchor(s)
 const {currentIndex}=await import('../memory/platform-catalog.mjs')
 const check=async item=>{
  try{return await lookup(ctx,{item})}
  catch{return {pending:true}}
 }
 const pref=await check('preference')
 const result={platform:s.platform,identity:'verified',publicVersion:pref.sha256??null,
  preference:!pref.pending,personal:false,group:s.groups.length>0,external:false,shared:false,permissionsGranted:false}
 let existing
 if(s.platform==='codex'&&!s.sandbox){
  const {localLessons}=await import('../memory/local-lessons.mjs')
  try{
   const view=localLessons({lessons:true},{workspace:dirname(s.workspace),manager:s.manager},{partial:true})
   existing=view
   result.personal=view.items.some(x=>x.id==='M02')
   const reports=s.groups.map(g=>view.groups.find(x=>x.id===g.id))
   result.external=result.group&&reports.every(g=>g?.documents.length===2)
   result.shared=result.group&&reports.every(g=>g?.originRead&&g.sharedRead!==false&&g.rules.length>0)
  }catch{/* An unavailable local original does not authorize any other route. */}
 }else{
  result.personal=!(await check('personal')).pending
  if(s.platform!=='codex'){
   if(result.group){
    const {groupView}=await import('../memory/platform-roles.mjs')
    existing=await groupView(ctx)
    result.external=existing.groups.every(g=>g.documents.length===2)
    result.shared=existing.groups.every(g=>g.sharedRead)
   }
   if(!result.shared)result.reasons={
    ...(!result.group?{group:s.groupReason??'缺本端职责依据'}:{}),
    ...(!result.external?{external:result.group?'适用外置正本未齐':'缺本端职责授权'}:{}),
    shared:result.group?'缺可核的适用原件或负责人批准的共享要点':'缺本端组授权'}
  }
 }
 const missing=['preference','personal','group','external','shared'].filter(k=>!result[k])
 const actual=summary?{}:currentIndex(s,existing,expect)
 ctx.recheck()
 anchor(s)
 return {...result,missing,...actual}
}
