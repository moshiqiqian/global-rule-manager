import {groupRoster} from '../sessions/groups.mjs';
import {syncGroupIndex} from './group-index.mjs';
import {publishArticleIndexes,articleNavigation} from './article-index.mjs';
import {ccEntries,publishCCEntries} from '../claude/cc-entries.mjs';
import {externalLink} from '../engine/external-paths.mjs';
import {devMember,devLinks} from '../engine/dev-quality.mjs';
import fs from 'node:fs';
import {ccPath,isHostedCC} from '../claude/cc-location.mjs';
import {learningRows} from '../memory/dialogue.mjs';
import {platformName,sessionTitle} from '../sessions/session-identity.mjs';
import {get,set,withLock,target} from '../engine/core.mjs';
import {requireManager,managerPolicy,dailyPermit,hostThread} from '../catalog/access.mjs';
import {sessions} from '../catalog/catalog.mjs';
import {managedEntries} from '../sessions/managed-registry.mjs';
import {pinnedSessions} from '../server/hosted-pins.mjs';

const index='management/全部对话.md';

const states={processed:'已处理',partial:'待续读',awaiting:'等待首次记录',unavailable:'暂不可核验',limited:'待复核容量',pending:'待核验'};
function inventory(ctx,permit){
  const cfg=managerPolicy(ctx);
  if(!(cfg?.daily&&permit===dailyPermit&&!hostThread(ctx)))requireManager(ctx);
  const pins=new Map([...pinnedSessions(ctx),...managedEntries(ctx)].map(p=>[p.key,p]));
  const missing=new Set(get(ctx,'global/managed-sessions.json',{}).missing?.map(x=>x.key));
  const health={general:get(ctx,'state/dialogue-health.json',{}),quote:get(ctx,'state/quote/state/dialogue-health.json',{})};
  const all=sessions(ctx),formal=groupRoster(ctx)?.formal;
  const rows=all.map(b=>{
    const pin=pins.get(b.key),h=health[b.scope],k='D-'+b.key;
    const progress=get(ctx,(b.scope==='quote'?'state/quote/':'')+'state/dialogue/'+b.key+'.json',null);
    const status=missing.has(b.key)||h.unavailable?.includes(k)?'unavailable':h.awaiting?.includes(k)?'awaiting':
      !pin||!progress||progress.key!==b.key?'pending':progress.limited?'limited':
      progress.offset<Number(progress.stamp.split('/')[2])?'partial':'processed';
    const project=({lunwen:'论文',demo:'demo',home:'主目录'})[pin?.profile]||(b.groupRoles?.development&&formal?.get(b.key)?.project)||pin?.project||b.label;
    const title=sessionTitle(b,b.key===cfg.key?'综合主对话':project);
    const focus=typeof b.focus==='string'&&/^[\p{L}\p{N} ·、，和（）()_.-]{1,48}$/u.test(b.focus)?b.focus:'';
    return {platform:b.platform,owner:b.platform==='feishu'?'claude':b.platform,channel:b.platform==='feishu'||b.section==='飞书',title,focus,project,scope:b.scope,folder:b.folder,...(devMember(b)?{devQuality:true}:{}),...(isHostedCC(b)?{serverFolder:'~/'+ccPath(b.key)}:{}),manager:b.key===cfg.key,registered:pins.has(b.key),
      target:all.some(a=>a.key!==b.key&&a.key.startsWith(b.key.slice(0,8)))?b.key:b.key.slice(0,8),
      status,records:progress?.userRecords||0,signals:progress?.facts?.length||0,review:progress?.reviewLines?.length||0};
  });
  return {index,daily:cfg.daily,registered:pins.size,processed:rows.filter(x=>x.status==='processed').length,
    awaiting:rows.filter(x=>x.status==='awaiting').length,quote:rows.filter(x=>x.registered&&x.scope==='quote').length,rows};
}
export function listSessions(ctx){return inventory(ctx);}

const rulesPage='management/对话规则清单.md';
import {ledgerLinks} from '../automation/ledger.mjs';
const tasks='[定时任务清单](../../通用/定时任务清单.md)';
const summaryLine='[规则总索引](../INDEX.md) · '+tasks+' · [使用与维护](../../../工作积累/skill/global-rule-manager/references/使用与维护.md)';
const order=['综合','报价','demo','论文','日常','飞书综合'];
const sortKey=x=>order.includes(x)?order.indexOf(x):order.length;
function byProject(a,b){
  return Number(b.manager)-Number(a.manager)||sortKey(a.project)-sortKey(b.project)||
    a.project.localeCompare(b.project,'zh-CN')||Number(b.title===b.project)-Number(a.title===a.project)||
    a.title.localeCompare(b.title,'zh-CN')||a.target.localeCompare(b.target);
}
function reportLinks(row){
  if(row.serverFolder)return '[CC 服务器](../'+ccEntries+') · `'+row.serverFolder+'`';
  return [['规则','RULES'],['记忆','memory'],['收件箱','inbox'],['待办','pending'],['冲突','conflicts']]
    .map(([name,file])=>'['+name+'](../'+row.folder+'/'+file+'.md)').join(' · ');
}
function ruleStatus(ctx,row){
  if(row.serverFolder)return '服务器专属档案 · '+row.target;
  const f=target(ctx,row.folder+'/RULES.md');
  const st=fs.lstatSync(f);
  if(!st.isFile()||st.nlink!==1||st.size>1048576)return '待核对';
  const md=fs.readFileSync(f,'utf8');
  if(/^## 本会话明确要求\s*$/m.test(md))return '有明确约定';
  if(/^## 遇到同类任务时\s*$/m.test(md))return '有任务复核提示';
  if(/^## 适用于本会话的现行要求\s*$/m.test(md))return '沿用现行规则';
  return md.split(/\r?\n/).some(x=>x.trim()&&!x.startsWith('#'))?'有专属记录':'沿用现行规则';
}
export function publishManagement(ctx,permit){
  return withLock(ctx,'maintenance',()=>{
    const {rows,...summary}=inventory(ctx,permit);
    const groups=syncGroupIndex(ctx);
    publishCCEntries(ctx,rows);
    const articles=publishArticleIndexes(ctx,rows);
    const publicRows=[];
    const md=['# 全部对话','','[对话规则清单](./对话规则清单.md) · '+summaryLine,'',
      '已登记 **'+summary.registered+'** 个会话，最近一次巩固已处理 **'+summary.processed+'** 个。'+
      (summary.daily?'每天北京时间 00:00 核对新增会话、名称和已确认的删除记录，再处理各会话的新增内容。':''),'',
      '按实际运行端查找会话，飞书会话列在所属端的飞书项目中。点击同一行的规则、记忆或待办。已检查记录包含提炼时过滤的消息。',''];
    const rules=['# 对话规则清单','','[全部对话与巩固进度](./全部对话.md) · '+summaryLine,'',
      '点击会话名查看规则与依据。项目列标明工作区，任务提示仅适用于同类任务。',''];
    for(const p of ['codex','claude']){
      const group=rows.filter(r=>r.owner===p).sort((a,b)=>Number(a.channel)-Number(b.channel)||byProject(a,b));
      if(!group.length)continue;
      const heading='## '+platformName[p]+'（'+group.length+'）';
      md.push(heading,'','| 项目 | 会话名称 | 巩固状态 | 已检查记录 | 会话资料 |','|---|---|---|---:|---|');
      rules.push(heading,'','| 项目 | 会话名称 | 规则内容 | 依据 |','|---|---|---|---|');
      for(const row of group){
        const project=row.channel?'飞书':row.project;
        const name=row.title+(group.some(o=>o!==row&&o.title===row.title&&o.project===row.project)?' · '+row.target:'');
        publicRows.push({...row,name:platformName[p]+(row.channel?' · 飞书':'')+' · '+name,status:states[row.status]});
        const marker=row.manager?' **管理入口**':'';
        md.push('| '+[project,name+marker,states[row.status],row.records,reportLinks(row)+(row.devQuality?' · '+devLinks:'')].join(' | ')+' |');
        const ruleLink=row.serverFolder?'['+name+'](../'+ccEntries+')':'['+name+'](../'+row.folder+'/RULES.md)';
        rules.push('| '+[project,ruleLink+marker,row.devQuality?devLinks:row.focus||'查看适用条款',ruleStatus(ctx,row)].join(' | ')+' |');
      }
      md.push('');rules.push('');
    }
    for(const doc of [md,rules]){
      if(groups.length)doc.push('[主从对话、共享经验与回传](./主从对话.md)','');
      doc.push(...articleNavigation(articles));
      if(rows.some(x=>x.serverFolder))doc.push('[Claude 服务器档案](../'+ccEntries+')中的规则、记忆、收件箱及报告保留在服务器。进入对应 CC 对话，运行 /global-rule-manager 当前会话 即可查阅已确认内容。','');
      doc.push('## 通用资料','','- '+tasks+'涵盖服务器、Windows 和 Claude 云端的任务登记。任务变动时更新同一份原件。','- [通用规则来源与状态](../INDEX.md) · [服务器来源核验](../reports/服务器接入.md)',
       '- 所有会话均可按需查阅'+externalLink('Q01')+'和'+externalLink('Q02')+'。两份原件由报价会话维护。','');
      if(['主动汇报','CC共享记忆核验'].every(n=>fs.existsSync(target(ctx,'reports/'+n+'.md'))))doc.push('- [主动汇报](../reports/主动汇报.md) · [CC 共享记忆核验](../reports/CC共享记忆核验.md)','');
      if(rows.some(r=>r.manager&&r.title==='综合主对话'))doc.push('「综合主对话」是当前 Codex 管理入口的显示名。客户端使用自动截断的飞书链接作为标题，原始标题见该对话规则页。','');
    }
    set(ctx,index,ledgerLinks(ctx.desktop,md.join('\n')));set(ctx,rulesPage,ledgerLinks(ctx.desktop,rules.join('\n')));
    // 两个检查批次完成后只合并状态和计数，不转存其他会话的正文或审批依据。
    const report='memory/对话经验与外置记忆.md',file=target(ctx,report);
    if(fs.existsSync(file)){
      const st=fs.lstatSync(file);
      if(st.isFile()&&st.nlink===1&&st.size<4*1024*1024){
        const prior=fs.readFileSync(file,'utf8');
        const start=prior.indexOf('## 对话接入情况'),end=prior.indexOf('\n\n已检查记录为',start);
        if(start>=0&&end>start)set(ctx,report,prior.slice(0,start)+learningRows(publicRows,'../').join('\n')+prior.slice(end));
      }
    }
    return {...summary,articles,...(groups.length?{groups}:{})};
  });
}
