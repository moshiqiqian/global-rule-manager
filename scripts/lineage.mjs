import {ccEntries} from './claude/cc-entries.mjs';
import {devScope} from './engine/dev-quality.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {target,get,main,paths,set,skill,withLock} from './engine/core.mjs';
import {catalog,recordInventory,isQuoteDocument} from './catalog/catalog.mjs';
import {ledgerLinks} from './automation/ledger.mjs';
import {renderPage} from './reports/page.mjs';
import {publishServer,serverSummary} from './server/server-report.mjs';

export const stateLabel={ready:'已定位',cache:'仅缓存',restricted:'限报价',group:'分组',offline:'未连接',registered:'仅登记',blocked:'已阻止',missing:'未找到'};
export function model(ctx,cat){
  const {scopes,groups}=get(ctx,'global/scopes.json');
  const byId=new Map(cat.all.map(s=>[s.id,s]));
  const latest=get(ctx,'state/summary.json',{});
  const rows=cat.all.map(s=>{
    let links=[],cursor=s;
    while(cursor?.parent){
      cursor=byId.get(cursor.parent);
      if(!cursor||links.includes(cursor.id))throw Error('规则族谱断链或成环');
      links.unshift(cursor.id);
    }
    const shared=isQuoteDocument(s.id);
    const scope=shared?'所有对话按需查阅':scopes[s.scope]||({plugin:'按指定技能加载','desktop-skill':'桌面自建技能','general-project':'综合项目',coordination:'Codex 综合管理组',testing:'Codex 测试组',[devScope]:'Codex 开发与质检组'})[s.scope]||'限当前范围';
    const loc=s.locator||'';
    const pos=loc.replace(/^server:/,'服务器 · ~/').replace(/^desktop:/,'桌面 · ').replace(/^codex:/,'Codex · ~/').replace(/^center:/,'规则中心 · ').replace(/^project:/,'工作区 · ').replace(/^native:/,'本机内置 · ').replace(/^skill:/,'本技能 · ');
    const status=(shared||s.session)&&s.status==='restricted'?'ready':s.status;
    if(s.session)return {id:s.id,n:s.name,g:s.group,p:s.parent||'',anc:links,t:s.kind,scope:'本会话',status,badge:stateLabel[status],why:s.relation,where:pos,owner:'',v:''};
    return {id:s.id,n:s.name,g:s.group,p:s.parent||'',anc:links,t:s.kind,scope,status,badge:stateLabel[status],why:shared?'报价对话维护':s.relation,where:pos,owner:s.owner||'',v:s.version||''};
  });
  const pending=get(ctx,'state/overview.json',[]);
  return {rows,groups:groups.map(([id,name])=>[id,id==='quote'?'报价业务':name]),sessions:cat.bound.length,server:serverSummary(ctx,cat),enabled:cat.plugins.filter(x=>x.kind==='技能'&&x.status==='ready').length,cache:cat.plugins.filter(x=>x.kind==='技能'&&x.status==='cache').length,issues:latest.open??null,memory:latest.candidates??null,pending,report:latest.reportId||''};
}
export function publish(ctx,cat){
  const data=model(ctx,cat);
  const md=['# 全局规则索引','','[打开交互族谱](./规则族谱.html) · [普通区冲突清单](./reports/conflicts/current.md) · [次日待办](./reports/pending/current.md) · [记忆候选](./memory/candidates/current.md) · [使用说明](../../工作积累/skill/global-rule-manager/references/使用与维护.md) · [交接说明](../../工作积累/skill/global-rule-manager/references/交接-全局规则管理.md)','',
    '共有 '+data.rows.length+' 个登记节点，已绑定 '+data.sessions+' 个对话。本机可按需查阅的技能有 '+data.enabled+' 个，另有 '+data.cache+' 个仅发现文件。','',
    data.server.text+data.server.details+' [查看服务器接入明细](./reports/服务器接入.md)','',
    '[对话经验与外置记忆](./memory/对话经验与外置记忆.md) · [记忆巩固方式与周期](../../工作积累/skill/global-rule-manager/references/记忆巩固标准.md) · [检查规则有效期和插件变化](./reports/变更与到期.md)','',
    '父级表示来源或适用关系。镜像只追踪原件，跨渠道不会自动继承。同一范围内的冲突需人工决定。未连接和仅缓存的来源不标为已检查。',''];
  const expanded=['主动汇报','CC共享记忆核验'].every(n=>fs.existsSync(target(ctx,'reports/'+n+'.md')));
  if(expanded)md.splice(2,0,'[跨区主动汇报](./reports/主动汇报.md) · [CC 共享记忆全目录核验](./reports/CC共享记忆核验.md)','');
  const ref=cat.all.find(x=>x.id==='G03');
  if(ref?.referenceHash)md.push('桌面通用规则原件目前缺失。G03 保留[上次核验的只读版本](./通用规则与资料索引（上次核验）.md)供历史比对，不能据此取得任何授权。','');
  for(const [id,label] of data.groups){
    md.push('## '+label,'','| 编号 | 名称 | 上级 | 关系 | 范围 | 状态 |','|---|---|---|---|---|---|');
    for(const r of data.rows.filter(x=>x.g===id)){
      const name=r.id==='G03'&&r.where.startsWith('桌面 · ')&&r.status==='ready'?'[通用规则与资料索引](../通用/通用规则与资料索引.md)':r.id==='T01'?'[定时任务清单](../通用/定时任务清单.md)':r.where.startsWith('规则中心 · ')?'['+r.n+'](./'+r.where.slice('规则中心 · '.length)+')':r.n;
      md.push('| '+[r.id,name,r.p||'—',r.why,r.scope,r.badge].join(' | ')+' |');
    }
    md.push('');
  }
  const owner=get(ctx,'global/management.json',null);
  const mainSession=cat.bound.find(b=>b.key===owner?.key&&b.platform==='codex'&&b.scope==='general'&&b.label==='综合');
  if(mainSession)md.splice(2,0,'[全部对话](./management/全部对话.md) · [对话规则清单](./management/对话规则清单.md) · [定时任务清单](../通用/定时任务清单.md) · [综合主对话规则](./'+mainSession.folder+'/RULES.md) · [正式记忆](./'+mainSession.folder+'/memory.md) · [收件箱](./'+mainSession.folder+'/inbox.md)','',
    '各对话的原件保存在对应的对话档案内。按平台和会话名称查找。项目名称只用于分组，编号用于核对身份。','');
  if(mainSession&&fs.existsSync(target(ctx,'management/对话规则清单.md')))
    md.push('[按业务组查阅引用文章](./management/对话规则清单.md#引用文章) · 仅供查阅，适用条款以规则原件为准。','');
  if(mainSession&&fs.existsSync(target(ctx,ccEntries)))md.splice(3,0,'','[Claude 服务器档案](./'+ccEntries+') · 飞书对话按实际运行端归入各自的飞书子目录。');
  md.push('## 查阅约定','','所有对话都可按需查阅《报价规则》和《报价注意事项》。两份原件由报价对话维护。其他任务不会自动套用报价规则。','',
    '来源登记见 [sources.json](./global/sources.json)，已确认的覆盖关系见 [overrides.json](./global/overrides.json)。','');
  publishServer(ctx,cat,data.server,stateLabel);
  set(ctx,'INDEX.md',ledgerLinks(ctx.desktop,md.join('\n')));
  set(ctx,'规则族谱.html',ledgerLinks(ctx.desktop,renderPage(data,expanded)));
  return {nodes:data.rows.length,skills:data.enabled,cacheOnly:data.cache,sessions:data.sessions,page:path.join(ctx.center,'规则族谱.html')};
}
export function refresh(ctx){
  const cat=catalog(ctx);
  recordInventory(ctx,cat);
  return publish(ctx,cat);
}
main(import.meta.url,()=>withLock(paths(),'maintenance',()=>refresh(paths())));
