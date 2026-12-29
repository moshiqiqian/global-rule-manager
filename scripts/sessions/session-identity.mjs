import {get,fail} from '../engine/core.mjs';

// 会话名只供人阅读，目录、查阅权限和业务范围仅由已核验的身份决定。
export const platformName={codex:'Codex',claude:'Claude Code',feishu:'飞书'};
export function sessionTitle(b,fallback=b.label){
  if(b.title===undefined)return fallback;
  if(typeof b.title!=='string'||!/^[\p{L}\p{N} ·、，,（）()._-]{1,48}$/u.test(b.title)||b.title.includes('..')||/\d{6}/.test(b.title))fail('对话展示名无效');
  return b.title;
}
export function retiredSessions(ctx){
  const file=get(ctx,'global/retired-sessions.json',{schema:1,items:[]});
  if(file.schema!==1||!Array.isArray(file.items)||file.items.length>4096)fail('停用清单格式异常');
  const byKey=new Map();
  for(const p of file.items){
    if(!p||!Object.hasOwn(platformName,p.platform)||typeof p.key!=='string'||!/^[a-f0-9]{20}$/.test(p.key)||byKey.has(p.key))
      fail('停用清单标识错误');
    byKey.set(p.key,p);
  }
  return byKey;
}
export function retired(ctx,b){
  return retiredSessions(ctx).get(b.key)?.platform===b.platform;
}
