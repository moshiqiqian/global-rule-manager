import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {pack} from '../../scripts/transfer/offline-zip.mjs'
import {sha} from '../../scripts/engine/roots.mjs'

const entry=fileURLToPath(new URL('../../scripts/keeper.mjs',import.meta.url))
function sample(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sources-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const guard=path.join(dir,'probe.cjs')
 fs.writeFileSync(guard,[
  "const fs=require('node:fs'),p=require('node:path'),b=process.env.BLOCK",
  "for(const k of ['existsSync','accessSync','readFileSync','openSync','lstatSync','realpathSync','readdirSync','statSync','opendirSync']){",
  " const wrap=fn=>function(x,...a){if(typeof x==='string'&&b){const d=p.relative(b,p.resolve(x));if(!d||(!p.isAbsolute(d)&&!d.startsWith('..'+p.sep)&&d!=='..')){process.stderr.write('target '+k);process.exit(79)}}return fn.call(this,x,...a)}",
  " const fn=fs[k];fs[k]=wrap(fn);if(fn.native)fs[k].native=wrap(fn.native)",
  "}",
  "for(const k of ['appendFileSync','writeFileSync','mkdirSync','linkSync','unlinkSync','renameSync'])fs[k]=()=>process.exit(80)",
  "require('node:module').syncBuiltinESMExports()"
 ].join('\n'))
 function run(block,ok,...args){
  const env={SystemRoot:process.env.SystemRoot,USERPROFILE:dir,HOME:dir,APPDATA:dir,LOCALAPPDATA:dir,CODEX_HOME:dir,TEMP:dir,TMP:dir,BLOCK:block}
  const r=spawnSync(process.execPath,['--no-warnings','--require',guard,entry,...args],{cwd:dir,env,encoding:'utf8'})
  assert.equal(r.status,ok?0:1,r.stderr)
  const data=ok?JSON.parse(r.stdout):null
  t.diagnostic(JSON.stringify({args:args.map(x=>x.replace(dir,'ROOT')),exit:r.status,targetCalls:0,
   items:data?.items??data?.files,reason:r.stderr.trim()}))
  if(!ok)assert.equal(r.stdout,'')
  return data
 }
 return {dir,run}
}
const put=(file,data)=>{
 fs.mkdirSync(path.dirname(file),{recursive:true})
 fs.writeFileSync(file,data,{flag:'wx'})
}

test('旧资料命令分流前核实唯一输入，普通快照、包和目录的受限目标零访问',t=>{
 const {dir,run}=sample(t),src=path.join(dir,'AI管家/对话完整记录/codex')
 const plain=path.join(dir,'one.json'),archive=path.join(dir,'one.zip')
 const b={schema:1,product:'工作区与记忆管家',time:'2030-02-01T00:00:00.000Z',missing:[],skipped:[],sessions:[],items:[]}
 const snapshot=body=>({body,sha256:sha(JSON.stringify(body))})
 put(plain,JSON.stringify(snapshot(b)))
 put(archive,pack(snapshot({...b,offline:1,source:'codex-desktop',core:1,adapter:'codex/1',extras:[],history:[],
  sessions:[{name:'综合',project:'综合',key:'a'.repeat(20),id:'synthetic',manager:'综合/综合'}]})))
 for(const flags of [[],['--file']]){
  assert.equal(run(src,true,'verify',...flags,plain).files,0)
  assert.equal(run(src,true,'verify',...flags,archive).items,0)
  for(const f of [src,path.join(src,'empty.json'),path.join(src,'empty.zip')])run(src,false,'verify',...flags,f)
 }
 for(const args of [['verify',plain,'--file',archive],['verify','--file',plain,'--file',plain],
  ['verify','--file',plain,'extra'],['verify','--file'],['verify','--include','history=资料'],
  ['prepare','--from',plain,'--from',plain]])run(dir,false,...args)
 const other=path.join(dir,'output')
 for(const args of [['prepare','--from',src,'--output',other],['recover','--file',src,'--parent',other],
  ['init','--file',src,'--parent',other],['handover','--file',path.join(src,'test.zip'),'--parent',other]])run(src,false,...args)
})

test('旧目录的选根、拼接和子树逐层检查，普通摘录与 Codex 工作区保持可读',t=>{
 const {dir,run}=sample(t),src=path.join(dir,'存量'),item='资料/AI管家/对话完整记录/codex'
 const target=path.join(src,item)
 fs.mkdirSync(target,{recursive:true})
 put(path.join(src,'codex/演示/说明.md'),'sample')
 put(path.join(src,'摘录/备忘.txt'),'sample')
 assert.equal(run(target,true,'verify',src).items,1)
 for(const selected of [item,item+'/更深',item.toUpperCase()]){
  run(target,false,'verify','--file',src,'--include','history='+selected)
  run(target,false,'prepare','--from',src,'--include','history='+selected,'--output',path.join(dir,'out'))
 }
 assert.equal(run(target,true,'verify','--file',src,'--include','history=资料').items,1)
 assert.equal(run(target,true,'verify','--file',src,'--include','history=摘录').items,2)
 run(target,false,'verify',path.dirname(target))
})
