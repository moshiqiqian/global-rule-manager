import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import {localRequest} from '../../scripts/engine/local-request.mjs'
import {pair} from '../../scripts/engine/codex-local.mjs'
import {publicRuleLines} from '../../scripts/memory/public-rules.mjs'

test('本人入口只提出同一环境的候选双根，异根不能拼入，旧布局不作候选',()=>{
 const base=path.resolve('isolated')
 const manager=path.join(base,'AI管家'),workspace=path.join(base,'codex')
 const installed=path.join(manager,'Skill','global-rule-manager','scripts','resolve-rules.mjs')
 const other=path.resolve('another')
 assert.deepEqual(localRequest(['--lessons'],installed,other),{workspace,manager})
 assert.equal(pair(workspace,manager).center,path.join(manager,'全局规则管理'))
 assert.throws(()=>pair(workspace,path.join(other,'AI管家')))
 assert.throws(()=>pair(workspace,null))
})

test('本人直读和已有发布调用使用同一可见条目过滤，禁止旧投影补文',()=>{
 const body=['## 私有','- 不分发','## 组内共享规则','- 保留核对依据','- 保留核对依据',
  '- 个人进度','<!--','- 仅草稿','-->','~~~','- 示例','~~~','## 其他','- 不取'].join('\n')
 assert.deepEqual(publicRuleLines(body),['保留核对依据'])
 assert.deepEqual(publicRuleLines(body+'\n## 组内共享规则\n- 不能选'),[])
})
