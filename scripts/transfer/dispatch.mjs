import fs from 'node:fs'
import {paths,transaction,merge,section,validTable,validView,renderTable} from './views.mjs'
import path from 'node:path'
import {check,center,inventory,desktopCodex} from './snapshot.mjs'

const terms={
 开发:'开发 实现 修复 发布 代码',质检:'质检 审查 复核 评审',测试:'测试 验证 回归',杂活:'杂活 其他执行事务',
 '记忆管理 Skill':'记忆 工作区 管家 global-rule-manager 规则 培训 派单',
 'AI 质检':'AI质检 智能质检',报价插件:'报价插件 报价扩展',浏览器插件:'浏览器插件 浏览器扩展',
 'Hexo 博客':'Hexo 博客',临时开发任务:'临时开发任务 临时需求',国际机票质检测试:'国际机票质检测试 国际机票'
}
const duty={开发:'实现与自测',质检:'独立复核与复检',测试:'验证及回归',杂活:'非开发执行',综合:'统筹专项及验收'}
const addr=id=>'orca_session_id:'+id
const bare=id=>id?.replace(/^orca_session_id:/,'')
const key=r=>r.project+'/'+r.name
const unique=a=>a.length===1?a[0]:null
const valid=r=>r&&desktopCodex(r)&&r.workspace.endsWith('::'+r.path)&&path.basename(r.path)===r.project&&r.projectId==='repo:'+r.workspace.split('::')[0]
export function reconcile(live,prior=[],now=new Date().toISOString()){
 const rows=[]
 for(const r of live){
  if(key(r)==='综合/综合')continue
  const m=unique(live.filter(x=>key(x)===r.manager))
  const other={开发:'质检',质检:'开发'}[r.project]
  const pair=other&&unique(live.filter(x=>x.project===other&&x.name===r.name))
  const distinct=x=>x&&unique(live.filter(y=>y.id===x.id))&&unique(live.filter(y=>y.key===x.key))
  const ok=!!(valid(m)&&valid(r)&&distinct(m)&&distinct(r)&&(!other||(valid(pair)&&distinct(pair)))&&unique(live.filter(x=>key(x)===key(r)))&&unique(live.filter(x=>x.id===r.id)))
  const old=prior.find(x=>x.id===r.id&&x.key===r.key&&x.workspace===r.workspace&&x.managerId===m?.id&&x.managerKey===m?.key&&x.managerWorkspace===m?.workspace)
  const same=old&&old.name===r.name&&!old.retired&&old.manager===r.manager&&old.pair===(pair?addr(pair.id):null)
  rows.push({...r,managerId:m?.id,managerKey:m?.key,managerWorkspace:m?.workspace,address:addr(r.id),pair:pair?addr(pair.id):null,
   words:terms[r.name]||r.name,duty:duty[r.project]+'·'+r.name,checked:now,active:old?.active??true,verified:ok,required:same?old.required:null,
   generation:same?old.generation||1:1+(prior.find(x=>x.id===r.id)?.generation||0),history:prior.find(x=>x.id===r.id)?.history||[],version:same?old.version:'待核',status:same?old.status:'待核',proof:same?old.proof:null})
 }
 for(const old of prior)if(!rows.some(r=>r.id===old.id))rows.push({...old,verified:false,active:false,retired:true,address:null,pair:null})
 return rows
}
const scope=r=>JSON.stringify([r.generation,r.managerId,r.managerKey,r.managerWorkspace,r.projectId,r.workspace,r.id,r.key,r.name,r.pair])
export const verifiedHere=r=>r.history.some(e=>e.scope===scope(r)&&e.status==='已通过'&&e.review?.approval===e.proof)
export const ready=r=>r.active&&r.verified&&r.status==='已通过'&&r.required===r.version&&r.history.some(e=>e.scope===scope(r)&&e.version===r.version&&e.status==='已通过'&&e.review?.approval===r.proof)
export function lookup(rows,manager,query,project){
 check(rows.length,'名册待初始化，请核对后执行 roster --confirmed')
 const pool=rows.filter(r=>r.active&&(r.manager===manager||r.managerId===bare(manager))&&(!project||project===r.project))
 const q=query.trim().toLowerCase()
 const exact=pool.filter(r=>r.name.toLowerCase()===q||key(r).toLowerCase()===q)
 const match=unique(exact.length?exact:pool.filter(r=>r.words.toLowerCase().split(' ').some(w=>q.includes(w))))
 check(match&&match.verified,'未命中或有歧义，请按直属项目核实名册')
 return {name:key(match),address:ready(match)?match.address:null,status:match.status==='已通过'&&!ready(match)?'凭据或版本待核':match.status,version:match.version,dispatchable:ready(match)}
}
export function record(rows,actor,id,version,status,evidence,now=new Date().toISOString()){
 const r=unique(rows.filter(x=>x.id===bare(id)&&!x.retired))
 check(r&&r.managerId&&r.managerId===bare(actor)&&r.verified,'仅限已核实的直属主对话')
 const review=status==='已通过'||status==='待补训'&&r.status==='已送达待复述'?evidence:null
 const proof=review?review.approval:evidence
 const valid=x=>typeof x==='string'&&!!x.trim()&&!/[|\r\n]/.test(x)&&x.length<=160
 check(valid(version)&&valid(proof),'缺少版本或证据')
 check(['待处理','已送达待复述','已通过','明确未送达','待补训','停用','恢复'].includes(status),'未知状态')
 const current=scope(r),history=r.history.filter(e=>e.scope===current)
 if(history.some(x=>x.proof===proof&&x.version===version&&x.status===status))return false
 check(r.active||status==='恢复','已停用')
 const deferred=r.required&&r.required!==r.version
 const waiting=['已送达待复述','待处理'].includes(r.status)
 if(r.status==='已送达待复述')check(['已通过','待补训','停用'].includes(status),'已送达，须核对原复述，不得重发')
 if(waiting&&status!=='停用')check(version===r.version,'先核实原回执，不得跨版重发')
 if(deferred)check(version===r.required||waiting&&version===r.version||status==='停用','只接受当前要求版本')
 if(r.version===version&&ready(r)&&!['停用','待补训'].includes(status))return false
 if(r.version!==version)check(!history.some(x=>x.version===version),'旧版不能覆盖新版')
 if(review){
  check(['managerId','managerKey','managerWorkspace','projectId','workspace','id','key','name'].every(k=>r[k]&&review[k]===r[k])&&review.version===version,'复述身份或版本不符')
  const ids=[review.delivery,review.reply,review.approval]
  check(ids.every(x=>valid(x)&&/^[\w.-]+$/.test(x))&&new Set(ids).size===3&&review.verdict===(status==='已通过'?'通过':'未通过'),'需独立送达、复述及直属验收凭据')
  check(r.status==='已送达待复述'&&r.version===version&&r.proof===review.delivery&&history.at(-1)?.proof===review.delivery,'缺少本身份送达凭据')
  for(const row of rows)for(const e of row.history){
   const used=[e.proof,e.review?.reply,e.review?.approval,e.review?.delivery].filter(Boolean)
   check(!used.some(x=>ids.slice(1).includes(x)),'复述或审批凭据重复')
  }
 }
 if(status==='已送达待复述')check(!rows.some(x=>x.history.some(e=>[e.proof,e.review?.reply,e.review?.delivery].includes(proof)&&!(e.scope===current&&e.version===version&&e.status==='待处理'))),'送达证据重复')
 const entry={actor:r.managerId,id:r.id,workspace:r.workspace,scope:current,version,status,proof,at:now}
 if(review)entry.review={verdict:review.verdict,delivery:review.delivery,reply:review.reply,approval:proof}
 r.history.push(entry)
 Object.assign(r,{version,required:deferred?r.required:version,status:status==='恢复'?'待补训':status,active:status!=='停用',proof,checked:now})
 return true
}
export function table(rows){
 const lines=['# 从对话派单表','','[派单入口](派单入口.md) · [主从索引](主从对话.md) · [本机登记](从对话派单表.json)','','仅在用、身份已核实且培训通过的行可派。关闭标签不表示停用。记录由直属主对话核实，勿手改派生表。','',
 '| 直属主对话 | 项目 / 工作区 | 实际名 | 职责和匹配词 | 稳定编号 | 派单地址 | 同名对应 | 培训版本 | 状态 | 证据 | 核验时间 UTC | 可派 |',
 '|---|---|---|---|---|---|---|---|---|---|---|---|']
 for(const r of rows.filter(x=>!x.retired))lines.push('| '+[r.manager,r.project+' / '+r.path,r.name,r.duty+' '+r.words,r.key,ready(r)?r.address:'暂停',r.pair?('配对 '+r.name):'—',r.version,!r.active?'停用':!r.verified?'映射待核':r.status==='已通过'&&!ready(r)?'凭据或版本待核':r.status,r.proof||'—',r.checked,ready(r)?'是':'否'].map(x=>String(x).replace(/[|\r\n]/g,' ')).join(' | ')+' |')
 return lines.join('\n')+'\n'
}
export const transactional=true
export function readRows(base=center,{repairIndex=false}={}){
 const p=paths(base)
 check(!fs.existsSync(p.lock)&&!fs.existsSync(p.journal),'派单维护未完成，暂不可派')
 if(!fs.existsSync(p.json))return []
 const data=JSON.parse(fs.readFileSync(p.json,'utf8'))
 if(data.schema!==2)return data.rows.map(r=>({...r,verified:false,required:null}))
 const part=section(data.rows,ready)
 check(p.files.slice(0,3).every((f,i)=>{
  if(!fs.existsSync(f))return false
  const text=fs.readFileSync(f,'utf8')
  if(!i)return validTable(text,table(data.rows))
  if(!repairIndex||i!==2)return validView(text,part)
  const chunks=text.split('<!-- dispatch-v2 -->')
  return chunks.length===3&&'<!-- dispatch-v2 -->'+chunks[1]+'<!-- dispatch-v2 -->'===part
 }),'入口不同步，暂停派单')
 return data.rows
}
function mismatches(files){
 const [,,,json]=files
 const data=json&&JSON.parse(json),mark='<!-- dispatch-v2 -->'
 const rows=data?.rows||[]
 return files.slice(0,3).flatMap((text,i)=>{
  if(!text?.includes(mark))return []
  const parts=text.split(mark)
  const expected=i?section(rows,ready):mark+'\n'+table(rows)+mark
  return data?.schema===2&&parts.length===3&&mark+parts[1]+mark===expected?[]:[i]
 })
}
export function viewConflicts(base){
 const p=paths(base)
 return mismatches(p.files.map(f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):null)).map(i=>p.files[i])
}
export function update(fn,live=inventory(),base=center){
 return transaction(base,([sheet,entry,index,json])=>{
  check(!mismatches([sheet,entry,index,json]).length,'自动区有人工变更，保留原件')
  const prior=json?JSON.parse(json).rows:[]
  const rows=reconcile(live,prior)
  for(const r of rows)if(r.status==='已通过'&&!r.history.some(e=>e.review&&e.scope===scope(r)))r.status='历史验收待核'
  fn?.(rows)
  const part=section(rows,ready)
  const data=[renderTable(sheet,table(rows),json?table(prior):null),merge(entry||'# 派单入口\n\n[从对话派单表](从对话派单表.md)',part),merge(index||'<!-- global-rule-manager / teams-v1 -->\n# 主从对话和外置记忆',part),JSON.stringify({schema:2,rows},null,2)]
  return {data,result:{total:rows.filter(x=>x.active).length,verified:rows.filter(x=>x.verified).length,ready:rows.filter(ready).length}}
 })
}
export function trainingPlan(rows,actor,version){
 check(actor&&version,'缺少主对话或版本')
 const pool=rows.filter(r=>r.active&&r.managerId===bare(actor))
 if(!pool.length)return [{action:'待处理，请核实主管、工作区或初始化名册'}]
 return pool.map(r=>{
  if(r.verified){
   check(!r.required||version===r.required||!r.history.some(e=>e.scope===scope(r)&&e.version===version&&e.version!==r.required),'禁止回退培训版本')
   r.required=version
  }
  if(r.verified&&r.version!==version&&['已送达待复述','待处理'].includes(r.status))return {name:key(r),id:r.id,action:'先核实原回执与复述，禁止重发'}
  return {name:key(r),id:r.id,action:!r.verified?'待核映射':ready(r)?'跳过':r.version!==version?(verifiedHere(r)?'仅补变化':'核实存量后首次交代'):
   ({已送达待复述:'等主动回信',明确未送达:'允许补投',待补训:'仅补变化'})[r.status]||'待处理，禁止重发'}
 })
}
