import fs from 'node:fs';
import {fail,get,hash,set,target} from '../engine/core.mjs';
import {sessionTitle} from '../sessions/session-identity.mjs';
import {ccPath,isHostedCC,separated} from './cc-location.mjs';

export const ccEntries='conversations/claude/服务器档案.md';
const marker=digest=>'<!-- global-rule-manager:cc-entries:v1 '+digest+' -->\n';

// 由已授权的管理清单刷新调用。只用已核验的索引，入口不持有服务器会话正文。
export function publishCCEntries(ctx,rows){
  if(!separated(ctx))return false;
  const keys=new Set();
  const entries=rows.filter(isHostedCC).map(row=>{
    const {key,platform,scope}=get(ctx,row.folder+'/scope.json');
    if(platform!=='claude'||scope!==row.scope||row.serverFolder!=='~/'+ccPath(key)||
        ![key,key.slice(0,8)].includes(row.target)||keys.has(key))fail('CC 入口编号或位置不符');
    keys.add(key);
    return {name:sessionTitle(row,'未命名'),id:row.target,location:row.serverFolder};
  }).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')||a.id.localeCompare(b.id));
  const lines=['# Claude Code 服务器档案（'+entries.length+'）','',
    '[全部对话](../../management/全部对话.md) · [对话规则清单](../../management/对话规则清单.md)','',
    '在服务器打开对应的 Claude Code 对话，运行 `/global-rule-manager 当前会话` 查阅规则和已确认记忆。原件保存在下表的服务器目录。','',
    '同名会话请按编号区分。此页随管理清单自动更新。',''];
  if(entries.length){
    lines.push('| 会话名称 | 编号 | 服务器目录 |','|---|---|---|');
    for(const e of entries)lines.push('| '+e.name+' | `'+e.id+'` | `'+e.location+'` |');
  }else lines.push('暂无已登记的服务器会话。');
  const body=lines.join('\n')+'\n',page=marker(hash(body))+body;
  const file=target(ctx,ccEntries),st=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!st){
    if(!set(ctx,ccEntries,page,true))fail('CC 入口已被占用');
    return true;
  }
  if(!st.isFile()||st.nlink!==1||st.size>1048576)fail('CC 入口文件异常');
  const prior=fs.readFileSync(file,'utf8');
  const header=prior.indexOf('\n')+1;
  if(prior.slice(0,header)!==marker(hash(prior.slice(header))))fail('CC 入口包含非托管内容，已保留原文件');
  return set(ctx,ccEntries,page);
}
