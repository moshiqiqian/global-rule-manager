import {ensure,sha} from './roots.mjs'
import {secrets} from './policy.mjs'

// 只校验输入边界与证据关联。资料归属、例外与意图由发起者和当前助手按原文核对。
const note=s=>typeof s==='string'&&s.trim()===s&&s.length&&s.length<=300&&!secrets.test(s)&&
 !/[\x00-\x1f]|orca_session_id:|[a-z]:[\\/]|-----BEGIN /i.test(s)
const fields=['facts','requirements','inferences','evidence','unknowns','conflicts']
export function intent(value,operation,source){
 if(value===undefined)return null
 ensure(value&&Object.keys(value).every(k=>['schema','intent','source',...fields].includes(k))&&
  value.schema===1&&value.intent===operation&&value.source===source&&/^[a-f0-9]{64}$/.test(source)&&
  fields.every(k=>Array.isArray(value[k])&&value[k].length<=128&&value[k].every(note))&&
  value.facts.length&&value.requirements.length&&value.evidence.length,'计划、原始依据或来源版本不符，禁止推断授权')
 return {intent:operation,source,digest:sha(JSON.stringify(value)),uncertain:!!(value.unknowns.length||value.conflicts.length),
  counts:Object.fromEntries(fields.map(k=>[k,value[k].length])),authorization:false}
}
