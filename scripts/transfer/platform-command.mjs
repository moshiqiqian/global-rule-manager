import {parseArgs} from 'node:util'
import {dirname} from 'node:path'
import {ensure,sha} from '../engine/roots.mjs'
import {platforms,detect,platformAdapter,verifiedScope,anchor,describe,demand} from '../engine/platform-scope.mjs'
import {publish} from './offline-io.mjs'

const options={
 status:[],init:['apply','expect'],read:['item','expect'],backup:['batch','apply','expect'],
 verify:['archive'],restore:['archive','batch','apply','expect'],undo:['receipt','batch','archive','apply','expect'],tasks:[]
}
export function initialize(ctx,o){
 const {scope,recheck}=ctx
 const item=anchor(scope)
 const token=sha(JSON.stringify(['init',scope.version,item.present]))
 const report={...describe(scope),token,create:item.present?[]:['binding.json'],applied:0}
 recheck()
 ensure(anchor(scope).present===item.present,'初始化目标发生变化')
 if(!o.apply)return report
 ensure(token===o.expect,'初始化预演已变化')
 if(!item.present)publish([[item.file,item.bytes]],()=>{},()=>{},[],()=>{},()=>{
  recheck()
  demand(scope)
 })
 return {...report,initialized:true,applied:item.present?0:1}
}

export async function platformCommand([action='status',...args]){
 ensure(Object.hasOwn(options,action),'请选择 platform status、init、read、tasks、backup、verify、restore 或 undo')
 const keys=['platform','manager','workspace','sandbox',...options[action]]
 const spec=Object.fromEntries(keys.map(k=>[k,{type:k==='apply'?'boolean':'string'}]))
 const {values:o,tokens}=parseArgs({args,options:spec,strict:true,tokens:true})
 ensure(tokens.every(t=>t.kind==='option')&&tokens.length===Object.keys(o).length,'参数不完整或重复')
 ensure(Object.values(o).every(v=>v===true||typeof v==='string'&&v.length>0&&v.trim()===v&&!/[\u0000-\u001f]/.test(v)),
  '不接受空参数或控制字符')
 if(options[action].includes('apply'))ensure(!!o.apply===!!o.expect,'应用必须使用同一次预演的 --expect')
 let hint,ctx
 const pending=reason=>{
  ensure(action==='status',reason+'，待接入')
  return {platform:hint?.platform??null,identity:'pending',access:false,reason,
   initialized:false,createdSessions:0,permissionsGranted:false,scheduled:false}
 }
 ensure(!o.platform||platforms.includes(o.platform),'未知平台')
 try{hint=detect(o.platform)}catch{return pending('请核实本机 Orca 当前对话及唯一工作区')}
 if(hint.reason)return pending(hint.reason)
 ensure(hint.platform==='codex'||action==='status'||action==='init','本工具只支持本人绑定核对与初始化，未授予资料或任务权限')
 try{ctx=verifiedScope(await platformAdapter(hint.platform,o))}
 catch(error){
  const reason=['当前宿主登记不符','当前原生句柄工具待核','原生号字段缺失','当前原生会话不符','宿主目录冲突','需明确宿主工作区存放根与管家根',
   '工具、工作区存放根与管家根不一致','现装入口不能改用其他管家根','当前工作区不在明示的项目根'].includes(error.message)?
   error.message:'当前工具、项目实例、目录或登记待核'
  return pending(reason+'。请从原项目对话核实宿主当前记录和两根后重试')
 }
 if(action==='status'){
  const view=describe(ctx.scope)
  ctx.recheck()
  return view
 }
 if(action==='init')return initialize(ctx,o)
 if(action==='read'&&ctx.scope.platform==='codex'&&!ctx.scope.sandbox&&/^(C01|M02|D0[12]|TS0[12]|CG0[12]|group:[a-z]+)$/.test(o.item)){
  const {localLessons}=await import('../memory/local-lessons.mjs')
  const group=o.item.startsWith('group:')
  const {document,version,groups}=localLessons({lessons:true,document:group?undefined:o.item,expect:o.expect},
   {workspace:dirname(ctx.scope.workspace),manager:ctx.scope.manager})
  const selected=group?groups.find(g=>g.id===o.item.slice(6)):document
  ensure(selected,'当前组或原件不在可读范围')
  ctx.recheck()
  return {platform:'codex',source:'existing',document:selected,version,permissionsGranted:false}
 }
 demand(ctx.scope)
 if(action==='read'){
  const {readItem}=await import('../memory/platform-read.mjs')
  return readItem(ctx,o.item,o.expect)
 }
 if(['backup','restore','verify','undo'].includes(action)){
  const {transfer}=await import('./platform-recovery.mjs')
  return transfer(ctx,action,o)
 }
 const {taskView}=await import('../automation/platform-tasks.mjs')
 return taskView(ctx)
}
