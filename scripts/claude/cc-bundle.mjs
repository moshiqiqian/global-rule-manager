import {sharedPolicy} from '../engine/portable-source.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {skill,noLinks,hash} from '../engine/core.mjs';
import {devScope} from '../engine/dev-quality.mjs';
const read=f=>fs.readFileSync(noLinks(path.join(skill,f),skill),'utf8');

// 只打包只读入口及其纯函数。管理端配置、身份、工作区路径均不包含在安装包中。
export function ccBundle(){
  const files={'SKILL.md':read('adapters/claude/SKILL.md.template'),'grm.mjs':read('adapters/claude/grm.mjs'),
    'session-memory.mjs':read('adapters/claude/session-memory.mjs'),
    'audit.mjs':read('adapters/claude/audit.mjs').replaceAll('../../scripts/engine/','./lib/').replaceAll('../../scripts/claude/','./lib/'),
    'lib/core.mjs':"import {createHash} from 'node:crypto';\nexport const idFor=x=>createHash('sha256').update(x).digest('hex').slice(0,20);\nexport const sortID=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;\n"};
  // compare 只需要作用域常量。桌面文件位置和会话规则不随包发布。
  files['lib/dev-quality.mjs']='export const devScope='+JSON.stringify(devScope)+';\n';
  for(const f of ['cc-review.mjs','cc-memory-worker.mjs'])
    files['lib/'+f]=read('scripts/claude/'+f).replaceAll("from '../engine/","from './");
  files['lib/policy.mjs']=sharedPolicy();
  // 本机项目组只影响 Codex，CC 端仍使用原来的共享范围。
  files['lib/compare.mjs']=read('scripts/engine/compare.mjs')
    .replace(/^  \/\/ desktop-groups-start\r?\n[^]*?^  \/\/ desktop-groups-end\r?\n/m,'');
  return files;
}
export const manifest=()=>Object.fromEntries(Object.entries(ccBundle()).map(([k,v])=>[k,hash(v)]));
