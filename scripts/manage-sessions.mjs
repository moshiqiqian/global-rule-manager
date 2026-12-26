import {main,parse,paths,fail,ensure} from './core.mjs';
import {forgetTarget} from './session-cleanup.mjs';
import {requireManager} from './access.mjs';
import {listSessions,publishManagement} from './management-index.mjs';
import {refreshManaged} from './managed-registry.mjs';
import {finish} from './alerts.mjs';
import {processBoth} from './daily-memory.mjs';

export function manage(ctx,o={}){
  ensure(ctx);requireManager(ctx);
  if(Object.keys(o).length>1)fail('一次只执行一项管理操作');
  if(o.remove!==undefined){
    const result=forgetTarget(ctx,o.remove);
    if(result.busy)return result;
    return {...result,...publishManagement(ctx)};
  }
  if(o.consolidate){
    let event;
    try{event=processBoth(ctx)}catch{event={outcome:'retry',reason:'error'}}
    return finish(ctx,event);
  }
  if(o.refresh){
    const discovery=refreshManaged(ctx);
    if(discovery.busy)return discovery;
    return {discovery,...publishManagement(ctx)};
  }
  return listSessions(ctx);
}
main(import.meta.url,()=>{
  const result=manage(paths(),parse(undefined,['list','refresh','consolidate'],['remove']));
  if(result.busy||result.outcome==='retry'||result.discovery?.missing)process.exitCode=1;
  return result;
});
