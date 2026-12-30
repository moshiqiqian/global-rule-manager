import './entry-scope.mjs'
import {defaultRoot} from '../sessions/development.mjs'
import {configured} from './roots.mjs'
import {workspaceHome} from './layout.mjs'
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash, randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const skill=fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const idFor=value=>hash(value).slice(0,20);
export const json=value=>JSON.stringify(value,null,2)+'\n';
export const safeID=value=>typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,110}$/.test(value) && !value.includes('..');
export const sortID=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
export const day=(offset=0,now=Date.now())=>new Date(now+8*3600_000+offset*86400_000).toISOString().slice(0,10);
export function fail(message){throw new Error(message);}
// 初始路径只用于需要先验证主管、再载入独立实例依据的入口。
export function initialPaths(override={}){
  const home=os.homedir();
  // 从桌面唯一源定位数据，同一份 Skill 通过用户入口和项目启动链接调用时也使用同一目录。
  const parent=path.dirname(skill);
  const active=workspaceHome(home)
  const desktop=override.desktop||(active!==path.join(home,'Desktop')?active:path.basename(parent)==='skill'&&path.basename(path.dirname(parent))==='工作积累'
    ?path.resolve(parent,'../..'):path.join(home,'Desktop'));
  const local=configured(home)
  const center=override.center||local?.center||noLinks(path.join(desktop,'注意事项','全局规则管理'),desktop);
  const ctx={center, codex:process.env.CODEX_HOME||path.join(home,'.codex'),
    desktop,native:path.join(home,'Applications','Orca','resources','native-chat-visuals','skills'),
    project:local?.workspace||path.join(home,'Projects','codex'),server:null, ...override};
  return ctx
}
export function paths(override={}){
  const ctx=initialPaths(override)
  if(!Object.hasOwn(override,'project')&&ctx.self!==false){
    const root=defaultRoot(ctx),local=configured(os.homedir())
    if(local&&path.relative(root,local.workspace))throw Error('工作区正本冲突，保留两处待核')
    ctx.project=root
  }
  return ctx
}
export const inside=(base,entry)=>{
  const rel=path.relative(path.resolve(base),path.resolve(entry));
  return rel!=='' && !rel.startsWith('..'+path.sep) && rel!=='..' && !path.isAbsolute(rel);
};
export function noLinks(file,base){
  const root=path.resolve(base),target=path.resolve(file);
  if(target!==root&&!inside(root,target)) fail('路径越界');
  let here=root;
  for(const part of ['',...path.relative(root,target).split(path.sep)]){
    if(part) here=path.join(here,part);
    const st=fs.lstatSync(here,{throwIfNoEntry:false});
    if(st?.isSymbolicLink()) fail('拒绝通过链接访问文件');
    if(!st) break;
  }
  return target;
}
export function target(ctx,rel){
  if(!rel||path.isAbsolute(rel)||rel.split(/[\\/]/).some(x=>!x||x==='.'||x==='..'||x.includes(':'))) fail('无效的中心路径');
  return noLinks(path.resolve(ctx.center,rel),ctx.center);
}
export function readJSON(file){
  return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
}
export function get(ctx,rel,fallback){
  const f=target(ctx,rel);
  if(!fs.existsSync(f) && arguments.length>=3) return fallback;
  return readJSON(f);
}
export function set(ctx,rel,data,createOnly=false){
  const f=target(ctx,rel),body=typeof data==='string'?data:json(data);
  if(fs.existsSync(f)){
    if(createOnly) return false;
    if(fs.readFileSync(f,'utf8')===body) return false;
  }
  fs.mkdirSync(path.dirname(f),{recursive:true});
  const tmp=f+'.'+randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,body,{flag:'wx',mode:0o600});
    if(createOnly){
      try {fs.linkSync(tmp,f);} catch(e){if(e.code==='EEXIST')return false;throw e;}
    } else fs.renameSync(tmp,f);
  } finally {fs.rmSync(tmp,{force:true});}
  return true;
}
export function withLock(ctx,key,run){
  if(!safeID(key))fail('无效锁名');
  const f=target(ctx,'state/locks/'+key+'.lock');
  fs.mkdirSync(path.dirname(f),{recursive:true});
  const ticket={pid:process.pid,uuid:randomUUID(),time:Date.now()};
  const claim=()=>fs.writeFileSync(f,json(ticket),{flag:'wx',mode:0o600});
  try {claim();}catch(e){
    if(e.code!=='EEXIST')throw e;
    let dead=false;
    try {
      const owner=readJSON(f);
      if(Number.isSafeInteger(owner.pid)&&owner.pid>0){
        try{process.kill(owner.pid,0);}catch(p){dead=p.code==='ESRCH';}
      }
    }catch{}
    if(!dead)return {busy:true,reason:'已有任务正在运行或锁状态不明'};
    const stale=f+'.'+ticket.uuid+'.stale';
    try{fs.renameSync(f,stale);claim();}catch{return {busy:true};}
    finally{fs.rmSync(stale,{force:true});}
  }
  try{return run();}finally{
    if(fs.existsSync(f)&&readJSON(f).uuid===ticket.uuid)fs.unlinkSync(f);
  }
}
export function dirEntries(dir){
  try{return fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name,'en'));}
  catch(e){if(e.code==='ENOENT')return [];throw e;}
}
export function ensure(ctx){
  if(get(ctx,'global/routes.json',null)?.schema!==1)fail('中心尚未初始化，请先运行 setup.mjs');
}
export function parse(argv=process.argv.slice(2),flags=[],values=[]){
  const o=Object.create(null);
  for(let n=0;n<argv.length;n++){
    const key=argv[n].replace(/^--/,'');
    if(!argv[n].startsWith('--')||Object.hasOwn(o,key)) fail('重复或未知参数');
    if(flags.includes(key))o[key]=true;
    else if(values.includes(key)&&argv[n+1]&&!argv[n+1].startsWith('--'))o[key]=argv[++n];
    else fail('不支持的参数或缺少参数值');
  }
  return o;
}
export function main(url,fn){
  if(!process.argv[1]||fs.realpathSync(process.argv[1])!==fs.realpathSync(fileURLToPath(url)))return;
  try{
    const data=fn();
    if(data!==undefined)process.stdout.write(json(data));
  }catch(e){
    const message=e.code?'文件操作失败 '+e.code:(/^[\p{Script=Han}a-zA-Z0-9._，、 。/]+$/u.test(e.message)?e.message:'运行失败，请检查输入与索引格式');
    process.stderr.write(message+'\n');process.exitCode=1;
  }
}
