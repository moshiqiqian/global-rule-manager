// Explicit local entry. Do not import keeper or resolve a global layout here.
import {pair,inspect} from './engine/codex-local.mjs'
import {ensure} from './engine/roots.mjs'

function options(args){
 const o={}
 for(let i=0;i<args.length;i+=2){
  const k=args[i],v=args[i+1]
  ensure(['--workspace','--manager','--expect'].includes(k)&&!Object.hasOwn(o,k)&&v&&!v.startsWith('--'),'参数缺少、重复或不支持')
  o[k]=v
 }
 return o
}
try{
 const o=options(process.argv.slice(2))
 const roots=pair(o['--workspace'],o['--manager'])
 const result=inspect(roots,o['--expect'])
 console.log(JSON.stringify(result,null,2))
}catch(e){
 console.error(JSON.stringify({status:'pending',reason:e.code||(/^[\p{Script=Han}a-zA-Z ，、。]+$/u.test(e.message)?e.message:'请核本机根、入口及身份')}))
 process.exitCode=1
}
