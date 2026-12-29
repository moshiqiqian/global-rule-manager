import fs from 'node:fs';
import {fail,get,target} from '../engine/core.mjs';

// 已核验的标题仅决定可读前缀。归属取自项目或连接器，身份和范围仍由稳定编号与绑定决定。
const labels=['报价','综合','日常','飞书综合','独立','其他'];
import {safeTitle} from './session-roster.mjs';
import {baseFolder,codexFeishu} from '../claude/cc-location.mjs';
export function placement(pin,title){
  if(pin.platform!=='codex')return {};
  const name=safeTitle(title);
  return {...(pin.project==='飞书'||pin.section==='飞书'?{section:'飞书'}:{}),
    ...(name&&!/\d{6}/.test(name)?{title:name}:{})};
}
function caption(b){
  if(b.platform!=='codex')return '';
  const title=placement(b,b.title).title;
  return title?.replace(/[ .]+/g,'·').replaceAll('(','（').replaceAll(')','）')||'';
}
function baseOf(b,ctx){
  if(!['codex','claude','feishu'].includes(b.platform)||!labels.includes(b.label)||!/^[0-9a-f]{20}$/.test(b.key))
    fail('对话目录标识不合法');
  if(b.section!==undefined){
    if(b.platform!=='codex'||b.label!=='其他'||b.section!=='飞书')fail('飞书工作区与会话不符');
    return codexFeishu+'/';
  }
  return baseFolder(ctx,b.platform)+'/';
}
export function folderFor(b,name,ctx){
  const base=baseOf(b,ctx);
  if(name===undefined)return base+b.label+'-'+b.key;
  const match=typeof name==='string'&&name.match(/^([\p{Script=Han}a-zA-Z0-9·、（）_-]{1,40})-([a-f0-9]{8}|[a-f0-9]{12}|[a-f0-9]{20})$/u);
  if(!match||!b.key.startsWith(match[2]))fail('档案目录与对话编号不符');
  const title=match[1];
  if(title!==b.label&&title!==caption(b)&&!(b.label==='报价'&&title==='报价对比')&&
      !(b.platform==='claude'&&b.label==='综合'&&['插件、对话','文件规划'].includes(title))&&!(b.platform==='codex'&&b.label==='综合'&&title==='综合主对话')&&
      !(b.platform==='codex'&&['综合','其他'].includes(b.label)&&title==='待核名')&&
      !(b.platform==='claude'&&b.label==='其他'&&['论文','demo','主目录'].includes(title)))
    fail('对话档案名称不符');
  return base+name;
}
export function newFolder(ctx,b,manager=false){
  const fallback=b.platform==='codex'&&['综合','其他'].includes(b.label)?'待核名':b.label;
  const title=manager?'综合主对话':caption(b)||({lunwen:'论文',demo:'demo',home:'主目录'})[b.profile]||fallback;
  for(const length of [8,12,20]){
    const name=title+'-'+b.key.slice(0,length),folder=folderFor(b,name,ctx);
    if(!fs.existsSync(target(ctx,folder)))return folder;
    const old=get(ctx,folder+'/scope.json',null);
    if(old?.key===b.key&&old.platform===b.platform&&old.label===b.label)return folder;
  }
  fail('对话档案目录被占用');
}
export const pointerFor=(b,folder)=>({label:b.label,name:folder.split('/').at(-1),...placement(b,b.title)});
// 并发创建相同短号时串行核对，碰撞只加长短号。
export const sessionLock=b=>'session-'+b.key.slice(0,8);
