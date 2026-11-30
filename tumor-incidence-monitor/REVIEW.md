# REVIEW.md — 角色 E 契约评审

> 评审口径：仅做静态契约核对；按指令未运行测试。主会话已回报全量测试 ALL_PASS，本报告以最终落盘快照为准。

**总结论：10/10 PASS，FAIL 数量 0。**

## 总表

| 项 | 结论 | 证据 |
|---|---|---|
| 1. 25/25 编号映射 | PASS | `src/ui.js:4-10` 的 PAGES.rs 覆盖 R-01…R-25；承载需求的元素带 `data-r`：`src/ui.js:201,221,282-283,351,363,365,371,401,457,488,541,557,562`；`tests/ui-contract.test.cjs:170-175` 断言 25 个 R 字面量与 ACTIONS 覆盖；`src/model.js:625-649` REQUIREMENTS 与 `CONTRACT.md:59-83` 逐字相等，特殊格式词见 `src/model.js:632,648,649`；`tests/acceptance.test.cjs:455-468` 做 25 条原文逐字核对。 |
| 2. 六表字段 | PASS | `src/model.js:6-13` TABLES 与 `CONTRACT.md:93-101` 一致，无新增业务字段；`src/model.js:11` events 恰 8 字段且无「预警等级」存储字段；`src/model.js:12` tickets 含 `eventId`；`src/ui.js:67` R-19 筛选读「状态」，`src/ui.js:407` R-20「预警状态」读同一「状态」字段；`CONTRACT.md:104-105` 明确同一字段与派生展示口径。 |
| 3. 自动扫描 | PASS | 最终 grep：`src/ui.js` 无 `scan` 命中，故无 `data-act="scan"`、菜单项或扫描按钮；`src/ui.js:79-88` ACTIONS 27 项无 scan，`tests/acceptance.test.cjs`、`tests/ui-contract.test.cjs:170-175` 亦断言无 scan；`src/model.js` 中 scan 触发点仅 `:192`(load)、`:506`(configureRule)、`:517`(editRule)、`:526`(toggleRule，且仅 `启用` 时)；函数定义 `:226`、导出 `:611`；`src/model.js:230` 仅启用规则参与扫描，`:261-267` 按规则ID/关联维度/实际值/基准值幂等去重；`tests/e2e.test.cjs:147-154` 重复 scan 幂等、`:242-257` CHAIN-2 停用后不再产生新事件、`:288-311` PERSIST 重复 scan 不增长。 |
| 4. 12 步主线 | PASS | 设计文档 `§5.1:107-118` 十二步与 `tests/e2e.test.cjs` 的 step 标签逐项同序：`:46,57,67,76,89,109,127,147,156,174,186,208`；三条链路 `:226` CHAIN-1、`:242` CHAIN-2、`:259` CHAIN-3；刷新持久化 `:288-311` PERSIST；`tests/e2e.test.cjs:313-314` 输出 STEP/CHAIN 上下文与 `E2E_PASS: §5.1 十二步 + 三条链路 + 刷新持久化`。 |
| 5. UI 十条硬约束 | PASS | `tests/ui-contract.test.cjs:93-97` render 产物 UI 禁止项、`:99-106` 筛选在列表之前、`:108-128` 行内操作在 `<tr>` 内、`:130-136` 空态单按钮、`:231-248` 错误块仅出错时出现、`:138-154` 零冗余结构；`src/ui.js:419-421` filters→toolbar→table、`:265-266` 行内按钮置于 `tr/td`、`:275-278` 空态单按钮、`:560-563` 页面 `h1` 仅对象名、`:495-503` 抽屉标题即动作名、`:541` 抽屉容器承载动作名；`src/ui.js:331,344,351` 内联 rect/polyline/svg；最终 grep `src/` 与 `index.html` 无 `placeholder`；`src/styles.css:1-366` 类名选择器均为 `tim-` 前缀。 |
| 6. §8.4 零冗余 / §9 FORBIDDEN | PASS | `tests/ui-contract.test.cjs:185-209` 静态扫描例外正确：`:186-196` 按 `// REQUIREMENTS-BEGIN`…`// REQUIREMENTS-END` 跳过 model.js REQUIREMENTS 区块，`:198-208` 四文件扫描矩阵，`:206` 仅对 index.html 跳过 `<script src=`；`src/model.js:623,651` 为区块边界；`tests/ui-contract.test.cjs:211-230` index.html 例外：`:217-218` 只允许且必须恰为 `src/model.js`、`src/ui.js` 两个 script src，`:222-223` link 恰为 `src/styles.css`，`:225` 无外部资源；`index.html:7,11,12` 仅 3 个本地资源；最终 grep：`src/model.js`、`src/ui.js`、`src/styles.css`、`index.html` 无 `import ` / `require(` / `from '` / `cdn.` / `echarts` / `chart.js` / `工作台` / `权限矩阵` / `缓存中间件` / KPI 等命中；`tests/ui-contract.test.cjs:138-154` 断言无 `tim-kpi` / `tim-legend` 等扩展结构。 |
| 7. 导出口径 | PASS | `src/model.js:407-417` R-08 CSV：`:408` 表头取 TABLES.cubes.fields、`:415` 内容以 `\uFEFF` 开头；`:419-441` R-24 CSV：`:420` 表头逐字为 events 8 字段 + 5 个工单摘要字段、`:439` `\uFEFF` 开头；`tests/acceptance.test.cjs:194-206,415-431` 断言 BOM 与表头逐字；`src/model.js:451-496` R-25：`:491` 文件名 `.doc`、`:492` `application/msword`、`:470-489` 纯 HTML，最终 grep `src/model.js` 无 `http://`；`:457-468` metrics 含 预警数量 / 趋势 / 处理率，`:458` 分母 0 记 0；`src/ui.js:684,690` R-24/R-25 均复用 `ui.filters.events`，`src/ui.js:646-651` R-08 复用 `ui.filters.cubes`；`tests/acceptance.test.cjs:433-451` 断言 R-25 下载口径。 |
| 8. 独立边界 | PASS | `index.html:7,11,12,13` 仅引 `src/styles.css`、`src/model.js`、`src/ui.js` 与内联 mount，不引项目根目录文件；最终模块内 grep `app.html|tumor-config.js|monitor-module.js|jx.tumor-config.workspace.v1` 仅命中 `CONTRACT.md:12,471-472`、`AGENT_ROLES.md:17`、`tests/ui-contract.test.cjs:42-43` 的禁用词表，源码/HTML 零命中；`jx.tumor-incidence-monitor.v1` 仅 `src/model.js:4` 与 `CONTRACT.md:19` 一致。 |
| 9. 角色文件所有权 | PASS | 对照 `AGENT_ROLES.md:56-71` 所有权表：A=`src/model.js`、B=`src/ui.js`、C=`src/styles.css`+`index.html`、D=`tests/acceptance.test.cjs`+`tests/e2e.test.cjs`+`tests/ui-contract.test.cjs`+`verify/run-all.cjs`；最终目录在实现/验证目录下仅见上述 owner 文件，未见 A/B/C/D 越界新建源码或测试文件；`README.md` 属主会话 owner（§2）。写入历史无法静态证明，见风险。 |
| 10. 可运行性 | PASS | UMD 双导出：`src/model.js:620-621`（module.exports + globalThis.TumorModel）、`:652` 给同一 api 对象追加 REQUIREMENTS；`src/ui.js:903-904`（module.exports + globalThis.TumorUI）、`:100` 取 `globalThis.TumorModel` 不 require model.js；加载顺序 `index.html:11-12` 为 model.js → ui.js，测试 `tests/*.cjs:1-3`（ui-contract 另 `:4-5`）均先 require model.js 再 ui.js；测试仅用 `assert/fs/path` 等 node 内置模块；`verify/run-all.cjs:1-12` 用 `child_process.spawnSync` 逐个执行三个测试、任一非 0 即 exit(1)、全通过才输出 `ALL_PASS`；主会话已回报全量测试 ALL_PASS。 |

## FAIL 清单

无

## 【假设】与风险

1. 按指令未运行任何测试；本表为静态契约核对。主会话回报的 `ALL_PASS` 仅作交付状态说明，不替代静态证据。
2. 评审期间检测到并发落盘：`src/model.js` 696→653 行、`src/ui.js` 906→905 行、`tests/ui-contract.test.cjs` 249→250 行；本表以最后一次一致快照为准。主会话应在全部落盘停稳后保留 `ALL_PASS` 结果。
3. 文件所有权无 VCS 历史可证，仅按最终目录集合 + `AGENT_ROLES.md §2` 推定。最终目录另出现 `README.md` 与 `BROWSER_SMOKE_P5.png`，二者均为主会话产物（交付说明文档与真实浏览器 P5 冒烟截图），已确认归属，无需清理。
4. `events` 空态按钮为 `exportEventsTickets` / R-24（`src/ui.js:76,278`），而非 `CONTRACT.md:400` 的通用 `newXxx` 示例；因 `CONTRACT.md:131` 规定事件只由 scan 产生、无手工新建入口，按最小可用解释处理。
5. 空态行只有 1 个按钮（`tests/ui-contract.test.cjs:130-136`），但工具栏按钮常驻，P1 空态下 `src/ui.js:290` 与 `:278` 可能同页出现两个「新建接入任务」；契约 §7.3 将列表级动作与空态动作分开定义，未作为本表结论变更。
6. 抽屉提交/取消/确认按钮（`src/ui.js:533-539`）未单独带 `data-r`，R 编号由抽屉容器 `src/ui.js:541` 承载；`CONTRACT.md:399` 未强制逐按钮标注。
7. `src/model.js:652` 在 `module.exports` / `globalThis` 赋值之后给同一 `api` 对象追加 `REQUIREMENTS`，依赖对象引用共享，Node 与浏览器均成立但耦合较脆；若以后重新赋值 `api` 会丢该属性。
8. 格式词「表格 或 CSV」「表格 或 PDF」「PDF/Word」仅逐字保留在 REQUIREMENTS；实现按 `CONTRACT.md:538` 各取一种（CSV / CSV / .doc），UI 不显示格式括号。
9. 「预警等级」为派生展示（`src/ui.js:408-410` 读 rules），events 表无存储字段（`CONTRACT.md:105`）；`buildReport` 下载内容含 `<h1>`（`src/model.js:471`），但非 `render(state)` 产物，不触犯 §9 零冗余结构扫描。
10. 集成观察闭环：`src/ui.js:351` 原产出裸 `<svg>`，与 `src/styles.css:304,309,315,318` 的 `.tim-chart` 后代选择器未闭合；真实浏览器计算样式曾显示折线 `stroke: none`、柱状 `fill: rgb(0, 0, 0)`。主会话在评审后已把图表包入 `div.tim-chart`，浏览器复验折线 `stroke: rgb(43, 95, 168)`、柱状 `fill: rgb(43, 95, 168)`、文字 `fill: rgb(90, 107, 130)`；`tests/ui-contract.test.cjs` 增补 4 条容器/CSS 作用域断言，`UI_CONTRACT_PASS` 由 800 增至 804 条，`ALL_PASS` 复跑通过。
