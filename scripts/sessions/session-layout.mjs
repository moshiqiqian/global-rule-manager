import fs from 'node:fs';
import path from 'node:path';
import {fail,get,inside,set,target,withLock} from '../engine/core.mjs';
import {archiveFiles,claudeFeishu} from '../claude/cc-location.mjs';
import {folderFor,newFolder,placement,pointerFor,sessionLock} from './session-folders.mjs';

const check=ok=>{if(!ok)fail('会话目录与登记不符或存在冲突，保留原档案');};
const pointer=b=>'state/bindings/'+b.platform+'/'+b.key+'.json';

// 只在管理维护锁下调用。只移动含七个已知文件的单个本机档案，不合并目录，不触碰服务器。
function relocate(ctx,b,next,to){
  const result=withLock(ctx,sessionLock(b),()=>{
    const from=b.folder,src=target(ctx,from),dest=target(ctx,to);
    const ptr=pointer(b),before=get(ctx,ptr),prior=get(ctx,from+'/scope.json');
    check(prior.key===b.key&&prior.platform===b.platform&&prior.label===b.label&&prior.scope===b.scope&&
      next.key===b.key&&before.label===b.label&&(before.name===from.split('/').at(-1)||before.name===undefined&&from===folderFor(b,undefined,ctx)));
    check(folderFor(next,to.split('/').at(-1),ctx)===to);
    const base=target(ctx,'conversations');
    check(inside(base,src)&&inside(base,dest)&&fs.realpathSync.native(src)===src);
    if(src===dest){
      set(ctx,from+'/scope.json',next);
      set(ctx,ptr,pointerFor(next,to));
      return false;
    }
    check(!fs.existsSync(dest)&&fs.readdirSync(src).length===archiveFiles.length);
    const changes=[];
    for(const file of archiveFiles){
      const name=target(ctx,from+'/'+file),st=fs.lstatSync(name);
      check(st.isFile()&&st.nlink===1);
      // 只有目录加深时才处理返回规则中心的相对链接。相邻文件和历史文字保持不变。
      if(file.endsWith('.md')&&to.split('/').length===from.split('/').length+1){
        const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(name));
        const body=raw.replace(/\]\((?=(?:\.\.\/){3})/g,'](../');
        if(raw!==body)changes.push({file,raw,body});
      }
    }
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    check(fs.realpathSync.native(path.dirname(dest))===path.dirname(dest)&&!fs.existsSync(dest));
    fs.renameSync(src,dest);
    try{
      for(const x of changes)set(ctx,to+'/'+x.file,x.body);
      if(JSON.stringify(prior)!==JSON.stringify(next))set(ctx,to+'/scope.json',next);
      set(ctx,ptr,pointerFor(next,to));
    }catch(e){
      check(!fs.existsSync(src));
      fs.renameSync(dest,src);
      for(const x of changes)set(ctx,from+'/'+x.file,x.raw);
      set(ctx,from+'/scope.json',prior);set(ctx,ptr,before);
      throw e;
    }
    return true;
  });
  if(result?.busy)fail('会话正在使用，请稍后重试');
  return result;
}

export function alignCodex(ctx,b,pin,title,manager){
  check(b.platform==='codex'&&pin.platform==='codex'&&pin.key===b.key&&pin.label===b.label&&pin.scope===b.scope);
  const old=get(ctx,b.folder+'/scope.json');
  const attrs=placement(pin,title);
  if(!attrs.title&&!attrs.section&&!manager)return false;
  const next={...old,...attrs};
  const to=newFolder(ctx,next,manager);
  if(to===b.folder&&old.title===next.title&&old.section===next.section)return false;
  return relocate(ctx,b,next,to);
}

// 旧版 feishu 专用于 Claude 频道。只认原连接器登记的完整编号和频道指纹。
// 在新目录已建好时可以逐份续做，未知目录、重复目标或绑定冲突均停止。
export function migrateChannels(ctx){
  const legacy='conversations/feishu',base=target(ctx,legacy);
  if(!fs.existsSync(base))return 0;
  const pins=[...get(ctx,'global/hosted.json',{entries:[]}).entries,...get(ctx,'global/managed-sessions.json',{entries:[]}).entries];
  const plan=fs.readdirSync(base).map(name=>{
    const from=legacy+'/'+name,b=get(ctx,from+'/scope.json');
    check(b&&typeof b.key==='string');
    const matches=pins.filter(p=>p.key===b.key);
    const pin=matches[0];
    check(matches.length===1&&b.platform==='feishu'&&b.scope==='general'&&pin.platform===b.platform&&
      pin.profile==='channel'&&pin.label===b.label&&['日常','飞书综合'].includes(b.label)&&/^[a-f0-9]{64}$/.test(pin.channelKey));
    const to=folderFor(b,name,ctx);
    check(to===claudeFeishu+'/'+name&&!fs.existsSync(target(ctx,to)));
    return {b:{...b,folder:from},next:b,to};
  });
  for(const p of plan)relocate(ctx,p.b,p.next,p.to);
  check(path.dirname(base)===target(ctx,'conversations')&&path.basename(base)==='feishu');
  fs.rmdirSync(base);
  return plan.length;
}
