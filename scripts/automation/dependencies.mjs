import fs from 'node:fs'
import path from 'node:path'
import {check} from '../transfer/snapshot.mjs'
export function dependencies(center,extra){
 const read=name=>{
  const f=path.join(center,'global',name+'.json')
  return fs.existsSync(f)?JSON.parse(fs.readFileSync(f)):null
 }
 const raw=read('routes'),manager=read('management')
 const routes={schema:1,claude:[],quote:[],feishu:[]}
 for(const field of ['common','codex','management','session']){
  routes[field]=(raw?.[field]||[]).filter(x=>/^[A-Z]\d{2}$/.test(x)&&!/^Q|^F/.test(x))
 }
 return {routes:raw?routes:null,management:{role:'综合/综合',configured:!!manager,authorization:'待新机核实后单独授权'},
  calendar:extra?'使用补充排班':'无补充排班，使用 calendar.mjs 内置日历，未知年度待核'}
}
export function requiredSchedule(id,center){
 const file=path.join(center,'state/transfer/tasks/schedule.json')
 if(!fs.existsSync(file))return null
 const matches=JSON.parse(fs.readFileSync(file)).filter(r=>r.id===id)
 check(matches.length===1,'缺少唯一迁移计划')
 const r=matches[0]
 check(r.time&&r.time.split(',').every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))&&
  ['Asia/Shanghai','China Standard Time','UTC+08:00'].includes(r.timezone)&&!r.issues?.length,'迁移计划待核')
 return r.time
}
