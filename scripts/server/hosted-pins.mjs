import {fail,get} from '../engine/core.mjs';
import {retiredSessions} from '../sessions/session-identity.mjs';
import {binding} from '../init-session.mjs';

export const profiles=[
  {platform:'claude',label:'综合',profile:'zonghe'},
  {platform:'feishu',label:'日常',profile:'channel'},
  {platform:'feishu',label:'飞书综合',profile:'channel'}
];
const requirePin=v=>{if(!v)fail('服务器会话登记不符合固定来源范围');};
// 将 SSH 的返回值按允许的字段重建，不能把路径、名称、原文等额外字段写入中心。
export function normalizeRoster(data,partial=false,localRemoval=false){
  requirePin(data?.schema===1&&Array.isArray(data.entries)&&data.entries.length<=profiles.length);
  const matched=new Map(),keys=new Set(),pins=new Set();
  for(const e of data.entries){
    const p=profiles.find(v=>e?.label===v.label&&e.platform===v.platform&&e.profile===v.profile);
    requirePin(p&&!matched.has(p.label)&&typeof e.key==='string'&&/^[a-f0-9]{20}$/.test(e.key)&&!keys.has(e.key));
    const row={...p,key:e.key};
    if(p.profile==='channel'){
      requirePin(typeof e.channelKey==='string'&&/^[a-f0-9]{64}$/.test(e.channelKey)&&!pins.has(e.channelKey));
      row.channelKey=e.channelKey;pins.add(e.channelKey);
    }else requirePin(e.channelKey===undefined);
    matched.set(p.label,row);keys.add(e.key);
  }
  requirePin((partial||matched.size===profiles.length)&&(localRemoval||pins.size===0||pins.size===2));
  return profiles.flatMap(p=>matched.has(p.label)?[matched.get(p.label)]:[]);
}
export function pinnedSessions(ctx){
  const data=get(ctx,'global/hosted.json',null);
  if(!data)return [];
  const partial=data.partial===true;
  const active=normalizeRoster(data,partial,partial);
  if(partial){
    const banned=retiredSessions(ctx);
    requirePin(Array.isArray(data.removed)&&new Set(data.removed).size===data.removed.length&&
      data.removed.length+active.length===profiles.length);
    for(const platform of ['claude','feishu'])requirePin(profiles.filter(p=>p.platform===platform).length===
      active.filter(p=>p.platform===platform).length+data.removed.filter(k=>banned.get(k)?.platform===platform).length);
  }
  for(const p of active){
    const b=binding(ctx,p);
    requirePin(b&&b.scope==='general'&&b.label===p.label&&b.platform===p.platform);
  }
  return active;
}
