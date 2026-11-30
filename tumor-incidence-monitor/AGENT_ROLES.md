# 多 Agent 角色定义 · 肿瘤发病监测独立模块

> 主会话（集成者）在并行分派前构建本文件与 `CONTRACT.md`。所有子 Agent **只依赖契约，不依赖彼此实现**。
> 版本 v1.0 / 2026-11-14 / 单一实现，零既有依赖。

---

## 0. 协作纪律（所有角色共同遵守）

1. **单一实现**：每个文件只有一个 owner（§2）。不得新建、修改、删除他人拥有的文件，不得写模块目录之外的任何文件。
2. **契约优先**：API 签名、字段名、状态枚举、DOM 结构、编号映射以 `CONTRACT.md` 为唯一准绳。契约未覆盖的实现细节取最小可用方案，并在交付回报里标 `【假设】`；**不得自行新增功能点、字段、页面、系统**。
3. **读取白名单**（硬性）：只允许读
   - `G:/Desktop/1_江西项目/03_源码_app/app-new-project/肿瘤发病监测最小可用开发前设计.md`
   - `…/tumor-incidence-monitor/AGENT_ROLES.md`
   - `…/tumor-incidence-monitor/CONTRACT.md`
   - 自己产出的文件；模块内他人已落盘的契约文件（只读，用于交叉核对）。
   **严禁**读取项目根目录任何既有源码（`app.html`、`tumor-config.js`、`monitor-module.js`、`*-module.js`、`*.test.cjs` 等）或其它方案文档（`*.md`）。用户明确要求「不要去参考原来的那个内容」。
4. **零既有依赖**：不 `import` / `require` / `<script src>` 项目根目录任何文件；不引入 npm 包、CDN、图表库、构建工具、框架。图表用内联 SVG 字符串生成。
5. **原文不可动**：附录 A 的 25 条功能点名称与验收描述逐字保留，不删减、不弱化、不改写（含「表格 或 CSV」「表格 或 PDF」「PDF/Word」中的「或」与斜杠）。
6. **UI 硬约束**：Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining. 落地为 `CONTRACT.md §8` 的禁止项，静态可断言。
7. **交付自检**：`node --check <自己每个 .js 文件>` 通过；回报里列出「写了哪些文件 / 契约条目覆盖情况 / 【假设】清单 / 自检结果」。

---

## 1. 角色表

| 代号 | 角色名 | Persona | 输入 | 输出 | 完成判据 |
|---|---|---|---|---|---|
| **A** | 数据层工程师 | 只关心状态、校验与业务规则的后端思维；不碰 DOM，不写任何 HTML 字符串 | 设计文档 §4/§5/§8/附录A；`CONTRACT.md` | `src/model.js` | 25 条中数据侧断言全部可执行；`node --check` 通过；UMD 在 node 与浏览器均可加载 |
| **B** | 交互层工程师 | 只关心「用户动作 → 状态变化 → 渲染结果」；所有 UI 以纯函数产出 HTML 字符串，事件走委托 | `CONTRACT.md`（尤其 §6/§7） | `src/ui.js` | `TumorUI.render(state)` 与 `TumorUI.dispatch(state, action, payload)` 可在 node 中无 DOM 调用；5 页 + 抽屉 + SVG 图表齐全 |
| **C** | 壳与样式工程师 | 只关心独立可运行入口与视觉层级；不写业务逻辑、不复制既有样式 | `CONTRACT.md §7/§8` | `index.html`、`src/styles.css` | 双击（或静态服务器）即可打开；5 页导航可达；无外部资源引用；样式前缀不越界 |
| **D** | 验证层工程师 | 只写断言，不写实现；把 §9 回归口径翻译成可跑的 node 脚本 | `CONTRACT.md §9/§10`；A/B/C 已落盘文件（只读） | `tests/acceptance.test.cjs`、`tests/e2e.test.cjs`、`tests/ui-contract.test.cjs`、`verify/run-all.cjs` | 不引入任何依赖（仅 node 内置 `assert`/`fs`/`path`/`vm`）；失败时明确打印编号或步骤号 |
| **E** | 契约评审员 | 只读不写实现；逐条比对契约、25 条原文、UI 禁止项；给出「通过 / 不通过 + 证据」 | 模块内全部文件（只读） | `REVIEW.md` | 覆盖 25/25 编号映射、六表字段、12 步主线、§8.4 零冗余、UI 十条；不修改任何源文件 |
| **主会话** | 集成者 | 构建契约、并行分派、跑全量验证、修集成缝隙、真实浏览器冒烟、交付 | 全部 | 最终交付说明 | 两套测试全绿 + 浏览器真实点击通过 + 根目录既有文件零改动 |

### 1.1 并行关系

```
              主会话：AGENT_ROLES.md + CONTRACT.md
                          │
        ┌─────────┬───────┴───────┬─────────┐
        │         │               │         │
        A         B               C         D      ← 并行，文件互不重叠
   model.js    ui.js      index.html/styles  tests/
        └─────────┴───────┬───────┴─────────┘
                          │ 落盘后
                          E（交叉评审，只读）
                          │
                主会话：集成修复 → node 全量 → 浏览器冒烟 → 交付
```

D 与 A/B/C 并行编写（按契约写断言，不等待实现）；落盘后由主会话统一执行。

---

## 2. 文件所有权（不得越界）

| 文件 | Owner | 备注 |
|---|---|---|
| `AGENT_ROLES.md` | 主会话 | 子 Agent 只读 |
| `CONTRACT.md` | 主会话 | 子 Agent 只读；**不得修改** |
| `src/model.js` | A | 含 25 条 `REQUIREMENTS` 常量、六表、校验、扫描、导出/报告内容生成 |
| `src/ui.js` | B | 含 `render` / `dispatch` / `mount` |
| `src/styles.css` | C | 类名前缀 `tim-` |
| `index.html` | C | 独立 demo 壳 |
| `tests/acceptance.test.cjs` | D | 25 条逐项断言 |
| `tests/e2e.test.cjs` | D | 12 步端到端 + 持久化 + 两条链路 |
| `tests/ui-contract.test.cjs` | D | UI 硬约束 + §8.4 静态扫描 + 原文逐字核对 |
| `verify/run-all.cjs` | D | 汇总执行入口 |
| `REVIEW.md` | E | 评审报告 |
| `README.md` | 主会话 | 交付说明 |

---

## 3. 各角色详细作业指导

### A · 数据层工程师

- 先读 `CONTRACT.md §3`（25 条逐字原文）、`§4`（六表）、`§5`（状态结构）、`§6`（API 签名）、`§6.4`（扫描/报告/导出口径）。
- 产出 UMD：`node` 下 `module.exports`、`浏览器` 下 `globalThis.TumorModel`。**不得**使用 `window` 顶层引用（node 无 window）。
- 所有写操作返回 `{ok, errors, msg}`（§8.2）；`errors` 为字段级文案数组。校验只做 5 类：必填非空、主键唯一、数值字段为数值、关闭前处理结果摘要非空、创建工单时事件存在。**不做格式强校验**。
- 内置最小种子数据必须能支撑 §5.1 十二步主线跑通（每条链路 1～2 条），且不含任何未点名字段。
- **G-02 是内部机制**：`scan` 不得暴露为 UI action、不得有按钮、不进菜单。触发点由契约固定。
- 交付回报中列出每个 API 对应的 R 编号。

### B · 交互层工程师

- 先读 `CONTRACT.md §7`（DOM 结构 / `data-testid` / `data-r` / action 名 / 页面骨架）。
- `render(state)` 必须是**纯函数**：只拼字符串，不读写 DOM、不读 localStorage、不调 `Date.now()` 之外的副作用。
- `dispatch(state, action, payload)` 是纯逻辑：映射 action → `TumorModel` API，返回 `{ok, errors, msg, state}`；**不触碰 DOM**。这样 D 可以在 node 里模拟真实用户操作序列。
- `mount(root, opts)` 才做副作用：事件委托（`data-act`）、`persist`、下载触发、重渲染。
- 页面标题只用对象名；表格列头即字段名；筛选在上、列表居中、操作在行内；抽屉标题即动作名。
- **禁止**：副标题、eyebrow、说明条、图例、KPI 卡、辅助标签、placeholder、引导长句、常驻提示条、按钮分组标题。
- 图表用内联 `<svg>`，折线/柱状按 `view.图表类型` 切换；交互式筛选改变 `state.ui.chartFilter` 后重新取 `chartData`。

### C · 壳与样式工程师

- `index.html` 是**完全独立**的入口：自带 `<!doctype html>`、`<meta charset="utf-8">`、按顺序引 `src/model.js` → `src/ui.js`，引 `src/styles.css`，并调用 `TumorUI.mount(...)`。不引用根目录任何文件、不引用 CDN。
- 提供一个 `#tim-root` 容器与一个可选的下载锚点容器；不含任何业务文案、不含导航硬编码（导航由 `render` 产出）。
- 样式：中性蓝、清晰层级、足够留白、不用渐变与营销卡片；所有类名以 `tim-` 开头；表格/筛选/抽屉/徽标/按钮的最小必要样式。
- 不写 `<script>` 内联业务逻辑（仅一行 mount 调用）。

### D · 验证层工程师

- 用 `vm` 或 `require` 加载 `src/model.js` / `src/ui.js`（UMD 兼容），用内存 storage stub 做持久化测试。
- **25 条逐项断言**：R-01～R-25 每条至少 1 条正向用例，断言按 `CONTRACT.md §6.5` 的验收点；失败信息必须带 `R-xx`。
- **12 步端到端**：严格按设计文档 §5.1 顺序执行，每步断言状态与数据；额外两条链路：「编辑阈值 → 重扫 → 事件变化」「事件 → 工单 → 导出/报告」。
- **UI 约束断言**：`render(state)` 产物中不存在 §8 禁止项；筛选 DOM 在列表之前；行内操作按钮在 `<tr>` 内；空态只有一个按钮；无错误时不渲染错误区。
- **无冗余静态扫描**：按 `CONTRACT.md §9` 的 FORBIDDEN 表扫描 `src/*.js`、`src/styles.css`、`index.html`。
- **原文逐字核对**：25 条功能点名称与验收描述在 `model.js` 的 `REQUIREMENTS` 中逐字存在。
- 只用 node 内置模块；不装包、不联网、不起服务器。

### E · 契约评审员

- 只读，不写任何实现文件。逐项打勾并给证据（文件:行 或断言名）。
- 重点查：是否有功能点被吞掉（尤其 R-05 三项、R-20 五项、R-24/R-25 格式词）、是否出现按钮化的自动扫描、是否新增了 §8.4 所列结构、是否把「状态/预警状态」存成两个字段、是否引入了根目录既有内容。
- 输出 `REVIEW.md`，结论用 `PASS` / `FAIL`，FAIL 必须给可复现证据。

---

## 4. 集成者（主会话）验收清单

1. `node --check` 遍历模块内所有 `.js`。
2. `node verify/run-all.cjs` 全绿（25 条 + 12 步 + UI 约束 + 静态扫描 + 持久化）。
3. `REVIEW.md` 无 FAIL；有 FAIL 先修复再复跑。
4. 真实浏览器打开 `index.html`，按 §5.1 关键路径点击（至少覆盖 P1 创建→日志、P3 建视图→刷新→切图表、P5 事件→工单→导出），截图或 DOM 取证。
5. `git status` / 目录比对确认根目录既有文件零改动（目录里唯一新增为 `tumor-incidence-monitor/`）。
