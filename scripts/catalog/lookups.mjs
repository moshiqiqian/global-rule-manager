import {publishDomain} from '../memory/group-sync.mjs';
import {extraScopes,extraSource} from '../sessions/groups.mjs';
import {devScope,devMember,devIds} from '../engine/dev-quality.mjs';
import {get,set,target,hash,json,safeID,fail} from '../engine/core.mjs';
import fs from 'node:fs';

// 各类查阅索引只放受控标签和行号。运行时不加载其他对话的规则缓存。
export function buildLookups(ctx,{cat,entries,findings,quote,candidates=[],pending=new Set()}){
  const base=(quote?'state/quote/':'')+'state/lookup/';
  const groups=new Map(),refs=new Map();
  const relations={};
  const hints=new Map();
  for(const c of candidates){
    if(!/^session-[0-9a-f]{20}$/.test(c.scope))continue;
    const key=c.scope.slice(8);
    if(!hints.has(key))hints.set(key,[]);
    hints.get(key).push({id:c.id,fact:c.fact,review:c.review||'待确认'});
  }
  const push=(label,value)=>{
    if(!safeID(label))fail('索引名无效');
    if(!groups.has(label))groups.set(label,[]);
    groups.get(label).push(value);
  };
  for(const f of findings){
    const owner=f.refs.find(r=>r.session)||f.refs.find(r=>r.id.startsWith('P-'))||f.refs[0];
    if(!refs.has(owner.id))refs.set(owner.id,[]);
    refs.get(owner.id).push({id:f.id,kind:f.kind,topic:f.topic,refs:f.refs.map(r=>({id:r.id,scope:r.scope}))});
  }
  for(const s of cat.all){
    if(!s.locator||s.status==='cache'||s.kind==='记忆收件箱'||s.kind==='镜像'||s.kind==='记忆目录')continue;
    if(s.scope==='quote'&&!quote||quote&&(s.session&&s.scope!=='quote'||s.scope==='general-project'||s.scope===devScope||extraScopes.includes(s.scope)))continue;
    const group=s.session?'C-'+s.session:s.plugin||s.id;
    if(!s.session&&!s.id.startsWith('P-')&&!['G01','G02','G03','H01','S02','Q01','Q02','F01'].includes(s.id)){
      (relations[s.scope]??=[]).push(s.id);
    }
    const e=entries[s.id];
    const pins=(e?.rules||[]).map(({line,topic,mode,scope,declared})=>({line,topic,mode,scope,declared}));
    const memory=s.session&&s.kind==='记忆'?{
      approved:[...new Set((e?.facts||[]).filter(x=>x.approved).map(x=>x.fact))],
      hints:hints.get(s.session)||[],inboxStamp:entries['C-'+s.session+'-I']?.stamp||'',
      ...(pending.has(s.session)?{needsVerification:true}:{})
    }:undefined;
    push(group,{id:s.id,scope:s.scope,name:s.name,locator:s.locator,status:s.status,stamp:e?.stamp||'',pins,memory,expiries:e?.expiries||[],findings:refs.get(s.id)||[]});
  }
  const manifest=base+'manifest.json';
  const previous=get(ctx,manifest,{hashes:{}});
  const hashes={};
  for(const [key,items] of groups){
    const rel=base+key+'.json';
    hashes[key]=hash(json(items));
    if(hashes[key]!==previous.hashes[key]||!fs.existsSync(target(ctx,rel)))set(ctx,rel,items);
  }
  // 被撤销的专属索引不再保留，真实规则和用户原件从不属于此目录。
  for(const [key,digest] of Object.entries(previous.hashes)){
    if(!safeID(key)||key==='manifest'||Object.hasOwn(hashes,key))continue;
    const f=target(ctx,base+key+'.json');
    if(fs.existsSync(f)&&hash(fs.readFileSync(f))===digest)fs.unlinkSync(f);
  }
  set(ctx,manifest,{schema:1,relations,hashes});
  publishDomain(ctx,{bound:cat.bound,entries,candidates,pending,quote});
}
export function loadLookups(ctx,b,ids){
  const prefix=b.scope==='quote'?'state/quote/':'';
  const base=prefix+'state/lookup/';
  const saved=get(ctx,base+'manifest.json',{relations:{},hashes:{}});
  const active=new Set([...ids,'C-'+b.key,...saved.relations[b.platform]||[]]);
  if(b.label==='综合'&&b.platform==='codex')for(const id of saved.relations['general-project']||[])active.add(id);
  if(b.platform==='feishu')for(const id of saved.relations.claude||[])active.add(id);
  if(b.scope==='quote')for(const id of saved.relations.quote||[])active.add(id);
  const items=[];
  for(const key of active){
    if(!safeID(key))fail('查阅编号非法');
    if(!Object.hasOwn(saved.hashes,key))continue;
    const group=get(ctx,base+key+'.json');
    if(hash(json(group))!==saved.hashes[key])fail('查阅索引不一致，请重新扫描');
    for(const item of group){
      const team=extraSource(item.id);
      if((team||extraScopes.includes(item.scope))&&(!team||item.scope!==team||!b.groupRoles?.[team]))fail('组内原件超出当前会话范围');
      if((devIds.includes(item.id)||item.scope===devScope)&&!devMember(b))fail('开发与质检来源不属于当前对话');
      if(item.id.startsWith('C-')&&key!=='C-'+b.key)fail('对话来源不匹配');
      if(item.scope==='quote'&&b.scope!=='quote')fail('普通会话索引异常混入报价业务缓存，请重新扫描');
      items.push(item);
    }
  }
  return {items,available:!!saved.schema};
}
