import {expectedDevelopment} from '../sessions/development.mjs'
import fs from 'node:fs'
import {get,hash,target} from '../engine/core.mjs'
import {externalDoc} from '../engine/external-paths.mjs'

// 公开安装无本机批准。指纹仅由已审核的本地补丁提供，运行时不从候选文本自授。
const approvedDigest=null
export const checks=['验证完整流程','保全原始数据','异常恢复','真实使用者验收']
const sections=[['D01','二、开发时','开发自测的四项检查'],['D02','一、先排除版本和环境不一致','四项独立验收与反例']]
const unique=rows=>rows.length===1?rows[0]:null
function section(ctx,[id,parent,title]){
 const {locator}=externalDoc(id)
 const f=target(ctx,locator.slice(7)),s=fs.lstatSync(f,{bigint:true})
 if(!s.isFile()||s.nlink!==1n||s.size>1048576n)return null
 const body=fs.readFileSync(f,'utf8'),after=fs.lstatSync(f,{bigint:true})
 if(['ino','dev','size','mtimeNs','ctimeNs','nlink'].some(k=>s[k]!==after[k]))return null
 let open=false,active=false,code=false,hits=0
 const lines=[]
 for(const line of body.split(/\r?\n/)){
  if(/^\s*(?:\x60{3,}|~{3,})/.test(line)){code=!code;continue}
  if(code)continue
  if(/^#{1,2} /.test(line))open=line==='## '+parent
  if(/^#{1,6} /.test(line)){
   active=open&&line==='### '+title
   if(active)hits++
  }else if(active)lines.push(line)
 }
 return hits===1?{source:{id,locator,parent,title},lines}:null
}
export function sourceBundle(ctx,owner,rules){
 const group=get(ctx,'global/session-groups.json',null)?.groups?.filter(g=>g.id==='development')
 const rows=expectedDevelopment(ctx)||[]
 const lead=unique(rows.filter(r=>r.active&&!r.retired&&r.project==='综合'&&r.name==='开发'))
 if(!owner||!group||unique(group)?.owner!==owner||lead?.key!==owner||!lead.verified||
    (lead.platform&&lead.platform!=='codex')||!lead.id||!lead.workspace||!lead.projectId)return null
 const [a,b]=sections.map(s=>section(ctx,s))
 if(!a||!b)return null
 const authorization=unique(b.lines.filter(line=>/经[^，。；\r\n]{1,24}确认[。！]?\s*$/.test(line)))
 if(!authorization||b.lines.some(s=>/撤销|撤回|待批准|失效|未确认/.test(s)))return null
 const entries=[]
 for(const [i,topic] of checks.entries()){
  const text=unique(rules.filter(x=>x.startsWith(topic+'。')))
  const rule=unique(a.lines.filter(x=>x.startsWith((i+1)+'. **'+topic+'。** ')))
  const example=unique(b.lines.filter(x=>x.startsWith('| '+topic+' |')))
  if(!text||!rule||!example)return null
  const cols=example.split('|').map(x=>x.trim())
  if(cols.length!==5||cols[0]||cols[4]||!cols[2]||!cols[3])return null
  entries.push({topic,text,rule,example})
 }
 const sources=[{id:'development.owner',locator:'RULES.md',title:'组内共享规则'},a.source,b.source]
 const digest=hash(JSON.stringify(['development/2',hash(JSON.stringify(b.lines)),'codex',owner,lead.id,lead.projectId,lead.workspace,sources,entries]))
 return {digest,sources,entries}
}
export function approvedExamples(ctx,owner,rules){
 const pin=ctx.self===false?ctx.testDevelopmentDigest:approvedDigest
 if(!pin||!/^[a-f0-9]{64}$/.test(pin))return null
 try{
  const bundle=sourceBundle(ctx,owner,rules)
  if(!bundle||bundle.digest!==pin)return null
  const entries=bundle.entries.map(({topic,text,rule,example})=>{
   const cols=example.split('|').map(x=>x.trim())
   return {kind:'development-case',topic,text,check:rule,example:cols[2],verification:cols[3],
    sources:bundle.sources,status:'approved',authorizesAction:false}
  })
  return {digest:bundle.digest,entries}
 }catch{return null}
}
