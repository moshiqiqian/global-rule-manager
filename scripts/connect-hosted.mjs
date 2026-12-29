import {ensure,fail,get,main,parse,paths,set,withLock} from './engine/core.mjs';
import {isCCFolder} from './claude/cc-location.mjs';
import {identity as ccIdentity,operate} from './claude/cc-store.mjs';
import {binding,route} from './init-session.mjs';
import {newFolder,pointerFor,sessionLock,placement} from './sessions/session-folders.mjs';
import {retired} from './sessions/session-identity.mjs';
import {liveRoster} from './server/server.mjs';
import {normalizeRoster,pinnedSessions,profiles} from './server/hosted-pins.mjs';

export function validateFolder(ctx,p){
  if(!['codex','claude','feishu'].includes(p.platform)||!['综合','其他','日常','飞书综合','报价'].includes(p.label)||
      !/^[a-f0-9]{20}$/.test(p.key)||(p.scope||'general')!==(p.label==='报价'?'quote':'general'))fail('会话范围无效');
  const scope=p.scope||'general';
  const b=binding(ctx,p),folder=b?.folder||newFolder(ctx,{...p,...placement(p,p.title)});
  if(b&&(b.label!==p.label||b.scope!==scope||b.folder!==folder))fail('会话已有其他范围或频道');
  const old=get(ctx,folder+'/scope.json',null);
  if(old&&(old.platform!==p.platform||old.key!==p.key||old.label!==p.label||old.scope!==scope))fail('已有会话目录与核验结果不同');
  return {b,folder};
}
// 采用与 init-session 相同的规则中心结构。原始会话 ID 不离开服务器，也不更改已受信任的启动脚本。
export function register(ctx,p){
  if(retired(ctx,p))fail('已移除的旧会话不能重新登记');
  return withLock(ctx,sessionLock(p),()=>{
    const {b,folder}=validateFolder(ctx,p);
    if(b)return {created:false};
    const identity={schema:1,platform:p.platform,key:p.key,scope:p.scope||'general',label:p.label,...placement(p,p.title)};
    const ids=route(ctx,identity),files={},remote=isCCFolder(folder);
    const spec={...identity,createdAt:new Date().toISOString()};
    const sources={schema:1,ids,local:['RULES.md','memory.md'],overrides:'global/overrides.json'};
    for(const [name,title] of [['RULES','对话专属规则'],['memory','已确认的对话记忆'],['inbox','记忆候选输入'],
      ['conflicts','对话冲突'],['pending','对话待处理项']]){
      const note=['conflicts','pending'].includes(name)?'尚未扫描。\n':'';
      files[name+'.md']='# '+title+'\n\n'+note;
      if(!remote)set(ctx,folder+'/'+name+'.md',files[name+'.md'],true);
    }
    if(remote){
      files['scope.json']=JSON.stringify(spec,null,2)+'\n';
      files['sources.json']=JSON.stringify(sources,null,2)+'\n';
      operate(ctx,'create',[{...ccIdentity(spec),files}]);
    }
    set(ctx,folder+'/sources.json',sources,true);
    set(ctx,folder+'/scope.json',spec,true);
    set(ctx,'state/bindings/'+p.platform+'/'+p.key+'.json',pointerFor(identity,folder),true);
    return {created:true};
  });
}
function summary(ctx,pins,live){
  const health=get(ctx,'state/dialogue-health.json',{unavailable:[]});
  return profiles.map(({platform,label})=>{
    const pin=pins.find(v=>v.label===label),now=live?.find(v=>v.label===label);
    const state=pin&&get(ctx,'state/dialogue/'+pin.key+'.json',null);
    const checked=!!state?.hosted&&state.profile===pin.profile&&state.key===pin.key;
    const unreadable=!!pin&&health.unavailable.includes('D-'+pin.key);
    return {platform,label,registered:!!pin,live:!live?'unchecked':!now?'unverified':!pin?'available':
      now.key===pin.key&&now.channelKey===pin.channelKey?'matched':'changed',
      status:unreadable?'unavailable':!checked?'pending':state.limited?'limited':state.offset<Number(state.stamp.split('/')[2])?'partial':'processed',
      messages:checked?state.userRecords:0,signals:checked?state.facts.length:0,review:checked?state.reviewLines.length:0};
  });
}
export function connectHosted(ctx,mode='status'){
  ensure(ctx);
  if(!['status','check','connect'].includes(mode))fail('不支持的会话核验模式');
  if(mode==='status')return {mode,sources:summary(ctx,pinnedSessions(ctx),null)};
  const live=normalizeRoster(liveRoster(ctx),true);
  if(mode==='check')return {mode,sources:summary(ctx,pinnedSessions(ctx),live)};
  if(live.length!==profiles.length)fail('尚未核验全部指定会话，未更新登记');
  return withLock(ctx,'maintenance',()=>{
    const config=get(ctx,'global/dialogue.json',null);
    if(config?.schema!==1||config.enabled!==true)fail('尚未启用对话提炼');
    const old=pinnedSessions(ctx);
    for(const p of live){
      validateFolder(ctx,p);
      const prior=old.find(r=>r.label===p.label);
      if(prior&&(prior.key!==p.key||prior.channelKey!==p.channelKey))fail('已登记的会话身份已变更，先核对原绑定');
    }
    let created=0;
    for(const p of live){
      const result=register(ctx,p);
      if(result.busy)fail('会话正在使用，请稍后重试');
      if(result.created)created++;
    }
    set(ctx,'global/hosted.json',{schema:1,entries:live});
    return {mode,created,sources:summary(ctx,pinnedSessions(ctx),live)};
  });
}
main(import.meta.url,()=>{
  const o=parse(undefined,['status','check','connect']);
  if(Object.keys(o).length>1)fail('一次只能选择一种会话核验模式');
  return connectHosted(paths(),Object.keys(o)[0]||'status');
});
