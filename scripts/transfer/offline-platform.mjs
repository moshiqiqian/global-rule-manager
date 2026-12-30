import {ensure,sha} from '../engine/roots.mjs'

// Caller supplies a trusted, installed adapter. Package data never names executable modules.
export const format=1
export function capability(load,platform,operation){
 let adapter
 try{adapter=load()}catch{throw Error('平台加载失败，保留资料待核')}
 ensure(adapter?.platform===platform&&adapter.version===format&&typeof adapter[operation]==='function','平台版本或能力不可用')
 return adapter[operation].bind(adapter)
}
export function exchange(data,from,to,approval){
 ensure(from.platform&&to.platform&&from.key&&to.key&&from.group&&to.group,'缺平台或用户范围')
 ensure(approval?.active===true&&approval.scope==='file'&&['platform','key','group'].every(k=>
  approval.from?.[k]===from[k]&&approval.to?.[k]===to[k])&&
  data.file&&approval.file===data.file&&approval.digest===sha(data.bytes),'未获指定文件共享授权')
 return Buffer.from(data.bytes)
}
