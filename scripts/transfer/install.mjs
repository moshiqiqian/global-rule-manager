import fs from 'node:fs'
import path from 'node:path'
import {skill} from '../engine/core.mjs'
import {home,desktop,check} from './snapshot.mjs'
const target=path.join(desktop,'工作积累/skill/global-rule-manager')
const link=path.join(home,'.codex/skills/global-rule-manager')
if(!fs.existsSync(target)){
 const tmp=target+'.install-'+process.pid
 fs.mkdirSync(tmp,{recursive:true})
 for(const name of ['SKILL.md','README.md','agents','scripts','references','adapters']){
  fs.cpSync(path.join(skill,name),path.join(tmp,name),{recursive:true,filter:f=>!fs.lstatSync(f).isSymbolicLink()})
 }
 fs.renameSync(tmp,target)
}
check(fs.existsSync(path.join(target,'scripts/keeper.mjs')),'已有安装，请保留原目录并先核对版本')
fs.mkdirSync(path.dirname(link),{recursive:true})
if(!fs.existsSync(link))fs.symlinkSync(target,link,'junction')
check(fs.realpathSync(link)===fs.realpathSync(target),'已有入口指向其他位置')
console.log(path.join(link,'scripts/keeper.mjs'))
