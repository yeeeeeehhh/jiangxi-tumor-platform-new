# CONTRACT.md · 肿瘤发病监测独立模块硬契约（v1.0 / 2026-11-14）

> 本文件与 `AGENT_ROLES.md` 由**主会话（集成者）**在并行分派前构建。
> 所有子 Agent 以本文件为唯一实现准绳；**不得修改本文件**。
> 权威需求源：`G:/Desktop/1_江西项目/03_源码_app/app-new-project/肿瘤发病监测最小可用开发前设计.md`（§4 六表、§5.1 十二步、§6.2 UI 十条、§7 覆盖表、§8.3 导出、§8.4 零冗余、附录 A 逐字原文）。
> 本文件解释权归主会话；契约未覆盖的细节取最小可用方案并在回报中标 `【假设】`。

---

## 1. 绝对边界（违反即 FAIL）

1. 新代码**只写在** `tumor-incidence-monitor/` 内。项目根目录任何既有文件（`app.html`、`tumor-config.js`、`monitor-module.js`、`*.test.cjs`、其它 `.md`）**零改动**。
2. **不 import / 不 require / 不 `<script src>` 模块目录之外的任何文件**；不引入 npm 包、CDN、框架、图表库、构建工具。
3. **禁止读取**根目录既有源码与其它方案文档。子 Agent 读取白名单见 `AGENT_ROLES.md §0.3`。
4. 六张表字段严格按 §4.1，**不新增任何业务字段**（无创建人/更新时间/操作日志/软删标记/缓存版本/周期选择器/预警等级存储字段）。
5. 附录 A 的 25 条功能点名称与验收描述**逐字保留**，含 `表格 或 CSV` / `表格 或 PDF` / `PDF/Word` 中的「或」与斜杠。
6. **G-02 自动扫描不是按钮**：`scan` 不得对应任何 `data-act`、不得出现在菜单、不得进 §7 覆盖表。
7. 单一管理员上下文，**不建角色/权限/登录态**。
8. 本机存储单一键 `jx.tumor-incidence-monitor.v1`，只持久化 `state.data`（六张表）。

---

## 2. 文件与全局 API

| 文件 | Owner | 全局导出 |
|---|---|---|
| `src/model.js` | A | `TumorModel`（UMD：`module.exports` + `globalThis.TumorModel`） |
| `src/ui.js` | B | `TumorUI`（UMD：`module.exports` + `globalThis.TumorUI`） |
| `src/styles.css` | C | — |
| `index.html` | C | — |
| `tests/*.cjs` / `verify/run-all.cjs` | D | — |
| `REVIEW.md` | E | — |
| `README.md` | 主会话 | — |

UMD 约束（重要，避免 src 内出现 `require(`）：

```js
// 两个 src/*.js 都用这一形态，且都写 globalThis
(function (root) {
  'use strict';
  const api = /* ... */;
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis[NAME] = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- `src/ui.js` 取 `globalThis.TumorModel`（**不 require model.js**）；UMD 里的 `NAME` 分别写死为 `'TumorModel'` / `'TumorUI'`。
- D 的测试加载顺序**必须**先 `require('../src/model.js')` 再 `require('../src/ui.js')`（路径相对 `tests/` 目录）；`verify/run-all.cjs` 用 `path.join(__dirname,'..','tests',file)` 定位。
- 顶层不得出现裸 `window` / `document` 引用（`mount` 内部可以）。

---

## 3. `TumorModel.REQUIREMENTS` —— 25 条逐字原文（A 必须原样内联）

数组，每项 `{ id, group, name, acceptance }`。`group` 取值：`肿瘤发病数据接入管理` / `肿瘤发病可视化配置管理` / `肿瘤发病预警规则管理`。**以下 `name` / `acceptance` 必须逐字复制，一个字符都不能改。**

| id | group | name | acceptance |
|---|---|---|---|
| R-01 | 肿瘤发病数据接入管理 | 肿瘤发病原始数据接入任务创建 | 管理员创建新的数据接入任务，填写接入ID、病例ID、上报机构编码、上报时间、数据版本号等信息，并提交 |
| R-02 | 肿瘤发病数据接入管理 | 肿瘤发病原始数据接入任务编辑 | 修改肿瘤发病已有数据接入任务的信息，如上报时间、数据版本号、同步状态等 |
| R-03 | 肿瘤发病数据接入管理 | 肿瘤发病原始数据接入任务删除 | 删除不再使用的肿瘤发病数据接入任务 |
| R-04 | 肿瘤发病数据接入管理 | 肿瘤发病原始数据接入记录查询 | 根据接入ID、病例ID、上报机构等条件查询数据接入记录 |
| R-05 | 肿瘤发病数据接入管理 | 肿瘤发病原始数据接入日志查看 | 查看肿瘤发病某条数据接入任务的错误日志、同步状态、最后处理时间等详细信息 |
| R-06 | 肿瘤发病数据接入管理 | 多维发病统计指标立方体配置 | 配置多维发病统计指标立方体，包括指标ID、统计维度组合、新发病例数、辖区人口数、发病率等 |
| R-07 | 肿瘤发病数据接入管理 | 多维发病统计指标立方体查询 | 查询肿瘤发病已配置的统计指标立方体信息，按指标ID、维度组合筛选 |
| R-08 | 肿瘤发病数据接入管理 | 多维发病统计指标立方体数据快照导出 | 将当前肿瘤发病统计指标立方体的数据快照导出为 表格 或 CSV 文件，用于备份或分析 |
| R-09 | 肿瘤发病可视化配置管理 | 发病趋势可视化配置创建 | 创建新的肿瘤发病可视化视图，设置图表类型、维度组合、时间范围、是否公开等参数 |
| R-10 | 肿瘤发病可视化配置管理 | 发病趋势可视化配置编辑 | 修改已有肿瘤发病可视化的配置信息，如时间范围、维度组合等 |
| R-11 | 肿瘤发病可视化配置管理 | 发病趋势可视化配置删除 | 删除不再使用的肿瘤发病可视化配置 |
| R-12 | 肿瘤发病可视化配置管理 | 发病趋势可视化配置查询 | 查询所有肿瘤发病可视化配置，按视图ID、图表类型筛选 |
| R-13 | 肿瘤发病可视化配置管理 | 发病趋势可视化配置缓存刷新 | 手动触发缓存刷新，更新肿瘤发病可视化数据 |
| R-14 | 肿瘤发病可视化配置管理 | 发病趋势可视化图表展示 | 展示发病趋势的图表（折线图、柱状图等），交互式筛选 |
| R-15 | 肿瘤发病预警规则管理 | 异常监测规则与阈值配置创建 | 创建新的异常监测规则，设置规则名称、监测对象、基准周期、波动阈值、预警等级等 |
| R-16 | 肿瘤发病预警规则管理 | 异常监测规则与阈值配置编辑 | 修改已有预警规则的参数，如阈值、基准周期等 |
| R-17 | 肿瘤发病预警规则管理 | 异常监测规则与阈值配置启用/停用 | 启用或停用某个预警规则 |
| R-18 | 肿瘤发病预警规则管理 | 异常监测规则与阈值配置查询 | 查询所有预警规则，按规则名称、监测对象筛选 |
| R-19 | 肿瘤发病预警规则管理 | 异常预警事件列表查询 | 查询所有异常预警事件，按触发时间、规则ID、状态筛选 |
| R-20 | 肿瘤发病预警规则管理 | 异常预警事件详情查看 | 查看某条预警事件的详细信息，包括实际值、基准值、偏差百分比、关联维度、预警状态等 |
| R-21 | 肿瘤发病预警规则管理 | 异常预警事件核查工单创建 | 针对预警事件创建核查工单，填写核查人、处理结果摘要等 |
| R-22 | 肿瘤发病预警规则管理 | 异常预警事件核查工单编辑 | 修改核查工单的处理结果、备注等信息 |
| R-23 | 肿瘤发病预警规则管理 | 异常预警事件核查工单关闭 | 关闭已完成的核查工单，填写关闭时间 |
| R-24 | 肿瘤发病预警规则管理 | 异常预警事件核查工单导出 | 将预警事件及核查工单导出为 表格 或 PDF 文件，用于上报或归档 |
| R-25 | 肿瘤发病预警规则管理 | 异常预警事件综合报告生成 | 生成包含预警数量、趋势、处理率等指标的综合报告（PDF/Word） |

> 格式词逐字保留于 `REQUIREMENTS`。**UI 按钮不写 `（表格 或 CSV）` 之类的格式括号**（避免辅助标签）；格式词不得从代码中消失。

---

## 4. 六张表、字段、枚举

### 4.1 `TumorModel.TABLES`（A 导出，B/D 消费）

```js
TABLES = {
  intake:  { title:'接入任务',   key:'接入ID', fields:['接入ID','病例ID','上报机构编码','上报时间','数据版本号','同步状态','错误日志','最后处理时间'], numeric:[] },
  cubes:   { title:'指标立方体', key:'指标ID', fields:['指标ID','统计维度组合','新发病例数','辖区人口数','发病率'], numeric:['新发病例数','辖区人口数','发病率'] },
  views:   { title:'可视化视图', key:'视图ID', fields:['视图ID','图表类型','维度组合','时间范围','是否公开'], numeric:[] },
  rules:   { title:'预警规则',   key:'规则ID', fields:['规则ID','规则名称','监测对象','基准周期','波动阈值','预警等级','启用状态'], numeric:['波动阈值'] },
  events:  { title:'预警事件',   key:'事件ID', fields:['事件ID','规则ID','触发时间','状态','实际值','基准值','偏差百分比','关联维度'], numeric:['实际值','基准值','偏差百分比'] },
  tickets: { title:'核查工单',   key:'工单ID', fields:['工单ID','eventId','核查人','处理结果摘要','备注','关闭时间','关闭状态'], numeric:[] }
}
```

- **G-07**：R-19 的「状态」与 R-20 的「预警状态」读**同一字段 `状态`**。P5 筛选标签写 `状态`，事件详情该行标签写 `预警状态`。不得存两份。
- **预警等级不落在 events 表**（§4.1 严格裁剪）。G-10「预警等级取规则配置值」由 `事件ID → 规则ID → rules[].预警等级` **派生展示**；P5 详情可显示该派生行。这是主会话对文档 §4.1 与 G-10 表面不一致的**集成解释**，标【假设】，不新增存储字段。
- `eventId` 是工单与事件的关系键（R-21），不是新业务字段。

### 4.2 枚举（`TumorModel.ENUMS`）

```js
ENUMS = {
  '同步状态': ['待同步','成功','失败'],
  '启用状态': ['启用','停用'],
  '状态':     ['待核查','已核查'],
  '关闭状态': ['未关闭','已关闭'],
  '是否公开': ['公开','不公开'],
  '图表类型': ['折线图','柱状图'],
  '预警等级': ['高','中','低']
}
```

### 4.3 必填集合（`TumorModel.REQUIRED`）

| 表 | 新建必填 | 说明 |
|---|---|---|
| intake | `接入ID, 病例ID, 上报机构编码, 上报时间, 数据版本号` | 其余三项由系统给默认值：`同步状态='待同步'`、`错误日志=''`、`最后处理时间=now()` |
| cubes | 全部 5 字段 | — |
| views | 全部 5 字段 | — |
| rules | `规则ID, 规则名称, 监测对象, 基准周期, 波动阈值, 预警等级` | `启用状态` 默认 `启用` |
| tickets | `核查人, 处理结果摘要` | `eventId` 由事件上下文带入，**不重复录入**；`备注=''`、`关闭时间=''`、`关闭状态='未关闭'` |
| events | — | 只由 `scan` 产生，不提供手工新建 |

`关闭工单` 额外要求：`关闭时间` 非空且 `处理结果摘要` 非空。

---

## 5. State 结构与最小种子

### 5.1 `state`

```js
{
  data: { intake:[], cubes:[], views:[], rules:[], events:[], tickets:[] },
  ui: {
    page: 'P1',                       // P1..P5
    filters: {
      intake: {接入ID:'', 病例ID:'', 上报机构编码:''},
      cubes:  {指标ID:'', 统计维度组合:''},
      views:  {视图ID:'', 图表类型:''},
      rules:  {规则名称:'', 监测对象:''},
      events: {触发时间:'', 规则ID:'', 状态:''}
    },
    selectedViewId: '',
    selectedEventId: '',
    chartFilter: '',
    drawer: null,       // {kind, mode?, id?, target?}
    errors: [],
    msg: '',
    download: null      // 最近一次下载 {filename, mime, content}
  }
}
```

- `state.ui` **不是业务字段**，不持久化。
- `ui.msg` 是瞬时结果文案，只在本次交互后出现，**不渲染常驻提示条**。

### 5.2 页面常量

```js
PAGES = [
  {id:'P1', title:'接入任务',   rs:'R-01,R-02,R-03,R-04,R-05'},
  {id:'P2', title:'指标立方体', rs:'R-06,R-07,R-08'},
  {id:'P3', title:'发病趋势',   rs:'R-09,R-10,R-11,R-12,R-13,R-14'},
  {id:'P4', title:'预警规则',   rs:'R-15,R-16,R-17,R-18'},
  {id:'P5', title:'预警事件',   rs:'R-19,R-20,R-21,R-22,R-23,R-24,R-25'}
]
```

`<h1>` 与导航文字都只用 `title`（对象名），**无副标题**。

### 5.3 最小种子（A 必须原样使用）

```js
SEED = {
  intake: [
    {接入ID:'IN-001', 病例ID:'C-001', 上报机构编码:'ORG-001', 上报时间:'2026-01-10', 数据版本号:'v1', 同步状态:'成功', 错误日志:'', 最后处理时间:'2026-01-10 09:00'},
    {接入ID:'IN-002', 病例ID:'C-002', 上报机构编码:'ORG-002', 上报时间:'2026-01-11', 数据版本号:'v1', 同步状态:'失败', 错误日志:'字段缺失', 最后处理时间:'2026-01-11 10:30'}
  ],
  cubes: [
    {指标ID:'M-001', 统计维度组合:'时间=2025Q4|地区=南昌市|癌种=肺', 新发病例数:100, 辖区人口数:100000, 发病率:0.001},
    {指标ID:'M-002', 统计维度组合:'时间=2026Q1|地区=南昌市|癌种=肺', 新发病例数:160, 辖区人口数:100000, 发病率:0.0016},
    {指标ID:'M-003', 统计维度组合:'时间=2025Q4|地区=九江市|癌种=胃', 新发病例数:80,  辖区人口数:100000, 发病率:0.0008},
    {指标ID:'M-004', 统计维度组合:'时间=2026Q1|地区=九江市|癌种=胃', 新发病例数:88,  辖区人口数:100000, 发病率:0.00088}
  ],
  views: [
    {视图ID:'V-001', 图表类型:'折线图', 维度组合:'时间|地区', 时间范围:'2025Q4-2026Q1', 是否公开:'公开'},
    {视图ID:'V-002', 图表类型:'柱状图', 维度组合:'时间|癌种', 时间范围:'2025Q4-2026Q1', 是否公开:'不公开'}
  ],
  rules: [
    {规则ID:'RU-001', 规则名称:'南昌市肺癌发病波动', 监测对象:'南昌市', 基准周期:'2025Q4', 波动阈值:50, 预警等级:'高', 启用状态:'启用'},
    {规则ID:'RU-002', 规则名称:'九江市胃癌发病波动', 监测对象:'九江市', 基准周期:'2025Q4', 波动阈值:50, 预警等级:'中', 启用状态:'启用'}
  ],
  events: [],   // 故意为空：事件由 scan 自动产生，证明 G-02
  tickets: []
}
```

`统计维度组合` 格式【澄清】：`key=value|key=value`，其中 `时间` 为时间维度取值（G-10 明确时间作为维度组合的一个维度，不新增字段）。`时间范围` 格式【澄清】：`起始时间-结束时间`，按字典序比较。

### 5.4 `load` 语义（确定性）

```
createInitialState() → data 全空 + ui 默认
load(storage):
  state = createInitialState()
  try { parsed = JSON.parse(storage.getItem(STORAGE_KEY)); if 合法 → state.data = parsed } catch {}
  if (六张表全空) state.data = 深拷贝(SEED)
  scan(state)                       // 内部机制，无按钮
  return state
```
`persist(state, storage)` 只写 `JSON.stringify(state.data)`，`try/catch`，不可用时返回 `{ok:false,...}` 但不抛错。

**自动扫描触发点（固定）**：`load`、`configureRule`、`editRule`、`toggleRule`（切到 `启用`）。`configureCube` / `editCube` **不触发**（避免重复事件；下次进入模块 `load` 时扫描）。D 可在主线中显式调用 `TumorModel.scan(state)` 证明机制，重复调用幂等。

### 5.5 `scan` 口径（G-10 确定性实现）

```
for 每条 rule where 启用状态 === '启用':
  dims = parseDims(cube.统计维度组合)  // {map, values[]}
  matched = cubes.filter(c => parseDims(c.统计维度组合).values.includes(rule.监测对象))
  base    = matched.find(c => dims(c).map['时间'] === rule.基准周期)
  if (!base) continue                              // 缺基准周期记录则跳过，不造数据
  current = matched.filter(c => dims(c).map['时间'] !== rule.基准周期)
                   .sort((a,b) => dims(b).map['时间'].localeCompare(dims(a).map['时间']))[0]
  if (!current) continue
  基准值 = Number(base.发病率); 实际值 = Number(current.发病率)
  if (!基准值) continue                            // 防除零，不造数据
  偏差百分比 = Math.round((实际值-基准值)/基准值*10000)/100
  if (Math.abs(偏差百分比) < Number(rule.波动阈值)) continue
  candidate = {规则ID:rule.规则ID, 触发时间:now(), 状态:'待核查',
               实际值, 基准值, 偏差百分比, 关联维度:current.统计维度组合}
  // 幂等去重（同一规则 / 同一维度 / 同值不重复建事件）
  if (events.some(e => e.规则ID===candidate.规则ID && e.关联维度===candidate.关联维度
                    && e.实际值===candidate.实际值 && e.基准值===candidate.基准值)) continue
  candidate.事件ID = nextId('EV', events)
  events.push(candidate); created.push(candidate)
return {created, skipped:<整数>}
```

> seed 下 `load` 结果：RU-001 偏差 60% ≥ 50 → 生成 `EV-001`；RU-002 偏差 10% < 50 → 不生成。**事件总数 1**。

### 5.6 其它模型口径

| API | 口径 |
|---|---|
| `query(state, table, filters)` | 逐字段子串匹配（数值字段转字符串后匹配）；`filters` 中空字符串忽略；返回原数组引用顺序的新数组 |
| `now()` | `new Date().toISOString().slice(0,16).replace('T',' ')` |
| `nextId(prefix, arr)` | `prefix + '-' + String(maxNum+1).padStart(3,'0')`，从已有主键尾部数字取 max |
| `coerce(table, payload)` | 对 `TABLES[table].numeric` 字段做 `Number(...)`；非数值保持原值由 `validate` 报错 |
| `validate(state, table, payload, mode)` | 只做 5 类校验：必填非空、主键唯一（create）、数值字段为数值、关闭前 `处理结果摘要` 非空、创建工单时事件存在。**不做格式强校验**。返回 `errors[]` |
| `chartData(state, 视图ID, chartFilter)` | 取 `views` 该条；`cubes` 先按 `统计维度组合.includes(chartFilter)` 过滤（空则不过滤）；再按 `时间范围` 的 `start-end` 字典序过滤 `时间` 维度；按 `时间` 分组求和 `发病率`；按 label 升序；返回 `[{label,value}]` |
| `refreshView(state, 视图ID)` | 按 G-09：`刷新 = 按当前立方体数据重新渲染该视图`。返回 `{ok:true, data: chartData(...), msg:'已刷新'}`。**不存缓存字段、不建缓存中间件、不做新鲜度提示**。UI 收到后强制重渲染（图表始终取当前 `chartData`） |
| `exportCubeSnapshot(state, filters)` | `{filename:'肿瘤发病统计指标立方体数据快照.csv', mime:'text/csv;charset=utf-8', content}`；content = `\uFEFF` + CSV，表头 = `TABLES.cubes.fields` 逐字，数据行 = `query(state,'cubes',filters)` |
| `exportEventsTickets(state, filters)` | `{filename:'异常预警事件核查工单.csv', mime:..., content}`；表头 = 事件 8 字段 + `核查人,处理结果摘要,备注,关闭时间,关闭状态`；每个事件至少一行（无工单则该行工单列为空），有 N 个工单则 N 行；数据范围 = `query(state,'events',filters)` |
| `buildReport(state, filters)` | `{filename:'异常预警事件综合报告.doc', mime:'application/msword', content, metrics}`；`metrics={预警数量, 趋势, 处理率}`；`预警数量=events(filters).length`；`趋势`=按 `触发时间` 前 10 字符分组的事件数量序列 `[{label,count}]`；`处理率=(已关闭工单数/事件总数)`，分母 0 记 0（G-11）；content 为**纯 HTML 字符串**（Word 可直接打开的 `.doc`），含 `预警数量` `趋势` `处理率` 三段文字与表格，**不含任何 `http://` / 外部 xmlns / 脚本** |
| CSV 转义 | 每个单元格 `"..."`，内部 `"` 翻倍；BOM `\uFEFF` 开头 |

所有写操作统一返回 `{ok, errors, msg}`，成功时 `ok:true, errors:[]`；非法状态迁移 `ok:false` 且 `errors` 给原因。

---

## 6. `TumorModel` API 签名（A 实现 / B、D 调用）

```
STORAGE_KEY, REQUIREMENTS, TABLES, ENUMS, REQUIRED, PAGES, SEED
createInitialState()                        -> state
load(storage)                               -> state
persist(state, storage)                     -> {ok, errors, msg}
query(state, table, filters)                -> array
get(state, table, id)                       -> record | null
now(), nextId(prefix, arr), coerce(table, payload), validate(state, table, payload, mode)

createIntake(state, payload)                -> {ok, errors, msg}      R-01
editIntake(state, 接入ID, payload)          -> {ok, errors, msg}      R-02（可改 上报时间/数据版本号/同步状态）
deleteIntake(state, 接入ID)                 -> {ok, errors, msg}      R-03（硬删，无级联）
intakeLog(state, 接入ID)                    -> {错误日志, 同步状态, 最后处理时间} | null   R-05

configureCube(state, payload)               -> {ok, errors, msg}      R-06
editCube(state, 指标ID, payload)            -> {ok, errors, msg}      R-06
exportCubeSnapshot(state, filters)          -> {filename, mime, content}   R-08

configureView(state, payload)               -> {ok, errors, msg}      R-09
editView(state, 视图ID, payload)            -> {ok, errors, msg}      R-10
deleteView(state, 视图ID)                   -> {ok, errors, msg}      R-11
refreshView(state, 视图ID)                  -> {ok, errors, msg, data}  R-13
chartData(state, 视图ID, chartFilter)       -> [{label,value}]        R-14

configureRule(state, payload)               -> {ok, errors, msg}      R-15（内部触发 scan）
editRule(state, 规则ID, payload)            -> {ok, errors, msg}      R-16（内部触发 scan）
toggleRule(state, 规则ID)                   -> {ok, errors, msg}      R-17（切到启用时内部触发 scan）
scan(state)                                 -> {created, skipped}     G-02 内部机制，无 UI 入口

eventDetail(state, 事件ID)                  -> record | null          R-20
createTicket(state, 事件ID, payload)        -> {ok, errors, msg}      R-21
editTicket(state, 工单ID, payload)          -> {ok, errors, msg}      R-22
closeTicket(state, 工单ID, payload)         -> {ok, errors, msg}      R-23（payload 含 关闭时间）
exportEventsTickets(state, filters)         -> {filename, mime, content}  R-24
buildReport(state, filters)                 -> {filename, mime, content, metrics}  R-25
```

### 6.1 `TumorUI` API 签名（B 实现 / C、D 调用）

```
TumorUI.render(state)                       -> HTML 字符串（纯函数，无 DOM 读写）
TumorUI.dispatch(state, action, payload)    -> {ok, errors, msg, state, download?}
TumorUI.mount(root, opts?)                  -> {getState, dispatch, destroy, root}
TumorUI.esc(v)                              -> 转义后的字符串
TumorUI.ACTIONS                             -> action 名数组（D 静态核对）
```

- `dispatch` **直接修改传入 `state`（不克隆）**，返回同一引用；不触碰 DOM。
- `dispatch` 内部按 `state.ui.drawer` 路由到 `TumorModel`；`download` 由 `exportCube` / `exportEventsTickets` / `buildReport` 产生。
- `mount(root, opts)`：`opts={storage, onDownload}`；默认 `storage` = `localStorage`；绑定委托 `click` / `input` / `change`；每次 dispatch 后 `persist` + 重新 `render` 写入 `root.innerHTML`；`input` 重渲染后**恢复焦点与光标**（按 `data-testid` 找回元素并 `setSelectionRange`）；`download` 走临时 `<a>` + `Blob`（或 `opts.onDownload`）。
- **所有输出统一 `esc()`**，防止文本破坏页面（§8.1）。

### 6.2 action 表（B 实现，D 逐项核对）

| action | payload | 效果 | R |
|---|---|---|---|
| `nav` | `{page}` | `ui.page` | — |
| `filter` | `{table, field, value}` | `ui.filters[table][field]` | R-04/07/12/18/19 |
| `chartFilter` | `{value}` | `ui.chartFilter` | R-14 |
| `selectView` | `{视图ID}` | `ui.selectedViewId` | R-14 |
| `selectEvent` | `{事件ID}` | `ui.selectedEventId` | R-20 |
| `newIntake` | — | `drawer={kind:'intake',mode:'create'}` | R-01 |
| `editIntake` | `{接入ID}` | `drawer={kind:'intake',mode:'edit',id}` | R-02 |
| `logIntake` | `{接入ID}` | `drawer={kind:'log',id}`（只读） | R-05 |
| `deleteIntake` | `{接入ID}` | `drawer={kind:'delete',target:'intake',id}` | R-03 |
| `newCube` | — | `drawer={kind:'cube',mode:'create'}` | R-06 |
| `editCube` | `{指标ID}` | `drawer={kind:'cube',mode:'edit',id}` | R-06 |
| `exportCube` | — | `exportCubeSnapshot(state, ui.filters.cubes)` → `download` | R-08 |
| `newView` | — | `drawer={kind:'view',mode:'create'}` | R-09 |
| `editView` | `{视图ID}` | `drawer={kind:'view',mode:'edit',id}` | R-10 |
| `deleteView` | `{视图ID}` | `drawer={kind:'delete',target:'view',id}` | R-11 |
| `refreshView` | `{视图ID}` | `refreshView` → 强制重渲染 | R-13 |
| `newRule` | — | `drawer={kind:'rule',mode:'create'}` | R-15 |
| `editRule` | `{规则ID}` | `drawer={kind:'rule',mode:'edit',id}` | R-16 |
| `toggleRule` | `{规则ID}` | `toggleRule` | R-17 |
| `newTicket` | `{事件ID}` | `drawer={kind:'ticket',mode:'create',id}` | R-21 |
| `editTicket` | `{工单ID}` | `drawer={kind:'ticket',mode:'edit',id}` | R-22 |
| `closeTicket` | `{工单ID}` | `drawer={kind:'closeTicket',id}` | R-23 |
| `exportEventsTickets` | — | `exportEventsTickets(state, ui.filters.events)` → `download` | R-24 |
| `buildReport` | — | `buildReport(state, ui.filters.events)` → `download` | R-25 |
| `submit` | `{...表单字段}` | 按 drawer 路由（下表） | 多条 |
| `confirmDelete` | — | 按 `drawer.target` 路由 | R-03/R-11 |
| `closeDrawer` | — | `drawer=null` | — |

**`submit` 路由表**

| drawer.kind | mode | 调用 | R |
|---|---|---|---|
| intake | create | `createIntake` | R-01 |
| intake | edit | `editIntake(id)` | R-02 |
| cube | create | `configureCube` | R-06 |
| cube | edit | `editCube(id)` | R-06 |
| view | create | `configureView` | R-09 |
| view | edit | `editView(id)` | R-10 |
| rule | create | `configureRule` | R-15 |
| rule | edit | `editRule(id)` | R-16 |
| ticket | create | `createTicket(id)` | R-21 |
| ticket | edit | `editTicket(id)` | R-22 |
| closeTicket | — | `closeTicket(id)` | R-23 |

`submit` 成功 → `drawer=null, errors=[], msg`；失败 → 保留 drawer、`errors` 渲染在抽屉内。
`confirmDelete`：`target='intake'`→`deleteIntake`；`target='view'`→`deleteView`。二次确认抽屉只有 `删除` / `取消` 两个按钮。

---

## 7. DOM 契约（B 实现 / C 提供容器 / D 断言）

### 7.1 骨架

```
render(state) =
  <nav class="tim-nav"> 5 × <button data-act="nav" data-page="Pn" data-testid="nav-Pn" data-r="...">title</button> </nav>
  + <section class="tim-page" data-page="<当前页>" data-testid="page-Pn">
       <h1 class="tim-title">title</h1>
       <div class="tim-filters">…筛选项…</div>       ← 必须在列表之前
       <div class="tim-toolbar">…列表级动作…</div>
       <table class="tim-table" data-testid="list-XXX">…</table>
       …详情 / 图表 / 工单区…
    </section>
  + (drawer ? <aside class="tim-drawer" data-testid="drawer" data-kind="...">…</aside> : '')
```

- 表格：`<thead><tr><th>字段名</th>…<th></th></tr></thead>`（动作列列头**留空**）；`<tbody><tr data-testid="row-<table>-<id>">` 每字段一个 `<td>`，最后一 `<td class="tim-actions">` 放**行内按钮**。
- 表单：`<label>字段名<input name="字段名" …></label>` 或 `<label>字段名<select name="字段名">…</select></label>`，**无 `placeholder`**。
- 抽屉：`<h2>` = 动作名（`创建接入任务` / `编辑接入任务` / `日志` / `新建立方体` / `编辑立方体` / `新建视图` / `编辑配置` / `新建规则` / `编辑规则` / `创建核查工单` / `编辑工单` / `关闭工单` / `删除接入任务` / `删除视图`），**不重复解释动作**。
- 每个承载需求的元素必须带 `data-r="R-xx"`（逗号分隔可多个）。25 个 `R-xx` 字面量都必须在 `src/ui.js` 源码中出现。
- 空态：`<tr><td colspan="N"><button data-act="newXxx" …>新建Xxx</button></td></tr>`，**只有一个可点动作**，不写引导长句。
- 错误块只在 `ui.errors.length > 0` 时渲染，且只在抽屉内。

### 7.2 `data-testid` 清单（D 断言用）

| 页面 | testid |
|---|---|
| 全局 | `nav-P1`…`nav-P5`、`page-P1`…`page-P5`、`drawer`、`drawer-submit`、`drawer-cancel`、`drawer-confirm` |
| P1 | `f-intake-id`, `f-intake-case`, `f-intake-org`, `list-intake`, `btn-new-intake` |
| P2 | `f-cube-id`, `f-cube-dim`, `list-cubes`, `btn-new-cube`, `btn-export-cube` |
| P3 | `f-view-id`, `f-view-type`, `view-select`, `list-views`, `btn-new-view`, `btn-edit-view`, `btn-delete-view`, `btn-refresh-view`, `chart-filter`, `chart-svg` |
| P4 | `f-rule-name`, `f-rule-target`, `list-rules`, `btn-new-rule` |
| P5 | `f-event-time`, `f-event-rule`, `f-event-status`, `list-events`, `btn-export-events`, `btn-build-report`, `event-detail`, `ticket-area`, `btn-new-ticket`, `btn-edit-ticket`, `btn-close-ticket` |

行内按钮：`btn-edit-<table>-<id>`、`btn-log-intake-<id>`、`btn-delete-<table>-<id>`、`btn-toggle-rule-<id>`（`<table>` 取 `intake/cubes/views/rules/events`）。

### 7.3 逐页内容

| 页 | 筛选（上） | 列表（中） | 行内操作 | 列表级动作 | 下方区 |
|---|---|---|---|---|---|
| P1 | `接入ID` `病例ID` `上报机构编码` | `list-intake`（8 列） | `编辑`(R-02) `日志`(R-05) `删除`(R-03) | `新建接入任务`(R-01) | 日志抽屉（只读，显示 `错误日志` `同步状态` `最后处理时间` 三项，R-05） |
| P2 | `指标ID` `统计维度组合` | `list-cubes`（5 列） | `编辑`(R-06) | `新建立方体`(R-06) `导出当前快照`(R-08) | — |
| P3 | `视图ID` `图表类型` | `list-views`（5 列，R-12） | `编辑配置`(R-10) `删除视图`(R-11) | `新建视图`(R-09) `缓存刷新`(R-13) | `view-select` + `chart-svg`（内联 SVG，折线/柱状按 `图表类型` 切换，R-14）+ `chart-filter`（交互式筛选，R-14） |
| P4 | `规则名称` `监测对象` | `list-rules`（7 列，`启用状态` 用行内徽标） | `编辑`(R-16) `启用`/`停用`(R-17) | `新建规则`(R-15) | — |
| P5 | `触发时间` `规则ID` `状态`（R-19 用「状态」） | `list-events`（8 列） | `详情`(R-20) | `导出事件及工单`(R-24) `生成综合报告`(R-25) | `event-detail`：至少 `实际值` `基准值` `偏差百分比` `关联维度` **`预警状态`**（R-20，读 `状态`）+ 派生 `预警等级`；`ticket-area`：`创建核查工单`(R-21) / `编辑`(R-22) / `关闭`(R-23) |

- **R-20 的「预警状态」与 R-19 的「状态」读同一字段**，两个原文词分别保留（列表筛选 vs 详情标签）。
- R-24 / R-25 **直接复用 `ui.filters.events`**，不重选条件。
- P3 图表用内联 `<svg>`：折线图 `<polyline>`、柱状图 `<rect>`；`<svg data-testid="chart-svg" data-r="R-14">` 内含 `chartData` 的每个 `label` 文本。

### 7.4 操作出现条件（按状态，不建权限矩阵）

| 操作 | 条件 |
|---|---|
| 编辑/删除 任务、视图、规则 | 记录存在 |
| 日志 | P1 行内常驻 |
| 启用/停用 | P4 行内切换；停用态不产生新事件（业务规则，非按钮） |
| 缓存刷新 | 视图已存在 |
| 创建核查工单 | 事件详情内、该事件尚无工单 |
| 编辑/关闭工单 | 工单 `关闭状态='未关闭'` |
| 导出/生成报告 | P5 工具栏常驻，复用当前筛选 |

---

## 8. UI 硬约束（§6.2 十条，静态可断言）

**禁止出现**（DOM 与源码）：

```
副标题 / eyebrow / 说明条 / 图例 / KPI 卡 / 统计磁贴 / 指标概览 /
辅助标签 / 引导长句 / 常驻提示条 / 按钮分组标题 /
placeholder= / tim-hint / tim-desc / tim-subtitle / tim-legend /
tim-kpi / tim-guide / tim-banner / tim-tooltip / tim-notice
```

- 页面标题只用对象名；表格列头即字段名；筛选项横排、标签即字段名。
- 状态用行内徽标（`<span class="tim-badge">`），无图例、无颜色说明。
- 错误提示只在出错时出现，直说原因与改法。
- 布局承担解释：**筛选在上、列表居中、操作在行内**、详情在下方/抽屉。
- 中性蓝、清晰层级、足够留白、**不用渐变与营销卡片**；所有类名前缀 `tim-`。

---

## 9. 静态扫描 FORBIDDEN（D 实现，扫描范围仅 `src/model.js` / `src/ui.js` / `src/styles.css` / `index.html`）

```
'副标题','eyebrow','说明条','图例','KPI','统计磁贴','指标概览','辅助标签','引导长句',
'placeholder=','tim-hint','tim-desc','tim-subtitle','tim-legend','tim-kpi','tim-guide',
'tim-banner','tim-tooltip','tim-notice','工作台','仪表盘','首页','待办','权限矩阵',
'角色矩阵','登录态','匿名访问','软删','回收站','级联','分页','批量操作','缓存中间件',
'新鲜度','定时调度','消息通知','误报','报告周期','echarts','chart.js','<script src=',
'https://','http://','cdn.','import ','require(','from \'','node_modules','app.html',
'tumor-config.js','monitor-module.js','jx.tumor-config.workspace.v1'
```

允许的例外（不得误判）：
- `index.html` 允许且**只允许** `<script src="src/model.js">` 与 `<script src="src/ui.js">`；`<script src=` 检查改为「不得出现除这两者之外的 script src」。
- `src/*.js` 中 `import ` / `require(` / `from '` **一律禁止**（本契约的 UMD 形态不需要）。
- `工作台` 等词若出现在 `REQUIREMENTS` 的逐字验收描述中，D 只扫描 `src/ui.js` 与 `src/styles.css` / `index.html` 的 UI 文案部分，不扫描 `REQUIREMENTS` 常量区；为避免歧义，A 把 `REQUIREMENTS` 放在 `model.js` **文件末尾**，D 对该文件的 FORBIDDEN 扫描跳过 `// REQUIREMENTS-BEGIN` … `// REQUIREMENTS-END` 之间的区块。

**零冗余结构扫描**（§8.4）：渲染产物中不得出现 `<div class="tim-kpi"`、`tim-legend`、第二个 `<h1>`、`<h2>` 出现在非抽屉处、导航超过 5 项。

---

## 10. 验证层交付要求（D）

三个测试文件 + 一个汇总入口，全部只用 node 内置模块（`assert` / `fs` / `path` / `vm`），不装包、不联网、不起服务。

### 10.1 `tests/acceptance.test.cjs` —— 25 条逐项断言

R-01～R-25 每条至少 1 条正向用例，按 §7 覆盖表验收方式。失败信息必须带 `R-xx`。建议用 `TumorUI.dispatch` 模拟用户动作，并断言 `render(state)` 产物包含对应原文词与 `data-r="R-xx"`。重点：
- R-05 断言日志抽屉同时出现 `错误日志` `同步状态` `最后处理时间`。
- R-08 / R-24 断言 `download.content` 以 `\uFEFF` 开头且表头逐字、内容含当前筛选行。
- R-20 断言详情同时出现 `实际值` `基准值` `偏差百分比` `关联维度` `预警状态`。
- R-23 断言 `关闭时间` 被记录且 `关闭状态='已关闭'`，未填 `处理结果摘要` 时 `ok:false`。
- R-25 断言 `metrics` 含 `预警数量` `趋势` `处理率`，content 含这三个词，且不含 `http://`。
- 原文逐字核对：`REQUIREMENTS` 25 条的 `name`/`acceptance` 与 §3 表格逐字相等。

### 10.2 `tests/e2e.test.cjs` —— 12 步端到端

严格按设计文档 §5.1 顺序，每步断言状态与数据；用内存 storage stub。必须含：
- 「编辑阈值 → 重扫 → 事件变化」链路（编辑 RU-002 阈值 50→5 → `scan` → 出现 `规则ID='RU-002'` 的事件）。
- 「停用后不再产生新事件」链路（停用 RU-001 → 新增立方体 → `scan` → 无 RU-001 新事件，已产生事件仍在）。
- 「事件 → 工单 → 导出/报告」链路（`selectEvent` → `newTicket` → `editTicket` → `closeTicket` → `exportEventsTickets` / `buildReport`，断言导出内容含该工单、报告 `处理率 > 0`）。
- 刷新持久化：写入 → `persist` → 新 `load(storage)` → 六表数据恢复、`事件总数` 不因重复 `scan` 增长。
- 断言用「是否存在 / 相对数量」而非绝对总数，避免自动扫描带来的脆弱性。

### 10.3 `tests/ui-contract.test.cjs` —— UI + 静态 + 零冗余

- `render(state)` 产物无 §8 禁止项；`tim-filters` 在 `tim-table` 之前；行内 `data-act` 位于 `<tr>` 内；空态只有一个 `<button>`；无错误时不渲染错误区。
- `esc()` 断言 `<script>` / `&` / `"` 被转义。
- `src/ui.js` 源码含全部 25 个 `R-xx` 字面量；`TumorUI.ACTIONS` 覆盖 §6.2 全部 action。
- §9 FORBIDDEN 扫描（含例外处理）。
- `index.html` 只引 `src/model.js` / `src/ui.js` / `src/styles.css`，无外部资源。

### 10.4 `verify/run-all.cjs`

顺序执行三个测试文件（`child_process.spawnSync(process.execPath, [file], {stdio:'inherit'})`），任一非 0 退出则 `process.exit(1)`；全绿打印 `ALL_PASS`。

---

## 11. 主会话集成验收（子 Agent 不负责）

1. `node --check` 遍历模块内所有 `.js`。
2. `node verify/run-all.cjs` → `ALL_PASS`。
3. `REVIEW.md` 无 FAIL。
4. 真实浏览器打开 `index.html`：P1 新建→日志、P3 建视图→刷新→折线/柱状切换+筛选、P5 事件详情→工单→导出/报告，DOM 取证。
5. 根目录既有文件零改动。

---

## 12. 已知文档内部不一致（主会话决议，标【假设】）

| 项 | 决议 |
|---|---|
| §4.1 事件表无 `预警等级`，但 G-10 要求「预警等级取规则配置值」 | 不新增存储字段；由 `事件ID→规则ID→rules[].预警等级` 派生展示于 P5 详情 |
| G-09「不存缓存字段」与 R-13「刷新后图表数据更新」 | `refreshView` 按当前立方体重算 `chartData` 并强制重渲染；图表始终取当前 `chartData`。这是手动触发形态，无缓存中间件、无新鲜度提示 |
| §5.1 步骤 8（自动扫描）在步骤 9（创建规则）之前 | 步骤 8 描述机制而非时序；实现上扫描由 `load` / `newRule` / `editRule` / `toggleRule` 内部触发，D 在主线中显式调用 `scan` 证明机制 |
| R-25「PDF/Word」与 §8.3 取 `.doc` | 只产 `.doc`；`REQUIREMENTS` 逐字保留 `PDF/Word` |
