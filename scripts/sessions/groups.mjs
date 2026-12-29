import {get,fail} from '../engine/core.mjs';
import {externalDoc} from '../engine/external-paths.mjs';
import {normalizeCodexPin} from './codex-projects.mjs';
import {retiredSessions} from './session-identity.mjs';

// 业务关系只授予共用原件与受控经验的查阅权。管理权仍由 catalog/access 单独检查。
export const definitions={
  coordination:{name:'综合',ids:['CG01','CG02']},
  development:{name:'开发与质检',ids:['D01','D02'],project:'开发'},
  testing:{name:'测试',ids:['TS01','TS02'],project:'测试'},
  quote:{name:'报价',ids:['Q01','Q02']}
};
export const extraScopes=['coordination','testing'];
export const extraIds=extraScopes.flatMap(k=>definitions[k].ids);
export const groupFile='global/session-groups.json';
export const groupDocs=id=>definitions[id].ids.map(externalDoc);
export const extraSource=id=>extraScopes.find(k=>definitions[k].ids.includes(id));
export const roles=b=>Object.keys(b.groupRoles||{});
const keyOK=k=>typeof k==='string'&&/^[a-f0-9]{20}$/.test(k);
const check=ok=>{if(!ok)fail('请核对主从对话的完整编号和业务组登记');};

export function groupRoster(ctx){
  const cfg=get(ctx,groupFile,null);
  if(!cfg)return null;
  check(cfg.schema===1&&Array.isArray(cfg.groups)&&cfg.groups.length<=4);
  const registry=get(ctx,'global/managed-sessions.json',{schema:1,entries:[]});
  check(registry.schema===1&&Array.isArray(registry.entries));
  const skip=retiredSessions(ctx);
  for(const p of registry.missing||[])skip.set(p.key,true);
  const pins=new Map();
  for(const row of registry.entries){
    if(row.platform!=='codex'||skip.has(row.key))continue;
    const pin=normalizeCodexPin(row);
    check(!pins.has(pin.key));
    pins.set(pin.key,pin);
  }
  const ids=new Set(),owners=new Set(),groups=[];
  for(const g of cfg.groups){
    check(Object.hasOwn(definitions,g.id)&&!ids.has(g.id)&&keyOK(g.owner)&&!owners.has(g.owner)&&
      Array.isArray(g.members)&&g.members.length<=512&&g.members.every(keyOK)&&
      new Set([g.owner,...g.members]).size===1+g.members.length);
    ids.add(g.id);owners.add(g.owner);
    const owner=pins.get(g.owner);
    if(!owner||owner.label!==(g.id==='quote'?'报价':'综合'))continue;
    if(g.id==='coordination'&&get(ctx,'global/management.json',null)?.key!==g.owner)continue;
    groups.push(g);
  }
  return {groups,pins,skip};
}

// 只在受信任的首次建档流程使用 verifiedPin。旧目录映射只用于历史查阅。
export function grouped(b,roster,verifiedPin){
  const {groupRoles:ignored,...clean}=b;
  if(!roster||b.platform!=='codex'||b.section||roster.skip.has(b.key))return clean;
  const p=roster.pins.get(b.key)||verifiedPin;
  if(!p||p.key!==b.key||p.label!==b.label||p.scope!==b.scope||p.platform!=='codex'||p.previousProject)return clean;
  const out={};
  for(const {id,owner,members} of roster.groups){
    if(id==='quote'?p.scope!=='quote':p.scope!=='general')continue;
    if(owner===p.key)out[id]='owner';
    else if((members.includes(p.key)&&p.label===(id==='quote'?'报价':'综合'))||
      (p.label==='其他'&&definitions[id].project&&p.project===definitions[id].project))out[id]='member';
  }
  return Object.keys(out).length?{...clean,groupRoles:out}:clean;
}
export function groupHint(b){
  if(!roles(b).length)return '';
  return ' 同组'+roles(b).map(id=>'「'+definitions[id].name+'」'+(b.groupRoles[id]==='owner'?'主对话':'')).join('、')+
    '。启动、恢复及新任务先用 resolve-rules.mjs --lessons 核对共用原件版本、规则和经验'+
    (Object.values(b.groupRoles).includes('owner')?'和经验回传':'')+'。经验不授予权限。';
}
