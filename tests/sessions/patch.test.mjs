import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {hash} from '../../scripts/engine/core.mjs'
import {pathToFileURL} from 'node:url'
test('15件正反向替换后读故障、原缺文件、外改和重试',async t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'patch-')),target=path.join(base,'target')
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 const files=[]
 for(let i=1;i<=15;i++){
  const file='scripts/f-'+String.fromCharCode(96+i)+'.mjs'
  const save=(dir,body)=>{
   const f=path.join(dir,file)
   fs.mkdirSync(path.dirname(f),{recursive:true})
   fs.writeFileSync(f,body)
   return hash(body).toUpperCase()
  }
  files.push({file,before:[2,13].includes(i)?null:save(target,'old'+i),after:save(path.join(base,'candidate'),'new'+i)})
 }
 const meta=JSON.stringify({target,files}),entry=path.join(base,'switch.mjs')
 fs.writeFileSync(path.join(base,'manifest.json'),meta)
 const code=fs.readFileSync(new URL('../../scripts/sessions/switch.mjs',import.meta.url),'utf8')
 fs.writeFileSync(entry,code.replace('../engine/claim.mjs',new URL('../../scripts/engine/claim.mjs',import.meta.url).href).replace('const pin=null',"const pin='"+hash(meta)+"'"))
 let seq=0
 async function run(mode,i,manual=false,dir=target,inject=()=>{}){
  const {argv}=process,read=fs.readFileSync,rename=fs.renameSync
  let fault
  const link=fs.linkSync
  fs.linkSync=(a,b)=>{inject('link',b);link(a,b);if(i&&b===path.join(target,files[i-1].file))fault=b}
  const unlink=fs.unlinkSync
  fs.unlinkSync=(p,...args)=>{
   unlink(p,...args)
   if(i&&p===path.join(target,files[i-1].file)){i=null;throw Error('EIO')}
  }
  fs.renameSync=(a,b)=>{
   inject('move',a)
   rename(a,b)
   if(mode==='rollback'&&[2,13].includes(i)&&a===path.join(target,files[i-1].file)){i=null;throw Error('EIO')}
  }
  fs.readFileSync=(p,...args)=>{
   if(fault&&fault===p){fault=null;i=null;if(manual)fs.writeFileSync(p,'manual');throw Error('EIO')}
   return read(p,...args)
  }
  process.argv=['node',entry,dir,mode,'--approved']
  try{await import(pathToFileURL(entry).href+'?v='+seq++)}
  finally{fs.linkSync=link;fs.unlinkSync=unlink;fs.readFileSync=read;fs.renameSync=rename;process.argv=argv}
 }
 const expect=key=>files.forEach(x=>{
  const f=path.join(target,x.file)
  assert.equal(fs.existsSync(f)?hash(fs.readFileSync(f)).toUpperCase():null,x[key])
 })
 await assert.rejects(run('check',0,false,base))
 for(const mode of ['apply','rollback']){
  for(const i of [2,4,13]){
   await assert.rejects(run(mode,i),/EIO/)
   expect(mode==='apply'?'before':'after')
  }
  for(const i of [4,2]){
   const goal=path.join(target,files[i-1].file)
   const action=i===2&&mode==='apply'?'link':'move'
   let hit=0
   await assert.rejects(run(mode,null,false,target,(op,f)=>{
    if(op===action&&goal===f&&!hit++){fs.writeFileSync(f,'manual')}
   }),/外改/)
   assert.equal(hit,1)
   assert.equal(fs.readFileSync(goal,'utf8'),'manual')
   if(i===2&&mode==='apply')fs.unlinkSync(goal)
   else fs.writeFileSync(goal,(mode==='apply'?'old':'new')+i)
   expect(mode==='apply'?'before':'after')
   console.log(mode,action,i,'manual preserved')
  }
  await run(mode)
  expect(mode==='apply'?'after':'before')
 }
 await assert.rejects(run('apply',4,true))
 assert.equal(fs.readFileSync(path.join(target,files[3].file),'utf8'),'manual')
 await assert.rejects(run('apply'))
})
