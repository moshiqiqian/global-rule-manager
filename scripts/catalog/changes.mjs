import {get,set,day,sortID} from '../engine/core.mjs';
import {remoteSource} from '../server/server-catalog.mjs';

export function expiryState(entries,now=Date.now()){
  const today=day(0,now),soon=day(7,now),results=[];
  for(const e of Object.values(entries).sort(sortID))for(const {through,line,scope} of e.expiries||[]){
    if(through<=soon)results.push({id:e.id,line,scope,through,condition:through<today?'已到期':'七天内到期'});
  }
  return results;
}
function currentPlugins(cat,quote){
  const list=cat.all.filter(p=>p.kind==='技能'&&(quote||p.scope!=='quote')).sort(sortID);
  return list.map(s=>({id:s.id,name:s.name,owner:s.owner,version:s.version,status:s.status,remote:remoteSource(s)}));
}
function changesFor(before,after){
  const old=new Map(before.map(x=>[x.id,x])),cur=new Map(after.map(x=>[x.id,x]));
  const updated=[];
  for(const item of after){
    const prior=old.get(item.id);
    if(item.status==='offline')continue;
    if(!prior)updated.push({id:item.id,name:item.name,version:item.version,reason:item.status==='cache'?'新增缓存，尚未核实启用':'新增登记，请核对适用范围'});
    else if(prior.status!==item.status)updated.push({id:item.id,name:item.name,version:item.version,reason:'登记状态变化，'+statusOf(prior.status)+' → '+statusOf(item.status)});
  }
  for(const item of before)if(!cur.has(item.id))
    updated.push({id:item.id,name:item.name,version:item.version,reason:'本次未发现原版本，请核对安装位置'});
  return updated;
}
function statusOf(s){return ({cache:'仅缓存',ready:'已定位',offline:'未连接',restricted:'限专属对话',missing:'未找到',blocked:'已阻止'})[s]||'待核对';}

export function checkChanges(ctx,{cat,entries,initial,quote,now=Date.now()}){
  const prefix=quote?'state/quote/':'';
  const stateFile=prefix+'state/changes.json',old=get(ctx,stateFile,null);
  const plugins=currentPlugins(cat,quote);
  const compare=old?.plugins||[];
  // 临时掉线不等于卸载，保留最近的可核验状态，避免恢复后出现一批虚假更新。
  const visible=plugins.map(x=>x.status==='offline'?(compare.find(p=>p.id===x.id)||x):x);
  const updates=old?changesFor(compare,visible):[];
  const known=initial.entries||{};
  const revised=Object.values(entries).filter(x=>!x.session&&known[x.id]&&known[x.id].hash!==x.hash)
    .sort(sortID).map(x=>({id:x.id,name:x.name,version:x.version||'',reason:x.kind==='技能'||x.kind==='技能规则'?'插件或技能内容变化':'来源内容变化'}));
  const expired=expiryState(entries,now);
  const prior=old?.recent||{date:null,items:[]};
  const diff=[...updates,...revised];
  const recent=diff.length?{date:day(0,now),items:diff}:prior;
  const pluginPauses=plugins.filter(x=>x.status==='blocked'||x.status==='missing').length;
  const lines=['# 规则有效期与插件变化','','[冲突清单](conflicts/current.md) · [待复核事项](pending/current.md)','',
    '## 当前有效期提示','',
    '按北京时间核对明确写出的有效期，截止日当天仍有效。时间提示只供复核，不会停用规则。',''];
  if(!expired.length)lines.push('当前范围没有识别到已过期或七天内到期的明确期限。','');
  for(const x of expired)lines.push('- '+x.condition+'　'+x.through+'　'+x.id+' 第 '+x.line+' 行');
  lines.push('','## 插件与技能','',
    '本批定位 '+plugins.filter(x=>x.status==='ready').length+' 个技能，另有 '+plugins.filter(x=>x.status==='cache').length+' 个仅发现缓存。'+
    '有 '+pluginPauses+' 个来源被阻止或未找到，'+plugins.filter(x=>x.status==='offline').length+' 个未连接。','',
    '## 最近一批变化','');
  if(recent.date){
    lines.push('发现于 '+recent.date+'。后续未发现新变化时保留本批记录。','');
    for(const x of recent.items)lines.push('- '+x.reason+'　'+x.name+(x.version?' '+x.version:'')+'（'+x.id+'）');
  }else lines.push('已建立检查基线，暂无可比较的新增变化。');
  lines.push('','插件以已核实的启用版本为准。仅发现缓存不代表已启用。未联网时以最近一次完整记录为参考。','');
  set(ctx,prefix+'reports/变更与到期.md',lines.join('\n'));
  set(ctx,stateFile,{schema:1,plugins:visible,recent,expired});
  return {updates:updates.length,revised:revised.length,expired,pluginPauses};
}
