import {extraIds,extraScopes} from '../sessions/groups.mjs';
import {devScope,devMember,devIds} from '../engine/dev-quality.mjs';
import {factPolicy,secrets} from '../engine/policy.mjs';
import {describeFact,learnUserMessage} from '../engine/experience.mjs';
import {isQuoteDocument} from '../catalog/catalog.mjs';

const core=[...extraIds,...devIds,'G03','G01','G02','G04','F01','Q01','Q02'];
export function isExternal(source){
  return core.includes(source.id)||source.id.startsWith('A-')||source.kind==='记忆'&&!source.session;
}
// 只分析本轮已经获准读取的那一份原件，无二次读取。人员、报价和外部文档的正文不写到学习区。
export function externalHints(s,text){
  if(!isExternal(s)||s.kind==='镜像')return [];
  const results=[];let section='',code=false;
  for(const [index,raw] of text.split(/\r?\n/).entries()){
    const line=raw.trim();
    if(/^(\x60{3,}|~{3,})/.test(line)){code=!code;continue;}
    if(code||!line)continue;
    if(/^##\s/.test(line)){section=line.match(/^##\s*([一二三四五六七八九十])、/)?.[1]||'-';continue;}
    if(s.sections&&section&&!s.sections.includes(section))continue;
    if(line.length>600||secrets.test(line)||/^(?:#|>|示例|例如|假设|测试样例|注释)/.test(line))continue;
    const body=line.replace(/^[-*+\d.、\s]+/,'').replaceAll('**','');
    const {items}=learnUserMessage(body,{quote:s.scope==='quote'});
    for(const item of items){
      if(results.length>=96)return results;
      results.push({fact:item.fact,line:index+1,scope:s.sections&&section==='五'?'feishu':s.scope});
    }
  }
  return results;
}
function applies(s,b){
  if(extraScopes.includes(s))return !!b.groupRoles?.[s];
  if(s===devScope)return devMember(b);
  if(s==='quote')return b.scope==='quote';
  if(s==='feishu')return b.platform==='feishu';
  if(s==='claude')return b.platform==='claude'||b.platform==='feishu';
  if(s==='codex')return b.platform==='codex';
  if(s==='general-project')return b.platform==='codex'&&b.label==='综合';
  return ['common','session'].includes(s);
}
export function externalCatalog(cat,entries,quote){
  return cat.all.filter(s=>isExternal(s)&&!s.session&&(!quote||s.scope!==devScope&&!extraScopes.includes(s.scope))).map(s=>{
    const limited=s.scope==='quote'&&!quote;
    return {id:s.id,name:s.name,scope:s.scope,mirror:s.kind==='镜像',
      state:isQuoteDocument(s.id)?'所有对话可按需查阅，报价对话维护 · '+(limited?'由报价任务核对':entries[s.id]?'已核验':'本次未核验'):
        limited?'由报价任务核对':!entries[s.id]?'本次未核验':s.kind==='镜像'||s.name==='MEMORY.md'&&entries[s.id]?.remote?'仅核对指纹':'已核验'};
  });
}
// 相同任务、相同步骤但次序有别，保留双方依据，交由用户判断顺序是否重要。
export function orderSignature(fact){
  if(!describeFact(fact)||!fact.startsWith('flow '))return '';
  const [,task,...steps]=fact.split(' ');
  return steps.length>=2?[task,...steps.sort()].join(' '):'';
}
export function reconcile(b,facts,entries){
  const matches={},sources=Object.values(entries).filter(e=>e.kind!=='镜像'&&
    ((isExternal(e)&&applies(e.scope,b))||(e.session===b.key&&e.kind==='对话规则')));
  for(const fact of new Set(facts)){
    if(!describeFact(fact))continue;
    const policy=Object.hasOwn(factPolicy,fact)?factPolicy[fact]:null,refs=[],order=orderSignature(fact);
    const add=(s,r,relation)=>{
      if(!applies(r.scope||s.scope,b)||r.declared&&!applies(r.declared,b))return;
      const previous=refs.find(x=>x.id===s.id&&x.line===r.line);
      if(previous){if(previous.relation==='same')previous.relation=relation;return;}
      const item={id:s.id,line:r.line,relation};
      if(refs.length<12)refs.push(item);
      else if(relation!=='same'){
        const replace=refs.findLastIndex(x=>x.relation==='same');
        if(replace>=0)refs[replace]=item;
      }
    };
    for(const s of sources){
      for(const p of s.rules||[])if(policy&&policy.topic===p.topic){
        if(policy.mode===p.mode)add(s,p,'same');
        else if(p.mode!=='unknown')add(s,p,'different');
      }
      for(const r of [...s.externalHints||[],...s.facts||[]]){
        if(fact===r.fact)add(s,r,'same');
        else if(order&&order===orderSignature(r.fact))add(s,r,'order');
        else if(policy&&Object.hasOwn(factPolicy,r.fact)&&policy.topic===factPolicy[r.fact].topic&&
          policy.mode!==factPolicy[r.fact].mode)add(s,r,'different');
      }
    }
    if(refs.length)matches[fact]={refs,covered:refs.every(r=>r.relation==='same')};
  }
  return matches;
}
