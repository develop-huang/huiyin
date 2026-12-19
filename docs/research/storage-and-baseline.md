# 会音数据存储与 SQLite 验证

日期：2026-12-19。范围：macOS 本机受控验证；不接入正式应用，测试数据为合成数据。

## 现有数据与迁移风险

- 渲染进程使用 `huiyin.meetings`、`huiyin.settings` 和 `huiyin.colorMode` 三个 localStorage 键。会议对象包含 `id`、`title`、`time`、`notes`；记录对象包含 `id`、`text`、`time`，时间为毫秒时间戳。
- 开发时 Electron 加载 `http://127.0.0.1:4178`，生产启动使用 `file://.../dist/index.html`。两种来源的实际数据位置和旧数据可访问性尚未实测；不能假设生产页面能读取开发来源。来源不可访问时，应停止自动迁移并提供明确的恢复途径。
- 当前已加入会议数据读取保护：JSON 损坏、结构非法或读取异常时暂停写入并显示警告。该保护不是 SQLite 迁移实现。

## 环境和方法

- 主机：macOS `26.6.2`，`darwin arm64`；Electron `39.8.10`、Electron 内嵌 Node `22.22.1`、SQLite `3.51.2`。
- 使用项目已安装的 Electron 二进制，以 `ELECTRON_RUN_AS_NODE=1` 加载其内置 `node:sqlite`，通过 `DatabaseSync` 在独立临时目录创建 SQLite 文件。使用预处理语句、外键、`BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`、`user_version`。
- 测试脚本与缓存位于 `/Users/huang/.orca/bots/mac/temp/huiyin-sqlite-spike/`，不读取或写入真实会议数据；运行后已删除创建的 SQLite 数据库及其附属文件，并移除测试用只读目录。脚本保留以便复现。

复现命令：

```sh
ELECTRON_RUN_AS_NODE=1 /Users/huang/Desktop/develop/MyProject/huiyin/node_modules/.bin/electron /Users/huang/.orca/bots/mac/temp/huiyin-sqlite-spike/spike.cjs
```

脚本只操作该临时目录下命名为 `migration-test.sqlite` 和 `readonly-test` 的测试路径，运行前拒绝覆盖已存在的同名路径。只读目录测试短暂设置测试目录权限为 `0555`，随后恢复权限并删除目录。

## 实测结果

| 检查 | 结果 |
| --- | --- |
| 文件创建 | 通过，测试文件成功创建。 |
| 关闭并重开 | 通过，`user_version=1`，测试会议及记录 ID、标题、时间与所属关系保留。 |
| 重复导入 | 对同一组旧数据导入两次，保持 1 个会议、1 条记录。 |
| 事务回滚 | 注入异常后回滚，事务内新增会议不存在。 |
| ID 冲突 | 当已有 ID 的内容不同，测试导入显式报冲突并回滚整个批次，前面临时插入的会议也不存在。 |
| 外键 | 为不存在的会议插入记录被拒绝，报 `FOREIGN KEY constraint failed`。 |
| 只读目录 | 当前普通用户在权限为 `0555` 的临时目录创建数据库被拒绝，报 `ERR_SQLITE_ERROR: unable to open database file`。这只覆盖创建文件受限，不代表已覆盖磁盘满或现有数据库只读等场景。 |
| 临时数据清理 | 已确认测试目录仅保留复现脚本，无数据库文件或 SQLite 日志。 |

Electron 运行时输出 `ExperimentalWarning: SQLite is an experimental feature and might change at any time`。此 API 为同步接口，长查询或大量导入可能阻塞所在进程，需在真实数据规模下测量。

## 推荐与后续验证

建议把 `node:sqlite` 作为 macOS 首选验证方案：当前 Electron 二进制已包含该模块，不需要立即引入额外 SQLite 原生插件。但本次只是以 Electron 的 Node 运行模式操作合成数据库，尚未证明正常 Electron 主进程、安装包、升级、长事务性能或正式数据迁移可用。若项目无法接受实验性 API，需独立验证备选驱动的 Electron 原生模块重建、架构与打包支持。

进入实现前应完成：

- 在隔离应用数据目录验证 Electron 主进程实际文件路径、建库、关闭重开、版本迁移、崩溃恢复、文件损坏和数据恢复。
- 在真实打包产物中验证 `node:sqlite` 加载及安装、重启、升级后的数据库访问；不要把 `ELECTRON_RUN_AS_NODE=1` 测试当作打包验证。
- 使用实际旧版开发和正式运行环境确认来源与导出途径，不直接访问或覆盖用户数据；允许用户恢复未能自动导入的来源。
- 旧数据读取、JSON 结构校验和全量批次写入数据库分开处理；所有数据库写入和导入标记放在事务内，保留原始 ID 与时间。相同 ID 的不同内容必须显式阻止或处理，不能静默忽略。
- 迁移完成并校验前不删除或覆盖旧值；验证重复导入、部分写入失败、不可写数据库、磁盘满、完整性检查和并发访问。敏感凭据不得进入数据库或日志。
- 只在 macOS 已验证；Windows 当前不在本轮范围，不对其兼容性作结论。
