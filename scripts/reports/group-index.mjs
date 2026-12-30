import {protectDevelopment,recordDevelopment,expectedDevelopment} from '../sessions/development.mjs'
import {target,get,set,fail} from '../engine/core.mjs';
import {route,binding} from '../init-session.mjs';
import {sessions} from '../catalog/catalog.mjs';
import {groupFile,roles,guardShared} from '../sessions/groups.mjs';
import {publishGroups} from '../memory/group-sync.mjs';
import {readRows,ready} from '../transfer/dispatch.mjs'
import {section,paths,refreshIndex} from '../transfer/views.mjs'
import fs from 'node:fs';

const index='management/主从对话.md';
const tag='<!-- global-rule-manager / teams-v1 -->';
const docLink=f=>'['+f.split('/').at(-1).slice(0,-3)+'](../'+f+')';

// 这里只更新本机来源路由，不改变会话权限、绑定、个人规则和正式记忆。
export function syncGroupIndex(ctx){
  guardShared(ctx)
  const verified=protectDevelopment(ctx)
  if(!get(ctx,groupFile,null))return [];
  const p=paths(ctx.center)
  const raw=fs.existsSync(p.json)?fs.readFileSync(p.json):null
  const rows=raw?readRows(ctx.center,{repairIndex:true}):null
  const file=target(ctx,index)
  const original=()=>fs.existsSync(file)?fs.readFileSync(file,'utf8'):''
  const old=original()
  if(old&&!old.startsWith(tag+'\n'))fail('主从清单有人工内容，已保留原件')
  refreshIndex(old,'',rows?section(rows,ready):null)
  const members=sessions(ctx);
  for(const b of members){
    if(b.platform!=='codex')continue;
    const file=b.folder+'/sources.json',info=get(ctx,file);
    if(!roles(b).length&&!info.groupDocs)continue;
    if(binding(ctx,b)?.folder!==b.folder)fail('对话绑定与组成员目录不符');
    const {groupDocs:previous,...rest}=info;
    const ids=route(ctx,b);
    set(ctx,file,{...rest,ids,...(roles(b).length?{groupDocs:roles(b)}:{})});
  }
  const summary=publishGroups(ctx,members);
  const out=[tag,'# 主从对话和外置记忆','','[全部对话](./全部对话.md) · [对话规则清单](./对话规则清单.md) · [从对话派单表](./从对话派单表.md)','',
    '同一组只维护一套规则和注意事项。主对话可以兼任综合组成员，其他组的经验不会随它转发。','',
    '| 业务组 | 主对话 | 同组对话 | 外置正本 | 共享经验 | 主对话复核 |','|---|---|---|---|---|---|'];
  for(const s of summary){
    const data=[s.name,s.owner||'未绑定',s.members.join('、')||'暂无',s.docs.map(docLink).join(' · '),
      '['+s.shared+' 条](../'+s.page+')','['+s.pending+' 条](../'+s.feedback+')'];
    out.push('| '+data.join(' | ')+' |');
  }
  out.push('','## 使用说明','',
    '- 新增开发、质检或测试项目对话时，按已核验的工作区和稳定身份归组。开发与质检两主及两组正式专项共用 D01、D02。历史档案、临时子代理和未绑定会话不归组。',
    '- 共同规则和注意事项只在组原件维护。维护人通过 group-source 核准小节后按身份读取，版本变化请重新核对。',
    '- 每日零点巩固时按组去重。已确认的可复用经验供同组查阅，用户反馈有效的方法只作提示，分歧交主对话复核。',
    '- 个人记忆、原始会话、报价维护权及操作授权不会随分组转移。','');
  if(original()!==old)fail('主从清单编辑中')
  if(raw){
    const locked=fs.openSync(p.lock,'wx')
    try{
      if(!fs.readFileSync(p.json).equals(raw))fail('派单名册已变化')
      const previous=fs.existsSync(file)?fs.readFileSync(file,'utf8'):''
      set(ctx,index,refreshIndex(previous,out.join('\n'),section(rows,ready)))
    }finally{fs.closeSync(locked);fs.unlinkSync(p.lock)}
  }else{
    if(verified)for(const r of expectedDevelopment(ctx))if(r.project!=='综合')out.push('- '+r.manager+' → '+r.project+'/'+r.name)
    set(ctx,index,refreshIndex(old,out.join('\n')+'\n',null))
  }
  recordDevelopment(ctx,verified)
  return summary;
}
