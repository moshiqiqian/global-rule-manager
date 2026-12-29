import fs from 'node:fs';
import {get,target,fail} from '../engine/core.mjs';

export const ccBase='.claude/rule-center/conversations/';
export const ccIndex='state/cc-index';
export const ccSettings='global/cc-storage.json';
export const archiveFiles=['RULES.md','memory.md','inbox.md','conflicts.md','pending.md','scope.json','sources.json'];
export function separated(ctx){
  const cfg=get(ctx,ccSettings,null);
  if(!cfg){
    if(fs.existsSync(target(ctx,ccIndex)))fail('CC 服务器存储登记缺失，已阻止退回桌面写入');
    return false;
  }
  if(cfg.schema!==1||cfg.platform!=='claude'||cfg.location!=='server')fail('CC 服务器存储登记无效');
  return true;
}
// 当前 feishu 连接器按 Claude 项目和频道核验。Codex 的飞书工作区仍是 Codex 身份。
export const codexFeishu='conversations/codex/飞书';
export const claudeFeishu='conversations/claude/飞书';
export function baseFolder(ctx,platform){
  if(platform==='feishu')return claudeFeishu;
  return platform==='claude'&&ctx&&separated(ctx)?ccIndex:'conversations/'+platform;
}
export const isCCFolder=folder=>folder?.startsWith(ccIndex+'/')===true;
export const isHostedCC=b=>b?.platform==='claude'&&isCCFolder(b.folder);
export function ccPath(key){
  if(typeof key!=='string'||!/^[0-9a-f]{20}$/.test(key))fail('CC 对话标识无效');
  return ccBase+key;
}
export function sessionLocator(b,file){
  if(!archiveFiles.includes(file))fail('不支持的对话文件');
  return isHostedCC(b)?'server:'+ccPath(b.key)+'/'+file:'center:'+b.folder+'/'+file;
}
