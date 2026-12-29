import {get,set,hash,withLock} from '../engine/core.mjs';
import {hostThread,requireManager,managerPolicy,dailyPermit} from '../catalog/access.mjs';
import {topics} from '../engine/policy.mjs';
import {semantic} from '../semantic/semantic.mjs';
import {audit,publishCC} from '../claude/cc-audit.mjs';
import {notifyWindows} from './notify-windows.mjs';

const state='state/notifications.json',config='global/notifications.json';
const reasons={semantic:'AI 语义复核或周总结',server:'服务器连接或来源校验',error:'运行异常',configuration:'周期配置',missing:'会话来源缺失',
  unverified:'来源未核实',busy:'维护锁占用',checkpoint:'超过批次时限',audit:'CC 共享记忆核验',partial:'部分记忆未核验',
  snapshot:'CC 摘要发布',data:'本地报告读取',store:'汇报记录写入'};
const closed=new Set(['dismissed','resolved','accepted-exception']);
export const important=c=>c.review!=='待确认'||c.kind==='经验'||c.sourceCount>=2||c.sources?.length>=2||
  c.sources?.some(x=>['correction','verified'].includes(x.type))||/^(?:ui|backup|send|quote|confirm|memory) /.test(c.fact);

export function collect(ctx,extra=[]){
  const issues=new Map(),candidates=new Map(),reviews=get(ctx,'global/reviews.json',{items:[]}).items;
  const seen=new Set();let historical=false;
  for(const domain of ['general','quote']){
    const prefix=domain==='quote'?'state/quote/':'';
    const done=new Set(reviews.filter(x=>(x.domain||'general')===domain&&closed.has(x.decision)).map(x=>x.id));
    const data=get(ctx,prefix+'state/fingerprints.json');
    if(domain==='general')historical=!!data.entries?.G03?.referenceHash;
    for(const x of data.findings){
      seen.add(x.id);
      if(!done.has(x.id))issues.set(x.id,x);
    }
    for(const x of data.memory)if(!done.has(x.id)&&important(x))candidates.set(x.id,x);
  }
  const ccDone=new Set(reviews.filter(x=>x.domain==='cc'&&closed.has(x.decision)).map(x=>x.id));
  for(const x of extra)if(!seen.has(x.id)&&!ccDone.has(x.id))issues.set(x.id,x);
  return {issues:[...issues.values()],candidates:[...candidates.values()],historical};
}

function signals({issues,candidates},failures){
  return [...issues.map(x=>({key:'rule-'+hash(x.id),type:'rules',label:x.topic==='custom'?'AI 语义分歧':topics[x.topic]||'规则'})),
    ...candidates.map(x=>({key:'memory-'+hash(x.id+'|'+x.review),type:'memory',label:'重要候选'})),
    ...failures.map(k=>({key:'failure-'+hash(k),type:'failure',label:reasons[k]}))];
}
export function baseline(ctx){
  requireManager(ctx);
  const active=signals(collect(ctx),[]).map(x=>x.key);
  if(!set(ctx,state,{schema:1,active,installed:false},true))throw Error('已有通知状态');
  if(!set(ctx,config,{schema:1,enabled:true,channel:'windows',ccAudit:true},true))throw Error('已有通知设置');
  return active.length;
}
const location='桌面「注意事项 / 全局规则管理 / reports / 主动汇报.md」';
function content(time,stats,items,failures,delivery,delta){
  const lines=['# 主动汇报','','最近检查时间为 '+new Date(Date.parse(time)+28800000).toISOString().slice(0,19).replace('T',' ')+'（北京时间）。','',
    failures.length?'**本次未完整完成**。需要重试的环节为 '+failures.map(x=>reasons[x]).join('、')+'。下列内容仅反映已取得的结果。':'本次检查已完成。',
    stats?'共享记忆已核验 '+stats.checked+' / '+stats.files+' 份。':'本次未取得完整的共享记忆核验结果。','',
    'Windows 通知'+(delivery==='accepted'?'已由系统接收':delivery==='unchanged'?'无新增，未重复发送':'未送达，将重试')+'。本轮新增或变化的复核项 '+delta.rules+' 组，重要候选 '+delta.memory+' 条，失败 '+delta.failure+' 项。','',
    '## 当前待复核','','跨区合并后有 '+items.issues.length+' 组待复核，含 '+items.issues.filter(x=>x.kind==='明确矛盾').length+' 组明确矛盾。重要候选 '+items.candidates.length+' 条。',''];
  const historical=!!items.historical;
  const labels={G01:'Codex 全局规则',G02:'Claude 用户规则',G03:historical?'通用索引（上次核验版）':'通用索引',H01:'交接说明',Q01:'报价规则',Q02:'报价注意事项',F01:'飞书规则'};
  for(const x of items.issues){
    const refs=(x.refs||[]).map(r=>(labels[r.id]||r.id)+(r.line?' 第 '+r.line+' 行':''));
    lines.push('- '+x.id+'　'+(x.topic==='custom'?'AI 语义分歧':topics[x.topic]||'规则')+'（'+x.kind+'）。'+(x.note||x.reason||'请按编号核对来源。'));
    if(refs.length)lines.push('  - '+refs.join(' ↔ '));
  }
  if(historical&&items.issues.some(x=>x.refs?.some(r=>r.id==='G03')))lines.push('','通用索引原件当前缺失。涉及 G03 的结果只用于核对历史版本，不能据此取得授权。','');
  for(const x of items.candidates)lines.push('- '+x.id+'　'+x.kind+'（'+x.review+'）');
  lines.push('','## 复核入口','',
    ...(items.ai?['- [AI 语义复核](AI语义复核.md)'+(items.ai.lastMonday?' · [最近周总结](每周凝练/'+items.ai.lastMonday+'.md)':'')]:[]),
    ...(stats?['- [CC 共享记忆核验](CC共享记忆核验.md)']:[]),
    '- [普通区复核](conflicts/current.md) · [普通区候选](../memory/candidates/current.md)',
    '- [报价区复核](../state/quote/reports/conflicts/current.md) · [报价区候选](../state/quote/memory/candidates/current.md)','',
    '复核项依据证据编号去重。重要候选包括用户纠正、确认有效的经验、重复证据、权限与外置记忆边界或存在分歧的候选。自动检查不改变原文和正式记忆。','');
  return lines.join('\n');
}

export function deliver(ctx,old,items,failures,stats,time=new Date().toISOString(),notify=notifyWindows){
  const active=new Set(old.active||[]),now=signals(items,failures);
  const fresh=now.filter(x=>!active.has(x.key));
  const delta={rules:0,memory:0,failure:0};
  for(const x of fresh)delta[x.type]++;
  const setup=old.installed===false&&!failures.length;
  let delivery='unchanged';
  const parts=[];
  const weekly=items.ai?.lastMonday&&old.reportedWeek!==items.ai.lastMonday?items.ai.lastMonday:null;
  if(weekly)parts.push('上周冲突与经验凝练已生成');
  if(setup)parts.push('CC 已接入，核验 '+stats.checked+' 份共享记忆');
  if(delta.rules)parts.push('新增待复核 '+delta.rules+' 组（'+[...new Set(fresh.filter(x=>x.type==='rules').map(x=>x.label))].slice(0,3).join('、')+'）');
  if(delta.memory)parts.push('重要记忆候选 '+delta.memory+' 条');
  if(delta.failure)parts.push('失败环节为 '+fresh.filter(x=>x.type==='failure').map(x=>x.label).join('、'));
  const missed=(old.pendingFailures||[]).filter(k=>Object.hasOwn(reasons,k)&&!failures.includes(k));
  if(missed.length)parts.push('此前未能通知的故障已恢复，包括'+missed.map(k=>reasons[k]).join('、'));
  if(setup&&!fresh.length)parts.push('本次没有新增事项');
  if(parts.length){
    const title='全局规则管理 · '+(delta.failure?'检查未完成':setup?'接入完成':'有新事项');
    const tag=hash([setup,weekly,...missed,...fresh.map(x=>x.key).sort()].join('|'));
    const sent=notify(ctx,{title,body:parts.join('。')+'。详见'+location,tag});
    delivery=sent.ok?'accepted':sent.reason;
  }
  const success=['accepted','unchanged'].includes(delivery);
  // 不完整的批次不能清除此前已报告的事项。未被系统接收的通知留待重试。
  const keys=success?new Set(now.map(x=>x.key)):new Set([...active].filter(k=>failures.length||now.some(x=>x.key===k)));
  if(failures.length)for(const k of active)keys.add(k);
  const next={schema:1,checkedAt:time,active:[...keys].sort(),installed:old.installed===true||setup&&success,
    retry:!!failures.length||!success,delivery,delta,failures,
    reportedWeek:success&&weekly?weekly:old.reportedWeek||null,
    pendingFailures:success?[]:[...new Set([...missed,...failures.filter(k=>!active.has('failure-'+hash(k)))])],
    lastAccepted:delivery==='accepted'?time:old.lastAccepted||null};
  set(ctx,state,next);
  set(ctx,'reports/主动汇报.md',content(time,stats,items,failures,delivery,delta));
  return {delivery,delta,...(items.ai?{ai:items.ai}:{}),retry:next.retry,failures,open:items.issues.length,important:items.candidates.length,
    ...(stats?{cc:{files:stats.files,checked:stats.checked,reused:stats.reused}}:{})};
}

function run(ctx,event,prior,daily){
  const failures=new Set();
  if(event.outcome==='retry'){
    const failed=Object.values(event.domains||{}).filter(x=>x.outcome==='retry');
    for(const x of failed.length?failed:[event])failures.add(Object.hasOwn(reasons,x.reason)?x.reason:'error');
  }
  let stats,items;
  if(!failures.has('server')&&!failures.has('busy')){
    try{stats=audit(ctx);if(stats.checked!==stats.files)failures.add('partial');}
    catch{failures.add('audit');}
  }
  try{items=collect(ctx,stats?.findings)}catch{failures.add('data');items={issues:[],candidates:[]}}
  const cfg=get(ctx,'global/semantic.json',null);
  if(cfg?.enabled){
    try{
      const update=daily&&stats&&!failures.size?semantic(ctx,stats,items,cfg):null;
      const ai=get(ctx,'state/semantic.json',null);
      if(ai){
        const closed=new Set(get(ctx,'global/reviews.json',{items:[]}).items.map(x=>x.id));
        items.issues.push(...ai.findings.filter(x=>!closed.has(x.id)));
        items.ai={ran:!!update?.ran,targets:update?.count||0,lastMonday:ai.lastMonday};
      }
    }catch{failures.add('semantic')}
  }
  if(stats&&!failures.has('data')){
    const {files,checked,categories,checkedAt}=stats;
    const snapshot={schema:1,checkedAt,files,checked,categories,conflicts:items.issues.length,candidates:items.candidates.length,
      failures:failures.size,topics:[...new Set(items.issues.map(x=>x.topic).filter(t=>typeof t==='string'&&Object.hasOwn(topics,t)))]};
    try{publishCC(ctx,snapshot)}catch{failures.add('snapshot')}
  }
  return deliver(ctx,prior,items,[...failures],stats);
}

export function finish(ctx,event,permit){
  try{
    const options=get(ctx,config,null);
    if(options?.enabled!==true)return event;
    if(permit!==dailyPermit||hostThread(ctx))requireManager(ctx);
    else if(!managerPolicy(ctx)?.daily)return event;
    if(options.schema!==1||options.channel!=='windows'||options.ccAudit!==true)throw Error();
    const result=withLock(ctx,'notifications',()=>{
      const prior=get(ctx,state,{active:[],installed:true});
      if(event.outcome==='skipped'&&!prior.retry)return null;
      return run(ctx,event,prior,permit===dailyPermit);
    });
    if(!result)return event;
    if(result.busy)return {...event,outcome:'retry',reason:'busy'};
    return {...event,alerts:result,...(result.retry&&event.outcome!=='retry'?{outcome:'retry',reason:'alerts'}:{})};
  }catch{
    return {...event,outcome:'retry',reason:'alerts'};
  }
}
