# 工作区与记忆管家

在 Windows 上共用一套 Skill 和通用偏好，按当前平台、工作区和会话分开读取记忆与记录。业务规则引用同一份获准正本。Skill 的技术名是 `global-rule-manager`。

## 快速上手

在本机 Orca 的 Codex、Antigravity 或 OpenCode 原对话中说“初始化”。智能体先核实工具、本人、主工作区和管家根，再列六岗补缺。把 `$skill` 设为已启用的 Skill 所在目录。独立副本需要明确同一环境的两根，见[本机平台隔离](references/本机平台隔离.md)。

~~~powershell
$k = Join-Path $skill 'scripts/keeper.mjs'
node --no-warnings $k platform status
# 确认 identity=verified 和两根相符后，先预演
node --no-warnings $k platform init --roles
# 仅按授权使用本次完整 token，随后复演
node --no-warnings $k platform init --roles --apply --expect $token
node --no-warnings $k platform init --roles
node --no-warnings $k platform init --native
~~~

在原对话用 `init` 或 `init --blank` 也可补齐本工具下综合、开发、质检、测试、杂活、调度六个同级项目目录和约定。手改约定原样保留。核 `roles` 每项及 `filesComplete`，复演应无拟增。普通 `platform init` 保留单独绑定用法。原生项目与主聊按[逐岗接续](references/本机平台隔离.md#逐岗接续)另核。`structured` 是宿主 Chat，已登记未挂载时保留原号，不因打开列表为空另建。文件完成不表示授职或已启用。

### 旧版 Codex 离线文件准备

下面的六项目示例仅用于明确选择旧 Codex 文件布局的空白普通终端。`--offline-codex` 要求无宿主会话，只准备文件，不办理绑定或授权。当前对话按需接入请用前面的 `platform` 命令。

**先看项目 → 工作区 → 对话。** 每个项目有一个默认工作区，还可以有多个其他工作区。每个工作区可有多个对话。项目和同名默认工作区可以共用一个物理目录。先核宿主归属，再看预演的目标目录、模板及 T01，不要在项目中再套同名项目。

**旧 Codex 离线用法。** 无宿主时，新建空白环境才用 `init --blank --offline-codex --parent`。手头已有项目或资料时，请直接看[目录或资料包接续](#目录或资料包接续)，不必先导出、不必先初始化。升级程序请看[已有环境与升级](#已有环境与升级)。

从仓库下载已核准版本的源码 ZIP，或使用同版本的程序包。核对提供方给出的版本及 SHA256，解压到独立目录。在**含有 SKILL.md 的目录**打开 PowerShell，确认 `node --version` 为 24.x，运行以下只读预演。首次从普通终端使用时须明确选根。命令中的 `$base` 是自选示例，请改成获准的本地绝对路径。在已绑定的对话中，先用不带选根参数的 `node --no-warnings scripts/keeper.mjs paths` 查所属环境。

```powershell
$base = Join-Path $HOME 'AI工作环境'
$dist = (Get-Location).Path
node --no-warnings scripts/keeper.mjs paths --offline-codex --parent "$base"
node --no-warnings scripts/keeper.mjs init --blank --offline-codex --parent "$base"
```

**已经有工作区、规则或安装入口？** 只看预演，不应用空白模板。请先读[已有环境与升级](#已有环境与升级)。拿着另一台设备的资料包时，走[换机](#换机)。

确实是空白用户时，核对 `anchor`、`roots`、`projects`、`provisioning`、`write`、`pending`。只有 `conflicts` 为空且路径正确时，才把刚才输出的完整 `token` 粘到提示处。第二条命令应能看到已选择的程序目录。

```powershell
$token = Read-Host '本次初始化的 token'
node --no-warnings scripts/keeper.mjs init --blank --offline-codex --parent "$base" --apply --expect "$token"
node --no-warnings scripts/transfer/install.mjs --preview
```

检查 `target`、`incoming`，确认没有要被替换的原程序后安装。

```powershell
node --no-warnings scripts/transfer/install.mjs
$skill = Join-Path $HOME '.codex/skills/global-rule-manager'
Get-Item -LiteralPath $skill | Select-Object FullName,Target
node --no-warnings "$skill/scripts/keeper.mjs" paths --parent "$base"
node --no-warnings "$skill/scripts/keeper.mjs" coordinate
```

成功时安装命令打印入口，联接指向选定的 Skill 正本。查看应用结果 `result`，区分已落盘的模板与尚未办理的注册、任务和权限。再次预演相同初始化应无新增写入，安装预演的 `previous` 和 `incoming` 相等。重载客户端或开启新会话，确认能找到 `global-rule-manager`。`coordinate` 返回 `enabled=false` 和待核项是当前安全设计。建好目录不会自动建聊、登记平台项目、启用任务或赋权。

**使用导航**　[位置与能力](#位置与能力) · [已有环境与升级](#已有环境与升级) · [调度与查重](#调度与查重) · [规则与记忆](#规则与记忆) · [九类任务](#九类任务) · [对话记录](#对话记录) · [换机](#换机) · [故障处理](#故障处理)

## 位置与能力

**本人接入**默认按当前工具核对。`--platform antigravity`、`--platform opencode` 或 `--platform codex` 只能核实预期，不能切换身份。若返回 `pending`，按 `reason` 在本人原对话核实宿主与原生记录。核符后可直接运行 `node --no-warnings "$skill/scripts/keeper.mjs" platform read --summary`。看 `missing` 确认哪一项未能读回。需要看正文时用 `--item preference` 或 `--item personal` 替换 `--summary`。

**四类资料**共用一个全局规则管理目录。全局规则和外置记忆保留唯一正本，组内共享按已核职责引用，本人记忆按工具、项目、原生会话隔离。新建时 `platform init` 预演缺少的目录、相对索引和本人绑定。已有 Codex 登记继续生效，不自动转给同名用户。Antigravity、OpenCode 缺独立组权依据时只能查适用公共部分和本人资料。见[读取与缺项排查](references/本机平台隔离.md#哪些可以读取)。

例如对助手说“先核当前项目和工作区，告诉我为什么选这个父目录。只预演，不安装、不启用任务。”

- **自动定位**只使用已核的本地宿主证据。Orca 对话用本人位置对应到唯一工作区，再按项目编号、本机设置号、来源仓库、主工作区实例和登记映射交叉核对。命令所在目录不证明会话归属。在已管项目深层或同项目子工作区调用时仍复用已有位置。
- **独立空白环境**在没有旧布局时，以宿主确认的独立空白主工作区为总根 R。无参数的 `init --blank` 先显示依据。不会因为用户相同而把另一环境的资料、任务根或五个旧项目带过来。没有可信绑定、位置冲突、目录非空且无登记、多份标记都可能匹配时，先停下核实候选。其他平台没有核准的绑定接口时保持待接入。
- **显式选择**用 `--parent` 指定 R。`--root` 仅指项目存放目录，不是总根。不能用单个 `--root` 把另一端的配置接到新项目。普通终端准备旧版 Codex 文件时，父目录还需配合 `--offline-codex`，或明确完整分设。已核的两个环境分别记录配置，切换对话后重新校验。多套布局的普通终端不能代替宿主选择安装或运行端。已有全局 Skill 联接保持原指向，其他环境的目录预演和落盘不等于已安装。
- **读取输出**看 `hierarchy`、`anchor.basis`、`roots` 和 `locations`。在 `projects` 中逐项检查项目目录、默认与其他工作区、拟建或复用的 AGENTS.md 及宿主待办。`provisioning.t01` 提示拟建或保留。清单存在不代表已经注册或启用。预演不改配置，应用必须使用这一次的 token。

```text
所选父目录/
├─ codex/               项目存放目录
│  ├─ 综合/
│  ├─ 开发/             项目与默认工作区共址，下面不再建“开发”
│  ├─ 质检/
│  ├─ 测试/
│  ├─ 杂活/
│  └─ 调度/
└─ AI管家/
   ├─ Skill/           程序正本，升级时按版本替换
   ├─ 全局规则管理/    规则、会话档案、批准记录和本机索引
   ├─ 对话完整记录/    导航、静态历史及分端截断备份
   ├─ 迁移备份/        默认共用的迁移包与本机备份输出
   ├─ 自动任务/        T01、分项资料、待重接记录
   └─ 外部资料/        获准的补充材料
```

项目注册后逐一复核工作区显示名与实际目录末级。目录模板不证明宿主已建项目、工作区或对话。同级其他目录保持原状，不扫描导入 `orca`。不会额外生成展示目录或未启用平台的档案。核心负责规则、记忆、调度策略、初始化、归档、打包和校验。个人数据留在用户选定的位置。平台适配器负责身份、会话格式、存储和操作差异。模型由客户端选择。

想让备份和迁移包分开保存，可以先做以下预演。保留 `--parent` 的同时分别覆盖项目存放目录、中心、历史和两个输出位置。需要时还可给出 `--skill`、`--tasks`、`--external`。参数同样适用于初始化和恢复。

```powershell
$other = Join-Path $HOME '分设位置'
node --no-warnings scripts/keeper.mjs paths --offline-codex --parent "$base" `
  --root "$other/codex" --center "$other/规则中心" --history "$other/记录" `
  --output "$other/手提包" --backup-output "$other/备份"
```

检查路径无歧义、无别名或父子重叠，迁移输出不可包含输入资料。统一模式的两个输出可共用同一目录。若确认登记路径，用相同命令追加 `--apply --expect` 和本次摘要。该动作只保存本机映射并准备目录，不搬迁旧目录。`.codex/keeper-layout` 内配置需要保全。`paths --rollback` 预演前一版映射，审核后同样追加应用参数。路径回退不还原文件内容。无可核的前一版本时不回退。

**可移植引用**用项目内相对位置，跨根时在本机登记中保存逻辑根和相对位置。例如 `{{workspace}}/开发/AGENTS.md`、`{{tasks}}/定时任务清单.md`。这些标识由管家解析，不是 PowerShell 变量。规则中心 `state/offline-export.json` 可逐件核准 `workspace` 下的项目说明，如 `开发/docs/指南.md`。批次材料引用中的 `{{source}}` 由对应包版本解析。迁移清单不会沿文内链接抓取额外文件。缺授权、越界、重定向、原件变化或跨身份引用会暂停。系统入口和计划动作在调用时需要本地绝对路径，换设备后要重新核实绑定。

| 想做的事 | 条件和边界 |
|---|---|
| 预演、初始化、校验 ZIP | Node.js 24 内置模块。校验不要求登录、联网、Git 或私库。安装需要支持联接和硬链接的本地文件系统及相应目录权限。 |
| 查当前规则和个人资料 | 由发起会话在自己的工作目录运行，需正确的平台、主线程、项目、身份和有效登记。不要借用他人的身份变量。 |
| 管理登记、导出与重绑 | 需要当前综合管理身份、获准范围、本地 Orca CLI、原生线程库和一致的工作区证据。缺宿主能力时仅保留待办。 |
| 执行外部任务、自动发信、跨端同步 | 需要独立部署、运行端证据和另外授权。本包不包含业务连接信息。Windows 查询依赖 PowerShell 与 ScheduledTasks，截断接续还需 Python 3。 |

下文程序命令默认从程序目录执行。需要会话身份的命令请留在该会话工作区，沿用开头的 `$skill` 绝对入口。看到错误或非零退出码就停下，别把另一个进程的结果接在失败步骤后。

## 已有环境与升级

先查路径版本链。旧登记仅有摘要时，名称一致、同一目录下能找到六个项目，仍不足以证明资料归属。请从已核实的原项目主工作区，在宿主身份有效且原位置齐全时预演 `node --no-warnings scripts/keeper.mjs paths --parent "$base"`。高级模式要给齐全部位置。核对项目、实例、中心、T01 和输出位置后，用同一命令追加 `--apply --expect "$token"`，仅在授权后追加本机目录见证。缺少项目或原目录、配置链已分裂、工作区改指另一环境却沿用旧资料，均停止。保全全部版本请管理人逐项核清，不猜回旧根或改配置。无宿主的任务不能代为认领未核布局。独立验包不要求这些环境信息。

若旧版曾单改项目目录、仍指向原资料，先按[分裂布局接续](references/分裂布局接续.md)核完整历史。仅原综合主管可从原项目预演 `node --no-warnings scripts/layout-reconcile.mjs --version 3 --parent "$base"`，示例假设第 3 版是分裂前最后一版。管理方须独立核准六个项目与各根。错根和未持有宿主身份的入口保持隔离。程序中另有本机定制时，按[本机来源适配](references/本机适配.md)另行验签，不能用布局决定代替。


“先找出原来的正本和本机定制，只告诉我有哪些差异。”在新包解压目录执行 `paths` 和以下预演。已有无布局安装也先核旧位置、双入口和计划引用，避免生成第二套资料。

```powershell
node --no-warnings scripts/transfer/install.mjs --preview
```

- 预演须看 `allowed`、`issues`、`entry`、`registration` 和 `pending`。来源清单或受控适配不匹配时停换。目录内私件仅备份不生效。程序静态预检的 `runtimeVerified=false` 表示仍要在新进程核对真实加载效果。已有外置审批或撤销记录时，不能回退至不识别这些状态的旧程序。
- 核对 `differences`、`references`、当前联接、旧程序摘要及计划中的绝对路径和工作目录。私有适配、来源清单、插件和权限必须另核。仅留在回退副本的定制不会在新版生效。
- 先备份旧程序、配置和用户资料。确认没有写入方、旧程序目录没有个人数据、定制可兼容，且只做同一目标升级时，才从新包执行以下第一段。记录两版摘要。旧程序保留为同级 `.retained-摘要` 副本。
- 若联接指向不同目标，或脚本与任务目录存在未核实的硬链接，停止升级，保留所有入口。`handover --file` 加清单绝对路径及 `--parent` 只用于受控同机预演，本版没有全根接管授权。不要删除联接、旧目录或手工改摘要来通过检查。

```powershell
$old = Read-Host '核准的 previous'
node --no-warnings scripts/transfer/install.mjs --upgrade "$old"
node --no-warnings scripts/transfer/install.mjs --preview
```

替换中断先用同版包 `node scripts/transfer/install.mjs --preview` 查看 `pending` 中的实际生效、对应备份和暂存摘要。确认原进程退出、没有并发写入、各件身份与记录一致后，授权人可用 `node scripts/transfer/install.mjs --resume <pending.digest>` 受控恢复。外改、孤立入口或缺件时保留现场。退出码不能证明已复旧。

重启后从联接复查 `paths`、`tasks`、当前会话规则及目录外的用户文件。必要时确认无外改、停写、留存目录匹配，再从同一程序包回退。

```powershell
$now = Read-Host '升级后复查的 previous'
node --no-warnings scripts/transfer/install.mjs --rollback "$old" "$now"
```

## 调度与查重

开发原单开工时查阅[监工规则](references/监工规则.md)。新项目的 `AGENTS.md` 指向同一份文件。

在 Antigravity 或 OpenCode 的综合原对话用 `node --no-warnings $k platform find --role 开发 --summary` 查本端独立主岗。位置、原号接续、培训验收和正式派单分开核，具体用法见 [Skill 说明](SKILL.md)。不读取收件箱，不自动发单。按组读取另用 `platform read --summary`，缺本端授权不读相应资料。

同一布局的 Codex 与 Antigravity 综合本人各在原项目运行 `node --no-warnings $k platform find --role 开发 --summary`，分别看 `managerSelf` 和 `roleMatched`。各工具的管理授权独立核准。Codex 沿用原文件和正式派单入口，其他工具的来源及撤销规则见 [Skill 说明](SKILL.md)。

已获本工具独立管理授权的综合本人用 `platform roster --role 开发` 预演已有任命的本端登记，`platform training --role 开发` 只查进度。原交代与回执分别用 `platform brief` 和 `platform evidence`，见 [Skill 说明](SKILL.md)。缺受管、客户端或有效派单原表时停在缺项提示，不创建权限或补发。

“找开发下负责记忆的专项，未核身份不要发消息。”在 Codex 本机已建好受管名册时可查以下入口。`find` 的两个位置参数是主管与任务词。旧格式或证据不全时保持待核。

```powershell
node --no-warnings "$skill/scripts/keeper.mjs" find 综合/开发 "记忆管理 Skill" --project 开发
node --no-warnings "$skill/scripts/keeper.mjs" coordinate
```

综合项目默认工作区中的调度主管负责受委托的任务。临时执行和独立验证放在调度项目的已核工作区，分开记录任务号、角色、主管、平台、工作区完整身份和回执。自建由创建主管负责，委托由调度主管负责，一个成员仅有一名直属。先核可复用的完整身份，不能按同名、同目录、旧号或历史成败派单。建后核主线程和唯一位置，首次交代职责、规则、权限、验收标准和回信方式。实际送达、本人复述和主管验收要分开核验。缺一步仍待核，临时成员没有自动组权。

**我想让两名助手并行处理不同文件。** 先用原单说明工作量、依赖、可写范围、验证要求和交付物。固定开发专项与同名质检专项仍一一配对。临时助手可以单侧多人或多岗混合，不增设固定岗，不能自验放行。仅主对话在授权内自建或委托调度，创建方为唯一直属，负责培训到回收的全过程。

在已核工作区运行 `node --no-warnings "$skill/scripts/keeper.mjs" coordinate --helpers` 看限制和示例。按[申请预演](references/调度项目.md#助手申请预演)填写草案，再追加 `--file "$file"`。检查 waves、相对写域、依赖和待核项。预演不占位、不建聊。调度统一管理全工作区的执行并发和保留会话，执行最多四项，默认保留最多四席。排队不占位。先按原单、项目、唯一直属、职责及隔离范围查复用，增量交代后核本人复述与验收。单项完成只释放执行位，空闲和待核仍算保留。只有满额且有新需求无匹配时才按最久闲置的合格对象腾位，或在整个项目交付验收、资料保全和依赖结清后[逐号清理](references/临时助手.md#逐项清理)。重启先查原操作，未决不超开。当前两端未证安全单删，条件到达时由调度沿原单一次交综合。

**我只改了一处，要验证到什么程度？** 先判断改动会改变谁能读什么、程序执行什么，以及失败时能否回退。单行配置也按实际后果判断。混合改动只提升受影响部分。

| 改动 | 需要做什么 |
|---|---|
| 纯文字 | 维护人核冲突、去重，请适用身份实际读回。未读记录“生效待核”，无需另派独检。 |
| 可复现、影响局限、可回退的小修 | 开发复现、修复和自测，两主管沿原单交接一次，同名质检在同版快核原问题及直接影响。只记版本、复现步骤、自测结果、独立结论。 |
| 普通功能 | 开发自测，测试在获准真实环境用隔离数据走用户流程，质检对照需求和实证补缺。 |
| 核心架构、权限和数据安全或现实重大风险 | 完整独验关键链路、保护措施和失败回退，重大风险先预警保全。 |

需要分辨时用现有 `coordinate --file` [只读分级示例](references/分级验收.md)。可直接按原单办理，不强制另建台账。无影响且已独验通过的只引原证。轻微、罕见的附加风险记建议，现实重大风险再罕见也要验证。缺证只补相关项，假设不自动扩测。

**已有正式验收记录如何查回？** 用 `coordinate --resume <原单号> --project <项目代码>` 查版本、`assessment.checklist` 和原独验依据。`carried` 只引用，`required` 要核实，`remaining` 列未齐项。同单获准变更再用 `--amend`。固定配对、联合查因、主管放行及授权条件保持。

**我收到了紧急变更，怎样查漏？** 仍用原单的 `coordinate --resume` 读取 `assessment.stages`。接单、范围变化和提交后复验前分别留证。`stageGaps` 标出未核时点。质检须在首项完成前评估，未逐项报完成时以实现交齐为界。复验应在送验后、首次验证交接前评估。同秒按原单顺序判断，`cutoff` 是错过的截止事件，`late` 只记迟报。可先交风险和变更，但不得事后倒填接单。开发自测、助手交回和直属验收都不能抵扣固定岗独验。主管放行也要有单独原件。遇到旧记录冲突，保留原日志并交主管核对，勿另起原单。

**原有分工怎么用？** 先按用户指定办理。简单问题直接答，单岗直办，跨组、可并行或需调配的复杂任务默认由综合项目的调度主管协调，直达主管保留交付责任。请参照[复杂任务调度](references/复杂任务调度.md)准备草案。直达开发、质检、测试或杂活主管时保留原主管，由独立登记确定唯一归属。固定开发专项执行，质检同名专项独立验证，依赖中有临时中转也须匹配。旧错单保留待核。原主管从本项目的工作区运行 `node --no-warnings "$skill/scripts/keeper.mjs" coordinate --file <草案绝对路径>` 预演，调度本人复核后才可确认本地登记。用 `coordinate --resume <原单号>` 按事件续办，有阻塞只暂停相关步骤。无参入口只核前提。没有完整原生证据时 `enabled=false`，台账仅记录经人工复核的依据，不建聊、不派发、不能代验。结束后由直属核实回执和待办，留存来源、角色、绑定与回报证据，再按权限核实停用。关闭标签不等于删除，不清除旧史。详见[调度项目](references/调度项目.md)。

## 规则与记忆

**我想核对本机 Codex 本人真正能读到的内容。** 在自己的正式对话里，从已核的项目目录运行。若程序在同级 `AI管家/Skill/global-rule-manager`，可直接使用下方示例。独立程序副本只更改 `$skill`，两个数据根始终取同一获准环境。目录仅提出候选，程序在访问资料前核当前宿主、会话、项目、工作区及实例，再核本人登记、直属和组内权限。

```powershell
# 在 codex 下的项目根执行，例如 codex/开发
$ws = Split-Path -Parent (Get-Location).Path
$mgr = Join-Path (Split-Path -Parent $ws) 'AI管家'
$skill = Join-Path $mgr 'Skill/global-rule-manager'
$reader = Join-Path $skill 'scripts/resolve-rules.mjs'
$readArgs = @('--lessons','--workspace',$ws,'--manager',$mgr)
$me = node --no-warnings $reader @readArgs | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $me.mode -ne 'codex-local') { throw '本人或本机环境待核' }
$me.items | Select-Object id,status,version
$me.groups | ForEach-Object { $_.documents | Select-Object id,status,version }
$me.pending
# 仅本人在本地查看。换成刚列出的编号即可核另一份原件。
$doc = node --no-warnings $reader @readArgs --document M02 --expect $me.version | ConvertFrom-Json
if ($LASTEXITCODE -eq 0) { $doc.document.text }
```

本人规则为 `C01`，个人记忆为 `M02`。从 `groups[].documents` 选择适用原件，例如开发与质检的 D01、D02，或测试的 TS01、TS02。用 `groups[].rules` 查看获准共享节。只在本人环境查看正文，不把私人输出放进工单。旧共享页为空时仍按当期原件判断，不刷新。找不到唯一共享节或存在不明授权时保留待核，不以旧文替补。没有项目约定仅列 `pending` 的 `project`，不代建。历史分列不授予权限。`pendingRefresh` 表示索引未刷新，原件是否读到看编号和版本。确认经验条数为零也可以有记忆文件。

标准安装可省略成对根参数，仅用 `--lessons`。版本变化时重新按本人查回整份结果，禁止借用旧版本或他人的编号。只定位路径或核对登记不代表读到了正文。本机布局冲突时只用已核的本人入口，不用全局刷新、后台任务或其他命令探路。

### 资料放在哪里

| 我想保存的内容 | 建议位置 | 谁能使用 |
|---|---|---|
| 每个工作区通用的操作边界 | 全局规则和项目 AGENTS.md | 适用范围内的成员，维护人管理 |
| 某一业务组的完整要求、例外与案例 | 规则中心的 外置记忆/业务组 | 该组按需一份正本，授权的维护人写，获准成员读 |
| 每次工作前需要的短提醒 | 维护人确认的外置小节 | 按身份、来源、范围和版本筛选，保留正本引用 |
| 自己的背景、未确认经验 | 个人记忆或待复核候选 | 限本人及获授权的复核流程，不自动进入共享或正式规则 |

示例说法：“让开发和质检引用同一个验收案例。保留完整反例，只在组内提醒先核对恢复后的数据。”

1. 由维护人在当前规则中心的 `外置记忆/开发与质检` 维护规则和注意事项两份正本，记录来源编号、适用范围、例外、验证步骤与版本。综合、测试、报价是其他可能的业务组，无须为每位成员或每个组预建材料。
2. 在已核的本机 `global/session-groups.json` 让开发与质检使用同一个 `development` 组，主管及成员使用完整稳定身份，独立核实两个项目的主管路线和同名配对。按[外置共享与整理](references/外置共享.md)在 D01 的 `### 共享 rule flow1 group` 下写 `- 要点：先核清变更范围` 及详情。D02 按例外、经验分节。维护人只改原件一次，运行 `node scripts/group-source.mjs --group development` 预演，核准后追加 `--apply --expect <本次token>`。成员用 `resolve-rules.mjs --lessons` 查版本，按 references 中的编号和完整版本用 `node scripts/source-detail.mjs --group development --id flow1 --version <版本>` 查详情。原件变更须重核，撤回用 `--revoke` 预演再确认。旧节独有内容先保留，只有带 `--prune` 确认才整理可证明的副本。同文和“独立条款”标签都不能证明语义独立。清退前按整节核查前后指代、同级限制和跨项例外。任一处含混就保留整节，按预演行号和理由复核。升级后重新预演，已完成的操作仍按原令牌核证回退。注释和代码示例不分发。旧直发规则索引须在权限核实后由综合刷新，原件解析有歧义先停办。调度只按授权读取适用公共条款。
3. 授权的综合管理对话核实清单、来源及人员差异后，可在其工作区运行 `node --no-warnings "$skill/scripts/manage-sessions.mjs" --sync-groups`。这是写操作。换机先重绑，再按当前授权重建共享索引。
4. 开发与质检分别用自己的会话查询。本机直读按上文核对 `items`、`groups[].documents` 和 `rules`。完整索引环境另核对 `scopeIds`、`experiences` 和 `confirmed`。规则命中不能证明经验已获准。

```powershell
node --no-warnings "$skill/scripts/resolve-rules.mjs" --lessons
```

“把这条候选、验证依据和范围列给我，先别修改规则。”实际组维护人先查看候选。核对文字、来源、版本、范围和期限后，由用户对单项作决定。只有已独立核准公钥和对应签署文件的环境才可运行第二段。

```powershell
node --no-warnings "$skill/scripts/decisions.mjs" --group development
```

```powershell
$decision = Read-Host '本人签署的单项决定文件绝对路径'
node --no-warnings "$skill/scripts/decisions.mjs" --group development --signed "$decision"
```

按[主从与外置记忆](references/主从对话与外置记忆.md)的格式独立签署。撤销用原 item 和新的 revoke 签名，经相同入口登记，再用新进程确认旧条目已失效。换人、换版、过期、读错或缺少批准时停发待核。保全人工原文和审计。不能把批准开发、候选采纳、已读或旧缓存用作正式授权。

## 九类任务

“查一下零点巩固、经验总结和早报能否接上。只查状态，不补跑。”从程序目录运行下列命令。第一条列清单、部署与观测的并集，后几条可定位单项。

```powershell
node --no-warnings scripts/keeper.mjs tasks
node --no-warnings scripts/keeper.mjs tasks memory --endpoint windows
node --no-warnings scripts/keeper.mjs tasks summary --endpoint windows
node --no-warnings scripts/keeper.mjs tasks briefing --endpoint codex
node --no-warnings scripts/briefing/experience-summary.mjs --read
```

表中为默认定义，Windows 和 Codex 时间均为北京时间。服务器列用 UTC。是否已启用、上次结果和下次运行要看各自的实际运行端。

| 标识和目的 | 执行端与时间 | 入口、配置与接续检查 |
|---|---|---|
| memory 巩固 | Windows 每天 00:00 | `daily-memory.mjs`。核管理身份、路由和分域周期。只补失败域。沿原号核当期异常、处置、独验及次期复查。执行以当期回执为准。 |
| summary 经验总结 | Windows 每天 00:10 | `experience-summary.mjs --write`。核各域完成凭证、获准文件与撤销，重读用 `--read`。缺报或异常列待核，不自动发消息。 |
| daily 工作日结 | Windows 每天 21:00 | `run.mjs daily`。核工作记录模块、底稿、连接配置与本日回执。在途不重复请求。 |
| weekly 周报 | Windows 每天 18:00 检查 | `run.mjs weekly`。核 calendar.mjs、calendar-extra.json 和日结依赖，只在适用的最后工作日汇总，按周查重。 |
| thesis 可选提醒 | Windows 每天 08:30、12:00、20:00 | `reminder.py`。另配 Python 解释器、名单、邮件和发送历史，核本时段是否已发。未配置不要启用。 |
| briefing 执行晨报 | Codex 自动化每天 08:30 | `scripts/briefing/collect.mjs` 取数。独立核自动化日程、最近结果和下次触发。核同日回执和摘要，不能从提醒或 T01 推断已发。 |
| slim 对话瘦身 | 服务器 cron 每天 16:00 UTC | `slim-transcripts.py` 与 Python 3。核原端日志、范围、占用及同日执行记录。 |
| compact 每日截断 | 服务器 cron 每天 16:10 UTC | Claude Code 的 `daily-cut.py`，依赖截断、整理脚本和 guard.py。核原端归档与接续点，缺证停办。 |
| biweekly 双周截断 | 服务器 cron 周六 16:10 UTC 检查 | 北京时间周日 00:10，`codex_cut.py --both --scheduled`。核锚点、两端映射、Python、guard.py、保留期和归档回读，逐端防重复。 |

**从清单到接入。** 在自动任务根核 `定时任务清单.md`（T01），每行有任务、计划、标识、运行端，例如 `| 日结 | 每天 21:00 | daily | windows |`。同端同标识须唯一。保留人工段落。旧双入口需文件身份一致，名称相同或正文相同不足以合并。档案中的配置、实际登记、执行成功是三项不同的检查。

- Windows 要比对完整 TaskPath、名称、唯一动作、参数、工作目录、时区与时间。只在已授权的本机管理环境使用 `node --no-warnings scripts/keeper.mjs register daily` 查看登记前提。新任务根和 summary 均不自动注册。旧环境有明确登记授权时才适用 `register daily --apply --confirmed`。核准清单时刻须与有效计划一致。已请求但回查失败须先独立查任务和回执，保留 pending，不删除标记重试。
- 对已核实的本机可控任务，`task daily enable --confirmed` 与 `task daily disable --confirmed` 会修改启停，`task daily run --confirmed` 会执行，`task daily sync --confirmed` 会将复核后的计划同步到 T01。以上是 `node --no-warnings scripts/keeper.mjs` 后的参数，均需单独授权。不要在安装、恢复或验收中试跑。summary 不开放执行和启停。外部项目只在对应运行端变更。
- 外部证据可通过 `tasks --evidence` 加本机核准 JSON 文件路径提供。按标识核 host、timezone、time、source、checked、last、next、state 和 exit。缺证、过期、映射不唯一或查询失败时按待核处理。`Running` 不能视为已经成功。先检查在途、最近一次回执与周期去重记录，漏报只提示，不能自动补发。
- 夜间整理只处理授权共享内容。矛盾、缺项、条文变更和需本人决策的候选留给[晨报](references/briefing/每日工作早报.md)，带范围、差异和证据，未变化不重复提醒。不能由晨报自动确认条款或扩域读取个人记忆。
- 随包迁移需主管核准 `迁移范围.json` 中 T01 摘要及各部署版本、时区、启停意图、例外、参数和相对文件清单。`jobs/运行端/标识` 下以 entry 指定相对入口，cwd 写相对工作目录（本目录用 `.`），旧资料缺 cwd 需重接。逐项核脚本、依赖、配置、最小回执和去重记录。格式见[迁移与任务](references/迁移与任务.md)。凭据在目标设备另配。无清单时即使有 ZIP 也可能没有任何可恢复任务。恢复到“待重接”后不注册、不启用、不补跑。

## 对话记录

“这次对话有哪些可接续记录？先别写入。”在当前对话工作目录运行。

```powershell
node --no-warnings "$skill/scripts/keeper.mjs" records
```

核对 `folder`、`bound`、`pending`、`staticPresent` 和 `desktopCandidates`。确认本人身份、工作区、直属和目录后，才可追加 `--apply --expect` 和对应 token 建立导航。按 `对话完整记录/Codex/工作区/对话名-完整稳定键` 定位，重名按身份分开。`规则.md`、`导航.md`、`来源.json` 与 `个人记忆/memory.md` 引用受管资料，跨卷或缺原件要按本人绑定复核。

`对话记录/history.jsonl` 是独立静态记录。程序不从原生会话自动抄录，也不把它当作截断包。`截断备份/desktop` 放本端已核包。`截断备份/server` 是另一端的命名空间，未启用就不创建、不代读。包数量只表示候选，须核源端、设备、完整身份、时间、连续性、完整性和占用。

“恢复对话”会产生独立接续文件，仅在确认操作后运行 `node --no-warnings "$skill/scripts/keeper.mjs" resume`。存在多个候选时按提示使用 `--choice` 指定可信包。没有已绑定的本端包时保留现状，不能伪造原生历史。旧入口需核旧设备和旧会话映射，已启用新布局时不猜测旧档位置。详见[归档与切换](references/归档与切换.md)。

## 目录或资料包接续

可以对助手说“我已把旧目录复制过来。项目改过名字，先对照旧标识、原件和例外。给我看哪些能用、哪些留待确认，别建聊或启用任务”。在含有 `SKILL.md` 的目录运行以下 PowerShell 命令。输入可选复制目录、普通解压目录、普通 ZIP 或本程序产生的资料 ZIP。**不要选程序安装包**。

```powershell
$src = Read-Host '获准读取的本地资料目录或 ZIP 绝对路径'
$dst = Read-Host '目标环境父目录绝对路径'
node --no-warnings scripts/keeper.mjs verify --file "$src"
node --no-warnings scripts/keeper.mjs recover --file "$src" --offline-codex --parent "$dst"
```

1. 确认 `inputType`、`version`、`missing` 和 `skipped`。缺清单仍能按已授权位置逐件核对。普通压缩件先看 `archiveIssues`，中文名缺标记、两个文件头不一致或名称冲突时按序号保留待核。请向资料提供方核原名，勿按本机编码猜测。
2. 检查预演的 `roots`、`write`、`existing`、`retained` 和 `conflicts`。无名册材料另看 `recovery.mapping` 的原相对名、去向、摘要和依赖，`unresolved` 列出缺引用的项目。同文复用。新旧有差异时保留原文，来件单独存放。见[自定义目录、改名和三种来源](references/统一恢复.md)。
3. 确认目标与保留项，取得独占写入窗口，才使用刚才的摘要。下面命令适用于上面未加其他选项的预演。

```powershell
$token = Read-Host '核对后粘贴本次 token'
node --no-warnings scripts/keeper.mjs recover --file "$src" --offline-codex --parent "$dst" --apply --expect "$token"
node --no-warnings scripts/keeper.mjs recover --file "$src" --offline-codex --parent "$dst"
```

复跑时未变化的项目应无新增写入。若有 `undo`，保留这个本机回退编号。遇到差异先停，按[验证与回退](references/统一恢复.md#验证与回退)处理。资料包可读、任务材料齐全、实际执行成功须分别核对。没有新端逐件核准时个人记忆保持隔离，旧共享索引不生效。文件操作不会注册会话、派单或补跑任务。

**我想知道零点发现的问题有没有处理。** 先看现有晨报的 `memory.night` 和当期巩固回执。当期巩固回执的 `held` 表示旧链待核。请负责人沿原号补权威首件、逐项依据、更正批准和完整前链。识别出一项凭据只保留它的用途，不授予通过。普通缺料等补齐。明确冲突须独立更正，删去冲突字段、调换顺序或换摘要均不能代替批准。初拒和更正前后的逐项证据不能改成次期回执。夜间核验采用策略 6。即使材料未齐，已核明的出证人、归属、来源和版本也会随凭据保留。原人补齐缺项时，已有字段须一致。若已登记拒件，还须独立核准更正。换人时请核对新的独验总凭据、放行依据、各项证据及回执，不能仅改署名。已验后新发现的冲突会单独留存。批准返回后若权限失效，先查原号和更正内容，恢复权限后仍须重新核准。旧闭单、续次与派生号证据不全时保留原记录，排除相关正数，不重新发送。详见[历史核对](references/迁移与任务.md#夜间回执跨期核对)。按普通和报价分别查看待办、已请求、待次期复核和异常。缺身份保留待核，回执不明先查原号，勿再触发任务。同轮有复发和新证时，先按原号回查上次结果，再决定能否续办。缺独验明细、权限或复发依据时留待核。旧统计的已核、已关数缺新版逐项依据时显示未知。默认安装不自带处置授权或原生派发服务。见[零点自检](references/迁移与任务.md#零点自检)。

## 换机

1. **在旧机准备。** 由实际综合主管从其工作区运行以下两条中的一条。“准备迁移”用第一条，“只在本机留备份”用第二条。每次只产出一个包含核准任务材料的本地资料 ZIP，不需要云端。记录 `file`、`sha256`、`version`、`sessions`、`missing` 和 `skipped`。

```powershell
node --no-warnings "$skill/scripts/keeper.mjs" prepare
node --no-warnings "$skill/scripts/keeper.mjs" local-backup
```

2. **本人手动传递。** 资料包为明文。保留源机原件并通过获准方式分别保管 ZIP 和摘要。新机单独下载已验程序。在新程序解压目录运行，输入文件放在输出目录之外。先对照文件 SHA256，再核包内版本。

```powershell
$zip = Read-Host '资料 ZIP 的本地绝对路径'
Get-FileHash -LiteralPath $zip -Algorithm SHA256
node --no-warnings scripts/keeper.mjs verify "$zip"
$new = Join-Path $HOME '新工作环境'
node --no-warnings scripts/keeper.mjs recover --file "$zip" --offline-codex --parent "$new"
```

3. **读预演。** 即使 `ok` 和 `readable` 为真也要看 `complete`、`taskMaterialsComplete`、`taskComplete` 和 `taskIssues`。分别核对整体缺项、声明的任务材料和来源观测。`executionVerified=false` 表明 ZIP 没有验证实际运行。对照 `pending`、`retained`、`bindings`、`conflicts` 与 `write`。预演不写文件。摘要只能校验内容，不能授予权限。
4. **按摘要落盘。** 在无并发写入、无冲突、已确认接收范围后，使用上一步的 token。新机先核根再按快速上手安装程序。已有联接指向其他正本时停止，不强改入口。

```powershell
$token = Read-Host '本次恢复预演 token'
node --no-warnings scripts/keeper.mjs recover --file "$zip" --offline-codex --parent "$new" --apply --expect "$token"
```

5. **另核授权。** 恢复资料按包版本保留在规则中心 `state/offline`，独立历史文本在历史根 `independent`。主管先在新机确认新平台身份、项目、主线程、唯一直属、配对及授权。用含 source 和 target 完整稳定键的本机 JSON 数组作为 `--map` 文件，在目标端已核准的 Codex 主管会话中移除 `--offline-codex`，向 recover 命令加 `--map "$map"`，先预演、再按新 token 应用。目标不得复用旧号。每个成员在自己的工作区用 `node --no-warnings "$skill/scripts/keeper.mjs" context` 查看可接续路径。换机不会恢复原派单资格、群组权限或签署权限。
6. **撤销与断点。** 获明确授权的综合主管使用 `offline-revoke --source 包版本 --target 新稳定键 --confirmed` 停用单项关联，全批用 `--target all`。不改变原文件或撤回旧消息。中断后保留两端材料、差异及撤销记录，复核写入方和剩余空间，再次预演同一来源。同内容复用，不同内容保留待核。不要强删锁、回填单库或用旧 token 重试。安装回退和路径回退互相独立，均不回写原生聊天。

## 故障处理

| 看到的结果 | 先做什么 |
|---|---|
| 身份待核、历史实例失效 | 核当前平台、工作区实例、主线程、稳定键和直属。能证明已删除且与当前身份分离的旧记录只留历史。缺证明或在用证据矛盾时停办，保全索引。 |
| T01 缺行、同号冲突、跨端不明 | 按标识与运行端逐行比对部署和批准摘要。不要靠显示名改计划，保留新增成员和临时任务。 |
| 计划显示 Ready，早报缺结果 | 分别查 00:00 的有效周期、00:10 的回执、独立 08:30 自动化的运行记录和时间戳。缺哪项就报告哪项。 |
| 旧路径失效、原件有多个入口 | 优先核联接落点、文件身份和已配置位置。保留旧版与本机适配，禁止复制两套正本轮流运行。 |
| 档案无来源、跨设备或损坏 | 核平台和设备映射、连续性与摘要。仅有记忆时只能查记忆，不能补造对话或借用同名档案。 |

**公开边界**　程序包只带代码、文档、适配器和模板，源码另含脱敏测试。个人规则正文、真实对话、账号绑定、业务台账、审批、密钥及资料 ZIP 都留在受限位置。不要将个人数据目录或本机部署副本提交到源码仓库。完整离线流程需本机适配证据；本版未替用户验证任何生产任务、外部自动化或服务器。

继续阅读 [Skill 入口](SKILL.md) · [使用与维护](references/使用与维护.md) · [模块导航](references/模块导航.md) · [规则来源与适用范围](references/规则来源与适用范围.md)。
