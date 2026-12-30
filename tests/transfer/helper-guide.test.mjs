import test from 'node:test'
import assert from 'node:assert/strict'
import { helperGuide, helperExamples } from '../../scripts/transfer/helper-guide.mjs'

const projects = {
  综合: '最终验收与汇报', 开发: '独立文件', 质检: '独立设计方法',
  测试: '实测和模拟', 杂活: '独立事务', 调度: '并发台账'
}

for (const [project, duty] of Object.entries(projects)) {
  test(project + '初始化指引包含职责、分工和清理限制', () => {
    const guide = helperGuide(project)
    assert.equal(guide, helperGuide(project))
    const [title, role] = guide.split('\n\n')
    assert.equal(title, '## 临时助手（' + project + '）')
    assert.ok(role.includes(duty))
    for (const term of [
      '不强制配对', '不入固定名册', '不取得业务资格', '唯一合并', '同版独检',
      '不得自验放行', 'local 调度', '唯一直属', '不得递归派生',
      '执行并发最多 4', '默认保留最多 4', '开发先用 2', '余 2 弹性共享', '预留、创建中、运行、待核在途',
      '去重计数', '超限排队，紧急先行', '重启先核原号', '只释放执行位','先复用','最久闲置','原单项目全部','一次唤醒综合',
      '依赖交清且无在途', '独占', '完整工作区、实例和原生会话号唯一匹配',
      '无子会话、无竞争生子', '单删回查', '保留待清理', '失败先核回执',
      'Orca 1.4.318', 'OpenCode 2.3.2', '禁止用作探测', '固定岗', '交付物'
    ]) assert.ok(guide.includes(term), term)
  })
}

test('拒绝未知、近似和非字符串项目，避免误用职责', () => {
  for (const value of ['开发 ', '调度/开发', 'constructor', '__proto__', '', null, undefined, ['综合']]) {
    assert.throws(() => helperGuide(value), RangeError)
  }
})

test('示例可独立展示且不可改写', () => {
  assert.ok(Array.isArray(helperExamples))
  assert.ok(helperExamples.every(x => typeof x === 'string' && x.trim()))
  assert.throws(() => helperExamples.push('改写'), TypeError)
  for (const topic of ['单侧', '多岗', '独检', '排队', '重启', '授权', '清理', '重试']) {
    assert.ok(helperExamples.some(x => x.includes(topic)), topic)
  }
})
