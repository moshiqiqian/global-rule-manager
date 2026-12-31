import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {crc32} from 'node:zlib'

const root=process.env.KEEPER_PACKAGE||fileURLToPath(new URL('../../',import.meta.url))
const keeper=path.resolve(root,'scripts/keeper.mjs')
const hash=b=>createHash('sha256').update(b).digest('hex')
const source=[
 ['codex/开发/中文.txt','独立甲，春。\r\n'],
 ['codex/测试/样本 二.md','独立乙，夏。\n'],
 ['AI管家/外部资料/中文.txt','独立丙，秋。']
].map(([name,body])=>({name,data:Buffer.from(body)}))
const diagnostics=(t,x)=>t.diagnostic(JSON.stringify(x))
const digests=rows=>rows.map(({name,data})=>[name,hash(data)]).sort()
const skip=process.platform!=='win32'?'需 Windows PowerShell 5.1 和本机 CLR，其他平台不能作实证':false
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b}
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
const cat=Buffer.concat

// 手工写单卷 STORE 档，中央和本地独立指定位。无共享读取器和归档生成器。
function ordinary(rows){
 const blocks=[],central=[]
 let offset=0
 for(const {name,data,local=0x800,index=0x800} of rows){
  const raw=Buffer.from(name,'utf8')
  const common=flag=>[u16(20),u16(flag),u16(0),u16(0),u16(33),u32(crc32(data)),
   u32(data.length),u32(data.length),u16(raw.length),u16(0)]
  const record=cat([u32(0x04034b50),...common(local),raw,data])
  blocks.push(record)
  central.push(cat([u32(0x02014b50),u16(20),...common(index),u16(0),u16(0),u16(0),u32(0),u32(offset),raw]))
  offset+=record.length
 }
 const dir=cat(central)
 return cat([...blocks,dir,u32(0x06054b50),u32(0),u16(rows.length),u16(rows.length),u32(dir.length),u32(offset),u16(0)])
}

// 只核这组无扩展、无描述符、无注释的两类合成 ZIP，逐字节比对两头与实件。
function audit(t,label,bytes,expected){
 const end=bytes.length-22,start=bytes.readUInt32LE(end+16)
 assert.equal(bytes.readUInt32LE(end),0x06054b50)
 assert.equal(bytes.readUInt16LE(end+10),expected.length)
 assert.equal(start+bytes.readUInt32LE(end+12),end)
 const proof=[]
 let pos=start,local=0
 for(const row of expected){
  const raw=Buffer.from(row.name)
  assert.equal(bytes.readUInt32LE(pos),0x02014b50)
  assert.equal(bytes.readUInt32LE(pos+42),local)
  assert.equal(bytes.readUInt32LE(local),0x04034b50)
  const pair=[]
  for(const [off,prefix,flagOffset,nameOffset,crcOffset,flag] of [
   [local,30,6,26,14,row.local??0x800],[pos,46,8,28,16,row.index??0x800]]){
   const size=bytes.readUInt16LE(off+nameOffset)
   const headerName=bytes.subarray(off+prefix,off+prefix+size)
   assert.deepEqual(headerName,raw)
   assert.equal(bytes.readUInt16LE(off+flagOffset),flag)
   assert.equal(bytes.readUInt16LE(off+flagOffset+2),0)
   assert.equal(bytes.readUInt16LE(off+nameOffset+2),0)
   assert.equal(bytes.readUInt32LE(off+crcOffset),crc32(row.data))
   assert.equal(bytes.readUInt32LE(off+crcOffset+4),row.data.length)
   assert.equal(bytes.readUInt32LE(off+crcOffset+8),row.data.length)
   pair.push({flag,hex:headerName.toString('hex')})
  }
  const first=local+30+raw.length
  assert.equal(hash(bytes.subarray(first,first+row.data.length)),hash(row.data))
  local=first+row.data.length
  pos+=46+raw.length
  proof.push({name:row.name,local:pair[0],central:pair[1],sha256:hash(row.data)})
 }
 assert.equal(local,start)
 assert.equal(pos,end)
 diagnostics(t,{label,zip:hash(bytes),headers:proof})
}
function tree(folder){
 const list=[]
 function walk(dir){
  if(!fs.existsSync(dir))return
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
   const file=path.join(dir,e.name)
   assert.ok(!e.isSymbolicLink()&&(e.isFile()||e.isDirectory()))
   if(e.isDirectory())walk(file)
   else list.push([path.relative(folder,file).split(path.sep).join('/'),hash(fs.readFileSync(file))])
  }
 }
 walk(folder)
 return list.sort()
}
function fixture(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'keeper-zip-'))
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 const sys=process.env.SystemRoot
 assert.ok(path.isAbsolute(sys)&&fs.existsSync(keeper),'缺 Windows 系统根或隔离包入口')
 const shell=path.join(sys,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const isolated=tag=>{
  const home=path.join(base,tag)
  fs.mkdirSync(home)
  const env={HOME:home,USERPROFILE:home,APPDATA:path.join(home,'app'),LOCALAPPDATA:path.join(home,'local'),
   CODEX_HOME:path.join(home,'.codex'),TEMP:home,TMP:home,SystemRoot:sys,windir:sys,PATH:home,
   PSModulePath:path.join(path.dirname(shell),'Modules')}
  function invoke(exe,args,label,extra={}){
   const r=spawnSync(exe,args,{encoding:'utf8',env:{...env,...extra},cwd:home,windowsHide:true,timeout:30000,maxBuffer:4*1024*1024})
   assert.equal(r.status,0,label+' 失败，退出 '+r.status+'，诊断摘要 '+hash(r.stderr??r.error?.code??''))
   try{return JSON.parse(r.stdout.replace(/^\uFEFF/,''))}catch{assert.fail(label+' 输出不是 JSON')}
  }
  function cli(...args){return invoke(process.execPath,['--no-warnings',keeper,...args],args[0])}
  function extract(from,to){
   const cmd=[
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '[IO.Compression.ZipFile]::ExtractToDirectory($env:ZIP_INPUT,$env:ZIP_DEST)',
    '[pscustomobject]@{edition=$PSVersionTable.PSEdition;ps=$PSVersionTable.PSVersion.ToString();clr=[Environment]::Version.ToString();codepage=[Text.Encoding]::Default.CodePage} | ConvertTo-Json -Compress'
   ].join(';')
   const run=invoke(shell,['-NoLogo','-NoProfile','-NonInteractive','-Command',cmd],'PowerShell 解压',{ZIP_INPUT:from,ZIP_DEST:to})
   assert.equal(run.edition,'Desktop')
   assert.match(run.ps,/^5\.1\./)
   diagnostics(t,{...run,node:process.version,os:os.release(),arch:process.arch,encoding:'ZipFile.ExtractToDirectory(string,string)'})
  }
  return {cli,extract,home}
 }
 return {base,isolated}
}

function restore(t,f,label,file,inputType,rows,bad=[]){
 const {cli,home}=f.isolated('用户-'+label)
 const target=path.join(home,'新位置')
 const initial=hash(fs.readFileSync(file))
 const args=['recover','--offline-codex','--parent',target,'--file',file]
 const before=tree(home)
 const v=cli('verify','--file',file)
 assert.equal(v.inputType,inputType)
 assert.equal(v.ok,true)
 assert.equal(v.items,rows.length)
 assert.equal(v.complete,false)
 assert.equal(v.taskComplete,false)
 assert.equal(v.executionVerified,false)
 const preview=cli(...args)
 assert.equal(preview.source,v.version)
 assert.equal(preview.conflicts.length,0)
 assert.match(preview.token,/^[a-f0-9]{64}$/)
 assert.equal(fs.existsSync(target),false)
 assert.deepEqual(tree(home),before)
 for(const r of [v,preview]){
  assert.equal(r.skipped.length,bad.length)
  assert.deepEqual(r.archiveIssues.map(x=>x.index),bad)
  assert.ok(r.archiveIssues.every(x=>typeof x.reason==='string'&&x.reason.length))
 }
 const write=cli(...args,'--apply','--expect',preview.token)
 assert.equal(write.result.scheduled,false)
 assert.equal(write.result.permissionsGranted,false)
 assert.equal(write.applied.length,preview.write.length)
 const after=tree(target)
 assert.deepEqual(after,digests(rows))
 const restarted=cli(...args)
 assert.equal(restarted.write.length,0)
 assert.equal(restarted.conflicts.length,0)
 assert.equal(restarted.source,v.version)
 assert.deepEqual(restarted.archiveIssues,preview.archiveIssues)
 assert.deepEqual(tree(target),after)
 assert.equal(hash(fs.readFileSync(file)),initial)
 diagnostics(t,{label,inputType,zip:initial,version:v.version,issues:preview.archiveIssues,
  count:v.items,previewZeroWrite:true,applyWrites:write.applied.length,after,restartWrites:restarted.write.length})
 return v.version
}

test('原生默认解压、普通中文 ZIP、实际 prepare 材料包双头字节和内层定位、预演与重启',{skip},t=>{
 const f=fixture(t)
 const {cli,extract}=f.isolated('源用户')
 const dir=path.join(f.base,'源文件')
 for(const row of source){
  const out=path.join(dir,row.name)
  fs.mkdirSync(path.dirname(out),{recursive:true})
  fs.writeFileSync(out,row.data,{flag:'wx'})
 }
 const plain=path.join(f.base,'普通中文.zip')
 const bytes=ordinary(source)
 fs.writeFileSync(plain,bytes,{flag:'wx'})
 audit(t,'ordinary',bytes,source)
 const normal=path.join(f.base,'无编码普通解压')
 extract(plain,normal)
 assert.deepEqual(tree(normal),digests(source))
 diagnostics(t,{defaultExtraction:tree(normal)})
 const a=restore(t,f,'普通',plain,'ordinary-zip',source)
 const output=path.join(f.base,'程序输出')
 const result=cli('prepare','--from',dir,'--output',output)
 assert.equal(result.items,3)
 assert.equal(result.skipped.length,0)
 assert.match(result.version,/^[a-f0-9]{64}$/)
 const filename='materials-'+result.version+'.zip'
 assert.deepEqual(fs.readdirSync(output),[filename])
 const zip=path.join(output,filename)
 assert.ok(path.relative(result.file,zip)==='')
 const archive=fs.readFileSync(zip)
 assert.equal(hash(archive),result.sha256)
 const expanded=path.join(f.base,'无编码专用解压')
 extract(zip,expanded)
 assert.deepEqual(fs.readdirSync(expanded).sort(),['manifest.json','snapshot.json'])
 const outer=['snapshot.json','manifest.json'].map(name=>({name,data:fs.readFileSync(path.join(expanded,name)),local:0,index:0}))
 audit(t,'materials',archive,outer)
 const [snapshot,manifest]=outer.map(x=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(x.data)))
 assert.deepEqual(manifest,{format:'keeper-offline',version:1,sha256:hash(outer[0].data),size:outer[0].data.length})
 assert.equal(snapshot.body.kind,'keeper-files')
 assert.equal(snapshot.body.version,1)
 assert.equal(hash(JSON.stringify(snapshot.body)),snapshot.sha256)
 assert.equal(snapshot.sha256,result.version)
 const inner=snapshot.body.materials.map(x=>{
  assert.ok(['workspace','external'].includes(x.area))
  const prefix=x.area==='workspace'?'codex/':'AI管家/外部资料/'
  const name=prefix+x.file,data=Buffer.from(x.data,'base64')
  assert.equal(hash(data),x.sha256)
  return {name,data}
 })
 assert.deepEqual(digests(inner),digests(source))
 diagnostics(t,{outer:tree(expanded),inner:digests(inner)})
 const b=restore(t,f,'专用',zip,'zip',source)
 assert.equal(b,result.version)
 assert.equal(a,b)
 assert.deepEqual(tree(dir),digests(source))
})

test('普通 ZIP 选根不放开嵌套分域，保留工作区和已选摘录',{skip},t=>{
 const f=fixture(t),{cli,home}=f.isolated('仅校验')
 const file=path.join(f.base,'选择.zip')
 const scope='存量/AI管家/对话完整记录/codex'
 fs.writeFileSync(file,ordinary([source[0],
  {name:'存量/手册.txt',data:Buffer.from('选定摘录')},
  {name:scope+'/空.txt',data:Buffer.alloc(0)}]))
 const before=tree(home)
 const result=cli('verify','--file',file,'--include','history=存量')
 assert.equal(result.inputType,'ordinary-zip')
 assert.equal(result.items,2)
 assert.deepEqual(result.archiveIssues,[{index:2,reason:'分域资料不作普通来源'}])
 assert.deepEqual(tree(home),before)
})
for(const [label,flags] of [['双头无标',{local:0,index:0}],['本地无标',{local:0}],['中央无标',{index:0}],['原名重复',null]]){
 test('普通中文 ZIP 仅隔离受影响成员，保留唯一独立件 '+label,{skip},t=>{
  const f=fixture(t)
  const rows=source.map((x,i)=>i===1?x:flags?{...x,...flags}:{...x,name:source[0].name})
  const file=path.join(f.base,label+'.zip')
  const bytes=ordinary(rows)
  fs.writeFileSync(file,bytes,{flag:'wx'})
  audit(t,label,bytes,rows)
  restore(t,f,label,file,'ordinary-zip',[source[1]],[0,2])
 })
}
