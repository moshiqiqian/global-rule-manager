import {fail} from '../engine/core.mjs';
import {liveClaudeProjects} from './server.mjs';
import {claudeProject} from './hosted-worker.mjs';

const check=ok=>{if(!ok)fail('Claude 专项会话登记无效');};

// 只重建本机认识的五种来源。路径、用户标识、标题和原话均不从 SSH 的结果复制。
export function normalizeClaudePin(p){
  const project=claudeProject(p?.profile);
  check(project&&p.platform==='claude'&&typeof p.key==='string'&&/^[a-f0-9]{20}$/.test(p.key)&&
    p.label===project.label&&p.scope===project.scope&&p.channelKey===undefined);
  return {platform:'claude',key:p.key,scope:project.scope,label:project.label,profile:p.profile};
}
export function discoverClaude(ctx,knownPins=[]){
  check(Array.isArray(knownPins)&&knownPins.length<=4096);
  const existing=knownPins.map(normalizeClaudePin);
  const data=liveClaudeProjects(ctx,existing);
  check(Array.isArray(data?.entries)&&data.entries.length<=4096&&Number.isSafeInteger(data.skipped)&&data.skipped>=0);
  const keys=new Set();
  const entries=data.entries.map(p=>{
    const pin=normalizeClaudePin(p);
    check(!keys.has(pin.key));keys.add(pin.key);
    return pin;
  });
  return {entries:entries.sort((a,b)=>a.key.localeCompare(b.key)),skipped:data.skipped};
}
