import fs from 'node:fs'
import path from 'node:path'
export function workspaceHome(home){
 const desktop=path.join(home,'Desktop'),root=path.join(desktop,'工作区与记忆管家')
 const marker=path.join(root,'生效.json')
 if(!fs.existsSync(marker))return desktop
 if(fs.lstatSync(root).isSymbolicLink()||JSON.parse(fs.readFileSync(marker)).schema!==1)throw Error('管理目录未经核实')
 return root
}
