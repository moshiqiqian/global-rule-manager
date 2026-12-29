// 只登记由对话维护的外置原件。编号和范围由已有路由核验，文件名不能创建绑定。
export const externalRoot='外置记忆';
const sources=Object.freeze({
  Q01:['报价','报价规则'],Q02:['报价','报价注意事项'],
  D01:['开发与质检','开发与质检规则'],D02:['开发与质检','开发与质检注意事项']
});
export const externalFolders=[...new Set(Object.values(sources).map(([group])=>externalRoot+'/'+group))];
export function externalDoc(id){
  if(!Object.hasOwn(sources,id))throw Error('未知的外置记忆编号');
  const [group,name]=sources[id],rel=externalRoot+'/'+group+'/'+name+'.md';
  return {id,name,locator:'center:'+rel};
}
export const externalGroups=externalFolders.map(folder=>({
  folder,docs:Object.keys(sources).map(externalDoc).filter(d=>d.locator.startsWith('center:'+folder+'/'))
}));
export function externalLink(id){
  const {name,locator}=externalDoc(id);
  return '['+name+'](../'+locator.slice('center:'.length)+')';
}
