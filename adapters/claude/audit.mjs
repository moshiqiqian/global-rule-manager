import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {inspectShared} from '../../scripts/claude/cc-memory-worker.mjs';
import {normalize,reviewShared} from '../../scripts/claude/cc-review.mjs';
import {extract,topics} from '../../scripts/engine/policy.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
try{
  if(process.argv.length!==2||!process.getuid?.())throw Error();
  const data=inspectShared({fs,path,root:os.homedir(),hash,extract,uid:process.getuid()});
  const summary=reviewShared(normalize(data));
  const {findings,...stats}=summary;
  console.log(JSON.stringify({...stats,checkedAt:new Date().toISOString(),review:findings.map(({id,topic,kind,refs,note})=>({
    id,topic:topics[topic],kind,note,refs:refs.map(({id,line,mode})=>({id,line,mode}))
  }))}));
  if(stats.files!==stats.checked)process.exitCode=1;
}catch{console.log(JSON.stringify({error:'未能核验共享记忆，不能据此判定无冲突'}));process.exitCode=1;}
