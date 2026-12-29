import {get,set} from '../engine/core.mjs';
import {serverConfig,remoteSource,recentServerView} from './server-catalog.mjs';
import {topics,modes} from '../engine/policy.mjs';

export function serverSummary(ctx,cat){
  const list=cat.all.filter(x=>remoteSource(x)&&!x.session),files=list.filter(s=>s.status==='ready');
  const ready=files.length,plugins=files.filter(s=>s.parent==='S05').length;
  const memories=files.filter(s=>s.parent==='M01').length;
  const view=recentServerView(ctx,serverConfig(ctx));
  const count=view?.sources?.M01?.mdCount;
  const status=ctx.server?'mount':view?.status||'unavailable';
  const label=({online:'服务器只读核验完成',partial:'服务器部分来源未核验',skipped:'本次只检查本机',invalid:'服务器返回内容未通过校验',offline:'服务器连接未完成',timeout:'服务器连接超时',mount:'使用本地挂载'})[status]||'服务器未接入本次检查';
  const text=label+'。已定位 '+ready+' 份服务器文件，含 '+plugins+' 个插件技能。';
  const details=Number.isSafeInteger(count)?'共享记忆目录有 '+count+' 份 Markdown，固定来源核验 '+memories+' 份（含飞书规则和总索引）。':'本次没有核验共享记忆目录的文件总数。';
  return {status,text,details,ready,plugins,memories};
}

export function publishServer(ctx,cat,summary,labels){
  const entries=get(ctx,'state/fingerprints.json',{entries:{}}).entries;
  const selected=cat.all.filter(x=>remoteSource(x)&&!x.session);
  const lines=['# 服务器规则接入','','[总索引](../INDEX.md) · [规则族谱](../规则族谱.html) · [冲突报告](conflicts/current.md) · [使用与维护](../../../工作积累/skill/global-rule-manager/references/使用与维护.md)','',
    summary.text+summary.details,'',
    '此页列出最近一次维护的结果。会话启动和日常查阅不访问服务器。已定位表示文件在该次检查可用，未匹配到分类的内容仍需对照原件。',''];
  if(get(ctx,'state/cc-audit.json',null))lines.push('另见[共享记忆全目录分类核验](CC共享记忆核验.md)。固定来源用于日常查阅，分类核验只提供复核证据。','');
  const remote=entries.G04,original=entries.G03;
  if(selected.some(s=>s.id==='G04'&&s.status==='ready')&&remote&&original)
    lines.push((original.referenceHash?'桌面原件缺失。G03 上次核验的只读副本与服务器镜像 G04 的内容指纹':'桌面通用规则 G03 与服务器镜像 G04 的内容指纹')+(remote.hash===original.hash?'相同。':'不同，请核对同步时间和换行格式。'),'');
  if(recentServerView(ctx,serverConfig(ctx)))lines.push('最近一次检查时间和上次完整核验时间见[连接记录](../state/server.json)。时间采用 UTC。','');
  for(const [title,group] of [['平台规则与通用镜像',s=>['G02','G04','F01'].includes(s.id)],
    ['共享记忆白名单',s=>s.kind==='记忆'],['Claude 插件技能',s=>s.parent==='S05']]){
    const items=selected.filter(group);
    if(!items.length)continue;
    lines.push('## '+title,'','| 来源 | 核验情况 | 核对位置与分类 |','|---|---|---|');
    for(const s of items){
      const e=s.status==='ready'?entries[s.id]:null;
      const tags=e?.rules.map(p=>'第 '+p.line+' 行 '+topics[p.topic]+'（'+modes[p.mode]+'）')||[];
      const detail=!e?'未纳入当前内容索引':e.remote&&(s.id==='G04'||s.name==='MEMORY.md')?'只比对指纹':tags.join('、')||'已取指纹，未命中规则分类';
      const label=s.name+(s.version?' '+s.version:'')+'（'+s.id+'）';
      lines.push('| '+label+' | '+labels[s.status]+' | '+detail+' |');
    }
    lines.push('');
  }
  lines.push('## 使用边界','',
    '- 服务器上的通用镜像与桌面原件比对指纹，飞书规则只登记一次。普通规则扫描不处理聊天正文。巩固时只处理单独核验的会话，可查看[对话接入情况](../management/全部对话.md)。全目录核验不扩大启动加载范围，报价原件仍由报价会话维护。',
    '- 服务器插件按已核实的安装版本和启用记录筛选。设置或安装登记有变化时暂停相关插件检查，等待重新核实。其他平台不会自动套用 Claude 或飞书规则。',
    '- 本地只保留规则分类、行号和必要的核验信息。新增分类或授权操作前，仍需核对适用范围和原文。','');
  set(ctx,'reports/服务器接入.md',lines.join('\n'));
}
