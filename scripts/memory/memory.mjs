import {idFor,sortID} from '../engine/core.mjs';
import {describeFact} from '../engine/experience.mjs';
import {orderSignature} from './external-memory.mjs';

const incompatible={'language zh':'language en','language en':'language zh','style brief':'style detail','style detail':'style brief'};
const candidateID=(scope,fact)=>'M-'+idFor(scope+'|'+fact).slice(0,14);

// 只有受控词表中已明确标注的长期事实能进入候选，已确认项优先去重。
export function consolidate(entries,previous=[],changed=null,priorEntries={},learning={}){
  const prior=new Map(previous.map(x=>[x.id,x]));
  const grouped=new Map(),approved=new Set();
  let duplicates=0;
  const scopeOf=entry=>entry.session?'session-'+entry.session:entry.plugin||entry.scope;
  const affected=new Set(learning.changes||[]);
  if(changed)for(const id of changed){
    for(const source of [entries[id],priorEntries[id]])if(source?.facts?.length)affected.add(scopeOf(source));
  }
  // 按来源范围增量重建受影响的事实。其他对话直接沿用上次的结果。
  if(changed)for(const item of previous){
    if(!affected.has(item.scope))grouped.set(item.id,item);
  }
  for(const entry of [...Object.values(entries),...Object.values(learning.evidence||{})].sort(sortID)){
    const scope=scopeOf(entry);
    if(changed&&!affected.has(scope))continue;
    for(const item of entry.facts){
      if(!describeFact(item.fact))continue;
      const id=candidateID(scope,item.fact);
      if(learning.links?.[scope]?.[item.fact]?.covered)continue;
      if(item.approved){approved.add(id);continue;}
      const earlier=prior.get(id);
      const time=item.time||earlier?.sources?.find(s=>s.id===entry.id&&s.line===item.line)?.time||entry.changedAt;
      const f=grouped.get(id)||{id,scope,fact:item.fact,firstSeen:prior.get(id)?.firstSeen||time,lastSeen:time,sources:[]};
      if(f.sources.length)duplicates++;
      if(time<f.firstSeen)f.firstSeen=time;
      if(time>f.lastSeen)f.lastSeen=time;
      f.sources.push({id:entry.id,line:item.line,time,...(item.type?{type:item.type}:{})});
      grouped.set(id,f);
    }
  }
  const candidates=[...grouped.values()].filter(x=>!approved.has(x.id)).sort(sortID);
  const sequences=new Map();
  for(const c of candidates){
    const signature=orderSignature(c.fact);
    if(!signature)continue;
    const key=c.scope+'|'+signature;
    sequences.set(key,(sequences.get(key)||0)+1);
  }
  for(const c of candidates){
    if(changed&&!affected.has(c.scope))continue;
    const contrary=incompatible[c.fact],other=contrary&&candidateID(c.scope,contrary);
    c.review=other&&approved.has(other)?'与已确认记忆不一致':other&&grouped.has(other)?'候选之间不一致':'待确认';
    const external=learning.links?.[c.scope]?.[c.fact];
    if(sequences.get(c.scope+'|'+orderSignature(c.fact))>1)c.review='候选步骤顺序不同';
    if(external&&!external.covered){
      c.review=external.refs.some(x=>x.relation==='order')?'与外置规则步骤顺序不同':'与外置规则条件不同';
      c.external=external.refs;
    }
    c.kind=/^(?:lesson|flow) /.test(c.fact)?'经验':'偏好';
    c.sourceCount=new Set(c.sources.map(x=>x.id)).size;
  }
  return {candidates,duplicates,alreadyKnown:grouped.size-candidates.length,
    added:candidates.filter(x=>!prior.has(x.id)).length,
    touched:affected.size};
}
