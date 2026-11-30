# 肿瘤发病监测 · 独立模块

完全独立的小模块，**不改动、不引用、不复用**项目根目录任何既有代码与样式。

## 入口

```
tumor-incidence-monitor/index.html
```

浏览器直接打开即可（`file://` 或任意静态服务器）。页面自带导航：接入任务 / 指标立方体 / 发病趋势 / 预警规则 / 预警事件。

> `file://` 下个别浏览器会限制 `localStorage`；持久化验证请用静态服务器打开，数据键为 `jx.tumor-incidence-monitor.v1`。

## 目录

| 文件 | 职责 |
|---|---|
| `AGENT_ROLES.md` | 多 Agent 角色定义（A 数据层 / B 交互层 / C 壳与样式 / D 验证层 / E 契约评审） |
| `CONTRACT.md` | 主会话构建的实现硬契约：25 条逐字原文、六表字段、API、DOM/testid、验证口径 |
| `index.html` | 独立入口 |
| `src/model.js` | 六张表、校验、自动扫描、CSV / Word 兼容 `.doc` 内容生成 |
| `src/ui.js` | 5 页渲染、抽屉、内联 SVG 图表、事件委托与下载 |
| `src/styles.css` | 独立中性蓝样式，类名前缀 `tim-` |
| `tests/*.test.cjs` | 25 条逐项断言 / 12 步端到端 / UI 约束与零冗余静态扫描 |
| `verify/run-all.cjs` | 一键回归入口 |
| `REVIEW.md` | E 角色交叉评审报告 |
| `BROWSER_SMOKE_P5.png` | 真实浏览器 P5 冒烟截图 |

## 验证

```bash
node verify/run-all.cjs
```

结果：

```
ACCEPTANCE_PASS: 25/25 需求逐项断言 + 25 条原文逐字核对，共 238 条断言
E2E_PASS: §5.1 十二步 + 三条链路 + 刷新持久化，共 193 条断言
UI_CONTRACT_PASS: §8 UI 约束 + §9 静态扫描 + 零冗余结构 + esc + ACTIONS + index.html 资源，共 804 条断言
ALL_PASS
```

真实浏览器冒烟（ego-browser，`file://` 入口）：

1. P1 日志抽屉显示 `错误日志 / 同步状态 / 最后处理时间`；新建接入任务落库并出现在列表。
2. P3 缓存刷新、视图切换（折线 `<polyline>` → 柱状 `<rect>`）、图表交互式筛选均生效并保留输入焦点；浏览器计算样式确认折线 `stroke=rgb(43,95,168)`、柱 `fill=rgb(43,95,168)`、图表文字 `fill=rgb(90,107,130)`，着色规则实际命中。
3. P5 预警事件详情显示五项 + 派生 `预警等级`；创建工单 → 关闭工单 → 导出 CSV → 生成 `.doc` 综合报告；下载文件内容已核对，含 `预警数量 / 趋势 / 处理率`。
4. 页面仅 5 项导航、单一 `<h1>`、无 `scan` 按钮、存储键独立于旧模块。

## 边界

- 自动扫描是内部机制（`load` / 新建规则 / 编辑规则 / 启用规则时触发），**不是按钮、不是菜单项**。
- 无登录态、无角色权限系统、无 KPI 卡、无工作台、无缓存中间件、无图表库、无外部资源。
- 25 条招标功能点名称与验收描述逐字保存在 `TumorModel.REQUIREMENTS`，`表格 或 CSV` / `表格 或 PDF` / `PDF/Word` 未改写。
