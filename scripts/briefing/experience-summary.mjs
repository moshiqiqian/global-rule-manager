import {evidence,validRun,stamp} from './period-proof.mjs'
import {claim,sha} from '../engine/claim.mjs'
import {paths,withLock,fail} from '../engine/core.mjs'
import {visibleLines,currentVisibility} from '../memory/shared-markdown.mjs'
import {sourceState} from '../memory/group-source.mjs'
import {approvedExamples} from '../memory/development-approval.mjs'
import {effective,proposals,DecisionUnavailable} from '../memory/promotions.mjs'
import {project} from './night-area.mjs'
import {orderSignature} from '../memory/external-memory.mjs'
// Windows 夜间仅维护获准共享页整理区和日期回执。晨报只读复核，绝不执行审批、投递或巩固。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {get,target,hash,json,idFor} from '../engine/core.mjs';
import {describeFact} from '../engine/experience.mjs';
import {groupDocs,grouped,groupRoster,omittedGroup} from '../sessions/groups.mjs';

const date = ms => new Date(ms + 8*3600000).toISOString().slice(0,10);
const validTime = s=>Number.isFinite(stamp(s));
const on = (stamp,day) => validTime(stamp) && date(Date.parse(stamp))===day;
const count = n => Number.isSafeInteger(n)&&n>=0?n:null;
const reportPath = day => 'reports/每日经验总结/'+day+'.json';
const prefix = domain => domain==='quote'?'state/quote/':'';
const groups = {coordination:'综合',development:'开发与质检',testing:'测试'};
export function dates(now){
  return {day:date(now-86400000),runDay:date(now)};
}

// 只使用组内已共享的编码经验。用当天的核验记录定日期，不用文件改动时间。
// 两份不同的核验记录才提出参考条文。对已有批准、冲突、撤回和相互矛盾的项不再建议。
export function summarizeFacts({page,items,keys,reviews,day,domain}){
  const closed=new Set(reviews.filter(r=>(r.domain||'general')===domain).map(r=>r.id));
  const evidence=new Map(),blocked=new Set();
  for(const c of items){
    if(!c||typeof c.scope!=='string'||!c.scope.startsWith('session-')||typeof c.fact!=='string')continue;
    const k=c.scope.slice(8);
    if(!keys.has(k)||c.id!=='M-'+idFor(c.scope+'|'+c.fact).slice(0,14))continue;
    if(closed.has(c.id)||c.review!=='待确认'||c.external?.length){blocked.add(c.fact);continue;}
    if(!Array.isArray(c.sources)||!c.sources.every(x=>x?.id==='D-'+k||x?.id==='C-'+k+'-I'))continue;
    for(const x of c.sources){
      if(x.id!=='D-'+k||x.type!=='verified'||!on(x.time,day)||!Number.isSafeInteger(x.line)||x.line<0)continue;
      if(!evidence.has(c.fact))evidence.set(c.fact,new Set());
      evidence.get(c.fact).add(k+'/'+x.line);
    }
  }
  const lessons=[],proposals=[],seen=new Set();
  for(const {fact,status} of page.rows){
    if(!['approved','verified'].includes(status)||blocked.has(fact)||seen.has(fact)||!evidence.has(fact))continue;
    if(typeof fact!=='string'||!(/^(?:lesson|flow) /.test(fact)||fact==='project modules'))continue;
    const text=describeFact(fact);
    if(!text)continue;
    seen.add(fact);
    const n=evidence.get(fact).size;
    const entry={scope:groups[page.group],text,source:'组内共享经验与当日巩固核验记录',verified:n};
    lessons.push(entry);
    if(status==='verified'&&n>=2&&!page.rows.some(x=>x.fact===fact&&x.status==='approved')&&
       !page.rules.some(r=>r.includes(text)))proposals.push({...entry,status:'建议条文，待用户本人逐项确认，未生效'});
  }
  return {lessons,proposals};
}

// 已有复盘表用受控标题和概括语呈现，不复制案例原文、工单、来源身份或私有记忆。
export function datedCases(day,rules,notes,shared,approved){
 rules=visibleLines(rules).join('\n')
 notes=visibleLines(notes).join('\n')
 const section=notes.split(/^### 四项独立验收与反例[ \t]*\r?$/m)[1]?.split(/^#{1,3} /m)[0]||''
 if(!section.includes('以下案例来自 '+day+' 开发与质检复盘')||!/经[^，。；\r\n]{1,24}确认。/u.test(section)||/撤销|撤回|未批准|未确认|拒绝/.test(section.replace(/^\|.*$/gm,'')))return []
 return (approved?.entries||[]).filter(x=>shared.includes(x.text)&&rules.includes(x.check)&&section.includes('| '+x.topic+' |'))
  .map(x=>({scope:groups.development,text:x.text,source:'D02 四项独立验收与反例 / '+x.topic+'，D01 对照',version:approved.digest}))
}
const canonical=rows=>[...new Map(rows.map(x=>[json(x),x])).entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,v])=>v)
function references(id,page,approved,formal){
 const fixed=(approved?.entries||[]).map(x=>({
  scope:'Codex / '+groups[id],condition:'限对应核验环节，适用条件见原件',exception:'例外以原件为准，不授权操作',
  text:x.text,version:approved.digest,links:groupDocs(id).map((d,i)=>'['+d.id+'](./'+path.basename(d.locator)+'#'+['开发自测的四项检查','四项独立验收与反例'][i]+')')
 }))
 return canonical(fixed.concat(formal.map(item=>({
  scope:item.scope,condition:'仅本次已核准版本',exception:'变更、过期或撤销停用，不授权操作',
  text:item.text,version:item.version,links:['[逐项确认 '+item.version.slice(0,12)+'](./逐项确认/'+item.version+'.md)']
 }))))
}
function question(scope,basis,difference,choices=[]){
 const item={scope,basis,difference,recommendation:'保留原件，核对条件、例外和范围后逐项决定',choices:canonical(choices)}
 return {...item,id:hash(json(item))}
}
export function disputed(page,items,keys,id){
 const orders=new Map(),questions=[]
 for(const it of items){
  const k=it?.scope?.startsWith('session-')?it.scope.slice(8):null
  if(!keys.has(k)||typeof it.fact!=='string'||it.id!=='M-'+idFor(it.scope+'|'+it.fact).slice(0,14))continue
  const text=describeFact(it.fact)
  if(!text||!Array.isArray(it.sources)||!it.sources.some(s=>s.id==='D-'+k&&s.type==='verified')||
     !it.sources.every(s=>s.id==='D-'+k||s.id==='C-'+k+'-I'))continue
  const sig=orderSignature(it.fact)
  if(sig){if(!orders.has(sig))orders.set(sig,new Set());orders.get(sig).add(text)}
  if(it.review!=='待确认'||it.external?.length)questions.push(question(groups[id],page.digest,'存在未决分歧或需核实适用范围',[text]))
 }
 for(const values of orders.values())if(values.size>1)questions.push(question(groups[id],page.digest,'同一流程的先后顺序不一致',[...values]))
 return canonical(questions)
}

function collectGroup(ctx,roster,id,items,reviews,day){
  const domain=id==='quote'?'quote':'general';
  const cfg=roster.groups.find(g=>g.id===id);
  const page=get(ctx,prefix(domain)+'state/group-memory/'+id+'-shared.json');
  const keys=new Set(),roles=[];
  for(const b of roster.pins.values()){
    const role=grouped(b,roster).groupRoles?.[id];
    if(role&&b.platform==='codex'&&b.scope==='general'){keys.add(b.key);roles.push(role+'/'+b.key);}
  }
  if(!cfg||!keys.has(cfg.owner)||page.schema!==1||page.group!==id||page.owner!==cfg.owner||
     page.membership!==hash(json(roles.sort()))||page.reviews!==hash(json(reviews))||
     !Array.isArray(page.rows)||!Array.isArray(page.rules))throw Error('group');
  if(!/^[a-f0-9]{64}$/.test(page.digest)||page.contentHash!==hash(json([page.digest,page.rules,page.rows])))throw Error('integrity')
  const source=sourceState(ctx,id,cfg.owner)
  if(!currentVisibility(page)||page.external!==source?.digest)throw Error('外置审批或来源已变，先刷新组索引')
  if(source?.disabled)return {lessons:[],entries:[],questions:[],proposals:[],version:source.digest}
  const docs=groupDocs(id).map(d=>d.locator.slice('center:'.length));
  if(!docs.every(d=>page.proof?.[d]))throw Error('proof');
  // 非指定文档仅查文件元数据以验证投影，绝不打开对话、个人记忆或收件箱。
  for(const [rel,value] of Object.entries(page.proof)){
    const f=fs.lstatSync(target(ctx,rel),{bigint:true});
    if(!f.isFile()||f.nlink!==1n||f.size>1048576n||[f.mtimeNs,f.ctimeNs,f.size,f.ino].join('/')!==value)throw Error('stale');
  }
  const allowed=new Set(page.rows.filter(r=>['verified','approved'].includes(r.status)).map(r=>r.fact))
  const eligible=items.filter(x=>allowed.has(x?.fact))
  const ambiguous=new Set(),known=new Map()
  for(const row of page.rows){
   const text=describeFact(row.fact),value=json(row)
   if(text&&known.has(row.fact)&&known.get(row.fact)!==value)ambiguous.add(text)
   known.set(row.fact,value)
  }
  const out=summarizeFacts({page,items:eligible,keys,reviews,day,domain});
  out.version=hash(json([id,page.owner,page.membership,page.digest,page.contentHash,page.proof,page.approval]))
  const approved=!source&&id==='development'&&roster.formal?.leads.has(cfg.owner)?approvedExamples(ctx,cfg.owner,page.rules):null
  if(page.approval!==approved?.digest)throw Error('revoked')
  if(approved){
    const [a,b]=docs.map(d=>fs.readFileSync(target(ctx,d),'utf8'))
    out.lessons.push(...datedCases(day,a,b,page.rules,approved))
  }
  const formal=effective(ctx,page) // 不可核验时由组级处理报缺，不生成空投影。
  out.questions=disputed(page,eligible.filter(x=>!reviews.some(r=>r.id===x?.id)),keys,id)
  for(const text of ambiguous)out.questions.push(question(groups[id],page.digest,'同一条目的状态或来源不一致，无法安全合并',[text]))
  const conflict=new Set(out.questions.flatMap(x=>x.choices))
  out.entries=references(id,page,approved,formal.filter(x=>!conflict.has(x.text)))
  const candidates=proposals(page)
  out.proposals=out.proposals.flatMap(x=>{
   const item=candidates.find(c=>c.text===x.text)
   if(!item||conflict.has(x.text)||get(ctx,'state/rule-decisions/'+item.version+'.json',[]).length)return []
   return [{...x,version:item.version,basis:item.basis,recommendation:'仅供逐项复核，不自动采纳'}]
  })
  out.lessons=out.lessons.filter(x=>!conflict.has(x.text))
  return out;
}

export function build(center,now=Date.now(),context){
  let ctx={center};const {day,runDay}=dates(now);
  const result={schema:1,day,runDay,timezone:'Asia/Shanghai',purpose:'经验仅供参考，不授予权限，候选未生效',
    consolidation:{},checked:[],lessons:[],proposals:[],issues:[],retry:false,questions:[],entries:{},withdraw:[],counts:{organized:0,missing:0,exceptions:0}};
  function issue(msg,retry=true){result.issues.push(msg);result.counts.exceptions++;if(retry)result.counts.missing++;if(retry)result.retry=true;}
  let run;
  try{run=get(ctx,'state/daily-run.json');}catch{}
  if(!validRun(run,runDay,now)){
    issue('当天零点巩固无有效完成回执，待补核');
    return result;
  }
  let prior
  if(Object.values(run.domains||{}).some(d=>d?.outcome==='skipped')){
    try{
      const saved=checkedReport(ctx,day)
      if(validSnapshot(saved,runDay,now))prior=lastValid(saved)
    }catch{}
  }
  if(run.alerts?.failures?.length)issue('巩固回执含失败项，请核对主动汇报',false);
  if(count(run.alerts?.open)>0)issue('巩固待处理项 '+run.alerts.open+' 条',false);
  let roster,reviews;
  try{
    ctx=context??paths({center});roster=groupRoster(ctx);
    reviews=get(ctx,'global/reviews.json').items;
    if(!roster||!Array.isArray(reviews))throw Error();
  }catch{issue('共享名册或复核记录不可核验');return result;}
  // 先独立核对管理身份和组投影。遗漏不授予读取权，明确撤权才清除派生区。
  const listed=new Set(get(ctx,'global/session-groups.json').groups.map(g=>g.id))
  for(const [id,name] of Object.entries(groups)){
    let state
    try{state=omittedGroup(ctx,roster,id)}catch{state='missing'}
    if(!state)continue
    listed.delete(id)
    if(state==='retired')result.withdraw.push(id)
    if(state==='retired')continue
    const reason=state==='offline'?'组主管暂失联或平台待核，保留原件，暂停分发':state==='missing'?'组待检名单遗漏，保留已有内容，暂停分发':'组主管身份或授权待核，保留原件，暂停分发'
    issue(name+reason)
    result.questions.push(question(name,groupDocs(id).map(d=>d.id).join('/'),reason))
  }
  for(const [domain,title] of [['general','普通'],['quote','报价']]){
    let items;
    try{
      const area=prefix(domain),period=get(ctx,area+'memory/last-period.json');
      const proof=evidence(run,runDay,now,domain,period,get(ctx,'global/consolidation.json',null),
        get(ctx,'global/management.json',null),prior?.[title])
      if(!proof)throw Error()
      const info=proof.record.domains[domain]
      items=domain==='quote'?[]:get(ctx,area+'memory/index.json').items;
      if(!Array.isArray(items))throw Error();
      result.consolidation[title]={completedAt:new Date(period.completedAt).toISOString(),memoryCandidates:count(info.candidates),proof};
      result.finishedAt=new Date(Math.max(stamp(proof.record.finishedAt),result.finishedAt?stamp(result.finishedAt):0)).toISOString()
    }catch{issue(title+'区巩固或索引待核验');continue;}
    for(const [id,name] of Object.entries(groups)){
      if(domain==='quote'||!listed.has(id))continue;
      try{
        const out=collectGroup(ctx,roster,id,items,reviews,day);
        const saved=prior?.versions?.[id]
        if(run.domains.general.outcome==='skipped'&&saved&&saved!==out.version)throw Error('changed group')
        result.consolidation[title].versions??={}
        result.consolidation[title].versions[id]=out.version
        result.checked.push(name);
        result.entries[id]=out.entries
        result.counts.organized+=out.entries.length
        result.questions.push(...out.questions)

        result.lessons.push(...out.lessons);
        result.proposals.push(...out.proposals);
      }catch(error){
        // 读失败、身份不明、依据不一致均暂停输出，不据此撤掉旧投影。
        issue(name+(error instanceof DecisionUnavailable?'组逐项确认依据待核，暂停分发':'组共享依据缺失或版本待核验'))
        result.questions.push(question(name,groupDocs(id).map(d=>d.id).join('/'),'授权、版本或证据不完整，暂停共享'))
      }
    }
  }
  result.questions=canonical(result.questions)
  result.lessons=canonical(result.lessons)
  result.proposals=canonical(result.proposals)
  return result;
}

// 每日一个回执，重试覆盖同日同类产物，内容相同保留原时间。晨报仅复核，不落盘。
function changes(data,prior){
 const seen=new Set(prior?.notices||[])
 const questions=data.questions.filter(x=>!seen.has(x.id))
 const proposals=data.proposals.filter(x=>!seen.has(hash(json(x))))
 return {...data,questions,proposals,counts:{...data.counts,judgments:questions.length+proposals.length}}
}
// 本轮失败仍按失败报告。只保留同日各域的完成凭证，不保留任何可用条款或授权。
const seal=report=>hash(json(Object.hasOwn(report,'lastValid')?
 [report.data,report.notices,report.lastValid,report.writtenAt]:[report.data,report.notices]))
function validSnapshot(report,runDay,now){
 return report?.integrity===seal(report||{})&&report?.data?.runDay===runDay&&on(report.writtenAt,runDay)&&
  stamp(report.writtenAt)<=now&&(!report.data.finishedAt||stamp(report.data.finishedAt)<=stamp(report.writtenAt))
}
function lastValid(report){
 const versions=report?.lastValid?.versions??{}
 const retained={versions:{...versions,...report?.data?.consolidation?.普通?.versions}}
 for(const title of ['普通','报价']){
  const proof=report?.data?.consolidation?.[title]?.proof??report?.lastValid?.[title]
  if(proof&&stamp(proof.record?.finishedAt)<=stamp(report.writtenAt))retained[title]=proof
 }
 return retained
}
function previous(ctx,day){
 const dir=target(ctx,'reports/每日经验总结')
 if(!fs.existsSync(dir))return
 const prev=fs.readdirSync(dir).filter(x=>/^\d{4}-\d\d-\d\d\.json$/.test(x)&&x.slice(0,10)<day).sort().at(-1)
 if(!prev)return
 const report=get(ctx,'reports/每日经验总结/'+prev)
 if(report.producer==='daily-experience-v1'&&report.data?.day===prev.slice(0,10)&&report.integrity===seal(report))return report
}
function checkedReport(ctx,day){
 const rel=reportPath(day),old=get(ctx,rel,null)
 if(old&&(old.producer!=='daily-experience-v1'||old.data?.day!==day||
   (old.integrity||Object.hasOwn(old,'lastValid'))&&old.integrity!==seal(old)))fail('回执内容异常，保留原件')
 return old
}
// 首次升级时只承接同日、已完整核验的旧域。此时 daily-run 仍是上一轮原件。
// 旧报告不能证明当前授权，须以当前名册、来源、签名与有效期重新构造输出。
function legacyRecord(ctx,previous,domain,now){
 if(!previous||Object.hasOwn(previous,'completions')||Object.hasOwn(previous,'lastValid')||
    !['completed','skipped'].includes(previous.outcome))return null
 const {day,runDay}=dates(now),title=domain==='general'?'普通':'报价'
 const saved=checkedReport(ctx,day)
 if(!validSnapshot(saved,runDay,now)||saved.data.retry)return null
 const proof=saved.data.consolidation?.[title]?.proof
 if(!proof||!(stamp(proof.record?.finishedAt)<=stamp(saved.writtenAt)))return null
 const period=get(ctx,prefix(domain)+'memory/last-period.json')
 const current=evidence(previous,runDay,now,domain,period,get(ctx,'global/consolidation.json'),get(ctx,'global/management.json'),proof)
 if(!current||json(current)!==json(proof))return null
 return current
}
// 旧总结只提供比对摘要。逐项原件暂不可读时，不能靠旧正文推定仍有效。
function outputDigest(data,versions){
 return hash(json([data.checked,data.entries,data.lessons,data.proposals,data.questions,versions]))
}
function matchesOutput(expected,sources){
 const data={checked:[],entries:{},lessons:[],proposals:[],questions:[]},versions={}
 for(const [id,version,entries,lessons,proposals,questions] of sources){
  data.checked.push(groups[id])
  data.entries[id]=entries
  versions[id]=version
  data.lessons.push(...lessons)
  data.proposals.push(...proposals)
  data.questions.push(...questions)
 }
 for(const f of ['lessons','proposals','questions'])data[f]=canonical(data[f])
 return expected.digest===outputDigest(data,expected.versioned?versions:undefined)
}
export function legacyProof(ctx,previous,domain,now){
 if(previous?.lastValid||previous?.completions)return null
 const result=pendingLegacy(ctx,previous,domain,now)
 return result&&!result.blocked?result.proof:null
}
// 首次升级中断只封存核验依据。旧回执、当前周期和授权投影须分别通过，
// 待核项不会出现在 completions，读取端也不将其作为可用结果。
export function pendingLegacy(ctx,previous,domain,now){
 const {day,runDay}=dates(now),title=domain==='general'?'普通':'报价'
 const held=previous?.lastValid?.[domain]
 const proof=held?.pending?held.proof:legacyRecord(ctx,previous,domain,now)
 if(!proof)return null
 const report=checkedReport(ctx,day)
 if(!validSnapshot(report,runDay,now)||json(lastValid(report)[title])!==json(proof))return null
 const sources=[]
 if(domain==='general'){
  const versions=report.data.consolidation?.普通?.versions
  const expected=held?.pending?held.expected:{versioned:!!versions,digest:outputDigest(report.data,versions)}
  const basis=hash(json(['approval-check',domain,day,proof,expected]))
  if(held?.unavailable&&(!expected||held.digest!==basis))return null
  const roster=groupRoster(ctx),reviews=get(ctx,'global/reviews.json').items
  const items=get(ctx,'memory/index.json').items
  for(const id of Object.keys(groups)){
   if(omittedGroup(ctx,roster,id))return null
   if(roster.configured.some(g=>g.id===id)){
    let out
    try{out=collectGroup(ctx,roster,id,items,reviews,day)}
    catch(error){
     if(!(error instanceof DecisionUnavailable))throw error
     if(held?.pending)return {...held,blocked:true}
     return {pending:true,unavailable:true,blocked:true,proof,expected,digest:basis}
    }
    sources.push([id,out.version,out.entries,out.lessons,out.questions,out.proposals])
   }
  }
  if(expected&&!matchesOutput(expected,sources))return null
 }
 const digest=hash(json(['upgrade-v1',domain,day,proof,sources]))
 if(held?.pending&&!held.unavailable&&held.digest!==digest)return null
 return {pending:true,proof,digest}
}
export function writeReport(center,now=Date.now()){
 const ctx={center}
 return withLock(ctx,'maintenance',()=>{
  const data=build(center,now),rel=reportPath(data.day),old=checkedReport(ctx,data.day)
  const plans=[]
  for(const [id,name] of Object.entries(groups)){
   if(!Object.hasOwn(data.entries,id)&&!data.withdraw.includes(id))continue
   const entries=data.entries[id]||[]
   const plan=project(ctx,name,entries)
   if(plan&&plan.before!==plan.after)plans.push(plan)
  }
  const notices=canonical([...data.questions.map(x=>x.id),...data.proposals.map(x=>hash(json(x)))])
  const usable=validSnapshot(old,data.runDay,now)
  const writtenAt=new Date(now).toISOString()
  const retained=lastValid({data,writtenAt,lastValid:usable?lastValid(old):{}})
  const report={producer:'daily-experience-v1',writtenAt,data,notices,lastValid:retained}
  report.integrity=seal(report)
  const duplicate=usable&&json([old.data,old.notices,old.lastValid])===json([data,notices,retained])
  if(!duplicate)plans.push({rel,before:old?json(old):null,after:json(report)})
  const applied=[]
  try{
   if(json(build(center,now))!==json(data))fail('整理期间依据变化')
   for(const p of plans){
    const file=target(ctx,p.rel)
    fs.mkdirSync(path.dirname(file),{recursive:true})
    applied.push(p)
    claim(file,p.before===null?null:sha(p.before),p.after)
   }
   if(json(build(center,now))!==json(data))fail('提交期间依据变化')
  }catch(e){
   for(const p of applied.reverse()){
    const file=target(ctx,p.rel)
    if(fs.existsSync(file)&&fs.readFileSync(file,'utf8')===p.after)claim(file,sha(p.after),p.before)
   }
   throw e
  }
  return duplicate?old:report
 })
}
export function readReport(center,now=Date.now()){
 const {day,runDay}=dates(now),ctx={center}
 let old
 try{old=checkedReport(ctx,day)}catch{}
 if(!old||old.data.finishedAt&&stamp(old.writtenAt)<stamp(old.data.finishedAt)||old.data.runDay!==runDay||!on(old.writtenAt,runDay)||Date.parse(old.writtenAt)>now)
  return {day,night:'未核实',issues:['对应日期回执缺失或无效，不能据此报零']}
 const current=build(center,now),changed=!old.integrity||json(old.data)!==json(current)
 const data=changes(current,previous(ctx,day))
 const late=Date.parse(old.writtenAt)>Date.parse(runDay+'T08:30:00+08:00')
 return {day,writtenAt:new Date(old.writtenAt).toISOString(),late,
  night:data.retry?'未完整':changed?'回执与当前依据有差异，按早报时只读复核列示':late?'迟到补跑':'已生成',data}
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
  try{
    const {center}=paths();
    const mode=process.argv[2];
    if(process.argv.length!==3||!['--write','--read'].includes(mode))throw Error();
    if(mode==='--write'){
      const {data}=writeReport(center);
      console.log(JSON.stringify({day:data.day,lessons:data.lessons.length,proposals:data.proposals.length,counts:data.counts,issues:data.issues,retry:data.retry}));
      if(data.retry)process.exitCode=1;
    }else console.log(JSON.stringify(readReport(center),null,2));
  }catch{console.error('每日经验总结未完成，请核对本机入口和当日回执。');process.exitCode=2;}
}
