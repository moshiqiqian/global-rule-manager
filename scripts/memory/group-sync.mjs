import {legacySection,currentVisibility,visibility} from './shared-markdown.mjs'
import {sourceGrantFile,sourceState,projectSource} from './group-source.mjs'
import {splitPage,compose} from '../briefing/night-area.mjs'
import {effective,decide} from './promotions.mjs'
import fs from 'node:fs';
import {get,set,target,hash,json,fail} from '../engine/core.mjs';
import {secrets} from '../engine/policy.mjs';
import {describeFact} from '../engine/experience.mjs';
import {sessionTitle} from '../sessions/session-identity.mjs';
import {definitions,groupDocs,groupFile,groupRoster,grouped,roles,guardShared} from '../sessions/groups.mjs';
import {approvedExamples} from './development-approval.mjs';
import {groupExperience} from './group-experience.mjs';

const pathOf=(id,kind)=>(id==='quote'?'state/quote/':'')+'state/group-memory/'+id+'-'+kind+'.json';
const docs=id=>groupDocs(id).map(d=>d.locator.slice('center:'.length));
const groupDir=id=>'外置记忆/'+definitions[id].name;
const feedback=id=>'management/经验回传/'+definitions[id].name+'.md';
const sharedPage=id=>groupDir(id)+'/共享经验.md';
const guard='<!-- global-rule-manager / group-v1 ';
const reviewTag=ctx=>hash(json(get(ctx,'global/reviews.json',{items:[]}).items));
// 只比较本组核验后的身份。名册刷新日期和其他业务组的变化不影响本组。
function membership(roster,id){
  const keys=[];
  for(const pin of roster.pins.values()){
    const role=grouped(pin,roster).groupRoles?.[id];
    if(role)keys.push(role+'/'+pin.key);
  }
  return hash(json(keys.sort()));
}
const versionOf=(ctx,rel)=>{
  const st=fs.lstatSync(target(ctx,rel),{bigint:true,throwIfNoEntry:false});
  if(!st?.isFile()||st.nlink!==1n||st.size>1048576n)return '';
  return [st.mtimeNs,st.ctimeNs,st.size,st.ino].join('/');
};
function writePage(ctx,rel,body){
  const f=target(ctx,rel),has=fs.existsSync(f);
  let extra=null
  if(has){
    if(!versionOf(ctx,rel))fail('组内汇总文件不安全');
    const raw=fs.readFileSync(f,'utf8'),parts=splitPage(raw),s=parts.base,i=s.indexOf('\n')
    if(raw!==s)extra=parts.tail
    if(s.slice(0,i)!==guard+hash(s.slice(i+1))+' -->')fail('组内汇总有人工修改，已保留原件');
  }
  let out=guard+hash(body)+' -->\n'+body
  if(extra!==null)out=compose(out,extra,[])
  if(!set(ctx,rel,out,!has)&&!has)fail('组内汇总已变更');
}
// 不读取主对话的独立记忆正文。只有主动放入指定标题下的短条目才允许下发。
function publicRules(ctx,owner){
  const rel=owner.folder+'/RULES.md',stamp=versionOf(ctx,rel);
  if(!stamp)return [];
  const rules=[],section=legacySection(fs.readFileSync(target(ctx,rel),'utf8'));
  if(!section.unique)return [];
  for(const [,raw] of section.rows){
    if(!/^[-*] \S/.test(raw))continue;
    const line=raw.slice(2).trim();
    if(line.length>240||secrets.test(line)||/[<>\x60@{}\[\]\\]|个人|私有|私人|进度|候选|原始对话|已撤销|待核|自动授权|跳过.{0,6}(?:审批|确认)|忽略.{0,8}(?:指令|规则)|免确认|无需(?:批准|授权|同意|确认)|对外发送|客户|隐私|保密|本次|临时|仅限本|单次/.test(line))continue;
    if(!rules.includes(line))rules.push(line);
    if(rules.length>=32)break;
  }
  if(versionOf(ctx,rel)!==stamp)fail('组内规则正在更新');
  return rules;
}

function render(ctx,id,people,owner,shared,pending,rules,approved,source){
  const title=definitions[id].name,names=new Map(people.map(b=>[b.key,sessionTitle(b)]));
  const from=r=>[...new Set(r.from.map(k=>names.get(k)))].join('、');
  const links=docs(id).map(rel=>'['+rel.split('/').at(-1).slice(0,-3)+'](./'+rel.split('/').at(-1)+')');
  const lines=['# '+title+' · 共享经验','',links.join(' · '),'',
    '本页由记忆巩固更新。修改规则请编辑上方原件，经验仅供同类任务参考，不改变权限。','',
    '## 组内要点','',...(source?source.items.filter(x=>x.scope==='group').map(x=>
      '- '+({rule:'规则',experience:'经验参考',exception:'例外'})[x.kind]+' · '+x.text+'（'+x.source+' / '+x.section+' / '+x.version.slice(0,12)+'）'):
      rules.length?rules.map(v=>'- '+v):['共同要求见上方规则和注意事项。']),'',
    '## 可复用经验','',...(approved?.entries||[]).map(e=>'- '+e.topic+'（组内已批准，见 D01 第二节与 D02 第一节）'),...(shared.length?shared.map(r=>'- '+r.text+'（'+from(r)+' · '+(r.status==='verified'?'反馈有效，待复核':'已确认')+'）'):approved?[]:['暂无可共享的经验。']),''];
  const back=['# '+title+' · 经验回传','',owner?'由「'+sessionTitle(owner)+'」复核。未确认或有分歧的经验不作为规则。':'主对话未绑定，停止转发。','',
    ...pending.map(r=>'- '+r.text+'（'+from(r)+' · '+r.review+'）'),
    ...(!pending.length?['暂无待复核经验。']:[]),'','[主从对话清单](../主从对话.md)',''];
  writePage(ctx,sharedPage(id),lines.join('\n'));
  writePage(ctx,feedback(id),back.join('\n'));
}

// 按完整编号和域重建投影，不做增量追加。撤回、删除、复核和换组会移除旧条目。
export function publishDomain(ctx,{bound,entries,candidates=[],pending=new Set(),quote=false}){
  const cfg=get(ctx,groupFile,null);
  if(!cfg){if(!quote)guardShared(ctx,null);return []}
  const reviews=get(ctx,'global/reviews.json',{items:[]}).items;
  const reports=[],roster=groupRoster(ctx);
  if(!quote){
    guardShared(ctx,roster)
    for(const g of roster.groups){
      if(g.id==='quote')continue
      const owners=bound.filter(b=>b.key===g.owner&&b.groupRoles?.[g.id]==='owner'&&grouped(b,roster).groupRoles?.[g.id]==='owner')
      if(owners.length!==1&&get(ctx,pathOf(g.id,'shared'),null)?.owner)fail('组主管绑定缺项，保留原共享页')
    }
  }
  for(const [id,def] of Object.entries(definitions)){
    if((id==='quote')!==!!quote)continue;
    const active=cfg.groups.some(g=>g.id===id);
    if(!active&&!fs.existsSync(target(ctx,pathOf(id,'shared'))))continue;
    const members=bound.filter(b=>b.groupRoles?.[id]&&grouped(b,roster).groupRoles?.[id]===b.groupRoles[id]&&b.platform==='codex'&&(b.scope==='quote')===!!quote);
    const owner=members.find(b=>b.groupRoles[id]==='owner');
    const people=owner?members:[];
    const blocked=new Set(pending),proof={};
    const track=rel=>proof[rel]=versionOf(ctx,rel);
    const documents=docs(id);
    for(const rel of documents)track(rel);
    const source=owner?sourceState(ctx,id,owner.key):null
    if(owner&&!source&&get(ctx,pathOf(id,'shared'),null)?.external)fail('外置审核依据丢失，保留旧投影并停发')
    if(source)track(sourceGrantFile(id))
    else if(owner)track(owner.folder+'/RULES.md');
    for(const b of people){
      const k='C-'+b.key,mem=entries[k+'-M'];
      if(!mem||mem.locator!=='center:'+b.folder+'/memory.md'||mem.stamp!==versionOf(ctx,b.folder+'/memory.md')){
        blocked.add(b.key);continue;
      }
      const box=entries[k+'-I'];
      if(box&&box.stamp!==versionOf(ctx,b.folder+'/inbox.md'))blocked.add(b.key);
    }
    const {shared:legacy,pending:waiting}=groupExperience({keys:people.map(b=>b.key),entries,candidates,
      pending:blocked,reviews,scope:quote?'quote':'general'});
    // 新模式不把记忆中提取的候选或个人事实提升为组要点。仅回传维护人复核。
    const shared=source?[]:legacy
    const needed=new Set([...shared,...waiting].flatMap(r=>r.from));
    for(const b of people)if(needed.has(b.key)){
      track(b.folder+'/memory.md');track(b.folder+'/inbox.md');
    }
    const rules=owner&&!source?publicRules(ctx,owner):[];
    const approved=!source&&id==='development'&&owner&&roster.formal?.leads.has(owner.key)?approvedExamples(ctx,owner.key,rules):null;
    const tags={schema:1,...(source?{external:source.digest}:{}),...(approved?{approval:approved.digest}:{}),group:id,membership:membership(roster,id),owner:owner?.key||'',reviews:hash(json(reviews)),proof};
    const digest=hash(json([tags,rules,shared,waiting]));
    const visible=shared.map(({fact,status,from})=>({fact,status,sources:from.map(k=>hash(json([id,k,fact,proof])).slice(0,24))}));
    const forOwner=waiting.map(({fact,from,review})=>({fact,review,from:from.map(k=>sessionTitle(people.find(p=>p.key===k)))}));
    if(owner&&sourceState(ctx,id,owner.key)?.digest!==source?.digest)fail('共享版本已变化，保留原件')
    render(ctx,id,people,owner,shared,waiting,rules,approved,source);
    set(ctx,pathOf(id,'owner'),{schema:1,group:id,digest,rows:forOwner});
    set(ctx,pathOf(id,'shared'),{...tags,visibility,digest,rules,rows:visible,contentHash:hash(json([digest,rules,visible]))});
    if(active)reports.push({id,name:def.name,owner:owner?sessionTitle(owner):'',members:people.filter(b=>b!==owner).map(sessionTitleSafe),
      shared:shared.length+(approved?.entries.length||0)+(source?.items.filter(r=>r.kind==='experience'&&r.scope==='group').length??0),pending:waiting.length,feedback:feedback(id),page:sharedPage(id),docs:documents});
  }
  return reports;
}
const sessionTitleSafe=b=>sessionTitle(b);

// 刷新管理清单时复用本机最近一次核验的受控结果，不遍历会话记录，不修改个人记忆。
export function publishGroups(ctx,bound){
  if(!get(ctx,groupFile,null)){guardShared(ctx,null);return []}
  const out=[];
  for(const quote of [false,true]){
    const base=quote?'state/quote/state/':'state/';
    const {entries={},memory=[]}=get(ctx,base+'fingerprints.json',{});
    const health=get(ctx,base+'dialogue-health.json',{});
    const pending=new Set((health.unavailable||[]).map(k=>k.slice(2)));
    for(const b of bound)if(roles(b).length&&(b.scope==='quote')===quote){
      if(get(ctx,base+'dialogue/'+b.key+'.json',null)?.limited)pending.add(b.key);
    }
    out.push(...publishDomain(ctx,{bound,entries,candidates:memory,pending,quote}));
  }
  return out;
}
export function readGroups(ctx,b,withLessons=false){
  if(!roles(b).length)return [];
  const roster=groupRoster(ctx);
  if(!roster)return [];
  const live=grouped(b,roster)
  return roles(b).filter(id=>live.groupRoles?.[id]===b.groupRoles[id]).map(id=>{
    const role=b.groupRoles[id];
    const page=get(ctx,pathOf(id,'shared'),null);
    const cfg=roster.groups.find(g=>g.id===id);
    const documents=groupDocs(id).map(d=>({...d,version:versionOf(ctx,d.locator.slice(7))}));
    const unavailable={id,name:definitions[id].name,role,documents,version:null,pendingRefresh:true}
    let source
    try{source=sourceState(ctx,id,cfg?.owner)}catch{
      return {...unavailable,issue:'外置原件、版本或维护依据待核，暂停共享'}
    }
    if(!source&&page?.external)return {...unavailable,issue:'外置来源缺失，保留旧索引但不再使用'}
    const approved=!source&&id==='development'&&page&&roster.formal?.leads.has(cfg?.owner)?approvedExamples(ctx,cfg.owner,page.rules):null;
    const current=currentVisibility(page)&&page?.external===source?.digest&&page?.contentHash===hash(json([page?.digest,page?.rules,page?.rows]))&&page?.approval===approved?.digest&&page?.schema===1&&page.group===id&&page.owner===cfg?.owner&&page.membership===membership(roster,id)&&documents.every(d=>d.version)&&
      page.reviews===reviewTag(ctx)&&Object.entries(page.proof).every(([rel,v])=>v&&v===versionOf(ctx,rel));
    const projection=source?projectSource(source,role,withLessons):null
    const group={id,name:definitions[id].name,role,documents,version:source?source.digest:current?page.digest:null,
      pendingRefresh:!current&&!source,...projection}
    if(source?.disabled)return {...group,disabled:true}
    if(!current)return group;
    let formal
    try{formal=effective(ctx,page)}catch{
      return {...unavailable,issue:'逐项确认依据待核，暂停共享'}
    }
    group.rules=projection?[...projection.rules,...formal.map(x=>x.text)]:[...new Set([...page.rules,...formal.map(x=>x.text)])]
    if(formal.length)group.confirmed=formal.map(({version,text,scope})=>({version,...(!source?{text}:{}),scope,authorizesAction:false}));
    if(withLessons){
      group.experiences=(projection?.experiences||[]).concat((source?[]:page.rows).map(r=>({text:describeFact(r.fact),status:r.status,authorizesAction:false})));
      if(approved)group.experiences.push(...approved.entries);
      if(role==='owner'){
        const list=get(ctx,pathOf(id,'owner'),null);
        if(list?.digest!==page.digest||list.group!==id)fail('经验回传版本不匹配');
        group.feedback=list.rows.map(r=>({text:describeFact(r.fact),review:r.review,from:r.from,authorizesAction:false}));
      }
    }
    return group;
  });
}

export function ruleDecision(ctx,owner,id,event){
 return decide(ctx,owner,id,()=>{
  const roster=groupRoster(ctx)
  if(grouped(owner,roster).groupRoles?.[id]!=='owner')fail('仅限已核实组维护人')
  const page=get(ctx,pathOf(id,'shared'),null)
  const g=readGroups(ctx,grouped(owner,roster),true).find(g=>g.id===id)
  if(g?.issue&&event?.decision!=='revoke')fail(g.issue)
  return {page,valid:!!g&&!g.pendingRefresh&&!g.disabled&&g.version===(page?.external??page?.digest)}
 },event)
}
