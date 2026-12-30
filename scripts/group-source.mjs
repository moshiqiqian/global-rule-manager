import {main,parse,paths} from './engine/core.mjs'
import {editSource} from './memory/source-edit.mjs'

main(import.meta.url,()=>editSource(paths(),parse(process.argv.slice(2),
 ['apply','prune','revoke'],['group','rollback','expect','analysis'])))
