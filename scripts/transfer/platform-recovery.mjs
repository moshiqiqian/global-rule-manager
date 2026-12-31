import {ensure,sha} from '../engine/roots.mjs'
import {digest} from '../engine/codex-local.mjs'
import {demand,under} from '../engine/platform-scope.mjs'
import {source} from './platform-materials.mjs'
import {publish,state} from './offline-io.mjs'
import {planMaterials} from './recovery-plan.mjs'
import {remember,undo} from './recovery-undo.mjs'

// Never make a recovered name a project registration. Project files are staged
// under the current member except in a separately bounded, empty test workspace.
export function targets(s){
 return {workspace:s.sandbox?s.workspace:under(s.personal,'recovered/projects'),
  center:under(s.personal,'recovered/center'),tasks:under(s.tasks,'recovered/'+s.owner),
  history:under(s.records,'recovered'),external:under(s.personal,'recovered/unlinked')}
}
export function transfer(ctx,action,o,hook){
 const {scope:s,recheck}=ctx
 recheck()
 demand(s)
 const data=source(s,o)
 const {report,archiveId}=data
 const validate=()=>{
  recheck()
  demand(s)
  ensure(source(s,o).archiveId===archiveId,'提交前来源变化')
 }
 if(action==='verify'){validate();return report}
 const roots=targets(s),entries=[],watched=[],retained=[]
 function add(base,rel,b){
  const file=under(base,rel),before=state(file)
  ensure(!before||before.at(-1)===sha(b),'目标内容冲突')
  if(!before)entries.push([file,b])
  else watched.push([file,before])
 }
 let recovery
 if(action==='backup')add(s.backup,archiveId+'.zip',data.bytes)
 else{
  ensure(action==='restore'||action==='undo','无此资料操作')
  recovery=planMaterials(data.snapshot,roots,null,add,watched,retained)
 }
 const version=digest([s.version,archiveId,roots])
 const token=digest([action,version,watched,entries.map(([file,b])=>[file,sha(b)])])
 const journal=under(s.personal,'receipts')
 const plan={roots,recovery,source:version,token,write:entries.map(([p])=>p),references:[],conflicts:[]}
 const guard=()=>{
  demand(s)
  for(const [p,x] of watched)ensure(digest(state(p))===digest(x),'已有内容变化，保留原件')
 }
 if(action==='undo'){
  validate();guard()
  ensure(o.receipt&&(!o.apply||o.expect),'回退需原回执和本次预演')
  return undo(null,plan,o.receipt,o.apply?o.expect:null,()=>demand(s),journal,validate)
 }
 const view={...report,token,roots:recovery?roots:undefined,mapping:recovery?.mapping,
  pending:recovery?.awaiting,unresolved:recovery?.unresolved,retained,
  write:plan.write,applied:0,receipt:null}
 validate();guard()
 if(!o.apply)return view
 ensure(o.expect===token,'预演、目标或来源已变化')
 if(entries.length)publish(entries,guard,(stage,file)=>{
  hook?.(stage,file)
  // A revoked member must not publish the next file even if the batch was
  // originally authorized. The final check still protects the last write.
  if(stage==='before'){recheck();demand(s)}
 },[],()=>{},made=>{
  guard();validate()
  if(recovery)view.receipt=remember(null,plan,made,journal)
 })
 return {...view,applied:entries.length}
}
