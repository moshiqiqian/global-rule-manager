// Isolated Orca responses. All writes below are to the disposable test profile.
const fs=require('node:fs'),path=require('node:path')
module.exports=(args,pages,base)=>{
 const file=path.join(process.env.HOME,'mock-state.json')
 const state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{folders:[],chats:{},calls:0}
 const save=()=>fs.writeFileSync(file,JSON.stringify(state))
 const {worktrees}=pages['worktree list'],{projects}=pages['project list'],{setups}=pages['project setups --host local']
 for(const [ix,dir] of [path.join(process.env.HOME,'other','开发'),...state.folders].entries()){
  const displayName=path.basename(dir),repoId='folder'+ix
  const common={hostId:'local',repoId,projectId:'repo:'+repoId,path:dir}
  projects.push({id:common.projectId,displayName,sourceRepoIds:[repoId],kind:'folder'})
  setups.push({...common,id:'s'+ix,setupState:'ready',kind:'folder'})
  worktrees.push({...common,displayName,id:'actual-'+ix,instanceId:'instance'+ix,projectHostSetupId:'s'+ix,
   isArchived:false,isMainWorktree:true})
 }
 const option=k=>args[args.indexOf('--'+k)+1]
 const cmd=args.slice(0,2).join(' ')
 if(!args.includes('--environment'))return
 if(option('environment')!=='local')throw Error('outside')
 if(cmd==='orchestration inbox')process.exit(78)
 if(cmd==='repo add'){
  const dir=option('path')
  if(option('kind')!=='folder'||path.dirname(dir)!==path.dirname(base)||state.folders.includes(dir))process.exit(78)
  state.folders.push(dir);save()
  return {}
 }
 const select=option('worktree')??''
 const w=worktrees.find(x=>'path:'+x.path===(cmd==='repo show'?option('repo'):select)||'id:'+x.id===select)
 if(cmd==='repo show')return {repo:{path:w.path,id:w.repoId,kind:'folder',displayName:w.displayName}}
 if(cmd==='worktree show')return {worktree:w}
 const current=pages['agent show orca_session_id:demo-host'].places[0]
 if(cmd==='agent list'){
  if(!w||w.id==='actual-0')process.exit(78)
  if(process.env.CLAIMED&&process.env.ARRIVAL===w.displayName&&!state.chats[w.id]){
   const id='concurrent-'+w.id
   state.chats[w.id]={orcaSessionId:id,unmounted:true}
   const db=new (require('node:sqlite').DatabaseSync)(path.join(process.env.ORCA_USER_DATA_PATH,'agent-session-domain.db'))
   db.prepare('INSERT INTO agent_session_records VALUES (?,?)').run(id,JSON.stringify({
    schemaVersion:2,sessionId:id,provider:current.agent,location:{executionHostId:'local',workspaceId:w.id},
    providerHandleChain:[{handle:{transport:'acp',agent:current.agent}}]}))
   db.close()
   save()
  }
  const a=w.path===base?current:state.chats[w.id]
  return {agents:a&&!a.unmounted?[a]:[],truncated:!!process.env.TRUNCATED,hostScope:{hostIds:['local'],omittedHostIds:[]}}
 }
 if(cmd==='agent show'){
  const id=args[2].slice('orca_session_id:'.length)
  const p=id==='demo-host'?current:Object.values(state.chats).find(a=>a.orcaSessionId===id)
  return {kind:'chat',orcaSessionId:id,places:p?.unmounted?[]:[p]}
 }
 if(cmd==='agent launch'){
  if(!w||w.id==='actual-0'||option('agent')!==process.env.MOCK_TOOL||option('surface')!=='chat'||
   args.includes('--prompt')||args.includes('--focus')||state.chats[w.id])process.exit(78)
  state.calls++
  const bad=process.env.BAD_CHAT===w.displayName
  const p={...current,worktreeId:w.id,orcaSessionId:'new-'+w.id,kind:bad?'terminal':'chat'}
  if(!bad){
   const db=new (require('node:sqlite').DatabaseSync)(path.join(process.env.ORCA_USER_DATA_PATH,'agent-session-domain.db'))
   db.prepare('INSERT INTO agent_session_records VALUES (?,?)').run(p.orcaSessionId,JSON.stringify({
    schemaVersion:2,sessionId:p.orcaSessionId,provider:p.agent,location:{executionHostId:'local',workspaceId:w.id},
    providerHandleChain:[{handle:{transport:'acp',agent:p.agent,nativeId:'native-'+w.id}}]}))
   db.close()
   p.unmounted=!!process.env.DETACHED
  }
  state.chats[w.id]=p;save()
  if(process.env.LOST===w.displayName)throw Error('lost response')
  return {outcome:p.unmounted?{kind:'structured',sessionId:p.orcaSessionId,handle:{agent:p.agent}}:p}
 }
 throw Error('unexpected native action')
}
