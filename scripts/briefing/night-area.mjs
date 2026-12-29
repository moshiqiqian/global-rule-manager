import {claim,sha} from '../engine/claim.mjs'
import fs from 'node:fs'
import {hash,target,fail} from '../engine/core.mjs'
const start='<!-- summary-v1 ',end='<!-- /summary-v1 -->'
export function splitPage(text){
 const a=text.split(start)
 if(a.length===1&&!text.includes(end))return {base:text,tail:''}
 const parts=a[1]?.split(end),i=parts?.[0].indexOf('\n')
 if(a.length!==2||parts?.length!==2||a[0].includes(end)||i<0||
  parts[0].slice(0,i)!==hash(parts[0].slice(i+1))+' -->')fail('整理区有人工修改，保留原件')
 return {base:a[0],tail:parts[1]}
}
export function compose(base,tail,entries){
 const body='\n## 已核实要点与原件引用\n'+entries.map(e=>'- '+e.text+'（'+e.scope+'，'+e.condition+'，'+e.exception+'） '+e.links.join(' · ')+' 版本 '+e.version).join('\n')+'\n'
 return base+start+hash(body)+' -->\n'+body+end+tail
}
export function project(ctx,id,entries){
 const rel='外置记忆/'+id+'/共享经验.md',f=target(ctx,rel)
 if(!fs.existsSync(f)){
  if(entries.length)fail('共享页缺失')
  return
 }
 const stat=fs.lstatSync(f)
 if(!stat.isFile()||stat.nlink!==1||stat.size>1048576)fail('共享页不安全')
 const before=fs.readFileSync(f,'utf8'),{base,tail}=splitPage(before)
 const i=base.indexOf('\n')
 if(base.slice(0,i)!=='<!-- global-rule-manager / group-v1 '+hash(base.slice(i+1))+' -->')fail('共享页待核')
 if(!entries.length&&before===base)return
 const after=compose(base,tail,entries)
 return {rel,before,after}
}

// 审批日志已经撤销后，仅移除对应版本。其他批准、正文和区外人工尾注保持原样。
export function withdraw(ctx,name,version){
 const file=target(ctx,'外置记忆/'+name+'/共享经验.md')
 if(!fs.existsSync(file))return
 const st=fs.lstatSync(file)
 if(!st.isFile()||st.nlink!==1||st.size>1048576)fail('共享页不安全')
 const before=fs.readFileSync(file,'utf8'),{base,tail}=splitPage(before)
 if(base===before)return
 const area=before.slice(base.length,before.length-tail.length-end.length)
 const body=area.slice(area.indexOf('\n')+1)
 const kept=body.split('\n').filter(line=>!line.endsWith(' 版本 '+version)).join('\n')
 if(kept!==body)claim(file,sha(before),base+start+hash(kept)+' -->\n'+kept+end+tail)
}
