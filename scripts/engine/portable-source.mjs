import fs from 'node:fs';
import path from 'node:path';
import {noLinks,skill} from './core.mjs';

// SSH 核验和 CC 适配包共享同一份纯规则。只在桌面加载 Codex 专属词表。
export function sharedPolicy(){
  const src=fs.readFileSync(noLinks(path.join(skill,'scripts/engine/policy.mjs'),skill),'utf8');
  const code=src.replace(/^import \{codexFacts\} from '\.\/codex-facts\.mjs';\r?\n/m,'')
    .replace(/^  \.\.\.codexFacts,\r?\n/m,'');
  if(code===src||code.includes('codexFacts')||code.includes('codex-facts.mjs'))
    throw Error('未能隔离 Codex 专属词表');
  return code;
}
