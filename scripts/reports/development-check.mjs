import fs from 'node:fs'
import {get,hash,main,paths,target} from '../engine/core.mjs'
import {requireManager} from '../catalog/access.mjs'
import {sessions} from '../catalog/catalog.mjs'
import {resolve} from '../resolve-rules.mjs'
import {groupRoster,groupDocs} from '../sessions/groups.mjs'
import {visibleLines} from '../memory/shared-markdown.mjs'
import {sourceState,projectSource} from '../memory/group-source.mjs'
import {approvedExamples} from '../memory/development-approval.mjs'
import {expectedDevelopment,projects,verifyDevelopmentRoot,stoppedPair} from '../sessions/development.mjs'

const topics=['验证完整流程','保全原始数据','异常恢复','真实使用者验收']
const stamp=s=>[s.mtimeNs,s.ctimeNs,s.size,s.ino].join('/')
function originals(ctx){
 return groupDocs('development').map(({id,locator})=>{
  const f=target(ctx,locator.slice(7)),s=fs.lstatSync(f,{bigint:true})
  if(!s.isFile()||s.nlink!==1n||s.size>1048576n)throw Error('共用原件异常')
  const bytes=fs.readFileSync(f),lines=visibleLines(bytes.toString('utf8')).filter(l=>l!==null)
  if(stamp(s)!==stamp(fs.lstatSync(f,{bigint:true})))throw Error('共用原件变化')
  const found=topics.filter(k=>lines.some(l=>{
   if(id==='D01')return l.includes(k)&&l.trim().length>k.length+8
   const cols=l.split('|').map(x=>x.trim())
   return cols[1]===k&&cols[2]?.length>=4&&cols[3]?.length>=4
  }))
  return {id,locator,version:stamp(s),sha256:hash(bytes),found}
 })
}
export function developmentCheck(ctx){
 requireManager(ctx)
 const expected=expectedDevelopment(ctx)
 if(!expected)return {ok:false,issues:['缺少权威派单表'],rows:[],expected:null,passed:0}
 const root=verifyDevelopmentRoot(ctx)
 const docs=originals(ctx),roster=groupRoster(ctx),all=sessions(ctx)
 const issues=[],rows=[]
 for(const p of projects)if(expected.filter(r=>r.project==='综合'&&r.name===p).length!==1)issues.push(p+'主管缺失或重复')
 const versionSet=new Set()
 const registry=get(ctx,'global/session-groups.json',null)?.groups?.find(g=>g.id==='development')
 if(!registry)issues.push('缺少开发与质检组登记')
 for(const r of expected){
  const {project,name,key,workspace,manager}=r
  const errors=[],lead=project==='综合'
  const result={project,name,key,workspace,manager,errors}
  rows.push(result)
  const b=all.find(x=>x.platform==='codex'&&x.key===key)
  const member=roster?.formal?.get(key)
  if(!r.verified||!b||b.scope!=='general'||(lead?!roster?.formal?.leads.has(key):member?.project!==project||member.manager!==r.managerKey)){
   errors.push('工作区或稳定身份未核实')
   continue
  }
  if(!lead){
   const pair=expected.filter(x=>x.name===name&&projects.includes(x.project)&&x.project!==project)
   if(!pair.length&&stoppedPair(ctx,r,expected))result.pairStatus='对侧已核实停用'
   else if(pair.length!==1||pair[0].key===key||pair[0].workspace===workspace||pair[0].id===r.id||
      r.pair!==pair[0].address||pair[0].pair!==r.address)errors.push('同名配对不唯一或身份重叠')
  }
  try{
   const stored=get(ctx,b.folder+'/sources.json',{})
   if(!stored.groupDocs?.includes('development')||!docs.every(d=>stored.ids?.includes(d.id)))errors.push('缺少来源登记')
   const answer=resolve(ctx,{target:key,lessons:true})
   const g=answer.groups?.find(x=>x.id==='development')
   if(answer.folder!==b.folder||!g||!b.groupRoles?.development){errors.push('目标未解析到同一业务组');continue}
   result.role=g.role
   if(g.role!==(lead&&name==='开发'?'owner':'member')||(lead&&name==='开发'&&registry?.owner!==key))errors.push('角色异常')
   result.version=g.version
   result.pendingRefresh=g.pendingRefresh
   result.personalLessonsPending=answer.lessons?.pendingRefresh
   if(!g.version||g.pendingRefresh!==false)errors.push('组版本待刷新')
   else versionSet.add(g.version)
   result.sources=docs.filter(d=>answer.scopeIds.includes(d.id)&&answer.items.some(x=>x.id===d.id&&x.ref===d.locator)&&
     g.documents.some(x=>x.id===d.id&&x.locator===d.locator&&x.version===d.version)).map(d=>d.id)
   if(result.sources.length!==docs.length)errors.push('解析来源或正本版本不一致')
   result.rules=g.rules?.length??null
   result.experiences=g.experiences?.length??null
   const approvedSource=sourceState(ctx,'development',registry?.owner)
   if(approvedSource){
    const view=projectSource(approvedSource,g.role,true)
    if(approvedSource.disabled||approvedSource.digest!==g.version||g.issue||
       JSON.stringify(view.references)!==JSON.stringify(g.references)||
       JSON.stringify(view.exceptions)!==JSON.stringify(g.exceptions)||
       JSON.stringify(view.experiences)!==JSON.stringify(g.experiences?.filter(e=>e.kind==='experience'))||
       JSON.stringify(view.rules)!==JSON.stringify(g.rules?.slice(0,view.rules.length)))
     errors.push('外置共享范围、引用、摘要或版本待核')
    result.references=view.references
    continue
   }
   result.shortRules=topics.filter(k=>g.rules?.some(x=>x.startsWith(k)&&x.length>k.length+2))
   result.cases=docs.find(d=>d.id==='D02'&&result.sources.includes(d.id))?.found||[]
   for(const k of topics)if(!result.shortRules.includes(k)||!result.cases.includes(k)||!docs[0].found.includes(k))errors.push(k+'短条或案例缺失')
   const approved=approvedExamples(ctx,registry?.owner,g.rules||[])
   const actual=(g.experiences||[]).filter(x=>x.kind==='development-case')
   for(const topic of topics){
    const entries=actual.filter(x=>x.topic===topic)
    if(entries.length!==1)errors.push(topic+'经验缺失或重复')
    else if(JSON.stringify(entries[0])!==JSON.stringify(approved?.entries.find(x=>x.topic===topic)))errors.push(topic+'经验来源或内容不一致')
   }
   result.approvedExperiences=actual.map(x=>({topic:x.topic,contentHash:hash(JSON.stringify([x.text,x.check,x.example,x.verification])),sources:x.sources,authorizesAction:x.authorizesAction}))
   if(!actual.every(x=>g.rules.includes(x.text)&&x.sources[0].locator==='RULES.md'&&x.sources[0].title==='组内共享规则'&&
     docs.every(d=>x.sources.some(s=>s.id===d.id&&s.locator===d.locator))&&x.example&&x.verification&&!x.authorizesAction))
    errors.push('经验与规则或外置来源不匹配')
   if(!approved||actual.length!==topics.length||JSON.stringify(actual)!==JSON.stringify(approved.entries))errors.push('批准经验内容或出处不一致')
   if(result.experiences===null)errors.push('受控经验字段未返回')
  }catch{errors.push('目标解析失败')}
 }
 for(const b of all)if(b.groupRoles?.development&&!expected.some(x=>x.key===b.key))issues.push('非在用身份误入 '+b.key)
 if(versionSet.size!==1)issues.push('组版本缺失或不唯一')
 if(JSON.stringify(expected)!==JSON.stringify(expectedDevelopment(ctx))||JSON.stringify(docs)!==JSON.stringify(originals(ctx)))issues.push('核验期间名册或原件变化')
 const passed=rows.filter(r=>!r.errors.length).length
 return {root,ok:!issues.length&&passed===expected.length&&passed>0,expected:expected.length,passed,issues,docs,rows}
}
main(import.meta.url,()=>{
 const report=developmentCheck(paths())
 if(!report.ok)process.exitCode=1
 return report
})
