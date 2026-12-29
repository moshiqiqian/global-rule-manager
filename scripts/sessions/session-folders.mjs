import fs from 'node:fs';
import {fail,get,target} from '../engine/core.mjs';

// 目录只允许受控名称和短号，实际标题不能决定目录、绑定和权限。
const labels=['报价','综合','日常','飞书综合','独立','其他'];
import {baseFolder} from '../claude/cc-location.mjs';
function baseOf(b,ctx){
  if(!['codex','claude','feishu'].includes(b.platform)||!labels.includes(b.label)||!/^[0-9a-f]{20}$/.test(b.key))
    fail('对话目录标识不合法');
  return baseFolder(ctx,b.platform)+'/';
}
export function folderFor(b,name,ctx){
  const base=baseOf(b,ctx);
  if(name===undefined)return base+b.label+'-'+b.key;
  const match=typeof name==='string'&&name.match(/^([\p{Script=Han}a-zA-Z、]+)-([a-f0-9]{8}|[a-f0-9]{12}|[a-f0-9]{20})$/u);
  if(!match||!b.key.startsWith(match[2]))fail('档案目录与对话编号不符');
  const title=match[1];
  if(title!==b.label&&!(b.label==='报价'&&title==='报价对比')&&
      !(b.platform==='claude'&&b.label==='综合'&&['插件、对话','文件规划'].includes(title))&&!(b.platform==='codex'&&b.label==='综合'&&title==='综合主对话')&&
      !(b.platform==='claude'&&b.label==='其他'&&['论文','demo','主目录'].includes(title)))
    fail('对话档案名称不符');
  return base+name;
}
export function newFolder(ctx,b,manager=false){
  const title=manager?'综合主对话':({lunwen:'论文',demo:'demo',home:'主目录'})[b.profile]||b.label;
  for(const length of [8,12,20]){
    const name=title+'-'+b.key.slice(0,length),folder=folderFor(b,name,ctx);
    if(!fs.existsSync(target(ctx,folder)))return folder;
    const old=get(ctx,folder+'/scope.json',null);
    if(old?.key===b.key&&old.platform===b.platform&&old.label===b.label)return folder;
  }
  fail('对话档案目录被占用');
}
export const pointerFor=(b,folder)=>({label:b.label,name:folder.split('/').at(-1)});
// 并发创建相同短号时串行核对，碰撞只加长短号。
export const sessionLock=b=>'session-'+b.key.slice(0,8);
