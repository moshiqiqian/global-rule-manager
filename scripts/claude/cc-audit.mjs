import fs from 'node:fs';
import path from 'node:path';
import {get,set,hash} from '../engine/core.mjs';
import {sharedPolicy} from '../engine/portable-source.mjs';
import {serverConfig} from '../server/server-catalog.mjs';
import {sendProgram} from '../server/server.mjs';
import {inspectShared,categories} from './cc-memory-worker.mjs';
import {normalize,reviewShared} from './cc-review.mjs';
import {topics,modes} from '../engine/policy.mjs';
import {manifest} from './cc-bundle.mjs';

const head=[
  "import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createHash,randomUUID} from 'node:crypto';",
  "const root=os.homedir(),uid=process.getuid();if(root!=='/home/demo'||!uid)throw Error();",
  "const hash=x=>createHash('sha256').update(x).digest('hex'),idFor=x=>hash(x).slice(0,20);"
].join('\n');
export function ask(ctx,code){
  if(ctx.self===false&&ctx.ccTransport)return ctx.ccTransport(code);
  if(ctx.self===false||!serverConfig(ctx))throw Error('no approved remote');
  return sendProgram(head+'\n'+code,20000);
}
const when=iso=>new Date(Date.parse(iso)+8*3600000).toISOString().slice(0,19).replace('T',' ')+' 北京时间';
export function audit(ctx){
  const policy=sharedPolicy().replace("import {idFor} from './core.mjs';",'');
  const version=hash(policy+inspectShared.toString());
  const old=get(ctx,'state/cc-audit.json',null);
  let prior=[];
  if(old?.version===version)try{prior=normalize(old)}catch{ /* 缓存不可用时重核 */ }
  const marks=prior.filter(x=>!x.blocked&&!x.limited).map(({id,stamp,hash})=>({id,stamp,hash}));
  const raw=ask(ctx,[policy,inspectShared.toString(),
    'console.log(JSON.stringify(inspectShared({fs,path,root,uid,hash,extract},'+JSON.stringify(marks)+')));'].join('\n'));
  const rows=normalize(raw,prior);
  const general=get(ctx,'state/fingerprints.json',{}).entries||{},quote=get(ctx,'state/quote/state/fingerprints.json',{}).entries||{};
  const stats=reviewShared(rows,{...general,Q01:quote.Q01,Q02:quote.Q02});
  const checkedAt=new Date().toISOString(),reused=raw.rows.filter(r=>r.reused===true&&!r.blocked).length;
  const out={schema:1,version,checkedAt,reused,rows,...stats};
  const md=['# CC 共享记忆核验','','[主动汇报](主动汇报.md) · [固定来源](服务器接入.md)','',
    when(checkedAt)+'。目录共 '+stats.files+' 份，完成 '+stats.checked+' 份，复用 '+reused+' 份，未通过文件检查 '+stats.blocked+' 份，超过解析额度 '+stats.limited+' 份。','',
    '索引只核对指纹，不展开链接。其他文件按主题分类并检查已知规则模式。'+stats.matched+' 份命中 '+stats.signals+' 条规则信号，过滤敏感或过长内容 '+stats.skipped+' 行。未命中不等于不存在矛盾。分类只供复核，不改变记忆归属、权限或启动加载。','',
    '| 分类 | 文件数 |','|---|---:|',...Object.entries(stats.categories).map(([k,n])=>'| '+categories[k]+' | '+n+' |'),'',
    '## 涉及共享记忆的复核证据','','以下包含与主报告重复或已复核的证据，当前待处理数量以主动汇报为准。',''];
  for(const x of stats.findings)md.push('- '+x.id+'　'+topics[x.topic]+'（'+x.kind+'）　'+x.refs.map(r=>r.id+' 第 '+r.line+' 行').join('、')+'。'+(x.note||x.reason));
  if(!stats.findings.length)md.push('在已覆盖的规则模式中没有命中。');
  md.push('','## 核验明细','','| 来源编号 | 分类 | 结果与位置 |','|---|---|');
  for(const r of rows)md.push('| '+r.id+' | '+(r.blocked?'待核实':categories[r.category])+' | '+(r.blocked?'未通过检查':
    (r.limited?'未完整解析　':'')+(r.category==='index'?'指纹已核对':r.rules.map(p=>'第 '+p.line+' 行 '+topics[p.topic]+'（'+modes[p.mode]+'）').join('、')||'未命中已知规则模式'))+' |');
  set(ctx,'reports/CC共享记忆核验.md',md.join('\n')+'\n');
  set(ctx,'state/cc-audit.json',out);
  return out;
}

// 只允许更新已安装且校验通过的适配器旁的统计文件。固定文件名，独占临时文件，原子替换。
function updateSnapshot(fs,path,root,uid,hash,randomUUID,files,stats){
  const secureDir=p=>{const s=fs.lstatSync(p);if(!s.isDirectory()||s.uid!==uid||fs.realpathSync.native(p)!==p)throw Error()};
  let dir=root;secureDir(dir);
  for(const name of ['.claude','skills','global-rule-manager']){dir=path.join(dir,name);secureDir(dir)}
  secureDir(path.join(dir,'lib'));
  const safeFile=f=>{const s=fs.lstatSync(f);if(!s.isFile()||s.nlink!==1||s.uid!==uid||s.size>262144||fs.realpathSync.native(f)!==f)throw Error()};
  for(const [k,h] of Object.entries(files)){
    const p=path.join(dir,k);safeFile(p);if(hash(fs.readFileSync(p))!==h)throw Error();
  }
  const dest=path.join(dir,'status.json'),tmp=dest+'.'+randomUUID()+'.tmp';
  if(fs.lstatSync(dest,{throwIfNoEntry:false}))safeFile(dest);
  const text=JSON.stringify(stats)+'\n';
  fs.writeFileSync(tmp,text,{mode:0o600,flag:'wx'});
  try{secureDir(dir);fs.renameSync(tmp,dest)}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
  safeFile(dest);return hash(fs.readFileSync(dest))===hash(text);
}
export function publishCC(ctx,stats){
  const res=ask(ctx,updateSnapshot.toString()+'\nconsole.log(JSON.stringify({ok:updateSnapshot(fs,path,root,uid,hash,randomUUID,'+
    JSON.stringify(manifest())+','+JSON.stringify(stats)+')}));');
  if(res?.ok!==true)throw Error('CC snapshot');
}
