import {get,fail} from '../engine/core.mjs';
import {binding,identify,init} from '../init-session.mjs';
import {sessions} from './catalog.mjs';

// 只有用户明确登记的综合主会话能跨范围管理。显示名称、工作目录和命令行参数均不能自授管理权。
export function managerPolicy(ctx){
  const cfg=get(ctx,'global/management.json',null);
  if(!cfg)return null;
  if(cfg.schema!==1||cfg.platform!=='codex'||typeof cfg.key!=='string'||!/^[a-f0-9]{20}$/.test(cfg.key)||
    cfg.access!=='all-sessions'||typeof cfg.daily!=='boolean')fail('综合管理登记无效');
  const owner=binding(ctx,cfg);
  if(!owner||owner.label!=='综合'||owner.scope!=='general')fail('综合管理主会话未核验');
  return {key:owner.key,daily:cfg.daily};
}
export const hostThread=ctx=>ctx.self===false?ctx.testThread:process.env.CODEX_THREAD_ID;
export function isManager(ctx){
  const thread=hostThread(ctx);
  if(!thread)return false;
  const cfg=managerPolicy(ctx);
  return !!cfg&&identify(ctx,{platform:'codex',session:thread}).key===cfg.key;
}
export function requireManager(ctx){
  if(!isManager(ctx))fail('仅获授权的综合主会话可以管理全部对话');
}
export function resolveBinding(ctx,options={}){
  const thread=hostThread(ctx);
  if(options.target!==undefined){
    requireManager(ctx);
    if(options.platform||options.session||typeof options.target!=='string'||!/^[0-9a-f]{8,20}$/.test(options.target))
      fail('请单独提供已登记的目标会话编号');
    const result=sessions(ctx).filter(x=>x.key.startsWith(options.target));
    if(result.length!==1)fail('目标会话不存在或编号不唯一');
    const b=binding(ctx,result[0]);
    if(!b||b.folder!==result[0].folder||b.scope!==result[0].scope)fail('目标对话登记与目录不符');
    return b;
  }
  if(thread&&(ctx.self!==false||get(ctx,'global/management.json',null))){
    if((options.platform&&options.platform!=='codex')||(options.session&&options.session!==thread))
      fail('不能用参数冒充其他会话，综合管理请用目标编号');
    const current={platform:'codex',session:thread},identity=identify(ctx,current);
    const existing=binding(ctx,identity);
    if(existing||ctx.self===false)return existing;
    // 新会话的启动事件可能早于索引写入。只重试宿主提供的当前对话，绝不替目标会话建档。
    const attempt=init(ctx,current);
    if(attempt.deferred||attempt.busy)return null;
    return binding(ctx,identity);
  }
  if(managerPolicy(ctx))fail('需要当前会话身份，不能以参数代替');
  return binding(ctx,identify(ctx,options));
}

// 不是 CLI 选项。定时入口只可按已登记的范围执行到期检查，不能代查、写入或处理决定。
export const dailyPermit=Symbol('daily-consolidation');
export function allowQuote(ctx,options={}){
  if(options[dailyPermit]===true&&options['if-due']===true&&options.dialogues===true&&managerPolicy(ctx)?.daily&&
    !hostThread(ctx)&&!options.session&&!options.platform&&!options.target)return;
  if(!options.target&&!options.session&&!options.platform&&isManager(ctx))return;
  if(resolveBinding(ctx,options)?.scope!=='quote')fail('当前会话不能管理报价区的会话和报告，查阅两份原件请用 quote-documents.mjs');
}
