import {projectGuide,reviewGuide,verificationGuide} from './coordination.mjs'
import {helperGuide} from './helper-guide.mjs'
export const responsibilities={
 调度:projectGuide,
 综合:'综合项目设调度主对话处理跨组协调，临时任务在独立调度项目。按语义派给业务主对话，其他执行事务交杂活。主对话复用所属项目专项，按原消息主动回信，不轮询。',
 开发:'修改程序前先核实主分支、最新提交与本地差异。'+reviewGuide,
 质检:'按实际影响独立核对同版和实际接口。'+reviewGuide,
 测试:'按实际影响核真实接口，保留可复现的输入与结果，区分模拟和实测。'+reviewGuide,
 杂活:'承接其他明确执行事项。需要开发、审查或测试时交对应主对话。'
}
export const common='按项目 → 工作区 → 对话核对归属。项目与默认工作区可共用目录，不另套同名层。当前目录不能证明对话绑定。优先查原件、接口和命令行。操作界面、对外发送、修改计划、发布及清理需要相应授权。仅访问当前身份和适用业务组。关闭标签不表示删除。零点按域核准增量和未决，按原号保全、处置与次期核验。外置只改唯一原件，组内按权限引用有效摘要，私记和未验内容不共享。'
export const monitorGuide='开发原单开工时，从当前启用的 `global-rule-manager` 的 `SKILL.md` 所在目录打开 `references/监工规则.md`。Codex 标准安装后，在项目目录用 PowerShell 读取 `Get-Content -LiteralPath "$HOME/.codex/skills/global-rule-manager/references/监工规则.md" -Encoding UTF8`。'
export function projectTemplate(project){
 const guide=['综合','杂活'].includes(project)?'\n\n'+verificationGuide:''
 return Buffer.from('# '+project+'\n\n'+responsibilities[project]+guide+'\n\n'+common+'\n\n'+monitorGuide+'\n\n'+helperGuide(project))
}
