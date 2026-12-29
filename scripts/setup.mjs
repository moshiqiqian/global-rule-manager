import {main,parse,paths,set,withLock} from './engine/core.mjs';
import {bootstrap} from './catalog/catalog.mjs';
import {refresh} from './lineage.mjs';
import {init} from './init-session.mjs';
export function setup(ctx,session){
  return withLock(ctx,'maintenance',()=>{
    bootstrap(ctx);
    set(ctx,'reports/变更与到期.md','# 规则有效期与插件变化\n\n尚未运行扫描。\n',true);
    set(ctx,'memory/对话经验与外置记忆.md','# 对话经验与外置记忆\n\n尚未运行巩固。\n',true);
    for(const [target,label] of [['reports/conflicts','冲突记录'],['reports/pending','待处理项'],['memory/candidates','记忆候选']])
      set(ctx,target+'/current.md','# '+label+'\n\n尚未运行扫描。\n',true);
    const current=session?init(ctx,{session}):null;
    return {...refresh(ctx),current};
  });
}
main(import.meta.url,()=>{const o=parse(undefined,['without-session'],['session']);return setup(paths(),o['without-session']?null:o.session||process.env.CODEX_THREAD_ID);});
