# 全局规则管理 · Global Rule Manager

面向 Windows 上的 Codex 工作流，按会话查找适用规则，核对资料变化，整理可复用的经验。可选接入 Claude Code 和飞书。程序使用 Node.js 24 内置模块。

## 工作方式

- **日常查阅**　按会话标识加载适用的来源和检索索引。规则族谱可以离线查看。
- **规则维护**　比较文件指纹，列出规则冲突、临近到期的条款和插件变化，提供依据供人工复核。
- **记忆巩固**　从获准的对话中提取候选，核对外置规则和已有记忆。确认后的正式记忆保存在各会话的 `memory.md`。
- **会话清理**　管理入口刷新时核对 Orca 的明确删除标记。关闭标签、断网或重名不会触发删除。飞书需按编号明确移除。清理会删除规则中心内对应的会话文件和衍生记录，保留防止重新登记的标识。

## CC 与 Codex 分开管理

Codex 的会话记忆留在运行 Codex 的电脑。启用服务器存储后，CC 的独立记忆位于 CC 主机的 `~/.claude/rule-center/conversations/<会话键>/`。项目共享记忆仍由 Claude Code 管理。不同会话不会因重名共用档案。两端只共用用户明确确认的通用结论。

CC 的 SessionStart 入口仅使用当前会话已确认的记忆和规则，在管理电脑离线时也能读取已绑定的本机档案。管理端保留来源与身份索引、扫描进度、候选证据和报告。飞书的频道与会话绑定独立维护。可选的 AI 复核使用脱敏摘要检查变化，每周一零点汇总上周的待处理分歧和经验。它需要独立配置及可用的 Codex 登录。

### 已有环境迁移

先核验桌面中心、管理会话、SSH 主机与目标用户目录，确认用户授权迁移和注册 CC 启动入口。示例环境需要先替换部署参数。以下命令在已安装的 Skill 根目录执行。

```powershell
node .\scripts\cc-install.mjs --install
node .\scripts\cc-migrate.mjs --migrate
node .\scripts\cc-migrate.mjs --verify
node .\scripts\manage-sessions.mjs --consolidate
node .\scripts\validate.mjs
```

安装入口会保留已有钩子并在变更前备份。迁移逐个检查七份会话文件，内容不一致时保留原件并停止。通过校验后，旧目录移入备份区，后续新建档案直接写到 CC 主机。进入已绑定会话后可以运行 `/global-rule-manager 当前会话` 查看实际加载内容。详见 [使用与维护](references/使用与维护.md)。

## 先跑测试

在装有 Node.js 24 的 Windows 电脑上，从仓库根目录运行以下 PowerShell 命令。测试使用合成会话和模拟服务器，无需接入真实对话。

```powershell
node --version
node --test --test-reporter=spec --test-concurrency=3 .\tests\*.test.mjs
```

## 在新环境初始化

1. 阅读 [SKILL.md](SKILL.md) 和 [使用与维护](references/使用与维护.md)。默认部署位置为桌面下的 `工作积累\skill\global-rule-manager`。需要在 Codex 中调用时，将用户技能入口指向这个目录。
2. 先核对 [来源模板](references/lineage.json) 和 [本机路径](scripts/core.mjs)。示例项目根目录为 `%USERPROFILE%\Projects\codex`。如已有规则中心，先检查现有配置并备份，避免新旧环境共用同一数据目录。
3. 在仓库根目录执行以下命令。第一条会在桌面下的 `注意事项\全局规则管理` 初始化目录和索引，第二条只扫描本机来源。

```powershell
node .\scripts\setup.mjs --without-session
node .\scripts\scan-conflicts.mjs --local-only
```

打开生成的 `INDEX.md` 或 `规则族谱.html` 查看结果。示例中未配置的来源可能显示为缺失。说明文档中指向桌面资料的链接在对应资料存在后才可用。

## 部署边界

仓库只含 Skill、来源模板、说明和测试。实际会话、记忆、业务规则原件、服务器配置及备份均由部署者在仓库外管理。

账号、设备、连接端口、插件和资料白名单使用示例值。远程适配器以 `demo-server` 和 `/home/demo` 为示例，涉及 [服务器来源](scripts/server-catalog.mjs)、[只读连接](scripts/server.mjs) 及会话核验脚本。启用前应核对所有相关路径、身份和允许访问的范围，并重新运行测试。

全新初始化默认关闭对话提炼。跨会话管理、远程连接、启动钩子和 Windows 定时任务均需在目标环境单独授权和配置。定时巩固入口为 `scripts/daily-memory.mjs`，周期采用北京时间。仓库中的示例配置不代表任何用户已授权操作。

## 从旧版升级

[交接说明 H01](references/交接-全局规则管理.md) 已随 Skill 一起发布。新安装无需在桌面另建交接文件。已初始化的规则中心会严格核对来源登记。升级前先备份规则中心的 `global/sources.json`，仅将 H01 的 locator 从 `desktop:工作积累/交接-全局规则管理.md` 改为 `skill:references/交接-全局规则管理.md`，保留其他项目和本地配置。若有自定义来源，先核对本地模板与登记是否一致。

升级后运行 `node scripts/scan-conflicts.mjs --local-only` 核对本机来源。如果已配置每日巩固且本期仍待重试，可运行 `node scripts/daily-memory.mjs` 补做，并用 `node scripts/consolidate-memory.mjs --status` 核对完成时间。

## 参考

- [使用与维护](references/使用与维护.md)
- [规则来源与适用范围](references/规则来源与适用范围.md)
- [冲突判断标准](references/冲突判断标准.md)
- [记忆巩固标准](references/记忆巩固标准.md)
