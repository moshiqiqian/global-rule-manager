import {ensure} from '../engine/roots.mjs'
import {projects} from './snapshot.mjs'
export const label=x=>x.project+'/'+x.name
export function checkPeople(list){
 ensure(Array.isArray(list)&&new Set(list.map(label)).size===list.length&&
  new Set(list.map(x=>x.key)).size===list.length&&new Set(list.map(x=>x.id)).size===list.length,'重复身份')
 const set=new Set(list.map(label))
 ensure(set.has('综合/综合'),'缺综合主管')
 for(const r of list){
  const local=['开发','质检','测试'].includes(r.project)&&!set.has('综合/'+r.project)
  const lead=local&&r.project===r.name
  const pair=!lead&&{开发:'质检',质检:'开发'}[r.project]
  const manager=local?(lead?'综合/综合':r.project+'/'+r.project):'综合/'+(['杂活','综合'].includes(r.project)?'综合':r.project)
  ensure([...projects,'调度'].includes(r.project)&&(r.project!=='调度'||(!r.group&&r.nonBusiness===true&&['临时执行','独立核验','新增成员'].includes(r.duty)))&&(r.project!=='综合'||['综合','开发','质检','测试','调度'].includes(r.name))&&(!pair||set.has(pair+'/'+r.name))&&
   (r.pair??null)===(pair?pair+'/'+r.name:null)&&set.has(manager)&&manager===r.manager&&
   (!r.group||r.group===((pair||lead&&r.project!=='测试')?'开发与质检':r.project))&&
   !/[\\/:]|子代理|核验身份|已解散|历史|飞书/.test(r.name)&&r.name!=='报价','迁移身份范围不符')
 }
}
