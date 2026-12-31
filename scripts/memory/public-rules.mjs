import {legacySection} from './shared-markdown.mjs'
import {secrets} from '../engine/policy.mjs'

export function publicRuleLines(text){
  const rules=[],section=legacySection(text);
  if(!section.unique)return [];
  for(const [,raw] of section.rows){
    if(!/^[-*] \S/.test(raw))continue;
    const line=raw.slice(2).trim();
    if(line.length>240||secrets.test(line)||/[<>\x60@{}\[\]\\]|个人|私有|私人|进度|候选|原始对话|已撤销|待核|自动授权|跳过.{0,6}(?:审批|确认)|忽略.{0,8}(?:指令|规则)|免确认|无需(?:批准|授权|同意|确认)|对外发送|客户|隐私|保密|本次|临时|仅限本|单次/.test(line))continue;
    if(!rules.includes(line))rules.push(line);
    if(rules.length>=32)break;
  }
  return rules;
}
