import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../../',import.meta.url))
const item=(id,kind,effect='none',risk='low')=>({id,kind,effect,risk,reason:'按本次修改的直接影响判断'})
const fix={...item('fix','fix','behavior'),bounded:true,reproducible:true,reversible:true}
function lab(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grade-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const env={...process.env,HOME:dir,USERPROFILE:dir,APPDATA:dir,LOCALAPPDATA:dir,CODEX_HOME:path.join(dir,'.codex')}
 for(const k of ['ORCA_AGENT_SESSION_ID','CODEX_THREAD_ID','OPENCODE_SESSION_ID'])delete env[k]
 const run=args=>spawnSync(process.execPath,['--no-warnings',...args],{env,cwd:root,encoding:'utf8'})
 const file=path.join(dir,'review.json')
 function ask(changes,args=[]){
  const b=JSON.stringify({schema:1,order:'local',requester:'开发',complex:false,simple:true,steps:[],changes})
  fs.writeFileSync(file,b)
  const out=run(['scripts/keeper.mjs','coordinate','--file',file,...args])
  assert.deepEqual(fs.readdirSync(dir),['review.json'])
  assert.equal(fs.readFileSync(file,'utf8'),b)
  return out
 }
 return {run,ask}
}

test('实际 coordinate 直答按影响分级，文字未读待核，小修只需四项记录',t=>{
 const {ask}=lab(t)
 const changes=[item('word','text'),fix,item('new','feature','behavior','normal'),item('base','core')]
 const a=ask(changes)
 assert.equal(a.status,0,a.stderr)
 const v=JSON.parse(a.stdout)
 assert.equal(v.changed,false)
 assert.equal(v.closed,false)
 assert.equal(v.acceptedByHost,false)
 assert.deepEqual(v.verification.map(r=>r.grade),['文字','局部小修','普通功能','完整独验'])
 assert.deepEqual(v.verification.map(r=>r.independent),[false,true,true,true])
 assert.equal(v.verification[0].pending,'生效待核')
 assert.deepEqual(v.verification[1].record,['版本','复现步骤','自测结果','独立结论'])
 assert.match(v.verification[2].steps.join(' '),/真实环境/)
 assert.match(v.verification[3].steps.join(' '),/回退/)
 assert.ok(v.verification.every(r=>!r.approved))
 assert.equal(ask(changes,['--apply','--expect','x']).status,1)
})

test('一行配置按后果判断，混合修改只提升实际关联部分',t=>{
 const {ask}=lab(t)
 const changes=[{...item('flag','text','permission'),affects:['fix']},fix,item('other','text'),
  item('run','text','execution'),item('private','text','data'),item('unknown','fix','unknown'),
  {...fix,id:'not-local',reversible:false}]
 const out=ask(changes)
 assert.equal(out.status,0,out.stderr)
 const rows=JSON.parse(out.stdout).verification
 assert.deepEqual(rows.map(x=>x.grade),['完整独验','完整独验','文字','普通功能','完整独验','普通功能','普通功能'])
 assert.equal(rows[1].source,'flag')
 assert.match(rows[5].pending,/缺证/)
 assert.equal(ask([fix,fix]).status,1)
 assert.equal(ask([{...fix,affects:['missing']},item('other','text')]).status,1)
})

test('空白项目实际模板给出四种分级，不登记派发',t=>{
 const {run}=lab(t)
 const out=run(['--input-type=module','-e',
  "import {starter} from './scripts/transfer/bootstrap.mjs';console.log(JSON.stringify(starter().body.items.filter(r=>r.name.startsWith('projects/'))))"])
 assert.equal(out.status,0,out.stderr)
 const projects=JSON.parse(out.stdout)
 assert.equal(projects.length,6)
 for(const p of projects){
  const text=Buffer.from(p.data,'base64').toString('utf8')
  for(const word of ['生效待核','同版快核','普通功能','完整独验'])assert.ok(text.includes(word),p.name+' '+word)
 }
})
