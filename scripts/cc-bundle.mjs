import fs from 'node:fs';
import path from 'node:path';
import {skill,noLinks,hash} from './core.mjs';
const read=f=>fs.readFileSync(noLinks(path.join(skill,f),skill),'utf8');

// 只打包只读入口及其纯函数。管理端配置、身份、工作区路径均不包含在安装包中。
export function ccBundle(){
  const files={'SKILL.md':read('adapters/claude/SKILL.md.template'),'grm.mjs':read('adapters/claude/grm.mjs'),
    'session-memory.mjs':read('adapters/claude/session-memory.mjs'),
    'audit.mjs':read('adapters/claude/audit.mjs').replaceAll('../../scripts/','./lib/'),
    'lib/core.mjs':"import {createHash} from 'node:crypto';\nexport const idFor=x=>createHash('sha256').update(x).digest('hex').slice(0,20);\nexport const sortID=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;\n"};
  for(const f of ['cc-review.mjs','cc-memory-worker.mjs','policy.mjs','compare.mjs'])files['lib/'+f]=read('scripts/'+f);
  return files;
}
export const manifest=()=>Object.fromEntries(Object.entries(ccBundle()).map(([k,v])=>[k,hash(v)]));
