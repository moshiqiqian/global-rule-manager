import {safeText} from '../automation/bundle.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {ordinary,sha,ensure} from '../engine/roots.mjs'

// A local selection restricts export. It never assigns readers or dispatch rights.
export function allowed(root,file){
 const prefixes={workspace:/^(综合|开发|质检|测试|杂活|调度)\//,center:/^(global|memory|外置记忆)\//,external:/^./,tasks:/^[^/]+$/}
 ensure(!(root==='center'&&/^外置记忆\/(开发与质检|综合|测试)\/(?:.*(?:规则|注意事项|引用文章索引)\.md$|引用文章\/)/u.test(file)),'组原件只允许作为隔离资料恢复，不可用补充清单覆盖正本')
 ensure(Object.hasOwn(prefixes,root)&&typeof file==='string'&&prefixes[root].test(file)&&
  /^[\p{L}\p{N}_/ .-]+\.(txt|md)$/u.test(file)&&
  !/(?:^|\/)(?:AGENTS|SKILL|RULES|memory)\.md$|共享经验|经验回传|候选|定时任务清单|^T01\.|凭据|令牌|授权|台账|纪要|流水|聊天|登录|token|secret|cache|password|cookie|session|飞书|报价|Claude|逐项确认|\.zip/i.test(file)&&
  file.split('/').every(p=>p&&!p.startsWith('.')&&!/[ .]$/.test(p)),'补充文件范围无效')
}
export function extras(roots,decode){
 const file=path.join(roots.center,'state/offline-export.json')
 if(!fs.existsSync(file))return []
 const index=JSON.parse(ordinary(file))
 ensure(index.schema===1&&Array.isArray(index.items),'补充清单格式错误')
 return index.items.map(({approved,platform,root,file,sha256})=>{
  allowed(root,file)
  ensure(approved===true&&platform==='codex','补充清单未获准')
  const b=ordinary(path.join(roots[root],file))
  ensure(sha(b)===sha256,'补充来源变化')
  if(root==='tasks')safeText(b)
  return {root,file,sha256,text:decode(b)}
 })
}
export function checkExtras(items){
 const seen=new Set()
 for(const {root,file,sha256,text} of items){
  allowed(root,file)
  const id=(root+'/'+file).toLowerCase()
  ensure(!seen.has(id)&&typeof text==='string'&&sha(text)===sha256,'补充资料重复或损坏')
  if(root==='tasks')safeText(Buffer.from(text))
  seen.add(id)
 }
}
