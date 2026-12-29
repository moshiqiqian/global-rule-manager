import {externalDoc,externalLink,externalRoot} from './external-paths.mjs';
// 共享关系只由已绑定的会话档案选择。改名、同名、同目录都不改变成员身份。
export const devScope='development-quality';
export const devDocs=['D01','D02'].map(externalDoc);
export const devIds=devDocs.map(d=>d.id);
export const devMember=b=>b.platform==='codex'&&b.scope==='general'&&
  ((b.label==='综合'&&b.sharedMemory===devScope)||!!b.groupRoles?.development);
export const devHint='开发和质检共用规则中心「'+externalRoot+'/开发与质检/」内的《开发与质检规则》和《开发与质检注意事项》。开发、修复或审查前按任务核对原件，修改前对比远端主分支，修改插件前按项目约定核对工作副本。';
export const devLinks=devIds.map(externalLink).join(' · ');
