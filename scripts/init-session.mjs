import {extraScopes,definitions,grouped,groupRoster,groupHint} from './sessions/groups.mjs';
import {devMember,devIds,devHint} from './engine/dev-quality.mjs';
import fs from 'node:fs';
import {separated} from './claude/cc-location.mjs';
import {retired} from './sessions/session-identity.mjs';
import path from 'node:path';
import {fail,get,idFor,main,parse,paths,safeID,set,target,withLock} from './engine/core.mjs';
import {codexSessionPin} from './sessions/codex-projects.mjs';
import {readNames} from './sessions/session-roster.mjs';
import {folderFor,newFolder,pointerFor,sessionLock,placement} from './sessions/session-folders.mjs';
export function identify(ctx,{platform='codex',session,cwd=process.cwd(),scope,channel}={}){
  if(!['codex','claude','feishu'].includes(platform))fail('平台不受支持');
  const thread=session||(platform==='codex'?process.env.CODEX_THREAD_ID:'');
  if(!thread||typeof thread!=='string'||thread.length>256||/[\r\n\0]/.test(thread))fail('缺少稳定会话标识');
  if(scope&&!['general','quote'].includes(scope))fail('不支持的对话范围');
  if(channel&&!['日常','飞书综合'].includes(channel))fail('未知飞书频道');
  const isWithin=dir=>{
    const rel=path.relative(path.join(ctx.project,dir),path.resolve(cwd));
    return !rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep));
  };
  const quote=scope==='quote'||(!scope&&isWithin('报价'));
  const label=quote?'报价':platform==='feishu'?(channel||'独立'):isWithin('综合')?'综合':'其他';
  return {schema:1,platform,key:idFor(platform+'\0'+thread),scope:quote?'quote':'general',label};
}
export function binding(ctx,identity,event={}){
  const rel='state/bindings/'+identity.platform+'/'+identity.key+'.json';
  const ptr=get(ctx,rel,null);
  if(!ptr)return null;
  if(!['报价','综合','日常','飞书综合','独立','其他'].includes(ptr.label))fail('对话绑定损坏');
  const folder=folderFor({key:identity.key,platform:identity.platform,label:ptr.label,title:ptr.title,section:ptr.section},ptr.name,ctx);
  const b=get(ctx,folder+'/scope.json');
  if(folderFor(b,ptr.name,ctx)!==folder||b.key!==identity.key||b.platform!==identity.platform||b.label!==ptr.label||!['quote','general'].includes(b.scope)||(b.label==='报价')!==(b.scope==='quote'))fail('对话范围校验失败');
  const roster=b.platform==='codex'?groupRoster(ctx):null;
  const thread=event.session||process.env.CODEX_THREAD_ID;
  const candidate=roster&&!roster.pins.has(b.key)&&!roster.skip.has(b.key)&&ctx.self!==false&&thread&&
    idFor('codex\0'+thread)===b.key?codexSessionPin(ctx,thread,event.cwd):null;
  const pin=roster?.pins.get(b.key);
  if(event.cwd&&pin?.label==='其他'&&definitions.development.projects.includes(pin.project)&&
    path.relative(path.join(ctx.project,pin.project),path.resolve(event.cwd))!=='')return grouped({...b,folder},null);
  return grouped({...b,folder},roster,candidate);
}
export function route(ctx,b,skillNames=[],management=false){
  const r=get(ctx,'global/routes.json');
  if(r.schema!==1)fail('索引格式无效');
  const ids=[...r.common,...r[b.platform],...r.session];
  if(b.scope==='quote')ids.push(...r.quote);
  if(devMember(b))ids.push(...devIds);
  for(const team of extraScopes)if(b.groupRoles?.[team])ids.push(...definitions[team].ids);
  if(management)ids.push(...r.management);
  if(skillNames.length){
    const list=get(ctx,'global/skills.json',[]);
    for(const name of skillNames){
      if(!safeID(name))fail('无效的技能标识');
      const choices=list.filter(p=>(!p.quote||b.scope==='quote')&&(p.id===name||p.name===name));
      if(choices.length!==1)fail('技能未启用或存在同名技能，请指定已登记编号');
      ids.push(choices[0].id);
    }
  }
  if(ids.some(id=>!safeID(id))||ids.length>80)fail('路由条目异常');
  if(b.scope!=='quote'&&ids.some(x=>['Q01','Q02','S04'].includes(x)))fail('禁止跨范围引入报价来源');
  if(!devMember(b)&&ids.some(x=>devIds.includes(x)))fail('共享来源与已绑定会话不符');
  for(const team of extraScopes)if(!b.groupRoles?.[team]&&definitions[team].ids.some(id=>ids.includes(id)))fail('共用原件不属于当前组');
  return [...new Set(ids)];
}
export function init(ctx,options={}){
  const start=performance.now(),id=identify(ctx,options);
  if(retired(ctx,id))return {created:false,deferred:true,retired:true,platform:id.platform,ruleBodyReads:0,text:'此对话的旧档案已从规则中心移除。'};
  const existing=binding(ctx,id,options);
  if(existing&&options.scope&&existing.scope!==id.scope)fail('已绑定的会话范围与请求不符');
  function result(b,created){
    const sources=route(ctx,b);
    const text='规则索引 '+b.platform+' / '+b.label+' / '+b.key.slice(0,8)+'。适用来源 '+sources.join('、')+'。需要核对时调用 $global-rule-manager，仅查当前范围。'+(devMember(b)?devHint:'')+groupHint(b);
    return {created,platform:b.platform,key:b.key,label:b.label,scope:b.scope,folder:b.folder,sources,text,ruleBodyReads:0,durationMs:+(performance.now()-start).toFixed(2)};
  }
  if(existing){
    const answer=result(existing,false);
    const rel=existing.folder+'/sources.json';
    const before=get(ctx,rel,null);
    const groupDocs=existing.groupRoles?Object.keys(existing.groupRoles):undefined;
    if(!before||JSON.stringify(before.ids)!==JSON.stringify(answer.sources)||!before.local||
      JSON.stringify(before.groupDocs)!==JSON.stringify(groupDocs))
      set(ctx,rel,{...before,schema:1,ids:answer.sources,groupDocs,local:['RULES.md','memory.md'],overrides:'global/overrides.json'});
    return answer;
  }
  if(id.platform==='feishu'&&ctx.self!==false)fail('请通过已核验的飞书连接器登记新频道');
  if(id.platform==='claude'&&separated(ctx))fail('请通过管理入口核验服务器主会话再建档');
  // 实际 Codex 入口只有核实主会话后才获取写锁。合成测试中心不依赖宿主数据库。
  let verified;
  if(id.platform==='codex'&&ctx.self!==false){
    const pin=codexSessionPin(ctx,options.session||process.env.CODEX_THREAD_ID,options.cwd);
    if(!pin||pin.key!==id.key){
      const text='规则索引暂未绑定。主会话记录就绪后，调用 $global-rule-manager 查阅时会再次核验。';
      return {created:false,deferred:true,platform:id.platform,text,ruleBodyReads:0,durationMs:+(performance.now()-start).toFixed(2)};
    }
    if(options.scope&&options.scope!==pin.scope)fail('请求范围与已核验的主会话不符');
    verified=pin;
    id.scope=pin.scope;id.label=pin.label;
    // 只有第一次建档才核实名册中的当前标题。旧会话启动仍只读取自身绑定。
    Object.assign(id,placement(pin,readNames(ctx,[pin]).get(id.key)));
  }
  return withLock(ctx,sessionLock(id),()=>{
    const prior=binding(ctx,id,options);
    if(prior)return result(prior,false);
    const folder=newFolder(ctx,id);
    const b=grouped({...id,folder},id.platform==='codex'?groupRoster(ctx):null,verified);
    const summary=result(b,true);
    const manifest=folder+'/scope.json';
    if(fs.existsSync(target(ctx,manifest))){
      const priorScope=get(ctx,manifest);
      if(priorScope.key!==id.key||priorScope.platform!==id.platform||priorScope.scope!==id.scope)fail('原有目录绑定不符');
    }
    set(ctx,folder+'/RULES.md','# 对话专属规则\n\n',true);
    set(ctx,folder+'/memory.md','# 已确认的对话记忆\n\n',true);
    set(ctx,folder+'/inbox.md','# 记忆候选输入\n\n',true);
    set(ctx,folder+'/conflicts.md','# 对话冲突\n\n尚未扫描。\n',true);
    set(ctx,folder+'/pending.md','# 对话待处理项\n\n尚未扫描。\n',true);
    set(ctx,folder+'/sources.json',{schema:1,ids:summary.sources,...(b.groupRoles?{groupDocs:Object.keys(b.groupRoles)}:{}),local:['RULES.md','memory.md'],overrides:'global/overrides.json'},true);
    set(ctx,manifest,{...id,createdAt:new Date().toISOString()},true);
    set(ctx,'state/bindings/'+id.platform+'/'+id.key+'.json',pointerFor(id,folder),true);
    return summary;
  });
}
export function hook(ctx,data){
  if(!['startup','resume','fork'].includes(data.source)||!data.session_id||data.agent_id||data.parent_thread_id&&data.source!=='fork')return {};
  if(data.ephemeral||data.is_ephemeral||data.temporary||data.is_temporary||data.agent_role||
    data.agent_path&&!['/root','root'].includes(data.agent_path)||data.attached_thread_parent_id)return {};
  const result=init(ctx,{platform:'codex',session:data.session_id,cwd:data.cwd||undefined});
  if(result.busy)return {};
  return {hookSpecificOutput:{hookEventName:'SessionStart',additionalContext:result.text}};
}
main(import.meta.url,()=>{
  const o=parse(undefined,['hook'],['platform','session','scope','channel']);
  if(!o.hook)return init(paths(),o);
  try{
    const buf=Buffer.alloc(65537);let n=0;
    while(n<buf.length){const got=fs.readSync(0,buf,n,buf.length-n,null);if(!got)break;n+=got;}
    if(n===buf.length)return {};
    return hook(paths(),JSON.parse(buf.toString('utf8',0,n).replace(/^\uFEFF/,'')));
  }catch{return {systemMessage:'规则索引未绑定，请运行 global-rule-manager 的 init-session 检查。'};}
});
