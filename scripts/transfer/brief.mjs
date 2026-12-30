import {inspectTrail} from './continuity.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {check,inventory,cli,center} from './snapshot.mjs'
import {update,record,verifiedHere} from './dispatch.mjs'
import {hash} from '../engine/core.mjs'
const bare=id=>id?.replace(/^orca_session_id:/,'')
const roles={
 综合:'统筹优先级与目录，按语义派给开发、质检、测试主对话，其他执行事务交杂活。',
 开发:'实现、修复、自测和按授权发布。修改前核实远端主分支、最新提交和本地差异。自测后先经开发主对话转独立质检。',
 质检:'独立复核开发交付，基于同一版本检查证据与回归，问题退回原开发专项，修复后复检。',
 测试:'明确测试范围和数据边界，隔离验证正常、异常与回归路径，记录可复现证据。',
 杂活:'负责非开发执行事务。开发、质检、测试任务分别交对应主对话。'
}
export function briefing({rows,from,target,dir,change={},send,adopt=false,onlyChanges=false,version,retry=false,generation=1}){
 const get=id=>{
  const a=rows.filter(r=>r.id===bare(id))
  check(a.length===1&&a[0].workspace.endsWith('::'+a[0].path)&&path.basename(a[0].path)===a[0].project,'项目或身份不唯一')
  return a[0]
 }
 const m=get(from),r=get(target)
 check(r.id!==m.id&&m.project==='综合'&&r.manager===m.project+'/'+m.name,'仅直属主对话可交代')
 const role=r.project==='综合'?r.name:r.project
 const paired=['开发','质检'].includes(r.project)
 if(paired)check(rows.filter(x=>x.project===(role==='开发'?'质检':'开发')&&x.name===r.name).length===1,'缺少唯一同名配对')
 const common=paired||['开发','质检'].includes(role)?'development 组的开发与质检 D01、D02 单份原件。若未同时命中组和两份来源，回报直属主管核实名册与受限索引。开发和质检独立记录，按同版证据交接':role==='测试'?'测试组共用规则和注意事项，区分待核和已验':'综合分工规则，个人记忆不共享'
 const fields={
  岗位:r.name+'，'+roles[role]+(r.project==='综合'?'负责复用专项、交代职责、派单与验收。':'在专项范围内直接执行。'),
  项目:r.project+'，目录 '+r.path+'，工作区 '+r.workspace,
  规则:'遵守项目 AGENTS.md。启动和接新任务运行 resolve-rules.mjs --lessons，核对 '+common+'。只使用本身份资料，经验不授权。',
  权限:'优先文档和命令行。界面、外发、发布和真实业务写入需各自明确授权。禁止混用同名会话。',
  验收:'交付版本、变更范围、验证方法与结果、风险和缺项。质检通过前不能宣称验收完成。',
  回信:'完成、遇阻或需决策时仅回直属 '+m.name+'。handoff 用 orca orchestration reply --id 原消息号，普通派单用 orca agent send orca_session_id:'+m.id+'。派出后不轮询，不重复回执。',

 }
 const file=path.join(dir,hash([generation,m.id,m.key,m.workspace,r.projectId,r.workspace,r.id,r.key,r.name].join('\0'))+'.json')
 const prior=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null
 check(adopt||retry||!prior?.pending,'上次发送结果待核实，禁止重发')
 const extra={...prior?.extra,...change}
 for(const [key,value] of Object.entries(extra)){
  check(typeof value==='string'&&value.trim().length>=4&&!Object.hasOwn(fields,key),'变更须补充具体条款，不覆盖职责')
  fields['补充·'+key]=value
 }
 const delta=Object.entries(fields).filter(([k,v])=>prior?.fields[k]!==v&&(!onlyChanges||k.startsWith('补充·')))
 const text=retry&&prior?.version===version?prior.text:delta.map(([k,v])=>k+'　'+v).join('\n')
 const state=!text?'unchanged':prior?'changed':'initial'
 if((text||prior?.pending)&&(send||adopt)){
  fs.mkdirSync(dir,{recursive:true})
  const lock=file+'.lock'
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
  const set=pending=>{
   fs.writeFileSync(file+'.tmp',JSON.stringify({fields,extra,pending,text,version,at:new Date().toISOString()}))
   fs.renameSync(file+'.tmp',file)
  }
  try{
   check((fs.existsSync(file)?fs.readFileSync(file,'utf8'):null)===(prior?JSON.stringify(prior):null),'已由其他进程更新')
   if(!adopt){set(true);send(r.id,(version?'培训 '+version+'。请复述职责、限制与回信路径，回复直属主对话。\n':'')+text)}
   set(false)
  }finally{fs.unlinkSync(lock)}
 }
 return {state,text}
}
export function deliveryPlan(r,from,version,change={}){
 check(version&&r?.verified&&r.active&&r.managerId===from&&!inspectTrail(r),'身份或版本待核')
 check(!['待处理','已送达待复述'].includes(r.status),'等待原消息核实，不重发')
 check(r.version!==version||['明确未送达','待补训'].includes(r.status),'此版本已登记')
 check(!r.required||r.required===version||r.required===r.version,'只接受当前要求版本')
 const retry=r.status==='明确未送达'&&r.version===version
 const onlyChanges=verifiedHere(r)||r.status==='待补训'
 if(onlyChanges&&!retry)check(Object.keys(change).length,'补训只发送变化内容')
 return {onlyChanges,retry,generation:r.generation}
}
export function introduce(target,options){
 const rows=inventory(),from=bare(process.env.ORCA_AGENT_SESSION_ID)
 for(const id of [from,bare(target)]){
  const places=cli('agent','show','orca_session_id:'+id).places
  const matches=rows.filter(r=>r.id===id)
  check(matches.length===1&&places[0].worktreeId===matches[0].workspace&&
   (places[0].title===undefined||places[0].title===matches[0].name),'工作区或会话名称未核实')
 }
 const targets=rows.filter(r=>[from,bare(target)].includes(r.id))
 const trees=cli('worktree','list').worktrees
 check(targets.every(r=>trees.some(t=>t.id===r.workspace&&t.instanceId==null&&!t.isArchived&&t.path===r.path&&t.projectId===r.projectId)),
  '带号工作区缺少独立激活及直属连续性依据')
 let onlyChanges=false,retry=false,generation=1
 const version=options.version
 if(options.deliver){
  check(version&&!options.adopt,'发送需指定版本')
  update(list=>{
   const r=list.find(x=>x.id===bare(target))
   const plan=deliveryPlan(r,from,version,options.change)
   retry=plan.retry
   generation=plan.generation
   onlyChanges=plan.onlyChanges
  },rows)
 }
 return briefing({rows,from,target,dir:path.join(center,'state/transfer/briefings'),...options,onlyChanges,retry,generation,
  send:options.deliver?(id,text)=>{
   const ref='发送待核-'+Date.now()+'-'+hash(text).slice(0,16)
   update(list=>record(list,from,id,version,'待处理',ref),rows)
   const res=cli('agent','send','orca_session_id:'+id,text)
   check(res,'回执待查')
   update(list=>record(list,from,id,version,res.status==='delivered'?'已送达待复述':'待处理',res.requestId||res.messageId||ref),rows)
  }:null})
}
