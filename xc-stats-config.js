/* ============================================================================
 * xc-stats-config.js — 筛查中心 · 页面四：统计分析与数据管理（分析 + 配置型）
 *
 * 方案 4.4：面向管理者和科研人员的结果型页面 + 系统管理员的低频配置项，
 * 合并在同一页面的不同分区，配置分区与分析/导出分区平级展示（不做折叠次级入口）。
 *
 *   xc-stats-config（分区：分析 / 导出 / 配置）
 * 分析分区：A6 高危因素分布、A12 评估趋势、A13 高危占比、A14 热力图；
 *           B7 检查完成率、B13 检查趋势、B14 阳性率；
 *           C7 转诊完成率、C13 趋势、C14 确诊率；D10 登记人数分布、D11 登记趋势。
 * 导出分区：A7 / B8 / C8 / D9，导出范围与各业务页同一口径。
 * 配置分区：A15 / B15 / C15 三个字典；A10 / B11 / C11 / D14 数据权限矩阵；
 *           A11 / B12 / C12 / D15 API 接口配置（仅启用开关 + 可访问数据范围）。
 * ========================================================================== */
(function () {
  'use strict';
  var XR = window.XR, XC = window.XC;
  if (!XR || !XC) return;
  var E = XC.E;

  var SEC = 'analysis';
  var AF = { project: '', region: '', ageGroup: '', gender: '', inst: '', from: '', to: '' };
  if (XC.db.ui && XC.db.ui.stSec) SEC = XC.db.ui.stSec;
  if (XC.db.ui && XC.db.ui.stF) AF = Object.assign(AF, XC.db.ui.stF);
  function save() { XC.db.ui = XC.db.ui || {}; XC.db.ui.stSec = SEC; XC.db.ui.stF = AF; XC.save(); }
  function changeF(k, v) { AF[k] = v; save(); XR.rerender(); }
  function clearF() { XR.clearFilter(AF); save(); XR.rerender(); }
  window.xcStFilter = changeF;
  window.xcStFilterClear = clearF;

  /* 统一筛选：项目、地区、年龄组、性别、机构、时间范围 → 折算成数据层筛选条件 */
  function filterOf() {
    return {
      project: AF.project, region: AF.region, ageGroup: AF.ageGroup, gender: AF.gender,
      inst: AF.inst, regFrom: AF.from, regTo: AF.to
    };
  }

  var SECS = [
    { key: 'analysis', label: '分析' }, { key: 'export', label: '导出' }, { key: 'config', label: '配置' }
  ];

  function render() {
    var body = renderTabs() +
      (SEC === 'analysis' ? analysis() : SEC === 'export' ? exports() : config());
    return XR.page({
      id: 'xc-stats-config',
      title: '统计分析与数据管理',
      sub: '分析、导出、配置三个分区平级展示：统计类重结果、弱化操作；配置类虽低频但对系统管理员是主职，不做折叠隐藏。',
      step: 'xc-stats-config',
      actions: '<button class="btn btn-ghost btn-sm" data-xc="dictHelp">口径说明 ⓘ</button>',
      body: body
    });
  }
  function renderTabs() {
    return '<div class="qcc-tabs">' + SECS.map(function (s) {
      return '<button class="qcc-tab' + (s.key === SEC ? ' active' : '') + '" data-xc="stSec" data-arg="' + s.key + '">' + E(s.label) + '</button>';
    }).join('') + '</div>';
  }

  /* ---------------- 分析 ---------------- */
  function rateCard(label, obj, note) {
    return '<div class="xc-kpi is-static"><div class="xc-kpi-label"><span class="xc-kpi-name">' + E(label) + '</span>' + XR.caliber(note) + '</div>' +
      '<div class="xc-kpi-value">' + obj.rate.text + '</div>' +
      '<div class="xc-kpi-sub">' + obj.num + ' / ' + obj.den + ' 人</div></div>';
  }
  function countCard(label, v, sub) {
    return '<div class="xc-kpi is-static"><div class="xc-kpi-label">' + E(label) + '</div><div class="xc-kpi-value">' + v + '</div><div class="xc-kpi-sub">' + E(sub) + '</div></div>';
  }
  function chart(title, code, inner, note) {
    return '<div class="xc-chart"><div class="xc-chart-hd"><b>' + E(title) + '</b><span class="xc-code">' + E(code) + '</span>' +
      XR.caliber(note) + '</div><div class="xc-chart-bd">' + inner + '</div></div>';
  }

  function analysis() {
    var f = filterOf();
    var data = XC.filter(f);
    var examDone = XC.STAT.examDone(f), pos = XC.STAT.positive(f), refDone = XC.STAT.referralDone(f),
      diag = XC.STAT.diag(f), hr = XC.STAT.highRisk(f);

    var kpis = '<div class="xc-kpis">' +
      countCard('登记人数（D10）', data.length, '按登记时间范围统计') +
      rateCard('高危人群占比（A13）', hr, '高危 ÷ 已出评估结果') +
      rateCard('检查完成率（B7）', examDone, '已检查 ÷ 应检查（评估高危或已检查）') +
      rateCard('检查阳性率（B14）', pos, '阳性且审核通过 ÷ 已出检查结果') +
      rateCard('转诊完成率（C7）', refDone, '已就诊及以后 ÷ 审核通过且阳性') +
      rateCard('确诊率（C14）', diag, '确诊恶性肿瘤 ÷ 完成进一步检查') +
      '</div>';

    /* A6 高危因素分布：按评估维度统计（高危样本高亮） */
    var dimDist = XC.STAT.dist(f, function (r) { return r.eval ? r.eval.dim : null; }, XC.dictOptions('eval'));
    var dimHigh = {};
    data.forEach(function (r) { if (r.eval && r.outcome === '高危') dimHigh[r.eval.dim] = (dimHigh[r.eval.dim] || 0) + 1; });
    dimDist.forEach(function (x) { x.hot = (dimHigh[x.key] || 0) >= 1; });
    dimDist.sort(function (a, b) { return b.n - a.n; });

    /* A14 热力图：癌种 × 高危因素 */
    var cancers = XC.DICT.cancers;
    var dims = XC.dictOptions('eval');
    var cell = {};
    data.forEach(function (r) {
      if (!r.eval) return;
      var k = r.cancer + '|' + r.eval.dim;
      cell[k] = (cell[k] || 0) + 1;
    });
    var heat = XR.heatmap(cancers.filter(function (c) { return data.some(function (r) { return r.cancer === c; }); }),
      dims, function (x, row) { return cell[row + '|' + x]; });
    /* 热力图下方补一句结论，避免「全是空格」时看不出信息 */
    var hot = [];
    Object.keys(cell).forEach(function (k) {
      var parts = k.split('|');
      hot.push({ dim: parts[1], cancer: parts[0], n: cell[k] });
    });
    hot.sort(function (a, b) { return b.n - a.n; });
    heat += hot.length ? '<div class="xc-heat-note">' + hot.slice(0, 4).map(function (h) {
      return '<span>' + E(h.dim) + ' × ' + E(h.cancer) + ' <b>' + h.n + '</b></span>';
    }).join('') + '</div>' : '<div class="xc-heat-note xc-muted">当前筛选范围内暂无「癌种 × 高危因素」交叉样本</div>';

    /* A12 / B13 / C13 / D11 趋势 */
    var trendReg = XC.STAT.monthly(f, function (r) { return r.regAt; }, 6);
    var trendEval = XC.STAT.monthly(f, function (r) { return r.eval ? r.eval.at : null; }, 6);
    var trendExam = XC.STAT.monthly(f, function (r) { return r.exam ? r.exam.at : null; }, 6);
    var trendRef = XC.STAT.monthly(f, function (r) { return r.ref && r.ref.diagDate ? r.ref.diagDate : (r.ref ? r.ref.createdAt : null); }, 6);

    /* D10 登记人数分布：性别 / 年龄组 */
    var ageDist = XC.STAT.dist(f, function (r) { return XC.ageGroupOf(XC.ageOf(r.birth)); }, XC.DICT.ageGroups);
    var sexDist = XC.STAT.dist(f, function (r) { return r.sex; }, XC.DICT.genders);
    var regionDist = XC.STAT.dist(f, function (r) { return r.region; }, XC.DICT.regions);
    regionDist.sort(function (a, b) { return b.n - a.n; });
    var statusDist = XC.STAT.dist(f, function (r) { return r.status; }, XC.dictOf('statuses'));

    /* 口径说明附录：每张图标题旁的 ⓘ 悬停可见，此处汇总 */
    var note = '<div class="qcc-hint" style="margin-top:4px">参数改动联动本区全部图表与指标；每张图标题旁 ⓘ 为口径说明，当前统一标注「口径待确认」，' +
      '业务方给出计算公式后在此更新即可，不影响页面结构。</div>';

    return XR.filterBar(['project', 'region', 'ageGroup', 'gender', 'inst', 'from', 'to'], AF, 'xcStFilter') + kpis + note +
      '<div class="xc-charts">' +
        chart('高危因素分布（A6）', 'A6', XR.distBars(dimDist, { total: data.filter(function (r) { return !!r.eval; }).length }), '高危样本按评估维度计数，红色为高危') +
        chart('高危因素热力图（A14）', 'A14', heat, '行=高危因素，列=目标癌种') +
      '</div>' +
      '<div class="xc-charts">' +
        chart('评估趋势（A12）', 'A12', XR.monthChart(trendEval), '按评估时间月度出结果人数') +
        chart('检查结果趋势（B13）', 'B13', XR.monthChart(trendExam), '按检查时间月度出结果人数') +
      '</div>' +
      '<div class="xc-charts">' +
        chart('转诊完成率趋势（C13）', 'C13', XR.monthChart(trendRef), '按确诊时间（无则生成时间）月度转诊/确诊人数') +
        chart('登记趋势（D11）', 'D11', XR.monthChart(trendReg), '按登记时间月度登记人数') +
      '</div>' +
      '<div class="xc-grid3">' +
        chart('高危人群占比（A13）', 'A13', donut(hr.num, hr.den - hr.num, '已出评估'), '高危 ÷ 已出评估结果') +
        chart('检查阳性率（B14）', 'B14', donut(pos.num, pos.den - pos.num, '已出检查'), '阳性且审核通过') +
        chart('转诊完成率 / 确诊率（C7 / C14）', 'C7', '<div class="xc-rate2"><div><b>' + refDone.rate.text + '</b><span>转诊完成率</span></div><div><b>' + diag.rate.text + '</b><span>确诊率</span></div></div>', '需业务方确认分母口径') +
      '</div>' +
      '<div class="xc-charts">' +
        chart('登记人数分布 · 年龄组（D10）', 'D10', XR.distBars(ageDist, { total: data.length }), '是否含已退出/未完成居民待确认') +
        chart('登记人数分布 · 性别 / 地区（D10）', 'D10', '<div class="xc-stack2">' + XR.distBars(sexDist, { total: data.length }) + XR.distBars(regionDist, { total: data.length }) + '</div>', '地区按登记记录所属行政区') +
      '</div>' +
      XR.panel('参与状态分布', XR.distBars(statusDist, { total: data.length }) + '<div class="qcc-hint">参与状态原文只给「已退出」「已完成」两个示例，其余为假设值。</div>');
  }
  function donut(num, rest, label) {
    var total = num + rest;
    var pct = total ? num / total : 0;
    var C = 2 * Math.PI * 42;
    return '<div class="xc-donut"><svg viewBox="0 0 110 110" role="img" aria-label="占比">' +
      '<circle cx="55" cy="55" r="42" fill="none" stroke="#eef2f7" stroke-width="14"/>' +
      '<circle cx="55" cy="55" r="42" fill="none" stroke="#3d5a80" stroke-width="14" stroke-dasharray="' + (C * pct).toFixed(1) + ' ' + C + '" stroke-linecap="round" transform="rotate(-90 55 55)"/>' +
      '<text x="55" y="58" text-anchor="middle" font-size="18" font-weight="700" fill="#1e293b">' + Math.round(pct * 1000) / 10 + '%</text>' +
      '<text x="55" y="74" text-anchor="middle" font-size="9" fill="#94a3b8">' + E(label) + '</text></svg>' +
      '<div class="xc-donut-lg"><span><i style="background:#3d5a80"></i>' + E(label) + ' ' + num + '</span><span><i style="background:#eef2f7"></i>其他 ' + rest + '</span></div></div>';
  }

  /* ---------------- 导出 ---------------- */
  var EXPORT_LIST = [
    { kind: 'eval', code: 'A7', title: '评估数据报表', desc: '高危因素评估明细：维度、方式、原始值、得分、是否触发判定、评估人/时间' },
    { kind: 'exam', code: 'B8', title: '检查结果清单', desc: '检查类型/机构/时间、AI 判读结果与说明、人工审核结论与意见' },
    { kind: 'ref', code: 'C8', title: '转诊追踪报表', desc: '转诊机构、阶段、进一步检查、确诊时间/结果、肿瘤登记、闭环状态、未闭环天数' },
    { kind: 'reg', code: 'D9', title: '登记数据清单', desc: 'MPI_ID、姓名、性别、年龄、项目、癌种、地区、机构、来源、状态、风险标识' }
  ];
  function exports() {
    var f = filterOf();
    var rows = EXPORT_LIST.map(function (x) {
      var n = XC.exportCount(x.kind, f);
      return '<tr><td><b>' + E(x.title) + '</b> <span class="xc-code">' + x.code + '</span></td>' +
        '<td class="xc-wrap">' + E(x.desc) + '</td><td>' + n + ' 条</td>' +
        '<td><button class="btn btn-outline btn-sm" data-xc="stExport" data-arg="' + x.kind + '">导出 CSV</button></td></tr>';
    }).join('');
    return XR.filterBar(['project', 'region', 'ageGroup', 'gender'], AF, 'xcStFilter') +
      XR.panel('导出分区（A7 / B8 / C8 / D9）',
        '<div class="table-wrap"><table class="data-table xc-table"><thead><tr><th>报表</th><th>字段范围</th><th>当前筛选下记录数</th><th>操作</th></tr></thead><tbody>' +
        rows + '</tbody></table></div>' +
        '<div class="qcc-hint" style="margin-top:10px">导出范围与上方筛选条件、以及各业务页保持一致口径；文件为 UTF-8 BOM 编码的 CSV，可直接用 Excel 打开。' +
        '当前为前端生成（原型阶段），真实环境应由服务端导出以便留痕。</div>');
  }

  /* ---------------- 配置 ---------------- */
  function dictPanel(kind, code, title, cols) {
    var rows = XC.dictRows(kind);
    /* 三列并排，表格只保留编码 + 主名称 + 启用开关，其余字段在「编辑」里看，避免横向溢出 */
    var body = '<div class="table-wrap"><table class="data-table xc-dict-table"><thead><tr>' +
      '<th>编码</th><th>' + E(cols[0][1]) + '</th><th>状态</th><th>操作</th></tr></thead><tbody>' + rows.map(function (d) {
      /* cols 不含 code，主字段是 cols[0]（评估指标 / 检查项目 / 机构名称），其余字段进悬停提示 */
      var extra = cols.slice(1).map(function (c) { return E(c[1]) + '：' + E(d[c[0]] || '—'); }).join(' · ');
      return '<tr><td class="xc-mono">' + E(d.code) + '</td>' +
        '<td title="' + extra + '">' + E(d[cols[0][0]] || '—') + '</td>' +
        '<td>' + (d.on ? '<span class="badge badge-success">启用</span>' : '<span class="badge badge-muted">停用</span>') + '</td>' +
        '<td><button class="btn btn-ghost btn-xs" data-xc="stDictToggle" data-arg="' + kind + '|' + E(d.code) + '">' + (d.on ? '停用' : '启用') + '</button> ' +
        '<button class="btn btn-ghost btn-xs" data-xc="stDictEdit" data-arg="' + kind + '|' + E(d.code) + '">编辑</button></td></tr>';
    }).join('') + '</tbody></table></div>';
    return XR.panel(title + ' ' + code, body,
      '<span class="xc-code">' + code + '</span> <button class="btn btn-outline btn-xs" data-xc="stDictAdd" data-arg="' + kind + '">＋ 新增</button>');
  }
  function config() {
    var db = XC.conf();
    /* 权限矩阵四行对应四个数据域（A10/B11/C11/D14）；每行 × 每个角色一格，沿用统一角色权限体系 */
    var permRow = function (p) {
      return '<tr><td>' + E(p.domain) + ' <span class="xc-code">' + p.code + '</span></td>' +
        XC.ROLES.map(function (role) {
          var cur = (p.rolePerm[role] || {})[p.domain] || '只读';
          return '<td><select data-code="' + E(p.code) + '" data-role="' + E(role) + '" data-dom="' + E(p.domain) + '" onchange="xcPermSet(this)">' +
            XC.PERM_LEVELS.map(function (lv) { return '<option' + (lv === cur ? ' selected' : '') + '>' + lv + '</option>'; }).join('') +
            '</select></td>';
        }).join('') + '</tr>';
    };
    var permHtml = '<div class="table-wrap"><table class="xc-matrix"><thead><tr><th>数据域 \\ 角色</th>' +
      XC.ROLES.map(function (r) { return '<th>' + E(r) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      db.perms.map(permRow).join('') + '</tbody></table></div>';

    var apiHtml = '<div class="table-wrap"><table class="data-table xc-table"><thead><tr><th>接口</th><th>数据范围</th>' +
      XC.DOMAINS.map(function (d) { return '<th>' + E(d) + '</th>'; }).join('') + '<th>启用</th><th>操作</th></tr></thead><tbody>' +
      db.apis.map(function (a) {
        return '<tr><td><b>' + E(a.name) + '</b> <span class="xc-code">' + a.code + '</span><div class="xc-mono xc-muted" style="font-size:11.5px">' + E(a.path) + '</div></td>' +
          '<td class="xc-muted">按数据域勾选</td>' +
          XC.DOMAINS.map(function (d) { return '<td>' + (a.scopes[d] ? '✓' : '') + '</td>'; }).join('') +
          '<td>' + (a.on ? '<span class="badge badge-success">已启用</span>' : '<span class="badge badge-muted">未启用</span>') + '</td>' +
          '<td><button class="btn btn-ghost btn-xs" data-xc="stApiEdit" data-arg="' + E(a.code) + '">配置</button></td></tr>';
      }).join('') + '</tbody></table></div>';

    return '<div class="xc-warnbar info"><span>i</span><span>配置分区与分析、导出分区平级展示，不折叠。字典与权限为原型本地配置（localStorage），未对接服务端；' +
      '接口文档与鉴权细节在系统层，不在本页范围。</span></div>' +
      '<div class="xc-grid3">' +
        dictPanel('eval', 'A15', '评估指标字典', [['name', '评估指标'], ['method', '默认方式'], ['threshold', '高危阈值（假设）']]) +
        dictPanel('exam', 'B15', '检查项目字典', [['name', '检查项目'], ['cancer', '目标癌种'], ['cycle', '建议周期']]) +
        dictPanel('organ', 'C15', '转诊机构字典', [['name', '机构名称'], ['level', '等级'], ['region', '地区']]) +
      '</div>' +
      XR.panel('数据权限设置（A10 / B11 / C11 / D14）', permHtml +
        '<div class="qcc-hint" style="margin-top:8px">按登记 / 评估 / 检查 / 转诊四个数据域分别配置，矩阵式勾选，沿用统一角色权限体系（不新增权限体系）；' +
        '角色清单与各角色应有的数据域权限范围待业务方确认（第八章假设 4）。选择后立即保存。</div>') +
      XR.panel('API 接口配置（A11 / B12 / C12 / D15）', apiHtml +
        '<div class="qcc-hint" style="margin-top:8px">只提供启用开关与可访问数据范围勾选；接口文档与鉴权细节在系统层，不在本 UI 范围。');
  }

  /* ---------------- 交互 ---------------- */
  var A = XR.actions;
  A.stSec = function (k) { SEC = k; save(); XR.rerender(); };
  A.stExport = function (kind) {
    XR.exportFilter = XR.exportFilter || {};
    XR.exportFilter[kind] = filterOf();
    XR.actions.doExport(kind);
  };
  A.stDictToggle = function (arg) {
    var p = arg.split('|');
    var res = XC.toggleDict(p[0], p[1]);
    if (!res.ok) { XC.toast(res.msg, 'error'); return; }
    XC.toast('已' + (res.row.on ? '启用' : '停用') + '：' + res.row.name);
    XR.rerender();
  };
  var DICT_COLS = {
    eval: [['name', '评估指标'], ['method', '默认方式'], ['threshold', '高危阈值']],
    exam: [['name', '检查项目'], ['cancer', '目标癌种'], ['cycle', '建议周期']],
    organ: [['name', '机构名称'], ['level', '等级'], ['region', '地区']]
  };
  A.stDictEdit = function (arg) {
    var p = arg.split('|');
    var row = XC.dictRows(p[0]).filter(function (d) { return d.code === p[1]; })[0];
    if (!row) return;
    dictForm(p[0], row);
  };
  A.stDictAdd = function (kind) { dictForm(kind, null); };
  function dictForm(kind, row) {
    var cols = DICT_COLS[kind];
    var body = '<div class="xc-form-grid">' + cols.map(function (c) {
      return '<div><label class="' + (c[0] === 'name' ? 'req' : '') + '">' + E(c[1]) + '</label><input id="xc-d-' + c[0] + '" value="' + E(row ? row[c[0]] || '' : '') + '"></div>';
    }).join('') + '</div><div class="qcc-hint" style="margin-top:10px">新增或修改后写入本地字典；停用的字典项不再出现在录入下拉中（历史记录不受影响）。</div>';
    var m = QCC.modal({
      title: (row ? '编辑' : '新增') + '字典项', body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc-ok">保存</button>'
    });
    m.el.querySelector('#xc-ok').addEventListener('click', function () {
      var o = { code: row ? row.code : '' };
      cols.forEach(function (c) { o[c[0]] = XR.val('d-' + c[0]); });
      o.on = row ? row.on : true;
      var res = XC.saveDictRow(kind, o);
      if (!res.ok) { XC.toast(res.msg, 'error'); return; }
      m.close(); XC.toast('字典已保存'); XR.rerender();
    });
  }
  window.xcPermSet = function (sel) {
    var role = sel.getAttribute('data-role'), dom = sel.getAttribute('data-dom'), code = sel.getAttribute('data-code');
    var list = XC.conf().perms || [];
    var t = list.filter(function (p) { return p.code === code; })[0] || list[0];
    if (!t) return;
    t.rolePerm[role] = t.rolePerm[role] || {};
    t.rolePerm[role][dom] = sel.value;
    XC.save();
    XC.toast('权限已保存：' + dom + ' · ' + role + ' = ' + sel.value);
  };
  A.stApiEdit = function (code) {
    var api = XC.conf().apis.filter(function (a) { return a.code === code; })[0];
    if (!api) return;
    var body = '<div class="xc-form-grid"><div class="full"><label>可访问数据范围</label>' +
      XC.DOMAINS.map(function (d) {
        return '<label class="qcc-radio" style="display:inline-flex;margin-right:16px"><input type="checkbox" id="xc-api-' + d + '" ' + (api.scopes[d] ? 'checked' : '') + '> ' + E(d) + '</label>';
      }).join('') + '</div>' +
      '<div class="full"><label class="qcc-radio"><input type="checkbox" id="xc-api-on" ' + (api.on ? 'checked' : '') + '> 启用该接口</label></div></div>' +
      '<div class="qcc-hint" style="margin-top:10px">' + E(api.name) + ' · ' + E(api.path) + '；鉴权方式与接口文档在系统层维护。</div>';
    var m = QCC.modal({
      title: '配置接口 · ' + api.name, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc-ok">保存</button>'
    });
    m.el.querySelector('#xc-ok').addEventListener('click', function () {
      XC.DOMAINS.forEach(function (d) { api.scopes[d] = XR.chk('api-' + d); });
      api.on = XR.chk('api-on');
      XC.save(); m.close(); XC.toast('接口配置已保存'); XR.rerender();
    });
  };

  XR.register('xc-stats-config', render);
})();
