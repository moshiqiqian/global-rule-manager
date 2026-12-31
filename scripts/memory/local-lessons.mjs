// Local read only. No session initialization, roster repair, publication,
// indexing, global paths(), server connection or task discovery.
import fs from 'node:fs'
import path from 'node:path'
import {pair,current,registry,identify,currentBinding,history,clientFor,load,decode,read,digest,unique,localSources} from '../engine/codex-local.mjs'
import {ensure,checked,sha} from '../engine/roots.mjs'
import {normalizeCodexPin} from '../sessions/codex-projects.mjs'
import {folderFor} from '../sessions/session-folders.mjs'
import {groupDocs,definitions} from '../sessions/groups.mjs'
import {rootStamp} from '../sessions/workspace-instance.mjs'
import {extract,factLabels} from '../engine/policy.mjs'
import {publicRuleLines} from './public-rules.mjs'
import {visibleLines,sharedTitle,legacySection} from './shared-markdown.mjs'

const keyOK=k=>typeof k==='string'&&/^[0-9a-f]{20}$/.test(k)
const exists=f=>!!fs.lstatSync(checked(f),{throwIfNoEntry:false})
const plain=(f,id,locator)=>{
 const bytes=load(f)
 return {id,locator,version:sha(bytes),text:decode(bytes),authorizesAction:false}
}
const rejected=()=>{throw Error('本人身份、权限或受控来源待核，未读取其他会话')}
function membership(roots,self,reg){
 const {center,workspace}=roots
 const file=rel=>path.join(center,rel)
 const cfg=read(file('global/session-groups.json')),manager=read(file('global/management.json'))
 const retired=read(file('global/retired-sessions.json'))
 ensure(cfg.schema===1&&Array.isArray(cfg.groups)&&retired.schema===1&&Array.isArray(retired.items)&&
  retired.items.every(x=>keyOK(x?.key))&&new Set(retired.items.map(x=>x.key)).size===retired.items.length&&
  manager.schema===1&&manager.platform==='codex'&&manager.access==='all-sessions'&&keyOK(manager.key)&&
  !manager.revoked&&!manager.retired&&manager.active!==false&&manager.enabled!==false,
 '组或停用登记缺证')
 // Exclude another tool only when its unique registered owner corroborates
 // that tool. Keep ambiguous rows in the collision checks.
 const foreign=(key,platform)=>{
  const p=unique(reg.managed.entries,x=>x.key===key)
  return ['antigravity','opencode','opencode2'].includes(p?.platform)&&
   (platform===undefined||platform===p.platform)
 }
 const local=cfg.groups.filter(g=>!foreign(g.owner,g.platform))
 const teams=local.filter(g=>['development','testing','coordination'].includes(g.id))
 for(const g of teams){
  ensure(keyOK(g.owner)&&Array.isArray(g.members)&&g.members.every(keyOK)&&
   new Set([g.owner,...g.members]).size===g.members.length+1&&
   (!g.platform||g.platform==='codex')&&unique(local,a=>a.id===g.id||a.owner===g.owner),'组登记重复或冲突')
 }
 const coord=teams.find(g=>g.id==='coordination')
 const trees=self.actor.localRows
 function subject(key,id){
  if(!keyOK(key)||retired.items.some(x=>x.key===key)||reg.managed.missing?.some(x=>x.key===key))rejected()
  const pin=normalizeCodexPin(unique(reg.managed.entries,x=>x.key===key))
  if(pin.previousProject||pin.scope!=='general')rejected()
  const link=unique(reg.clients,x=>x.key===key)
  if(!keyOK(link?.identity)||!unique(reg.clients,x=>x.identity===link.identity)||id&&clientFor(id)!==link.identity)rejected()
  const project=pin.label==='综合'?'综合':pin.project
  if(!['开发','质检','综合','测试','调度','杂活'].includes(project))rejected()
  const dir=path.join(workspace,project)
  const root=unique(trees,t=>t.path===dir&&t.isMainWorktree)
  if(!rootStamp(root,trees))rejected()
  const assigned=reg.rows.filter(r=>r.key===key||clientFor(r.id)===link.identity)
  let row
  if(assigned.length){
   row=identify(reg,key,assigned[0].id)
   if(row.path!==dir||row.workspace!==root.id||row.projectId!==root.projectId||
    assigned.length!==1||row.project!==project||row.previousProject||
    !unique(reg.rows,r=>r.project===project&&r.name===row.name&&r.active===true&&!foreign(r.key,r.platform)))rejected()
  }else if(project!=='综合'||coord?.owner!==manager.key||
    (key!==manager.key&&!coord.members.includes(key)))rejected()
  return {pin,key,row,project,link,root}
 }
 const me=subject(self.key,self.id)
 if(me.project!==self.actor.name||self.actor.child||me.root.id!==self.actor.root)rejected()
 if(me.row)currentBinding(roots,self,reg)
 const relevant=teams.filter(g=>g.owner===me.key||me.project==='综合'&&g.members.includes(me.key)||
   definitions[g.id].projects?.includes(me.project))
 function group(g){
  const head=subject(g.owner)
  if(head.project!=='综合')rejected()
  if(g.id==='coordination'){
   if(head.key!==manager.key||me.project!=='综合')rejected()
  }else{
   const projects=definitions[g.id].projects
   if(!projects.includes(head.row?.name)||head.row.managerKey!==manager.key||
     head.row.managerWorkspace!==head.root.id||head.row.manager!=='综合/综合')rejected()
   subject(manager.key,head.row.managerId)
   let lead
   if(me.project!=='综合'){
    lead=subject(me.row.managerKey,me.row.managerId)
    if(lead.project!=='综合'||lead.row?.name!==me.project||me.row.managerWorkspace!==lead.row.workspace||
       me.row.manager!=='综合/'+me.project||![g.owner,...g.members].includes(lead.key)||
       lead.row.managerKey!==manager.key||lead.row.managerId!==head.row.managerId||
       lead.row.managerWorkspace!==head.root.id||lead.row.manager!=='综合/综合')rejected()
   }else if(!projects.includes(me.row?.name)||me.row.managerKey!==manager.key||
     me.row.managerId!==head.row.managerId||me.row.managerWorkspace!==head.root.id||me.row.manager!=='综合/综合')rejected()
   if(g.id==='development'){
    const witness=read(file('state/group-memory/development-members.json'))
    if(witness.schema!==1||!Array.isArray(witness.members))rejected()
    for(const person of [me,head,lead].filter(Boolean)){
     const row=person.row
     const proof=unique(witness.members,p=>p.key===person.key||p.id===row.id)
     if(!proof||!['project','key','id','workspace','managerKey'].every(k=>row[k]===proof[k])||
       row.generation!==undefined&&(!Number.isSafeInteger(row.generation)||row.generation<1)||
       witness.stopped?.some(p=>p.key===person.key)||proof.generation!==undefined&&row.generation!==proof.generation)rejected()
    }
   }
  }
  return head
 }
 return {me,relevant,group}
}

// Reuse the same membership and revocation checks without reading any document.
export function localMembership(roots,self){
 const reg=registry(roots)
 const {me,relevant,group}=membership(roots,self,reg)
 const groups=relevant.map(g=>{
  const head=group(g)
  return {id:g.id,owner:head.key,version:digest([g,head.row,me.row])}
 })
 return {groups,version:digest([me.pin,me.row,me.link,groups,history(roots,self,reg)])}
}
function folder(center,person){
 const {key,pin}=person
 const ptr=read(path.join(center,'state/bindings/codex',key+'.json'))
 if(ptr.label!==pin.label||ptr.section)rejected()
 const name=folderFor({key,platform:'codex',label:pin.label,title:ptr.title},ptr.name)
 const scope=read(path.join(center,name,'scope.json'))
 if(scope.schema!==1||scope.key!==key||scope.platform!=='codex'||scope.label!==pin.label||
    scope.scope!=='general'||scope.section||folderFor(scope,ptr.name)!==name)rejected()
 return name
}
function view(roots,self,document,partial){
 const {center}=roots,reg=registry(roots)
 const {me,relevant,group}=membership(roots,self,reg)
 const address=folder(center,me),file=name=>path.join(center,address,name)
 const route=read(file('sources.json'))
 const catalog=localSources(roots)
 const matches=id=>catalog.match.some(x=>x.id===id&&x.matched)
 const historyCheck=history(roots,self,reg)
 if(route.schema!==1||!Array.isArray(route.ids)||!Array.isArray(route.local)||
   !['C01','M02'].every(id=>matches(id)&&route.ids.includes(id))||
   !['RULES.md','memory.md'].every(name=>route.local.includes(name)))rejected()
 const pending=[]
 // Only a missing file is optional in the platform view. Never relax identity,
 // source, ACL, redirection or scope checks. The original lessons entry stays strict.
 function personal(name,id){
  if(partial&&!exists(file(name))){pending.push(id);return}
  return plain(file(name),id,'center:'+address+'/'+name)
 }
 const own=personal('RULES.md','C01')
 const memory=personal('memory.md','M02')
 const bodies=[own,memory].filter(Boolean),groups=[]
 const projectFile=path.join(self.actor.dir,'AGENTS.md')
 if(exists(projectFile))bodies.push(plain(projectFile,'project','project:'+me.project+'/AGENTS.md'))
 else pending.push('project')
 const items=bodies.map(({text,...info})=>({...info,status:'已读原件'}))
 for(const g of relevant){
  try{
   const head=group(g)
   const authorized=groupDocs(g.id)
   const docs=authorized.flatMap(({id,locator})=>{
    const source=path.join(center,locator.slice(7))
    if(partial&&!exists(source)){pending.push(id);return []}
    return [plain(source,id,locator)]
   })
   const role=head.key===me.key?'owner':'member'
   const ownerDir=role==='owner'?address:folder(center,head)
   const shared=path.join(center,'state/group-memory',g.id+'-shared.json')
   // Explicitly authorized sources and withdrawals must never degrade
   // into a legacy section. Old projections are never a source of text.
   if(exists(path.join(center,'state/group-sources',g.id))||
     docs.some(d=>visibleLines(d.text).some(sharedTitle)))rejected()
   if(exists(shared)){
    const old=read(shared)
    if(old.external||old.owner!==head.key||old.group!==g.id||old.schema!==1)rejected()
   }
   // Missing or ambiguous shared text cannot supply rules. The separately
   // authorized group documents remain available without consulting a cache.
   let rules=[],originRead=false,sharedRead=false
   try{
    if(docs.length!==authorized.length)rejected()
    const origin=role==='owner'?own:plain(path.join(center,ownerDir,'RULES.md'),'owner','')
    if(!origin)rejected()
    originRead=true
    const section=legacySection(origin.text)
    if(section.unique){
     rules=publicRuleLines(origin.text)
     sharedRead=true
    }
   }catch{/* Keep the missing section pending. */}
   if(!sharedRead)pending.push(g.id+'/shared')
   const version=digest([g.id,g.owner,me.key,role,docs.map(d=>d.version),rules])
   groups.push({id:g.id,name:definitions[g.id].name,role,version,rules,source:'owner/RULES.md#组内共享规则',
    documents:docs.map(({text,...item})=>item),
    pendingRefresh:true,originRead,...(!sharedRead?{sharedRead:false}:{}),authorizesAction:false})
   bodies.push(...docs)
  }catch{pending.push(g.id)}
 }
 const memoryFacts=extract({kind:'记忆',scope:'general'},visibleLines(memory?.text??'').map(x=>x??'').join('\n'))
 const confirmed=[...new Set(memoryFacts.facts.filter(f=>f.approved&&Object.hasOwn(factLabels,f.fact)).map(f=>factLabels[f.fact]))]
 const selected=document&&bodies.find(f=>f.id===document)
 ensure(!document||selected,'指定原件不在已核范围')
 return {mode:'codex-local',platform:'codex',project:me.project,scope:'general',folder:address,
  center,groups,pending,limited:true,history:historyCheck,refresh:false,authorizesAction:false,
  items,
  lessons:{confirmed,candidates:[],external:[],pendingRefresh:true},
  ...(selected?{document:selected}:{}),bodyReads:bodies.length+groups.filter(g=>g.role!=='owner'&&g.originRead).length}
}
export function localLessons(o,defaults,{partial=false}={}){
 ensure(o.lessons&&!!o.workspace===!!o.manager,'需 --lessons 和同一环境的两根')
 const roots=pair(o.workspace||defaults.workspace,o.manager||defaults.manager)
 const readOnce=()=>{
  const who=current(roots),content=view(roots,who,o.document,partial)
  const {document,...basis}=content
  return {content,version:digest([who.key,who.actor.proof,roots,basis])}
 }
 const {content,version}=readOnce()
 ensure(readOnce().version===version&&(!o.expect||o.expect===version),'版本、授权或所属环境已变化，停止返回')
 return {...content,version}
}
