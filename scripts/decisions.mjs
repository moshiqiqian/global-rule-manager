// 仅写入本中心的人工复核登记。无自动批准、变更原件或写正式记忆的路径。
import {get,set,paths,main,parse,fail,withLock} from './core.mjs';
import {allowQuote,resolveBinding,isManager,managerPolicy} from './access.mjs';
export function recordDecision(ctx,o){
  if(!/^(?:R-[0-9a-f]{12}|M-[0-9a-f]{14})$/.test(o.id||''))fail('请提供有效的报告编号');
  if(!['resolved','dismissed','accepted-exception','reopen'].includes(o.decision))fail('不支持此处理方式');
  if(o.id.startsWith('M-')&&o.decision==='accepted-exception')fail('记忆不支持例外，采纳须人工写入正式记忆');
  if(o.quote)allowQuote(ctx,o);
  const scoped=managerPolicy(ctx)&&!isManager(ctx);
  const caller=scoped?resolveBinding(ctx,o):null;
  if(scoped&&(!caller||caller.scope!==(o.quote?'quote':'general')))fail('当前会话无权处理该范围');
  return withLock(ctx,'maintenance',()=>{
    const data=get(ctx,'global/reviews.json');
    const state=get(ctx,(o.quote?'state/quote/':'')+'state/fingerprints.json');
    const issue=state.findings.find(x=>x.id===o.id);
    const candidate=state.memory.find(x=>x.id===o.id);
    if(!issue&&!candidate)fail('当前报告中未找到编号，拒绝提前处理未来项目');
    if(caller&&(candidate?candidate.scope!=='session-'+caller.key:!issue.refs.some(x=>x.session===caller.key)||issue.refs.some(x=>x.session&&x.session!==caller.key)))
      fail('跨对话复核仅限综合管理主会话');
    const domain=o.quote?'quote':'general';
    const next=data.items.filter(x=>x.id!==o.id||(x.domain||'general')!==domain);
    if(o.decision!=='reopen')next.push({id:o.id,decision:o.decision,domain,recordedAt:new Date().toISOString()});
    set(ctx,'global/reviews.json',{schema:1,items:next});
    return {id:o.id,domain,decision:o.decision,applies:'下次增量扫描',sourceChanged:false};
  });
}
main(import.meta.url,()=>recordDecision(paths(),parse(undefined,['quote'],['id','decision','platform','session'])));
