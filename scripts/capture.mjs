import fs from 'node:fs';
import {isHostedCC,ccPath} from './claude/cc-location.mjs';
import {storeCandidate} from './claude/cc-store.mjs';
import {factLabels} from './engine/policy.mjs';
import {get,main,parse,paths,fail,target,set,withLock} from './engine/core.mjs';
import {resolveBinding} from './catalog/access.mjs';
export function capture(ctx,o){
  if(o.list)return factLabels;
  const b=resolveBinding(ctx,o);
  if(!b)fail('请先初始化当前对话');
  if(!Object.hasOwn(factLabels,o.fact))fail('只允许用预定义的长期事实编号，不接受自由文本');
  return withLock(ctx,'maintenance',()=>{
    if(isHostedCC(b))return {stored:storeCandidate(ctx,b,o.fact),scope:b.label,folder:'server:'+ccPath(b.key),position:'候选输入',formalMemoryChanged:false};
    const inbox=b.folder+'/inbox.md',item='@fact '+o.fact;
    const p=target(ctx,inbox),stat=fs.statSync(p);
    if(!stat.isFile()||stat.nlink!==1||stat.size>1024*1024)fail('收件箱不可写');
    const content=fs.readFileSync(p,'utf8');
    const already=content.split(/\r?\n/).some(l=>l.trim().replace(/^-\s+/,'')===item);
    if(!already)fs.appendFileSync(p,(content.endsWith('\n')?'':'\n')+'- '+item+'\n',{encoding:'utf8'});
    return {stored:!already,scope:b.label,folder:b.folder,position:'候选输入',formalMemoryChanged:false};
  });
}
main(import.meta.url,()=>capture(paths(),parse(undefined,['list'],['fact','platform','session','target'])));
