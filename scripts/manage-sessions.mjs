import {registerDevelopment} from './sessions/development-registration.mjs';
import {main,parse,paths,fail,ensure} from './engine/core.mjs';
import {forgetTarget} from './sessions/session-cleanup.mjs';
import {requireManager} from './catalog/access.mjs';
import {listSessions,publishManagement} from './reports/management-index.mjs';
import {refreshManaged} from './sessions/managed-registry.mjs';
import {finish} from './reports/alerts.mjs';
import {processBoth} from './daily-memory.mjs';

export function manage(ctx,o={}){
  ensure(ctx);requireManager(ctx);
  if(Object.keys(o).length>1)fail('一次只执行一项管理操作');
  if(o['register-development']||o['undo-development'])return registerDevelopment(ctx,!!o['undo-development']);
  if(o.articles||o['sync-groups'])return publishManagement(ctx);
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
  const result=manage(paths(),parse(undefined,['list','refresh','consolidate','articles','sync-groups','register-development','undo-development'],['remove']));
  if(result.busy||result.outcome==='retry'||result.discovery?.missing)process.exitCode=1;
  return result;
});
