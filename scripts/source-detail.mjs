import {paths,main,parse,fail} from './engine/core.mjs'
import {binding,identify} from './init-session.mjs'
import {hostThread} from './catalog/access.mjs'
import {sourceDetail} from './memory/group-source.mjs'

main(import.meta.url,()=>{
 const ctx=paths(),session=hostThread(ctx)
 if(!session)fail('须由已绑定的当前对话读取')
 const {group,id,version}=parse(undefined,[],['group','id','version'])
 return sourceDetail(ctx,binding(ctx,identify(ctx,{platform:'codex',session})),group,id,version)
})
