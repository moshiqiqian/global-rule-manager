import fs from 'node:fs'
import {day,get,set,target,hash,json,withLock,fail} from '../engine/core.mjs'
import {requireManager} from '../catalog/access.mjs'
import {developmentCheck} from '../reports/development-check.mjs'
import {expectedDevelopment,savedRoot,projects} from './development.mjs'

const registry='global/managed-sessions.json',receipt='state/development-registration.json'
const raw=(ctx,f)=>fs.existsSync(target(ctx,f))?fs.readFileSync(target(ctx,f),'utf8'):null
function undo(ctx,proof){
 const current=raw(ctx,registry),root=raw(ctx,savedRoot)
 if(proof.schema!==1||![proof.before,proof.after].includes(hash(current))||
    (root!==null&&root!==proof.root)||hash(proof.original)!==proof.before)fail('登记已变化，拒绝覆盖')
 if(hash(current)===proof.after&&proof.before!==proof.after)set(ctx,registry,proof.original)
 if(!proof.preexisting&&root!==null)fs.unlinkSync(target(ctx,savedRoot))
 fs.unlinkSync(target(ctx,receipt))
 return {restored:true}
}
export function registerDevelopment(ctx,rollback=false){
 requireManager(ctx)
 return withLock(ctx,'maintenance',()=>{
  const prior=get(ctx,receipt,null)
  if(rollback)return prior?undo(ctx,prior):{restored:false}
  const before=raw(ctx,registry)
  const report=developmentCheck(ctx)
  if(!report.ok||!report.root?.verified)fail('请先受控刷新并通过开发质检专项核验')
  if(prior){
   if(prior.after!==hash(before)||raw(ctx,savedRoot)!==prior.root)fail('上次登记后内容有变化，保留现状')
   return {added:0,verified:report.passed}
  }
  const data=JSON.parse(before),saved=raw(ctx,savedRoot)
  const added=expectedDevelopment(ctx).filter(r=>projects.includes(r.project)&&!data.entries.some(p=>p.key===r.key))
  const fromTable=!!get(ctx,'management/从对话派单表.json',null)
  if(!fromTable&&added.length)fail('旧清单无新增授权')
  for(const r of added)data.entries.push({platform:'codex',label:'其他',scope:'general',key:r.key,project:r.project,day:day().slice(0,10)})
  const next=added.length?json(data):before
  const root=saved??json({schema:1,root:ctx.project})
  const proof={schema:1,fromTable,original:before,before:hash(before),after:hash(next),root,preexisting:saved!==null}
  if(raw(ctx,registry)!==before||raw(ctx,savedRoot)!==saved||!set(ctx,receipt,proof,true))fail('登记期间发生变化')
  try{
   if(saved===null&&!set(ctx,savedRoot,root,true))fail('根登记已变化')
   if(raw(ctx,registry)!==before)fail('管理登记已变化')
   if(added.length)set(ctx,registry,next)
   if(raw(ctx,registry)!==next||raw(ctx,savedRoot)!==root||!developmentCheck(ctx).ok)fail('登记回读失败')
   return {added:added.length,verified:report.passed}
  }catch(e){undo(ctx,proof);throw e}
 })
}
