import fs from 'node:fs';
import path from 'node:path';
import {get,set,target,noLinks,inside,withLock,paths,main,parse,hash,fail} from './engine/core.mjs';
import {requireManager} from './catalog/access.mjs';
import {sessions} from './catalog/catalog.mjs';
import {binding} from './init-session.mjs';
import {archiveFiles,ccIndex,ccSettings,separated} from './claude/cc-location.mjs';
import {identity,operate} from './claude/cc-store.mjs';

const check=ok=>{if(!ok)fail('CC 移交校验失败，请核对源文件或服务器目录')};
function current(ctx){
  const rows=sessions(ctx).filter(b=>b.platform==='claude');
  check(new Set(rows.map(b=>b.key)).size===rows.length);
  for(const b of rows)check(binding(ctx,b)?.folder===b.folder);
  return rows;
}
export function checkCC(ctx){
  requireManager(ctx);
  check(separated(ctx));
  const rows=current(ctx);
  const remote=operate(ctx,'verify',rows.map(identity));
  for(const b of rows){
    const local=fs.readdirSync(target(ctx,b.folder));
    check(local.length===2&&local.includes('scope.json')&&local.includes('sources.json'));
  }
  return {sessions:remote.length,files:remote.length*archiveFiles.length,localMemoryFiles:0};
}
function localArchives(ctx){
  const base=target(ctx,'conversations/claude');
  const names=fs.existsSync(base)?fs.readdirSync(base):[];
  // 飞书拥有独立绑定。仅允许这一项作为保留目录，不跟随链接或读取其中的内容。
  if(names.includes('飞书'))check(fs.lstatSync(target(ctx,'conversations/claude/飞书')).isDirectory());
  return names.filter(n=>n!=='飞书');
}
function snapshot(ctx,rows){
  const base=target(ctx,'conversations/claude'),names=localArchives(ctx);
  check(names.length===rows.length);
  return rows.map(b=>{
    const dir=target(ctx,b.folder);
    check(inside(base,dir)&&path.dirname(dir)===base&&names.includes(path.basename(dir)));
    const files={},namesHere=fs.readdirSync(dir);
    check(namesHere.length===archiveFiles.length&&namesHere.every(f=>archiveFiles.includes(f)));
    for(const n of archiveFiles){
      const f=target(ctx,b.folder+'/'+n),st=fs.lstatSync(f);
      check(st.isFile()&&st.nlink===1&&st.size<=1048576);
      const bytes=fs.readFileSync(f);
      files[n]=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
      check(hash(bytes)===hash(files[n]));
    }
    return {...identity(b),files};
  });
}
export function migrateCC(ctx){
  requireManager(ctx);
  return withLock(ctx,'maintenance',()=>{
    if(separated(ctx))return {...checkCC(ctx),alreadyMigrated:true};
    const rows=current(ctx),data=snapshot(ctx,rows);
    // 远端已存在但内容不一致时中止。逐文件回读校验后才切换，重复尝试可继续。
    operate(ctx,'import',data);
    const verified=operate(ctx,'verify',rows.map(identity));
    for(const [i,r] of verified.entries())for(const n of archiveFiles)check(r.digests[n]===hash(data[i].files[n]));
    check(JSON.stringify(snapshot(ctx,rows))===JSON.stringify(data));
    const old=target(ctx,'conversations/claude'),base=noLinks(path.join(ctx.desktop,'工作积累','skill-backups'),ctx.desktop);
    const archive=noLinks(path.join(base,'CC-before-server-'+new Date().toISOString().replace(/\D/g,'')),ctx.desktop);
    check(inside(ctx.center,old)&&path.resolve(ctx.center,'conversations/claude')===old&&inside(base,archive)&&!inside(ctx.center,archive));
    const staging='state/cc-transfer';
    for(const [i,b] of rows.entries()){
      for(const name of ['scope.json','sources.json'])set(ctx,staging+'/'+path.basename(b.folder)+'/'+name,data[i].files[name]);
    }
    const stage=target(ctx,staging),dest=target(ctx,ccIndex);
    fs.mkdirSync(stage,{recursive:true});
    check(fs.readdirSync(stage).length===rows.length&&!fs.existsSync(dest));
    fs.mkdirSync(base,{recursive:true});
    check(!fs.existsSync(archive)&&fs.realpathSync.native(base)===base);
    const moved=[];
    if(rows.length)fs.mkdirSync(archive);
    try{
      for(const b of rows){
        const from=target(ctx,b.folder),to=noLinks(path.join(archive,path.basename(from)),archive);
        check(path.dirname(from)===old&&path.dirname(to)===archive&&!fs.existsSync(to));
        fs.renameSync(from,to);
        moved.push({from,to});
      }
      check(localArchives(ctx).length===0);
      fs.renameSync(stage,dest);
      check(set(ctx,ccSettings,{schema:1,platform:'claude',location:'server',migratedAt:new Date().toISOString()},true));
    }catch(e){
      if(fs.existsSync(dest)&&!fs.existsSync(stage))fs.renameSync(dest,stage);
      for(const {from,to} of moved.reverse()){
        check(!fs.existsSync(from));
        fs.renameSync(to,from);
      }
      if(rows.length)fs.rmdirSync(archive);
      throw e;
    }
    return {sessions:rows.length,files:rows.length*archiveFiles.length,verified:true,archived:rows.length>0,localMemoryFiles:0};
  });
}
main(import.meta.url,()=>{
  const args=parse(undefined,['migrate','verify']);
  if(Object.keys(args).length!==1)fail('请指定 --migrate 或 --verify');
  return args.migrate?migrateCC(paths()):checkCC(paths());
});
