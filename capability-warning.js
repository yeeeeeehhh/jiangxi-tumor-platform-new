/*
 * 专科能力评估预警 · UI 层（预警检测 ▸ 专科能力评估预警 / ca-workbench）
 * 单页 3 页签：评估基线(标准层) → 证据归集(证据层) → 评分与审核(结论层)
 * 只做渲染与事件代理；业务与状态机全部委托 capability-warning-data.js 的 A2–A5。
 *
 * 接入纪律（开发前 gate 固化）：
 *  - 只包装 window.renderPage，绝不包装 navigateTo（保留 warning-v2.js 的 closeDialog 清理）
 *  - 仅 id === 'ca-workbench' 接管，其余原样透传并保留返回值
 *  - 命中时用 replaceState 钉 '#ca-workbench'，禁用 pushState；页签/子表/弹窗不写 hash
 *  - 事件代理仅识别 'ca:' 动作前缀与 data-ca:* 属性；样式限定 #pageContainer
 *  - 独立命名空间 window.CAW，不覆盖 window.QCM / CAWData 等
 *  - 详情一律弹窗，不新增隐藏详情路由、不改 initApp 白名单
 */
(function () {
  'use strict';
  var D = window.CAWData;
  if (!D) { /* 数据层必须先于本文件加载 */ return; }
  var A2 = D.A2, A3 = D.A3, A4 = D.A4, A5 = D.A5;
  var esc = D.esc, fmt = function (v) { return v === null || v === undefined || v === '' ? '—' : String(v); };
  var ROUTE = 'ca-workbench';

  var ST = {
    tab: 'baseline',           // baseline | evidence | report
    sub: 'tech',               // evidence 子表：tech | quality | complex
    q: {},                     // 当前查询条件
    modal: null,               // { type, kind, id, mode, payload }
    notice: ''                 // 页面内提示（不污染宿主 toast）
  };

  /* ── 样式注入（限定 #pageContainer；模态框全局但带 caw- 前缀）───────── */
  function injectStyle() {
    if (document.getElementById('caw-style')) return;
    var s = document.createElement('style');
    s.id = 'caw-style';
    s.textContent = [
      '#pageContainer .caw-page{padding:4px 2px 24px;color:var(--text,#1f2937);font-size:13px}',
      '#pageContainer .caw-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:14px}',
      '#pageContainer .caw-title{font-size:19px;font-weight:700;color:var(--primary,#3d5a80);margin:0 0 4px}',
      '#pageContainer .caw-sub{color:#64748b;font-size:12px;line-height:1.7}',
      '#pageContainer .caw-agentbar{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0}',
      '#pageContainer .caw-agent{display:inline-flex;align-items:center;gap:5px;background:#eef2f7;border:1px solid #dbe3ec;border-radius:14px;padding:3px 10px;font-size:11px;color:#3d5a80}',
      '#pageContainer .caw-agent b{font-weight:700}',
      '#pageContainer .caw-flow{margin:10px 0 0;font-size:11.5px;color:#475569;background:#f8fafc;border-left:3px solid #3d5a80;padding:8px 12px;border-radius:0 6px 6px 0;line-height:1.8}',
      '#pageContainer .caw-tabs{display:flex;gap:4px;border-bottom:2px solid #e2e8f0;margin:16px 0 0}',
      '#pageContainer .caw-tab{border:0;background:transparent;padding:10px 18px;font-size:13px;font-weight:600;color:#64748b;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-2px}',
      '#pageContainer .caw-tab.active{color:var(--primary,#3d5a80);border-bottom-color:var(--primary,#3d5a80)}',
      '#pageContainer .caw-tab .caw-badge{display:inline-block;margin-left:6px;background:#3d5a80;color:#fff;border-radius:9px;padding:0 6px;font-size:10px;font-weight:700}',
      '#pageContainer .caw-panel{padding:16px 0}',
      '#pageContainer .caw-bar{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;margin-bottom:12px}',
      '#pageContainer .caw-bar .caw-f{display:flex;flex-direction:column;gap:3px}',
      '#pageContainer .caw-bar label{font-size:11px;color:#64748b}',
      '#pageContainer .caw-in, #pageContainer .caw-sel, #pageContainer .caw-ta{border:1px solid #cbd5e1;border-radius:5px;padding:6px 9px;font-size:12px;min-width:130px;background:#fff;color:#1f2937;font-family:inherit}',
      '#pageContainer .caw-ta{width:100%;min-height:64px;resize:vertical}',
      '#pageContainer .caw-btn{border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:5px;padding:6px 12px;font-size:12px;cursor:pointer;font-family:inherit}',
      '#pageContainer .caw-btn:hover{border-color:#3d5a80;color:#3d5a80}',
      '#pageContainer .caw-btn.primary{background:#3d5a80;border-color:#3d5a80;color:#fff}',
      '#pageContainer .caw-btn.primary:hover{background:#324a68;color:#fff}',
      '#pageContainer .caw-btn.danger{color:#b91c1c;border-color:#fecaca}',
      '#pageContainer .caw-btn.sm{padding:3px 8px;font-size:11px}',
      '#pageContainer .caw-subtabs{display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap}',
      '#pageContainer .caw-subtab{border:1px solid #cbd5e1;background:#fff;border-radius:16px;padding:5px 14px;font-size:12px;cursor:pointer;color:#475569}',
      '#pageContainer .caw-subtab.active{background:#3d5a80;border-color:#3d5a80;color:#fff}',
      '#pageContainer .caw-tablewrap{overflow:auto;border:1px solid #e2e8f0;border-radius:7px;background:#fff}',
      '#pageContainer table.caw-t{border-collapse:collapse;width:100%;font-size:12px;white-space:nowrap}',
      '#pageContainer .caw-t th{background:#f1f5f9;color:#475569;text-align:left;padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;position:sticky;top:0}',
      '#pageContainer .caw-t td{padding:7px 10px;border-bottom:1px solid #f1f5f9;color:#334155}',
      '#pageContainer .caw-t tr:last-child td{border-bottom:0}',
      '#pageContainer .caw-t .caw-ops{display:flex;gap:5px}',
      '#pageContainer .caw-empty{padding:26px;text-align:center;color:#94a3b8;font-size:12px}',
      '#pageContainer .caw-note{background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:6px;padding:9px 12px;font-size:12px;margin-bottom:12px;line-height:1.7}',
      '#pageContainer .caw-ok{background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;border-radius:6px;padding:9px 12px;font-size:12px;margin-bottom:12px}',
      '#pageContainer .caw-kpi{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}',
      '#pageContainer .caw-kpi .caw-k{background:#f8fafc;border:1px solid #e2e8f0;border-radius:7px;padding:10px 14px;min-width:110px}',
      '#pageContainer .caw-k b{display:block;font-size:19px;color:#3d5a80}',
      '#pageContainer .caw-k span{font-size:11px;color:#64748b}',
      '.caw-modal-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:3000;display:flex;align-items:flex-start;justify-content:center;padding:5vh 16px;overflow:auto}',
      '.caw-modal{background:#fff;border-radius:10px;width:min(920px,96vw);box-shadow:0 18px 50px rgba(15,23,42,.28);overflow:hidden}',
      '.caw-modal-h{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;background:#3d5a80;color:#fff}',
      '.caw-modal-h h3{margin:0;font-size:15px;font-weight:600}',
      '.caw-modal-h button{border:0;background:transparent;color:#fff;font-size:20px;cursor:pointer;line-height:1}',
      '.caw-modal-b{padding:18px;max-height:72vh;overflow:auto;font-size:13px;color:#334155}',
      '.caw-modal-f{padding:12px 18px;border-top:1px solid #e2e8f0;display:flex;justify-content:flex-end;gap:8px}',
      '.caw-modal-f .caw-btn{padding:7px 16px;font-size:13px}',
      '.caw-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
      '.caw-form .caw-fi{display:flex;flex-direction:column;gap:4px}',
      '.caw-form .caw-fi.full{grid-column:1/-1}',
      '.caw-form label{font-size:12px;color:#475569;font-weight:600}',
      '.caw-form .caw-in,.caw-form .caw-sel,.caw-form .caw-ta{width:100%;box-sizing:border-box;min-width:0}',
      '.caw-form .caw-hint{font-size:11px;color:#94a3b8}',
      '.caw-dl{display:grid;grid-template-columns:150px 1fr;gap:0;border:1px solid #e2e8f0;border-radius:7px;overflow:hidden}',
      '.caw-dl dt{background:#f8fafc;padding:8px 12px;font-size:12px;color:#64748b;border-bottom:1px solid #eef2f7;font-weight:600}',
      '.caw-dl dd{margin:0;padding:8px 12px;font-size:12.5px;border-bottom:1px solid #eef2f7;word-break:break-all}',
      '.caw-sec{margin:16px 0 8px;font-size:13.5px;font-weight:700;color:#3d5a80;border-left:3px solid #3d5a80;padding-left:8px}',
      '.caw-chart{margin:8px 0}',
      '.caw-chart .caw-row{display:flex;align-items:center;gap:8px;margin:6px 0;font-size:12px}',
      '.caw-chart .caw-row .caw-lb{width:150px;color:#475569;flex:none}',
      '.caw-chart .caw-bar-bg{flex:1;background:#eef2f7;border-radius:5px;height:16px;overflow:hidden}',
      '.caw-chart .caw-bar-fill{height:100%;background:linear-gradient(90deg,#3d5a80,#5b8db8);border-radius:5px}',
      '.caw-chart .caw-bar-fill.bench{background:linear-gradient(90deg,#b7791f,#d69e2e)}',
      '.caw-chart .caw-val{width:56px;text-align:right;font-weight:600;flex:none}',
      '.caw-pill{display:inline-block;border-radius:10px;padding:2px 9px;font-size:11px;font-weight:600}',
      '.caw-pill.wait{background:#fffbeb;color:#92400e}',
      '.caw-pill.pass{background:#ecfdf5;color:#065f46}',
      '.caw-pill.rej{background:#fef2f2;color:#b91c1c}',
      '.caw-err{color:#b91c1c;font-size:12px;margin-top:8px}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ── 下载（Blob + createObjectURL；CSV 的 BOM 已在数据层加好）────────── */
  function download(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime + ';charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) {} }, 0);
      return true;
    } catch (e) { return false; }
  }
  function toast(msg, type) { if (typeof window.toast === 'function') window.toast(msg, type || 'success'); }

  /* ── 表单字段描述（逐项对应用户字段清单）────────────────────────────── */
  var FORM_META = {
    catalog: [
      ['techId', '技术ID', 'text', '如 T-005'], ['name', '名称', 'text', ''],
      ['category', '分类', 'text', '如 微创手术'], ['code', 'ICD-9-CM-3或CPT编码', 'text', '如 ICD-9-CM-3 43.99'],
      ['highDifficulty', '是否高难度', 'bool', ''], ['enabled', '启用状态', 'bool', ''],
      ['cancers', '适用癌种', 'text', '多个用逗号分隔'], ['firstOrg', '首次开展机构', 'text', '机构编码'],
      ['includedAt', '纳入能力评估体系时间', 'date', '']
    ],
    tech: [
      ['orgCode', '机构编码', 'org', ''], ['deptId', '科室ID', 'text', '如 D-ONC'],
      ['techId', '技术ID', 'text', '须存在于评估基线'], ['period', '统计周期', 'period', '如 2026Q1'],
      ['caseCount', '开展例数', 'number', ''], ['complicationCount', '并发症发生例数', 'number', ''],
      ['complicationTypes', '并发症类型', 'text', '多个用逗号分隔'],
      ['operatorTitles', '技术操作者职称分布', 'text', '如 正高2/副高4/主治3'],
      ['source', '数据来源', 'text', '如 病案首页']
    ],
    quality: [
      ['indicatorId', '指标ID', 'text', '如 QI-JX-A01-4'], ['orgCode', '机构编码', 'org', ''],
      ['deptId', '科室ID', 'text', ''], ['period', '统计周期', 'period', ''],
      ['indicatorType', '指标类型', 'indicatorType', ''], ['value', '指标值', 'number', ''],
      ['benchmark', '参考基准值', 'number', ''], ['formulaVersion', '计算公式版本', 'formulaVersion', ''],
      ['sourceSystem', '数据来源系统', 'text', '如 病案首页系统']
    ],
    complex: [
      ['featureId', '特征记录ID', 'text', '如 CF-JX-A01-4'], ['orgCode', '机构编码', 'org', ''],
      ['patientName', '患者姓名', 'text', ''], ['patientId', '病案号', 'text', ''],
      ['sex', '性别', 'sex', ''], ['age', '年龄', 'number', ''],
      ['admitDate', '收治日期', 'date', ''], ['icd10', '诊断编码', 'text', '如 C34.1'],
      ['diagnosis', '诊断名称', 'text', ''], ['stage', '临床分期', 'stage', ''],
      ['factors', '疑难特征', 'text', '多个用逗号分隔'],
      ['isLevel4', '四级手术', 'bool', ''], ['isMdt', 'MDT讨论', 'bool', ''],
      ['isReferredBack', '外转回流', 'bool', ''], ['cmi', 'CMI值', 'number', '']
    ]
  };
  var KIND_LABEL = { catalog: '肿瘤诊疗技术项目', tech: '机构技术开展与熟练度记录', quality: '医疗质量核心指标', complex: '疑难病例收治特征记录' };
  // 各实体允许的 5 个动作（实体2/4 第5动作为导出CSV，无详情；实体1/3/5 含详情查看）
  var ACTIONS = {
    catalog: ['新增', '编辑', '删除', '查询', '详情查看'],
    tech: ['创建', '编辑', '删除', '查询', '导出CSV'],
    quality: ['新增', '编辑', '删除', '查询', '详情查看'],
    complex: ['创建', '编辑', '删除', '查询', '导出CSV']
  };

  /* ── 通用渲染小件 ───────────────────────────────────────────────────── */
  function btn(act, label, cls, attrs) {
    return '<button type="button" class="caw-btn ' + (cls || '') + '" data-ca="ca:' + act + '" ' + (attrs || '') + '>' + label + '</button>';
  }
  function filters(kind) {
    var map = {
      catalog: [['techId', '技术ID'], ['name', '名称'], ['category', '分类'], ['cancers', '适用癌种']],
      tech: [['orgCode', '机构编码'], ['deptId', '科室ID'], ['techId', '技术ID'], ['period', '统计周期']],
      quality: [['orgCode', '机构编码'], ['deptId', '科室ID'], ['indicatorType', '指标类型'], ['period', '统计周期']],
      complex: [['orgCode', '机构编码'], ['period', '统计周期']]
    };
    var s = '<div class="caw-bar">';
    (map[kind] || []).forEach(function (f) {
      s += '<div class="caw-f"><label>' + esc(f[1]) + '</label><input class="caw-in" data-ca-filter="' + f[0] + '" value="' + esc(ST.q[f[0]] || '') + '" placeholder="' + esc(f[1]) + '"></div>';
    });
    s += btn('query', '查询', 'primary') + ' ' + btn('reset', '重置');
    s += '</div>';
    return s;
  }
  function tableOf(kind, rows) {
    var f = D.FIELDS[kind], pk = D.PK[kind];
    // 列表不展示内部主键列（tech._id 是内部主键），但操作需它
    var cols = f.filter(function (x) { return x[0] !== '_id'; });
    var s = '<div class="caw-tablewrap"><table class="caw-t"><thead><tr>';
    cols.forEach(function (c) { s += '<th>' + esc(c[1]) + '</th>'; });
    s += '<th>操作（' + ACTIONS[kind].join(' / ') + '）</th></tr></thead><tbody>';
    if (!rows.length) {
      s += '<tr><td colspan="' + (cols.length + 1) + '"><div class="caw-empty">无匹配数据。可用「新增/创建」补充，或调整查询条件。</div></td></tr>';
    }
    rows.forEach(function (r) {
      s += '<tr>';
      cols.forEach(function (c) {
        var v = r[c[0]];
        var txt = typeof v === 'boolean' ? (v ? '是' : '否') : fmt(v);
        if (c[0] === 'enabled') txt = v ? '启用' : '停用';
        if (c[0] === 'highDifficulty') txt = v ? '是' : '否';
        s += '<td title="' + esc(txt) + '">' + esc(String(txt).length > 26 ? String(txt).slice(0, 26) + '…' : txt) + '</td>';
      });
      var id = String(r[pk]);
      s += '<td><div class="caw-ops">';
      s += btn('edit', '编辑', 'sm', 'data-ca-kind="' + kind + '" data-ca-id="' + esc(id) + '"');
      s += btn('del', '删除', 'sm danger', 'data-ca-kind="' + kind + '" data-ca-id="' + esc(id) + '"');
      if (kind === 'catalog' || kind === 'quality') s += btn('detail', '详情查看', 'sm', 'data-ca-kind="' + kind + '" data-ca-id="' + esc(id) + '"');
      s += '</div></td></tr>';
    });
    s += '</tbody></table></div>';
    return s;
  }

  /* ── 页签① 评估基线（A2）──────────────────────────────────────────── */
  function renderBaseline() {
    var ov = D.overview();
    var s = '<div class="caw-kpi">';
    s += '<div class="caw-k"><b>' + ov.catalog + '</b><span>技术项目总数</span></div>';
    s += '<div class="caw-k"><b>' + ov.enabled + '</b><span>启用状态基线</span></div>';
    s += '<div class="caw-k"><b>' + ov.tech + '</b><span>被证据引用条数</span></div>';
    s += '</div>';
    s += '<div class="caw-note"><b>标准层 · 定义「评什么」</b>：仅「启用状态」的技术项目进入评分基线与生成前置校验；停用项目保留历史但不参与打分。A2 基线主管只维护本目录，不消费评分结果。</div>';
    s += '<div class="caw-bar">' + btn('new', '新增技术项目', 'primary', 'data-ca-kind="catalog"') + '</div>';
    s += filters('catalog');
    s += tableOf('catalog', A2.list(ST.q));
    return s;
  }

  /* ── 页签② 证据归集（A3）──────────────────────────────────────────── */
  function renderEvidence() {
    var ov = D.overview();
    var s = '<div class="caw-kpi">';
    s += '<div class="caw-k"><b>' + ov.tech + '</b><span>机构技术开展记录</span></div>';
    s += '<div class="caw-k"><b>' + ov.quality + '</b><span>医疗质量核心指标</span></div>';
    s += '<div class="caw-k"><b>' + ov.complex + '</b><span>疑难病例收治特征</span></div>';
    s += '</div>';
    s += '<div class="caw-note"><b>证据层 · 定义「拿什么评」</b>：三类证据按 <b>机构编码 + 统计周期</b> 归集（疑难病例记录无科室ID，故不按科室归集）。A3 只写证据，不写目录/报告。机构技术开展、疑难病例两类导出 CSV；医疗质量核心指标提供详情查看（公式正文/数据来源/历史值）。</div>';
    s += '<div class="caw-subtabs">';
    [['tech', '机构技术开展与熟练度'], ['quality', '医疗质量核心指标'], ['complex', '疑难病例收治特征']].forEach(function (t) {
      s += '<button type="button" class="caw-subtab' + (ST.sub === t[0] ? ' active' : '') + '" data-ca="ca:sub" data-ca-sub="' + t[0] + '">' + t[1] + '</button>';
    });
    s += '</div>';
    var kind = ST.sub, label = KIND_LABEL[kind];
    s += '<div class="caw-bar">' + btn('new', (kind === 'quality' ? '新增' : '创建') + label, 'primary', 'data-ca-kind="' + kind + '"');
    if (kind === 'tech' || kind === 'complex') s += ' ' + btn('export-csv', '导出 CSV / 表格', '', 'data-ca-kind="' + kind + '"');
    s += '</div>';
    s += filters(kind);
    s += tableOf(kind, A3.list(kind, ST.q));
    return s;
  }

  /* ── 页签③ 评分与审核（A4 + A5）───────────────────────────────────── */
  function pill(st) {
    var c = st === '已归档' ? 'pass' : st === '已驳回' ? 'rej' : 'wait';
    return '<span class="caw-pill ' + c + '">' + esc(st) + '</span>';
  }
  function renderReport() {
    var ov = D.overview(), a = ov.audit;
    var s = '<div class="caw-kpi">';
    s += '<div class="caw-k"><b>' + ov.reports + '</b><span>报告总数</span></div>';
    s += '<div class="caw-k"><b>' + a['待审核'] + '</b><span>待审核</span></div>';
    s += '<div class="caw-k"><b>' + a['已归档'] + '</b><span>已归档(终态)</span></div>';
    s += '<div class="caw-k"><b>' + a['已驳回'] + '</b><span>已驳回(待回流)</span></div>';
    s += '</div>';
    s += '<div class="caw-flow"><b>结论层闭环</b>：基线+三类证据 →（生成前置校验）→ 待审核 → <b>通过=已归档终态</b> / <b>驳回=已驳回(必填意见+待补清单)</b> → 证据归集补录/编辑 → <b>重新生成(新报告+新快照，保留被驳回件)</b> → 待审核 → 再审核；任意状态可导出 Word 兼容文件。A4 只消费 A2/A3，A5 只消费 A4。</div>';
    s += '<div class="caw-bar">' + btn('gen', '生成综合评分报告', 'primary', '') + '</div>';
    s += '<div class="caw-bar">';
    s += '<div class="caw-f"><label>机构编码</label><input class="caw-in" data-ca-filter="orgCode" value="' + esc(ST.q.orgCode || '') + '" placeholder="机构编码"></div>';
    s += '<div class="caw-f"><label>评估周期</label><input class="caw-in" data-ca-filter="period" value="' + esc(ST.q.period || '') + '" placeholder="如 2026Q1"></div>';
    s += '<div class="caw-f"><label>审核状态</label><select class="caw-sel" data-ca-filter="auditStatus"><option value="">全部</option>' +
      ['待审核', '已归档', '已驳回'].map(function (x) { return '<option' + (ST.q.auditStatus === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>';
    s += btn('query', '查询', 'primary') + ' ' + btn('reset', '重置');
    s += '</div>';
    var rows = A4.listReports(ST.q);
    var s2 = '<div class="caw-tablewrap"><table class="caw-t"><thead><tr>' +
      ['报告编号', '机构编码 / 名称', '评估周期', '技术能力', '医疗质量', '收治难度', '总评分', '排名', '对标标杆机构', '生成时间', '审核状态', '版本', '操作（详情/导出/审核/回流）'].map(function (x) { return '<th>' + x + '</th>'; }).join('') +
      '</tr></thead><tbody>';
    if (!rows.length) s2 += '<tr><td colspan="13"><div class="caw-empty">暂无报告。点击「生成综合评分报告」开始闭环。</div></td></tr>';
    rows.forEach(function (r) {
      s2 += '<tr>';
      [r.reportId.slice(0, 14) + '…', r.orgCode + ' / ' + r.orgName, r.period, r.dimensions.tech, r.dimensions.quality, r.dimensions.complexity,
        r.totalScore, r.rank + '/' + r.rankTotal, (r.benchmarkOrg || '—') + (r.benchmarkScore !== null ? '(' + r.benchmarkScore + ')' : ''),
        String(r.generatedAt).slice(0, 16).replace('T', ' ')].forEach(function (v) { s2 += '<td>' + esc(fmt(v)) + '</td>'; });
      s2 += '<td>' + pill(r.auditStatus) + '</td><td>' + esc(r.version) + (r.basedOn ? ' <span title="基于被驳回件重新生成">↻</span>' : '') + '</td>';
      s2 += '<td><div class="caw-ops">';
      s2 += btn('report-detail', '详情查看', 'sm', 'data-ca-id="' + esc(r.reportId) + '"');
      s2 += btn('doc', '导出Word', 'sm', 'data-ca-id="' + esc(r.reportId) + '"');
      if (r.auditStatus === '待审核') s2 += btn('audit', '审核', 'sm', 'data-ca-id="' + esc(r.reportId) + '"');
      if (r.auditStatus === '已驳回') s2 += btn('regen', '回流再生成', 'sm', 'data-ca-id="' + esc(r.reportId) + '"');
      s2 += '</div></td></tr>';
    });
    s2 += '</tbody></table></div>';
    return s + s2;
  }

  /* ── 整页 ───────────────────────────────────────────────────────────── */
  function renderPage() {
    var ov = D.overview();
    var s = '<div class="caw-page">';
    s += '<div class="caw-head"><div>';
    s += '<h2 class="caw-title">专科能力评估预警</h2>';
    s += '<div class="caw-sub">预警检测子模块 · 按「标准层 → 证据层 → 结论层」自构信息架构（非功能点直排）。与「专科画像 ▸ 肿瘤专科能力分析」的分工：那边是只读分析展示，本工作台是<b>管理员可写评估 + 报告生成/审核闭环</b>。</div>';
    s += '<div class="caw-agentbar">';
    [['A2', '基线主管'], ['A3', '证据归集员'], ['A4', '评分引擎'], ['A5', '审核闭环官']].forEach(function (x) {
      var ag = D.agents[x[0]];
      s += '<span class="caw-agent" title="' + esc(ag.duty) + '"><b>' + x[0] + '</b> ' + x[1] + ' · ' + esc(ag.name) + '</span>';
    });
    s += '</div></div>';
    s += '<div class="caw-k" style="min-width:0"><b>' + A4.weightText.split('=')[0] + '</b><span>' + esc(A4.weightText) + '</span></div>';
    s += '</div>';
    if (ST.notice) {
      s += '<div class="' + (ST.notice.indexOf('失败') >= 0 || ST.notice.indexOf('不满足') >= 0 ? 'caw-note' : 'caw-ok') + '">' + esc(ST.notice) + '</div>';
    }
    s += '<div class="caw-tabs">';
    [['baseline', '① 评估基线 · 标准层', ov.enabled], ['evidence', '② 证据归集 · 证据层', ov.tech + ov.quality + ov.complex], ['report', '③ 评分与审核 · 结论层', ov.reports]].forEach(function (t) {
      s += '<button type="button" class="caw-tab' + (ST.tab === t[0] ? ' active' : '') + '" data-ca="ca:tab" data-ca-tab="' + t[0] + '">' + t[1] + '<span class="caw-badge">' + t[2] + '</span></button>';
    });
    s += '</div><div class="caw-panel">';
    s += ST.tab === 'baseline' ? renderBaseline() : ST.tab === 'evidence' ? renderEvidence() : renderReport();
    s += '</div></div>';
    return s + (ST.modal ? renderModal() : '');
  }

  /* ── 弹窗：详情 / 表单 / 生成 / 审核 ────────────────────────────────── */
  function dl(pairs) {
    var s = '<dl class="caw-dl">';
    pairs.forEach(function (p) { s += '<dt>' + esc(p[0]) + '</dt><dd>' + (p[2] ? p[1] : esc(fmt(p[1]))) + '</dd>'; });
    return s + '</dl>';
  }
  function fieldInput(kind, key, label, type, hint, rec, disabled) {
    var v = rec && rec[key] !== undefined ? rec[key] : '';
    var id = 'caw-f-' + key;
    var s = '<div class="caw-fi"><label for="' + id + '">' + esc(label) + '</label>';
    if (type === 'bool') {
      var on = v === true || v === 'true' || v === 1 || v === '1';
      s += '<select class="caw-sel" id="' + id + '" data-ca-field="' + key + '"' + (disabled ? ' disabled' : '') + '><option value="true"' + (on ? ' selected' : '') + '>' + (key === 'enabled' ? '启用' : '是') + '</option><option value="false"' + (!on ? ' selected' : '') + '>' + (key === 'enabled' ? '停用' : '否') + '</option></select>';
    } else if (type === 'org') {
      var orgs = D.orgKeys();
      s += '<input class="caw-in" list="caw-orgs" id="' + id + '" data-ca-field="' + key + '" value="' + esc(v) + '"' + (disabled ? ' disabled' : '') + '><datalist id="caw-orgs">' + orgs.map(function (o) { return '<option value="' + esc(o.orgCode) + '">' + esc(o.name) + '</option>'; }).join('') + '</datalist>';
    } else if (type === 'period') {
      var ps = D.periodKeys();
      s += '<input class="caw-in" list="caw-periods" id="' + id + '" data-ca-field="' + key + '" value="' + esc(v) + '"' + (disabled ? ' disabled' : '') + '><datalist id="caw-periods">' + ps.map(function (p) { return '<option value="' + esc(p) + '"></option>'; }).join('') + '</datalist>';
    } else if (type === 'indicatorType') {
      s += '<select class="caw-sel" id="' + id + '" data-ca-field="' + key + '" data-ca-reload="formulaVersion"><option value="">请选择</option>' + Object.keys(D.FORMULA_LIB).map(function (k) { return '<option' + (v === k ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select>';
    } else if (type === 'sex') {
      s += '<select class="caw-sel" id="' + id + '" data-ca-field="' + key + '">' + ['男', '女'].map(function (k) { return '<option' + (v === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select>';
    } else if (type === 'stage') {
      s += '<select class="caw-sel" id="' + id + '" data-ca-field="' + key + '">' + ['I期', 'II期', 'III期', 'IV期', '不详'].map(function (k) { return '<option' + (v === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select>';
    } else if (type === 'formulaVersion') {
      var curType = readField('indicatorType') || (rec && rec.indicatorType) || '';
      var vers = (D.FORMULA_LIB[curType] ? Object.keys(D.FORMULA_LIB[curType]) : ['v1.0', 'v1.1']);
      s += '<select class="caw-sel" id="' + id + '" data-ca-field="' + key + '" data-ca-version="1">' + vers.map(function (k) { return '<option' + (v === k ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select>';
    } else {
      var t = type === 'number' ? 'number' : type === 'date' ? 'date' : 'text';
      s += '<input class="caw-in" type="' + t + '"' + (type === 'number' ? ' step="any"' : '') + ' id="' + id + '" data-ca-field="' + key + '" value="' + esc(v) + '" placeholder="' + esc(hint || '') + '"' + (disabled ? ' disabled' : '') + '>';
    }
    if (hint) s += '<span class="caw-hint">' + esc(hint) + '</span>';
    return s + '</div>';
  }
  function readField(key) {
    var el = document.querySelector('.caw-modal [data-ca-field="' + key + '"]');
    return el ? el.value : '';
  }
  function renderForm(kind, mode, rec) {
    var s = '<div class="caw-form">';
    FORM_META[kind].forEach(function (f) {
      var disabled = mode === 'edit' && (f[0] === D.PK[kind] || f[0] === 'techId' && kind === 'catalog');
      s += fieldInput(kind, f[0], f[1], f[2], f[3], rec, disabled);
    });
    s += '</div>';
    s += '<div class="caw-sec">字段清单核对</div>';
    s += '<div class="caw-sub" style="font-size:11.5px">' + esc(KIND_LABEL[kind]) + '：' + D.FIELDS[kind].filter(function (x) { return x[0] !== '_id'; }).map(function (x) { return x[1]; }).join(' · ') + '（' + (D.FIELDS[kind].length - (kind === 'tech' ? 1 : 0)) + ' 项逐项落库）</div>';
    return s;
  }
  function renderModal() {
    var m = ST.modal, title = '', body = '', footer = '';
    var errHtml = m.__err ? '<div class="caw-err">操作未成功：' + esc(m.__err) + '</div>' : '';
    if (m.type === 'form') {
      title = (m.mode === 'edit' ? '编辑' : (m.kind === 'quality' ? '新增' : '创建')) + ' · ' + KIND_LABEL[m.kind];
      body = renderForm(m.kind, m.mode, m.rec);
      footer = btn('close', '取消') + ' ' + btn('save', '保存', 'primary', 'data-ca-kind="' + m.kind + '" data-ca-mode="' + m.mode + '" data-ca-id="' + esc(m.id || '') + '"');
    } else if (m.type === 'detail-catalog') {
      var r = A2.detail(m.id);
      title = '详情查看 · 肿瘤诊疗技术项目';
      body = r ? dl(D.FIELDS.catalog.map(function (f) { return [f[1], typeof r[f[0]] === 'boolean' ? (r[f[0]] ? '是' : '否') : r[f[0]]]; })) +
        '<div class="caw-sec">被证据引用情况（只读）</div>' + dl([['关联开展记录条数', r.usage.evidenceCount], ['涉及统计周期', r.usage.periods.join('、') || '—']]) : '<div class="caw-empty">记录不存在</div>';
      footer = btn('close', '关闭', 'primary');
    } else if (m.type === 'detail-quality') {
      var d = A3.detail('quality', m.id);
      title = '详情查看 · 医疗质量核心指标';
      if (d) {
        var rr = d.record;
        body = dl(D.FIELDS.quality.map(function (f) { return [f[1], rr[f[0]]]; }));
        body += '<div class="caw-sec">计算公式正文（由 指标类型 + 计算公式版本 映射）</div>';
        body += dl([['指标类型', rr.indicatorType], ['计算公式版本', d.formulaVersion], ['计算公式', d.formulaText], ['优化方向', d.direction], ['数据来源', d.dataSource]]);
        body += '<div class="caw-sec">历史值（同 机构编码+科室ID+指标类型 按统计周期排序）</div>';
        body += '<div class="caw-tablewrap"><table class="caw-t"><thead><tr><th>统计周期</th><th>指标值</th><th>参考基准值</th><th>计算公式版本</th></tr></thead><tbody>' +
          d.history.map(function (h) { return '<tr><td>' + esc(h.period) + '</td><td>' + esc(h.value) + '</td><td>' + esc(h.benchmark) + '</td><td>' + esc(h.formulaVersion) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      } else body = '<div class="caw-empty">记录不存在</div>';
      footer = btn('close', '关闭', 'primary');
    } else if (m.type === 'gen') {
      title = '生成专科能力综合评分与对标报告';
      var orgs = D.orgKeys(), ps = D.periodKeys();
      body = '<div class="caw-form">';
      body += '<div class="caw-fi"><label>机构编码</label><select class="caw-sel" data-ca-field="orgCode">' + orgs.map(function (o) { return '<option value="' + esc(o.orgCode) + '">' + esc(o.orgCode + ' / ' + o.name) + '</option>'; }).join('') + '</select></div>';
      body += '<div class="caw-fi"><label>评估周期（统计周期）</label><select class="caw-sel" data-ca-field="period">' + ps.map(function (p) { return '<option>' + esc(p) + '</option>'; }).join('') + '</select></div>';
      body += '</div><div class="caw-note" style="margin-top:12px">生成前按 (机构编码, 统计周期) 校验：① 启用状态技术基线 ≥1；② 三类证据各 ≥1；③ 证据.技术ID 在启用基线内；④ 指标有参考基准值/公式版本可比。任一不满足即拒绝并列出待补数据清单，禁止 0 分补齐。</div>';
      body += '<div id="caw-gen-check"></div>';
      footer = btn('close', '取消') + ' ' + btn('gen-check', '前置校验') + ' ' + btn('gen-submit', '生成', 'primary');
    } else if (m.type === 'audit') {
      var rep = A4.getReport(m.id);
      title = '审核 · ' + (rep ? rep.reportId.slice(0, 18) + '…' : '');
      body = '<div class="caw-note">仅「待审核」可审核。<b>通过 → 已归档（终态）</b>；<b>驳回 → 已驳回</b>，必须填写审核意见与待补数据清单，之后可回流证据归集补录/编辑并重新生成（产出新报告+新快照，保留被驳回件）。</div>';
      body += '<div class="caw-form">';
      body += '<div class="caw-fi"><label>审核结论（确认通过或驳回）</label><select class="caw-sel" data-ca-field="decision"><option>通过</option><option>驳回</option></select></div>';
      body += '<div class="caw-fi"><label>审核意见</label><textarea class="caw-ta" data-ca-field="opinion" placeholder="驳回时必填；通过时可选"></textarea></div>';
      body += '<div class="caw-fi full"><label>待补数据清单（驳回必填，逗号或换行分隔）</label><textarea class="caw-ta" data-ca-field="missingList" placeholder="如：机构技术开展与熟练度记录：补充并发症类型；医疗质量核心指标：补参考基准值"></textarea></div>';
      body += '</div>';
      footer = btn('close', '取消') + ' ' + btn('audit-submit', '提交审核', 'primary', 'data-ca-id="' + esc(m.id) + '"');
    } else if (m.type === 'report-detail') {
      var dd = A4.reportDetail(m.id);
      title = '详情查看 · 专科能力综合评分与对标报告';
      if (dd) {
        var rp = dd.report;
        body = dl([
          ['报告编号', rp.reportId], ['版本', rp.version + (rp.basedOn ? '（基于被驳回件 ' + rp.basedOn.slice(0, 14) + '… 重新生成）' : '')],
          ['机构编码 / 名称', rp.orgCode + ' / ' + rp.orgName], ['评估周期', rp.period],
          ['生成时间', rp.generatedAt], ['审核状态', rp.auditStatus],
          ['审核意见', rp.auditOpinion || '（未审核）'], ['待补数据清单', (rp.missingList || []).join('；') || '（无）'],
          ['审核时间', rp.auditedAt || '—']
        ]);
        body += '<div class="caw-sec">各维度得分 / 总评分 / 排名 / 对标标杆机构</div>';
        body += '<div class="caw-chart">';
        var max = 100;
        [['技术能力 (权重 0.40)', rp.dimensions.tech, ''], ['医疗质量 (权重 0.35)', rp.dimensions.quality, ''], ['收治难度 (权重 0.25)', rp.dimensions.complexity, ''],
          ['总评分 · 本机构', rp.totalScore, ''], ['总评分 · 标杆 ' + (rp.benchmarkOrg || '—'), rp.benchmarkScore === null ? 0 : rp.benchmarkScore, 'bench']].forEach(function (row) {
          body += '<div class="caw-row"><span class="caw-lb">' + esc(row[0]) + '</span><span class="caw-bar-bg"><span class="caw-bar-fill ' + row[2] + '" style="width:' + Math.max(0, Math.min(100, row[1] / max * 100)) + '%"></span></span><span class="caw-val">' + fmt(row[1]) + '</span></div>';
        });
        body += '</div>';
        body += dl([['同周期排名', rp.rank + ' / ' + rp.rankTotal], ['权重口径', dd.weightText]]);
        body += '<div class="caw-sec">评分公式与参与计算原始证据条数（可追溯）</div>';
        var raw = dd.formula.dimensions || {};
        body += dl([
          ['技术能力公式', raw.tech && raw.tech.formula], ['开展记录条数', raw.tech && raw.tech.recordCount],
          ['医疗质量公式', raw.quality && raw.quality.formula], ['可比指标条数', raw.quality && raw.quality.comparableCount],
          ['收治难度公式', raw.complexity && raw.complexity.formula], ['特征记录条数', raw.complexity && raw.complexity.recordCount]
        ]);
        body += '<div class="caw-sec">同周期机构对比表</div>';
        body += '<div class="caw-tablewrap"><table class="caw-t"><thead><tr><th>机构</th><th>总评分</th><th>技术能力</th><th>医疗质量</th><th>收治难度</th></tr></thead><tbody>' +
          dd.chart.peers.map(function (p) { return '<tr><td>' + esc(p.orgCode + ' / ' + p.orgName) + (p.orgCode === rp.benchmarkOrg ? ' ★标杆' : '') + '</td><td>' + p.total + '</td><td>' + p.dimensions.tech + '</td><td>' + p.dimensions.quality + '</td><td>' + p.dimensions.complexity + '</td></tr>'; }).join('') + '</tbody></table></div>';
        if (dd.history.length) {
          body += '<div class="caw-sec">同机构同周期历史报告（含审核意见）</div>';
          body += '<div class="caw-tablewrap"><table class="caw-t"><thead><tr><th>版本</th><th>总评分</th><th>审核状态</th><th>审核意见</th><th>生成时间</th></tr></thead><tbody>' +
            dd.history.map(function (h) { return '<tr><td>' + esc(h.version) + '</td><td>' + h.totalScore + '</td><td>' + esc(h.auditStatus) + '</td><td>' + esc(h.auditOpinion || '—') + '</td><td>' + esc(String(h.generatedAt).slice(0, 16)) + '</td></tr>'; }).join('') + '</tbody></table></div>';
        }
      } else body = '<div class="caw-empty">报告不存在</div>';
      footer = btn('doc', '导出 Word', 'primary', 'data-ca-id="' + esc(m.id) + '"') + ' ' + btn('close', '关闭');
    }
    return '<div class="caw-modal-mask" data-ca="ca:mask"><div class="caw-modal"><div class="caw-modal-h"><h3>' + esc(title) + '</h3><button type="button" data-ca="ca:close" title="关闭">×</button></div><div class="caw-modal-b">' + body + errHtml + '</div><div class="caw-modal-f">' + footer + '</div></div></div>';
  }

  /* ── 刷新（只重刷 #pageContainer，不整页导航）──────────────────────── */
  function refresh() {
    var pc = document.getElementById('pageContainer');
    if (pc) pc.innerHTML = renderPage();
    var mc = document.getElementById('mainContent');
    if (mc && typeof mc.scrollTop === 'number') mc.scrollTop = 0;
  }
  function setNotice(msg) { ST.notice = msg; }

  /* ── 表单收集 ───────────────────────────────────────────────────────── */
  function collect(kind, mode, id) {
    var rec = {}, els = document.querySelectorAll('.caw-modal [data-ca-field]');
    for (var i = 0; i < els.length; i++) {
      var k = els[i].getAttribute('data-ca-field');
      if (!k) continue;
      rec[k] = els[i].value;
    }
    if (mode === 'edit') rec[D.PK[kind]] = id; // 主键只读，回填保持
    return rec;
  }

  /* ── 事件代理：只识别 ca: 动作前缀，绝不碰其它模块 ──────────────────── */
  function onAction(act, el, ev) {
    var kind = el.getAttribute('data-ca-kind'), id = el.getAttribute('data-ca-id');
    var mode = el.getAttribute('data-ca-mode'), sub = el.getAttribute('data-ca-sub'), tab = el.getAttribute('data-ca-tab');
    switch (act) {
      case 'ca:tab':
        ST.tab = tab; ST.q = {}; ST.modal = null; setNotice(''); refresh(); return;
      case 'ca:sub':
        ST.sub = sub; ST.q = {}; setNotice(''); refresh(); return;
      case 'ca:query': {
        var q = {}, ins = document.querySelectorAll('#pageContainer [data-ca-filter]');
        for (var i = 0; i < ins.length; i++) { var k = ins[i].getAttribute('data-ca-filter'); if (k) q[k] = ins[i].value.trim(); }
        ST.q = q; setNotice('查询已应用。'); refresh(); return;
      }
      case 'ca:reset': ST.q = {}; setNotice('查询条件已重置。'); refresh(); return;
      case 'ca:new': ST.modal = { type: 'form', kind: kind, mode: 'create', rec: null, id: '' }; refresh(); return;
      case 'ca:edit': {
        var rec = kind === 'catalog' ? A2.get(id) : A3.get(kind, id);
        ST.modal = { type: 'form', kind: kind, mode: 'edit', rec: rec, id: id }; refresh(); return;
      }
      case 'ca:del': {
        var label = KIND_LABEL[kind];
        var doDel = function () {
          var res = kind === 'catalog' ? A2.remove(id) : A3.remove(kind, id);
          toast(res.ok ? label + '已删除：' + id : '删除失败：' + res.error, res.ok ? 'success' : 'error');
          setNotice(res.ok ? '删除成功：' + label + ' ' + id : '删除失败：' + res.error);
          refresh();
        };
        if (typeof window.showConfirm === 'function') window.showConfirm('删除确认', '确认删除该' + label + '（' + id + '）？删除后不可恢复。', doDel);
        else doDel();
        return;
      }
      case 'ca:detail': ST.modal = { type: kind === 'catalog' ? 'detail-catalog' : 'detail-quality', kind: kind, id: id }; refresh(); return;
      case 'ca:save': {
        var r = collect(kind, mode, id);
        var res = kind === 'catalog'
          ? (mode === 'edit' ? A2.update(id, r) : A2.create(r))
          : (mode === 'edit' ? A3.update(kind, id, r) : A3.create(kind, r));
        if (!res.ok) { setNotice('保存失败：' + res.error); ST.modal.__err = res.error; refresh(); return; }
        ST.modal = null;
        toast('保存成功', 'success');
        setNotice('保存成功：' + KIND_LABEL[kind] + (mode === 'edit' ? '已更新' : '已创建') + '。' + (kind !== 'catalog' ? '可继续在「证据归集」补录，或到「评分与审核」生成报告。' : '可到「证据归集」关联技术ID。'));
        refresh(); return;
      }
      case 'ca:export-csv': {
        var cr = A3.exportCsv(kind, ST.q || {});
        if (!cr.ok) { toast('导出失败：' + cr.error, 'error'); setNotice('导出失败：' + cr.error); refresh(); return; }
        var okCsv = download(cr.filename, cr.csv, 'text/csv');
        toast(okCsv ? '已导出 CSV：' + cr.count + ' 条' : '导出失败（浏览器不支持下载）', okCsv ? 'success' : 'error');
        setNotice(okCsv ? '记录类导出成功：' + cr.filename + '（' + cr.count + ' 条，CSV / 表格）' : '导出失败');
        refresh(); return;
      }
      case 'ca:gen': ST.modal = { type: 'gen' }; setNotice(''); refresh(); return;
      case 'ca:gen-check': {
        var oc = readField('orgCode'), pp = readField('period');
        var v = A4.validate(oc, pp);
        var box = document.getElementById('caw-gen-check');
        if (box) box.innerHTML = v.ok
          ? '<div class="caw-ok">前置校验通过：' + esc(oc + ' / ' + pp) + ' 启用基线 + 三类证据齐备，可生成。</div>'
          : '<div class="caw-note"><b>前置校验不通过 · 待补数据清单</b><br>' + v.missing.map(function (x, i) { return (i + 1) + '. ' + esc(x); }).join('<br>') + '</div>';
        return;
      }
      case 'ca:gen-submit': {
        var goc = readField('orgCode'), gp = readField('period');
        var g = A4.generate(goc, gp);
        if (!g.ok) {
          var b2 = document.getElementById('caw-gen-check');
          if (b2) b2.innerHTML = '<div class="caw-note"><b>生成被拒绝 · 待补数据清单</b><br>' + g.missing.map(function (x, i) { return (i + 1) + '. ' + esc(x); }).join('<br>') + '</div>';
          return;
        }
        ST.modal = null; ST.tab = 'report'; ST.q = {};
        toast('报告已生成：' + g.report.reportId.slice(0, 16) + '…（待审核）', 'success');
        setNotice('生成成功：' + esc(goc + ' / ' + gp) + ' ' + g.report.version + '，总评分 ' + g.report.totalScore + '，排名 ' + g.report.rank + '/' + g.report.rankTotal + '，状态=待审核。请在「评分与审核」执行通过或驳回。');
        refresh(); return;
      }
      case 'ca:doc': {
        var d = A4.exportDoc(id);
        if (!d.ok) { toast('导出失败：' + d.error, 'error'); return; }
        var okDoc = download(d.filename, d.html, 'application/msword');
        toast(okDoc ? '已导出 Word 兼容文件：' + d.filename : '导出失败（浏览器不支持下载）', okDoc ? 'success' : 'error');
        setNotice(okDoc ? '报告导出成功：' + d.filename + '（PDF 或 Word 中的 Word 兼容 .doc，全状态可导出）' : '导出失败');
        refresh(); return;
      }
      case 'ca:audit': ST.modal = { type: 'audit', id: id }; refresh(); return;
      case 'ca:audit-submit': {
        var p = {
          decision: readField('decision'), opinion: readField('opinion'), missingList: readField('missingList')
        };
        var ar = A5.review(id, p);
        if (!ar.ok) {
          var m = ST.modal; m.__err = ar.error;
          toast('审核失败：' + ar.error, 'error'); refresh(); return;
        }
        ST.modal = null;
        toast('审核完成：' + ar.report.auditStatus, 'success');
        setNotice(ar.report.auditStatus === '已归档'
          ? '审核通过，报告已归档（终态），可导出 Word。'
          : '审核驳回，报告置「已驳回」并记录审核意见与待补数据清单。回流路径：证据归集补录/编辑 → 重新生成 → 待审核 → 再审核。');
        refresh(); return;
      }
      case 'ca:regen': {
        var rg = A5.regenerate(id);
        if (!rg.ok) { toast('回流失败：' + rg.error, 'error'); setNotice('回流失败：' + rg.error); refresh(); return; }
        ST.q = {}; ST.modal = null;
        toast('已基于当前证据重新生成：' + rg.report.version, 'success');
        setNotice('驳回回流完成：新报告 ' + rg.report.reportId.slice(0, 16) + '…（' + rg.report.version + '，基于被驳回件 ' + id.slice(0, 14) + '…），新证据快照，被驳回件与审核意见保留；状态=待审核，可再次审核。');
        refresh(); return;
      }
      case 'ca:report-detail': ST.modal = { type: 'report-detail', id: id }; refresh(); return;
      case 'ca:close': case 'ca:mask':
        if (act === 'ca:mask' && ev.target !== el) return; // 点遮罩空白处才关
        ST.modal = null; refresh(); return;
    }
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-ca]') : null;
    if (!el) return;
    var act = el.getAttribute('data-ca');
    if (typeof act !== 'string' || act.indexOf('ca:') !== 0) return; // 私有前缀
    ev.preventDefault(); ev.stopPropagation();
    onAction(act, el, ev);
  });
  // 指标类型变更时联动公式版本下拉（不写 hash，不触发路由）
  document.addEventListener('change', function (ev) {
    if (!ev.target || ev.target.getAttribute('data-ca-field') !== 'indicatorType') return;
    var t = ev.target.value, sel = document.querySelector('.caw-modal [data-ca-version]');
    if (!sel) return;
    var vers = D.FORMULA_LIB[t] ? Object.keys(D.FORMULA_LIB[t]) : ['v1.0', 'v1.1'];
    sel.innerHTML = vers.map(function (v) { return '<option>' + esc(v) + '</option>'; }).join('');
  });

  /* ── 宿主接入：只包装 renderPage（不包装 navigateTo）───────────────── */
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (id === ROUTE) {
      injectStyle();
      try { if (location.hash !== '#' + ROUTE) history.replaceState(null, '', '#' + ROUTE); } catch (e) {}
      refresh();
      if (typeof window.setActiveMenu === 'function') window.setActiveMenu(ROUTE);
      return;
    }
    return baseRender.apply(this, arguments); // 其余 id 原样透传并保留返回值
  };

  // hash 直达兜底：initApp 白名单已含 ca-workbench；此处仅幂等补渲染，避免与其它模块竞态
  document.addEventListener('DOMContentLoaded', function () {
    try {
      var h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
      if (h === ROUTE) {
        var pc = document.getElementById('pageContainer');
        if (pc && !pc.querySelector('.caw-page')) { injectStyle(); refresh(); }
      }
    } catch (e) {}
  });

  window.CAW = { render: renderPage, refresh: refresh, state: ST, agents: D.agents, route: ROUTE };
})();
