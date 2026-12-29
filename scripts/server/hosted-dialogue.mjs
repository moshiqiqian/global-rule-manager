import {get,idFor,fail} from '../engine/core.mjs';
import {binding} from '../init-session.mjs';
import {pinnedSessions} from './hosted-pins.mjs';
import {normalizeClaudePin} from './hosted-projects.mjs';
import {normalizeFeishuPin} from './feishu-projects.mjs';
import {describeFact,evidenceKind,extractorVersion} from '../engine/experience.mjs';

const valid=(v,r)=>typeof v==='string'&&r.test(v);
const count=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const requireValue=v=>{if(!v)fail('服务器对话证据不合规');};
const limit=16*1024*1024;
function cursor(s){
  requireValue(valid(s.identity,/^\d{1,21}\/\d{1,21}$/)&&valid(s.stamp,/^\d{1,21}(?:\/\d{1,21}){4}$/)&&
    s.stamp.startsWith(s.identity+'/')&&valid(s.tailKey,/^[a-f0-9]{64}$/)&&
    count(s.offset,Number(s.stamp.split('/')[2]))&&count(s.lines,s.offset)&&typeof s.dropping==='boolean');
  const {identity,stamp,tailKey,offset,lines,dropping}=s;
  return {identity,stamp,tailKey,offset,lines,dropping};
}
function pinsFor(ctx,quote){
  const pins=new Map();
  if(!quote)for(const pin of pinnedSessions(ctx))pins.set(pin.key,{...pin,scope:'general'});
  const data=get(ctx,'global/managed-sessions.json',{schema:1,entries:[]});
  requireValue(data?.schema===1&&Array.isArray(data.entries));
  for(const entry of data.entries){
    if(!['claude','feishu'].includes(entry?.platform)||(entry.scope==='quote')!==quote)continue;
    const pin=entry.platform==='claude'?normalizeClaudePin(entry):normalizeFeishuPin(entry);
    const fixed=pins.get(pin.key);
    if(fixed){
      requireValue(fixed.platform===pin.platform&&fixed.profile===pin.profile&&fixed.label===pin.label&&
        fixed.scope===pin.scope&&fixed.channelKey===pin.channelKey);
      continue;
    }
    pins.set(pin.key,pin);
  }
  return pins;
}
// 先按范围选择固定及受管理的登记，仍逐个复核独立绑定。发往主机的计划没有原始 ID、消息或本地绝对路径。
export function hostedPlans(ctx,cat,opts){
  if(ctx.server||opts['local-only']||!(opts.dialogues||opts['if-due']))return [];
  const cfg=get(ctx,'global/dialogue.json',null);
  if(cfg?.schema!==1||cfg.enabled!==true)return [];
  const plans=[],pins=pinsFor(ctx,!!opts.quote);
  for(const b of cat.bound){
    if(!['claude','feishu'].includes(b.platform)||(b.scope==='quote')!==!!opts.quote)continue;
    const prev=get(ctx,(opts.quote?'state/quote/':'')+'state/dialogue/'+b.key+'.json',null);
    const pin=pins.get(b.key);
    if(prev?.profile&&!pin)fail('远端会话登记缺失，不能回退到普通来源');
    if(pin&&(pin.platform!==b.platform||pin.label!==b.label||pin.scope!==b.scope))fail('远端会话和登记范围不一致');
    const selected=opts.platform===b.platform&&typeof opts.session==='string'&&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(opts.session)&&idFor(b.platform+'\0'+opts.session)===b.key;
    if(!pin&&!selected&&!prev?.hosted)continue;
    const ptr=binding(ctx,b);
    if(!ptr||ptr.folder!==b.folder||ptr.scope!==b.scope||!/^[0-9a-f]{20}$/.test(b.key))fail('服务器对话范围未核验');
    const plan={platform:b.platform,key:b.key,quote:!!opts.quote};
    if(pin){plan.profile=pin.profile;if(pin.channelKey)plan.channelKey=pin.channelKey;}
    if(prev){
      requireValue(prev.key===b.key&&prev.schema===1&&prev.hosted===true);
      if(prev.extractor===extractorVersion&&prev.profile===plan.profile)Object.assign(plan,cursor(prev));
    }
    plans.push(plan);
  }
  const eligible=new Set(plans.map(p=>p.key));
  if(eligible.size!==plans.length||[...pins.keys()].some(key=>!eligible.has(key)))fail('已登记来源缺少会话目录');
  return plans;
}
export function mergeHosted(row,prev,b,plan){
  requireValue(row?.key===b.key);
  if(plan?.profile){
    requireValue(plan.key===b.key&&plan.platform===b.platform&&plan.quote===(b.scope==='quote'));
    if(plan.platform==='claude')normalizeClaudePin({...b,profile:plan.profile});
    else normalizeFeishuPin({...b,profile:plan.profile,channelKey:plan.channelKey});
  }
  if(prev?.profile!==plan?.profile)prev=null;
  if(row.status==='same'||row.status==='pending'){
    if(row.status==='same')requireValue(prev?.hosted&&prev.key===b.key);
    return {state:prev,bytes:0,userRecords:0,complete:row.status==='same',unchanged:true};
  }
  requireValue(row.status==='ok'&&typeof row.reset==='boolean'&&typeof row.complete==='boolean'&&typeof row.limited==='boolean'&&
    count(row.bytes,limit)&&count(row.userRecords,row.lines)&&count(row.filtered,row.userRecords)&&
    Array.isArray(row.facts)&&row.facts.length<=600&&Array.isArray(row.reviewLines)&&row.reviewLines.length<=80);
  const meta=cursor(row),reuse=!row.reset;
  if(reuse)requireValue(prev?.key===b.key&&prev.hosted===true&&prev.identity===meta.identity);
  const start=reuse?prev.offset:0,firstLine=reuse?prev.lines:0;
  requireValue(meta.offset>=start&&meta.offset<=start+row.bytes&&meta.lines>=firstLine&&row.userRecords<=meta.lines-firstLine&&
    (!row.complete||start+row.bytes===Number(meta.stamp.split('/')[2])));
  const goodLine=n=>count(n,meta.lines)&&n>firstLine;
  requireValue(row.reviewLines.every(goodLine)&&row.reviewLines.length<=row.userRecords);
  const facts=reuse?[...prev.facts]:[];
  let limited=row.limited||!!(reuse&&prev.limited);
  for(const {fact,type,line,time} of row.facts){
    requireValue(goodLine(line)&&describeFact(fact)&&typeof type==='string'&&Object.hasOwn(evidenceKind,type)&&
      typeof time==='string'&&Number.isFinite(Date.parse(time))&&new Date(time).toISOString()===time);
    const prior=facts.filter(f=>f.fact===fact);
    if(prior.length>=8)facts.splice(facts.indexOf(prior[1]),1);
    if(facts.length>=600){limited=true;continue;}
    facts.push({fact,type,line,time});
  }
  const reviewLines=[...(reuse?prev.reviewLines:[]),...row.reviewLines];
  const state={schema:1,extractor:extractorVersion,key:b.key,hosted:true,...(plan?.profile?{profile:plan.profile}:{}),...meta,limited:limited||reviewLines.length>80,
    userRecords:(reuse?prev.userRecords:0)+row.userRecords,filtered:(reuse?prev.filtered:0)+row.filtered,
    facts,reviewLines:reviewLines.slice(0,80)};
  return {state,bytes:row.bytes,userRecords:row.userRecords,complete:row.complete,unchanged:false};
}
