import fs from 'node:fs'
import {ruleDecision} from './memory/group-sync.mjs'
// 仅写入本中心的人工复核登记。普通决定不改原件。组内候选仅经逐项用户签名生效。
import {get,set,paths,main,parse,fail,withLock} from './engine/core.mjs';
import {requireManager,allowQuote,resolveBinding,isManager,managerPolicy} from './catalog/access.mjs';
export function recordDecision(ctx,o){
  if(!/^(?:R-[0-9a-f]{12}|M-[0-9a-f]{14})$/.test(o.id||''))fail('请提供有效的报告编号');
  if(!['resolved','dismissed','accepted-exception','reopen'].includes(o.decision))fail('不支持此处理方式');
  if(o.id.startsWith('M-')&&o.decision==='accepted-exception')fail('记忆不支持例外，采纳须人工写入正式记忆');
  if(o.ai){requireManager(ctx);if(o.cc||o.quote||o.session||o.platform||!o.id.startsWith('R-'))fail('AI 复核仅支持独立证据编号')}
  if(o.cc){
    requireManager(ctx);
    if(o.quote||o.session||o.platform||!o.id.startsWith('R-'))fail('共享核验仅支持单独复核证据编号');
  }
  if(o.quote)allowQuote(ctx,o);
  const scoped=managerPolicy(ctx)&&!isManager(ctx);
  const caller=scoped?resolveBinding(ctx,o):null;
  if(scoped&&(!caller||caller.scope!==(o.quote?'quote':'general')))fail('当前会话无权处理该范围');
  return withLock(ctx,'maintenance',()=>{
    const data=get(ctx,'global/reviews.json');
    const state=o.ai?get(ctx,'state/semantic.json',{findings:[]}):o.cc?get(ctx,'state/cc-audit.json',{findings:[]}):get(ctx,(o.quote?'state/quote/':'')+'state/fingerprints.json');
    const issue=state.findings.find(x=>x.id===o.id);
    if(o.cc&&['','state/quote/'].some(p=>get(ctx,p+'state/fingerprints.json').findings.some(x=>x.id===o.id)))fail('重复证据由对应的原报告复核');
    const candidate=state.memory?.find(x=>x.id===o.id);
    if(!issue&&!candidate)fail('当前报告中未找到编号，拒绝提前处理未来项目');
    if(caller&&(candidate?candidate.scope!=='session-'+caller.key:!issue.refs.some(x=>x.session===caller.key)||issue.refs.some(x=>x.session&&x.session!==caller.key)))
      fail('跨对话复核仅限综合管理主会话');
    const domain=o.ai?'ai':o.cc?'cc':o.quote?'quote':'general';
    const next=data.items.filter(x=>x.id!==o.id||(x.domain||'general')!==domain);
    if(o.decision!=='reopen')next.push({id:o.id,decision:o.decision,domain,recordedAt:new Date().toISOString()});
    set(ctx,'global/reviews.json',{schema:1,items:next});
    return {id:o.id,domain,decision:o.decision,applies:'下次增量扫描',sourceChanged:false};
  });
}
main(import.meta.url,()=>{
 const ctx=paths()
 if(process.argv.includes('--group')){
  const {group,signed}=parse(undefined,[],['group','signed'])
  return ruleDecision(ctx,resolveBinding(ctx),group,signed?JSON.parse(fs.readFileSync(signed,'utf8')):undefined)
 }
 return recordDecision(ctx,parse(undefined,['quote','cc','ai'],['id','decision','platform','session']))
})
