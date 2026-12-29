import {idFor} from '../engine/core.mjs';
import {describeFact} from '../engine/experience.mjs';
import {orderSignature} from './external-memory.mjs';

const closed=new Set(['resolved','dismissed','accepted-exception']);
const engineering=new Set(['project modules']);
const memberKey=k=>typeof k==='string'&&/^[0-9a-f]{20}$/.test(k);

// 组名单由调用方按真实绑定核验。只接受同域成员的受控经验，原文、授权和偏好不参与共享。
export function groupExperience({keys,entries,candidates=[],pending=new Set(),reviews=[],scope,excluded=new Set()}){
  const result={shared:[],pending:[]};
  if(!['general','quote'].includes(scope))return result;
  const members=new Set(),facts=new Map(),orders=new Map();
  const done=new Set(reviews.filter(r=>(r?.domain||'general')===scope&&closed.has(r?.decision)).map(r=>r.id));
  function add(fact,key,status,disputed=false){
    if(typeof fact!=='string'||excluded.has(fact)||(!/^(?:lesson|flow) /.test(fact)&&!engineering.has(fact)))return;
    const text=describeFact(fact);
    if(!text)return;
    if(!facts.has(fact)){
      const order=orderSignature(fact);
      if(order)orders.set(order,(orders.get(order)||0)+1);
      facts.set(fact,{text,order,all:new Set(),proven:new Set(),approved:false,disputed:false});
    }
    const row=facts.get(fact);
    row.all.add(key);
    if(status==='approved'||status==='verified')row.proven.add(key);
    if(status==='approved')row.approved=true;
    if(disputed)row.disputed=true;
  }
  for(const key of new Set(keys)){
    if(!memberKey(key)||pending.has(key))continue;
    const id='C-'+key+'-M',entry=entries[id];
    if(entry?.id!==id||entry.session!==key||entry.platform!=='codex'||entry.kind!=='记忆'||
      entry.scope!==(scope==='quote'?'quote':'session')||entry.limitHit||!Array.isArray(entry.facts))continue;
    members.add(key);
    for(const f of entry.facts)if(f?.approved===true)add(f.fact,key,'approved');
  }
  for(const c of candidates){
    if(!c||typeof c.scope!=='string'||!c.scope.startsWith('session-')||typeof c.fact!=='string'||done.has(c.id))continue;
    const key=c.scope.slice(8);
    if(!members.has(key)||c.id!=='M-'+idFor(c.scope+'|'+c.fact).slice(0,14)||
      !Array.isArray(c.sources)||!c.sources.length)continue;
    // 收件箱不构成用户验证。混用其他会话证据时整条跳过。
    if(!c.sources.every(s=>s?.id==='D-'+key||s?.id==='C-'+key+'-I'))continue;
    const verified=c.sources.some(s=>s.id==='D-'+key&&s.type==='verified');
    add(c.fact,key,verified?'verified':'candidate',c.review!=='待确认'||!!c.external?.length);
  }
  for(const fact of [...facts.keys()].sort()){
    const {text,order,all,proven,approved,disputed}=facts.get(fact);
    const conflict=orders.get(order)>1?'组内步骤顺序不同':disputed?'与现有规则或记忆有分歧':'';
    if(!conflict&&proven.size){
      result.shared.push({fact,text,from:[...proven].sort(),status:approved?'approved':'verified'});
    }
    // 用户验证过的方法可作为提示，仍留给主对话复核。相同事实已有正式依据时不重复提醒。
    if(conflict||!approved){
      const review=conflict||(proven.size?'用户验证有效，待复核':'待确认');
      result.pending.push({fact,text,from:[...all].sort(),review});
    }
  }
  return result;
}
