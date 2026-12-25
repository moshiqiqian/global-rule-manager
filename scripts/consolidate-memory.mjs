import {main,paths} from './core.mjs';
import {runScan} from './scan-conflicts.mjs';
import {withSchedule} from './windows-schedule.mjs';
import {managerPolicy,isManager} from './access.mjs';
import {periodStatus} from './cadence.mjs';
// 与冲突扫描共享同一批指纹和锁，防止二次读取原件。
main(import.meta.url,()=>{
  const result=runScan(true);
  const ctx=paths(),quote=process.argv.includes('--quote');
  if(!process.argv.includes('--server-mount')&&(!quote||managerPolicy(ctx)?.daily)){
    if(process.argv.includes('--status')){
      const view=withSchedule(ctx,result);
      if(!quote&&isManager(ctx)&&managerPolicy(ctx)?.daily){
        view.quote={...periodStatus(ctx,'state/quote/'),trigger:view.trigger};
      }
      return view;
    }
    if(result.period)result.period=withSchedule(ctx,result.period);
  }
  return result;
});
