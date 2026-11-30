/* ============================================================================
 * tnm-qc.js — TNM分期质控 · 渲染层（window.TQ）
 *
 * 病例中心架构（v2 重构，2026-11-13 用户授权：满足功能点即可，不必三张独立信息表）：
 *   页签① TNM分期主记录（病例工作台）：病例列表 + 全院 KPI + 校验/评分/预警/导出工具栏
 *   页签② TNM分期模板配置：M 族管理面（模板与病例数据无关，独立成页签）
 *   隐藏详情页 tq-case|<分期ID>：病例完整闭环——主记录/评分/问题清单/佐证/模板参照/日志
 *   佐证材料不再单列页签：Z 族操作（绑定/查看/补录/删除）全部在病例详情就地完成；
 *   跨病例口径（Z4 时间校验 / Z5 缺失预警 / Z3 缺摘要清单 / Z8 导出索引）
 *   以工作台工具栏按钮与 KPI 呈现，报告内链直达病例详情处置。
 *
 * 22 个功能点入口：
 *   N1 一致性校验 / N2 质量评分 / N3 查询详情 / N4 导出待质控 / N5 组合码校验 / N6 标记重审
 *   Z1 绑定影像 / Z2 绑定病理 / Z3 补录摘要 / Z4 时间合理性 / Z5 缺失预警 /
 *   Z6 查询佐证 / Z7 删除佐证 / Z8 导出索引 —— 全部收敛进病例详情 + 工作台工具栏
 *   M1 新建模板 / M2 T规则 / M3 N规则 / M4 M规则 / M5 启停版本 / M6 执行日志 / M7 模板详情 / M8 导出清单
 * ========================================================================== */
(function () {
  'use strict';

  var D = window.TQD, U = window.qcUI, E = D.esc;

  /* ==================== 样式（tq- 前缀，限定 #pageContainer） ==================== */
  var CSS = [
    '#pageContainer .tq-page{min-width:0}',
    '#pageContainer .tq-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}',
    '#pageContainer .tq-bar .acts{display:flex;gap:8px;flex-wrap:wrap}',
    '#pageContainer .tq-hint{font-size:11.5px;color:#94a3b8;line-height:1.6}',
    /* 启停开关（M5） */
    '#pageContainer .tq-switch{position:relative;display:inline-block;width:38px;height:20px;flex:none;vertical-align:middle;cursor:pointer}',
    '#pageContainer .tq-switch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer;z-index:2}',
    '#pageContainer .tq-switch i{position:absolute;inset:0;background:#cbd5e1;border-radius:20px;transition:.2s;pointer-events:none}',
    '#pageContainer .tq-switch i:before{content:"";position:absolute;left:2px;top:2px;width:16px;height:16px;background:#fff;border-radius:50%;transition:.2s}',
    '#pageContainer .tq-switch input:checked+i{background:var(--primary)}',
    '#pageContainer .tq-switch input:checked+i:before{transform:translateX(18px)}',
    /* 筛选条（v3 一行化）：label 与控件左右并排、按钮组 margin-left:auto 靠右，
       全部字段+重置/查询同处一行；窄屏自动换行，不留第二行空白带
       （全局 .qc-filter 是 grid + .fg 纵排，此处必须带 #pageContainer 压过它） */
    '#pageContainer .tq-page .qc-filter{display:flex;flex-wrap:wrap;align-items:center;gap:10px}',
    '#pageContainer .tq-page .qc-filter .fg{flex:1 1 0;flex-direction:row;align-items:center;gap:6px;min-width:0}',
    '#pageContainer .tq-page .qc-filter .fg label{flex:none;margin-bottom:0;white-space:nowrap}',
    '#pageContainer .tq-page .qc-filter .fg select{flex:1 1 auto;width:auto;min-width:0}',
    '#pageContainer .tq-page .qc-filter .fg input{flex:1 1 auto;width:auto;min-width:180px}',
    '#pageContainer .tq-page .qc-filter .acts{flex:none;margin-left:auto;justify-content:flex-end;align-self:center;height:34px;width:auto;max-width:100%;white-space:nowrap}',
    /* 评分明细（N2） */
    '#pageContainer .tq-score-item{display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px dashed #eef2f7;font-size:12.5px;color:#475569}',
    '#pageContainer .tq-score-item:last-child{border-bottom:0}',
    '#pageContainer .tq-score-item b{color:#182230}',
    /* 问题条目（N1/N5/Z4） */
    '#pageContainer .tq-prob{border:1px solid #f1d7db;background:#fffafb;border-radius:6px;padding:9px 11px;margin-bottom:8px}',
    '#pageContainer .tq-prob .h{display:flex;justify-content:space-between;gap:8px;font-size:12.5px;font-weight:600;color:#9f2f42}',
    '#pageContainer .tq-prob .d{font-size:12px;color:#475569;margin-top:4px;line-height:1.6}',
    '#pageContainer .tq-prob .f{font-size:11.5px;color:#94a3b8;margin-top:5px}',
    '#pageContainer .tq-prob.warn{border-color:#f5e0be;background:#fffdf7}',
    '#pageContainer .tq-prob.warn .h{color:#9a6a14}',
    '#pageContainer .tq-prob.info{border-color:#dbe7f5;background:#f8fbff}',
    '#pageContainer .tq-prob.info .h{color:#2a5a8f}',
    /* 佐证材料卡（Z1-Z7） */
    '#pageContainer .tq-evlink{display:flex;align-items:flex-start;gap:12px;padding:10px 12px;border:1px solid #e8edf3;border-radius:6px;margin-bottom:8px;background:#fff}',
    '#pageContainer .tq-evlink .ic{font-size:18px;flex:none;line-height:1.4}',
    '#pageContainer .tq-evlink .bd{flex:1;min-width:0}',
    '#pageContainer .tq-evlink .t{font-size:12.5px;font-weight:600;color:#1f2937}',
    '#pageContainer .tq-evlink .d{font-size:11.5px;color:#64748b;margin-top:3px;line-height:1.7;word-break:break-all}',
    '#pageContainer .tq-evlink .ops{flex:none;display:flex;gap:6px;flex-wrap:wrap}',
    '#pageContainer .tq-evlink.miss{border-style:dashed;border-color:#f0c9a8;background:#fffbf6}',
    /* 预警条目（Z5） */
    '#pageContainer .tq-warn{border-left:3px solid #d98b2b;background:#fffbf5;padding:9px 11px;margin-bottom:8px;border-radius:0 6px 6px 0;font-size:12.5px;color:#8a6314}',
    /* 弹窗表单 */
    '#pageContainer .tq-form{display:grid;gap:10px;font-size:13px;color:#334155}',
    '#pageContainer .tq-form label{display:block;font-size:12px;color:#667085;font-weight:600;margin-bottom:4px}',
    '#pageContainer .tq-form input[type=text],#pageContainer .tq-form input[type=date],#pageContainer .tq-form input[type=number],#pageContainer .tq-form select,#pageContainer .tq-form textarea{width:100%;padding:7px 9px;border:1px solid #d1d8e0;border-radius:5px;font-size:13px;color:#1f2937;font-family:inherit;box-sizing:border-box}',
    '#pageContainer .tq-form textarea{min-height:64px;resize:vertical;font-family:Consolas,monospace;font-size:12px;line-height:1.7}',
    '#pageContainer .tq-form .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
    /* 说明块 */
    '#pageContainer .tq-note2{background:#f8fafc;border:1px dashed #cbd5e1;border-radius:6px;padding:9px 11px;font-size:12.5px;color:#475569;line-height:1.9}',
    /* 规则行 / 日志条 */
    '#pageContainer .tq-logline{border-left:2px solid #e6edf5;padding:2px 0 2px 12px;margin:8px 0;font-size:12px;color:#475569;line-height:1.9}'
  ].join('\n');
  var styleEl = document.createElement('style'); styleEl.textContent = CSS; document.head.appendChild(styleEl);

  /* ==================== 功能点覆盖对照（22 项 → 实现入口） ==================== */
  /* 键 = 需求的三张信息表（归组口径不变）；入口 = v2 病例中心架构下的实际位置 */
  var FP_MAP = {
    'TNM分期主记录': [
      ['N1', '校验TNM分期逻辑一致性', '工作台工具栏「一致性校验」/ 病例详情问题清单卡'],
      ['N2', '输出TNM分期质量评分', '工作台工具栏「批量质量评分」/ 表格评分列 / 详情页评分卡'],
      ['N3', '查询某病例的TNM分期详情', '工作台筛选条（患者ID/就诊事件ID/分期ID）+ 行「详情」'],
      ['N4', '批量导出待质控TNM数据', '工作台工具栏「导出待质控数据」'],
      ['N5', '验证TNM组合码有效性', '工作台工具栏「组合码校验」（结构正则→模板白名单→AJCC版本）'],
      ['N6', '标记需重新审核的分期记录', '行「标记重审」/ 详情页；写操作自动降级']
    ],
    '分期佐证材料索引': [
      ['Z1', '关联影像报告作为分期佐证', '病例详情佐证卡「+ 绑定影像报告」（缺失项虚线卡直达）'],
      ['Z2', '关联病理报告作为分期佐证', '病例详情佐证卡「+ 绑定病理报告」'],
      ['Z3', '补录缺失的佐证材料摘要', '病例详情佐证卡「补录摘要」/ 工作台 KPI「摘要缺失」清单直达补录'],
      ['Z4', '校验佐证材料上传时间合理性', '工作台工具栏「时间合理性校验」/ KPI / 详情页每份佐证时间徽标'],
      ['Z5', '输出佐证材料缺失预警清单', '工作台 KPI「缺佐证病例」/ 工具栏「缺失预警」弹窗清单（链至病例）'],
      ['Z6', '查询某病例的全部佐证材料', '病例详情「全部佐证材料」卡（每份可「查看」）'],
      ['Z7', '删除无效或重复的佐证链接', '病例详情佐证卡「删除」'],
      ['Z8', '导出佐证材料索引配置清单', '工作台工具栏「导出佐证索引」']
    ],
    'TNM分期模板配置': [
      ['M1', '配置癌种专属TNM模板', '模板页签「+ 新建模板」/ 行「编辑」'],
      ['M2', '定义T分期计算规则', '模板表单「T分期规则」（每行：编码|判定逻辑）'],
      ['M3', '定义N分期计算规则', '模板表单「N分期规则」'],
      ['M4', '定义M分期计算规则', '模板表单「M分期规则」'],
      ['M5', '启用/禁用模板版本', '模板列表「启用状态」开关 / 行「复制新版本」'],
      ['M6', '输出模板执行日志', '模板页签「执行日志」（使用情况/触发次数/异常率）'],
      ['M7', '查询某模板的详细配置', '模板行「详情」'],
      ['M8', '导出TNM模板配置清单', '模板页签「导出配置清单」']
    ]
  };
  function fpListModal() {
    var total = 0, body = '';
    Object.keys(FP_MAP).forEach(function (k) {
      total += FP_MAP[k].length;
      body += '<div style="font-size:13px;font-weight:700;color:#334155;margin:12px 0 6px">信息表「' + E(k) + '」</div>' +
        '<div class="table-wrap"><table class="data-table" style="min-width:520px"><thead><tr><th>编号</th><th>功能点</th><th>实现入口</th></tr></thead><tbody>' +
        FP_MAP[k].map(function (r) {
          return '<tr><td style="white-space:nowrap"><span class="mrqc-fp">' + E(r[0]) + '</span></td><td>' + E(r[1]) + '</td><td style="color:#0b65c2">' + E(r[2]) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    });
    modal('功能点覆盖对照 · TNM分期质控（' + total + ' 项）',
      '<div class="tq-note2">本页共 ' + total + ' 个功能点，全部可点击对应入口实际操作。界面为病例中心架构（两个页签 + 病例详情页）：佐证材料（Z 族）按病例在详情页就地闭环，跨病例口径（Z4/Z5/Z3 清单、Z8 导出）在工作台工具栏；模板配置独立页签。分组仍按需求的三张信息表呈现以便对照。</div>' + body);
  }

  /* ==================== 状态 ==================== */
  var ST = {
    tab: 'TNM分期主记录',
    page: { rec: 1, tpl: 1 },
    filter: { cancer: '全部', qc: '全部', kw: '' },
    tplFilter: { cancer: '全部', state: '全部', kw: '' },
    detailId: ''
  };
  var PER = 10;

  function refresh() { window.renderPage(ST.tab === 'DETAIL' ? 'tq-case|' + ST.detailId : 'tq-workbench'); }
  function toast(msg, bad) { try { U.toast(msg, bad ? 'error' : 'success'); } catch (e) {} }
  function closeModal() { if (U.closeModal) U.closeModal(); }
  function val(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
  function sel(id, opts, v) {
    return '<select id="' + id + '"' + (arguments.length > 3 && arguments[3] ? ' disabled' : '') + '>' + opts.map(function (o) {
      var vv, l;
      if (Array.isArray(o)) { vv = o[0]; l = o[1]; }
      else if (o && typeof o === 'object') { vv = o.v; l = o.l; }
      else { vv = o; l = o; }
      return '<option value="' + E(vv) + '"' + (String(v) === String(vv) ? ' selected' : '') + '>' + E(l) + '</option>';
    }).join('') + '</select>';
  }
  function formRow(label, inner) { return '<div><label>' + label + '</label>' + inner + '</div>'; }
  function switchHtml(id, on) { return '<label class="tq-switch"><input type="checkbox" data-tqtpl="' + E(id) + '"' + (on ? ' checked' : '') + '><i></i></label>'; }

  /* 自建筛选条：避开其它 QC 模块对 filter:* 的通用代理；v3 起字段与按钮同处一行 */
  function filterBar(fields, key) {
    var html = fields.map(function (f) {
      if (f.type === 'select') {
        var opts = (f.options || []).map(function (o) {
          var v, l;
          if (Array.isArray(o)) { v = o[0]; l = o[1]; }
          else if (o && typeof o === 'object') { v = o.v; l = o.l; }
          else { v = o; l = o; }
          return '<option value="' + E(v) + '"' + (String(f.value) === String(v) ? ' selected' : '') + '>' + E(l) + '</option>';
        }).join('');
        return '<div class="fg"><label>' + E(f.label) + '</label><select data-tqf="' + E(f.key) + '">' + opts + '</select></div>';
      }
      return '<div class="fg"><label>' + E(f.label) + '</label><input type="text" data-tqf="' + E(f.key) + '" value="' + E(f.value || '') + '" placeholder="' + E(f.ph || '') + '"></div>';
    }).join('');
    return '<div class="qc-filter">' + html +
      '<div class="acts"><button class="btn btn-ghost btn-sm" data-qc="tq:filter:reset:' + key + '">重置</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="tq:filter:apply:' + key + '">查询</button></div></div>';
  }
  function readFilter() {
    var box = document.getElementById('pageContainer'), o = {};
    if (!box || !box.querySelectorAll) return o;
    var els = box.querySelectorAll('[data-tqf]');
    for (var i = 0; i < els.length; i++) o[els[i].getAttribute('data-tqf')] = String(els[i].value || '').trim();
    return o;
  }

  /* ==================== 通用小组件 ==================== */
  var TABS = ['TNM分期主记录', 'TNM分期模板配置'];
  function tabs() {
    return '<div class="qc-tabs">' + TABS.map(function (t) {
      return '<button class="' + (ST.tab === t ? 'on' : '') + '" data-qc="tq:tab:' + t + '">' + t + '</button>';
    }).join('') + '</div>';
  }
  function head(sub) {
    return U.head('TNM分期质控', sub, '', false,
      '<button class="btn btn-ghost btn-sm" data-qc="tq:fp">功能点覆盖对照</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="tq:reset">重置演示数据</button>');
  }
  function qcBadge(s) {
    var m = { '待质控': 'caution', '需重新审核': 'danger', '校验通过': 'success' };
    return U.badge(s, m[s] || 'neutral');
  }
  function levelBadge(lv) {
    var m = { '错误': 'danger', '警告': 'caution', '提示': 'info', '通过': 'success', '预警': 'caution' };
    return U.badge(lv, m[lv] || 'neutral');
  }
  function scoreCell(s) {
    var color = s >= 90 ? '#2e7d32' : s >= 60 ? '#b54708' : '#b42335';
    return '<b style="color:' + color + '">' + s + '</b>';
  }
  function timeBadge(tc) {
    var m = { '通过': 'success', '预警': 'caution', '提示': 'neutral' };
    return '<span class="badge badge-' + (tc.level === '通过' ? 'success' : tc.level === '预警' ? 'caution' : 'neutral') + '" title="' + E(tc.detail || '') + '">' + E(tc.level) + '</span>';
  }
  function evOfRow(e) {
    var r = D.recordById(e.tnmId);
    return { ev: e, rec: r, tc: r ? D.evidenceTimeCheck(e, r) : { level: '提示', detail: '所属分期记录不存在' } };
  }

  /* ==================== 页签① TNM分期主记录 ==================== */
  function filteredRecords() {
    var f = ST.filter;
    var list = f.kw ? D.findRecords(f.kw) : D.records();
    return list.filter(function (r) {
      if (f.cancer !== '全部' && r.cancerType !== f.cancer) return false;
      if (f.qc !== '全部' && r.status !== f.qc) return false;
      return true;
    });
  }
  function renderRecords() {
    var s = D.stats();
    /* v3：两行 KPI 卡全部撤销——状态/评分在表格列与筛选条已完整可读，
       佐证三口径（Z5/Z4/Z3）改由工具栏三个清单按钮直接打开，不再占用两块版面 */

    var acts = '<div class="tq-bar"><div class="acts">' +
      '<button class="btn btn-outline btn-sm" data-qc="tq:check:logic">一致性校验</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="tq:check:combo">组合码校验</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="tq:score:all">批量质量评分</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="tq:check:time">时间合理性校验</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="tq:missing">缺失预警</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="tq:nosum">摘要缺失清单</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="tq:export:pending">导出待质控数据</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="tq:export:ev">导出佐证索引</button>' +
      '</div><span class="tq-hint">共 ' + s.total + ' 条TNM分期记录 · 待质控 ' + s.wait + ' / 需重新审核 ' + s.reaudit + ' / 校验通过 ' + s.passed + ' · 佐证材料（绑定/补录/删除）按病例在详情页就地管理</span></div>';

    var f = ST.filter;
    var filter = filterBar([
      { key: 'cancer', label: '癌种', type: 'select', value: f.cancer, options: ['全部'].concat(D.CANCERS) },
      { key: 'qc', label: '质控状态', type: 'select', value: f.qc, options: ['全部'].concat(D.QC_STATES) },
      { key: 'kw', label: '关键字', type: 'text', value: f.kw, ph: '患者ID / 就诊事件ID / 分期ID' }
    ], 'rec');

    var list = filteredRecords(), pg = U.slice(list, ST.page.rec, PER);
    var rows = pg.rows.map(function (r) {
      var p = D.parseTnm(r.tnmCode);
      var ops = U.link('详情', 'tq:detail:' + r.id) + ' ' + U.link('标记重审', 'tq:reaudit:' + r.id);
      return {
        cells: [
          { h: '<code>' + E(r.id) + '</code>', cls: 'txt' },
          { h: E(r.patientId), cls: 'txt' },
          { h: E(r.visitId), cls: 'txt' },
          { h: U.badge(r.cancerType || '—', 'info'), cls: 'center' },
          { h: '<code>' + E(r.tnmCode) + '</code>' + (p.ok ? '' : ' ' + U.badge('结构无效', 'danger')), cls: 'txt' },
          { h: E(r.basisType || '—'), cls: 'txt' },
          { h: scoreCell(D.scoreOf(r).total), cls: 'num' },
          { h: qcBadge(r.status), cls: 'center' },
          { h: ops, cls: 'act' }
        ],
        cls: r.status === '需重新审核' ? 'abn-row' : ''
      };
    });
    var table = U.table(
      ['分期ID', '患者ID', '就诊事件ID', '癌种', 'TNM组合码', '分期依据', '#质量评分', '质控状态', '操作'],
      rows, { compact: true, fit: true, empty: '没有符合条件的TNM分期记录' });

    return '<div class="tq-page">' + head('TNM分期主记录台账 · 病例工作台') + tabs() + acts + filter +
      U.card('', table + U.pager(list.length, ST.page.rec, PER, 'tqrec')) +
      U.note('质量评分（N2）= 分期完整性 40 分（必填字段按分期依据与 N/M 结果联动）+ 编码规范性 30 分（结构 10 + 模板白名单 20）+ 依据合理性 30 分（佐证类型 20 + 时间窗 10）− 逻辑扣分（错误 ×10 / 警告 ×3）。等级：≥90 优 / ≥75 良 / ≥60 中 / <60 差。任何写操作（佐证绑定/删除/补录、字段修正）会自动把「校验通过」降级为「需重新审核」，修复后需复校闭环。') +
      '</div>';
  }

  /* ==================== 页签② TNM分期模板配置 ==================== */
  function filteredTemplates() {
    var f = ST.tplFilter;
    return D.templates().filter(function (t) {
      if (f.cancer !== '全部' && t.cancerType !== f.cancer) return false;
      if (f.state !== '全部' && t.state !== f.state) return false;
      if (f.kw && (t.id + t.name + (t.desc || '')).indexOf(f.kw) < 0) return false;
      return true;
    });
  }
  function renderTemplates() {
    var s = D.stats();
    var kpi = U.kpis([
      { l: '模板总数', v: s.tplTotal, unit: '个', tone: 'info', m: '含历史版本' },
      { l: '启用模板', v: s.tplOn, unit: '个', tone: 'up', m: '当前生效（每癌种至多1个）' },
      { l: '停用模板', v: s.tplOff, unit: '个', tone: 'neutral', m: '历史版本/待启用' },
      { l: '执行日志', v: s.tplRuns, unit: '条', tone: 'info', m: 'M6 校验/评分/启停/编辑', action: 'tq:tpl:logs' },
      { l: '异常次数', v: s.tplFails, unit: '次', tone: s.tplFails ? 'warn' : 'up', m: '执行失败/发现无效', action: 'tq:tpl:logs' },
      { l: '覆盖癌种', v: D.CANCERS.length, unit: '类', tone: 'info', m: '肺/乳腺/结直肠/胃/肝/宫颈' }
    ], 6);

    var acts = '<div class="tq-bar"><div class="acts">' +
      '<button class="btn btn-primary btn-sm" data-qc="tq:tpl:add">+ 新建模板</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="tq:tpl:logs">执行日志</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="tq:export:tpl">导出配置清单</button>' +
      '</div><span class="tq-hint">T/N/M 规则行 = N5 白名单数据源；启用新版自动停用同癌种旧版</span></div>';

    var f = ST.tplFilter;
    var filter = filterBar([
      { key: 'cancer', label: '癌种', type: 'select', value: f.cancer, options: ['全部'].concat(D.CANCERS) },
      { key: 'state', label: '启用状态', type: 'select', value: f.state, options: ['全部'].concat(D.TPL_STATES) },
      { key: 'kw', label: '关键字', type: 'text', value: f.kw, ph: '模板ID / 模板名称' }
    ], 'tpl');

    var report = D.tplLogReport();
    var rpById = {};
    report.forEach(function (x) { rpById[x.templateId] = x; });
    var list = filteredTemplates(), pg = U.slice(list, ST.page.tpl, PER);
    var rows = pg.rows.map(function (t) {
      var rp = rpById[t.id];
      var execCell = rp ? rp.runs + ' 次 · 异常率 ' + rp.rate + '%<br><span style="color:#94a3b8;font-size:11px">' + E(rp.lastAt) + '</span>' : '<span style="color:#94a3b8">暂无执行记录</span>';
      return {
        cells: [
          { h: '<code>' + E(t.id) + '</code>', cls: 'txt' },
          { h: E(t.name) + (t.fromId ? '<br><span style="color:#94a3b8;font-size:11px">复制自 ' + E(t.fromId) + '</span>' : ''), cls: 'txt' },
          { h: U.badge(t.cancerType, 'info'), cls: 'center' },
          { h: 'v' + t.version, cls: 'num' },
          { h: E(t.ajccVersion), cls: 'txt' },
          { h: '±' + t.evidenceWindowDays + ' 天', cls: 'num' },
          { h: switchHtml(t.id, t.state === '启用'), cls: 'center' },
          { h: '<span style="font-size:11.5px">' + execCell + '</span>', cls: 'txt' },
          { h: U.link('详情', 'tq:tpl:detail:' + t.id) + ' ' + U.link('编辑', 'tq:tpl:edit:' + t.id) + ' ' + U.link('复制新版本', 'tq:tpl:copy:' + t.id), cls: 'act' }
        ]
      };
    });
    var table = U.table(
      ['模板ID', '模板名称', '癌种', '#版本', 'AJCC版本', '佐证时间窗', '启用状态', '模板执行（M6）', '操作'],
      rows, { compact: true, fit: true, empty: '没有符合条件的模板' });

    return '<div class="tq-page">' + head('TNM分期模板配置 · 癌种专属模板 / T·N·M 分期规则 / 版本启停') + tabs() + kpi + acts + filter +
      U.card('模板配置清单', table + U.pager(list.length, ST.page.tpl, PER, 'tqtpl')) +
      U.note('模板规则行格式：编码|判定逻辑（如 T1a|肿瘤最大径>1cm且≤2cm），T/N/M 规则集合即组合码白名单（N5 第二道闸）。新建/复制的模板默认停用，核对后启用；同癌种启用新版会自动停用旧版（M5 版本过渡）。') +
      '</div>';
  }

  /* ==================== 详情页 ==================== */
  function renderDetail(r) {
    var sc = D.scoreOf(r);
    var p = D.parseTnm(r.tnmCode);
    var evs = D.evidencesOf(r.id);

    var acts = '<button class="btn btn-ghost btn-sm" data-qc="tq:back">← 返回分期台账</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="tq:rec:edit:' + r.id + '">修正分期记录</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="tq:validate:' + r.id + '">复校并更新状态</button>' +
      '<button class="btn btn-outline btn-sm" data-qc="tq:reaudit:' + r.id + '">标记需重新审核</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="tq:detail:export:' + r.id + '">导出质控报告</button>';
    var hd = U.head('TNM分期记录详情', r.id + ' · ' + r.patientId + ' · ' + r.cancerType + '癌', '', false,
      '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">' + acts + '</div>');

    /* 主记录卡（N3） */
    var base = U.card('TNM分期主记录（N3 · 查询某病例的TNM分期详情）', U.kv([
      ['分期ID', '<code>' + E(r.id) + '</code>'], ['患者ID', E(r.patientId)], ['就诊事件ID', E(r.visitId)],
      ['癌种', U.badge(r.cancerType || '—', 'info')], ['TNM组合码', '<code>' + E(r.tnmCode) + '</code>' + (p.ok ? '（' + (p.prefix === 'c' ? '临床' : '病理') + '分期：T' + E(p.t) + ' N' + E(p.n) + ' M' + E(p.m) + '）' : ' ' + U.badge('结构无效', 'danger'))],
      ['AJCC版本', E(r.ajccVersion || '—')], ['分期依据', E(r.basisType || '—')],
      ['淋巴结转移数', r.lymphNodes === '' || r.lymphNodes == null ? '<span style="color:#b42335">缺失</span>' : E(r.lymphNodes) + ' 枚'],
      ['远处转移部位', r.metastasis ? E(r.metastasis) : (p.ok && p.mNo >= 1 ? '<span style="color:#b42335">缺失（M1 必填）</span>' : '—')],
      ['诊断日期', E(r.diagDate || '—')], ['评估日期', E(r.assessedAt || '—')], ['评估人', E(r.assessor || '—')],
      ['质控状态', qcBadge(r.status)], ['责任人', r.responsible ? E(r.responsible) : '—']
    ], 3));

    /* 评分卡（N2） */
    var scoreLines = sc.items.map(function (x) {
      return '<div class="tq-score-item"><span>' + E(x.name) + (x.note ? '<br><span style="color:#94a3b8;font-size:11px">' + E(x.note) + '</span>' : '') +
        (x.fail.length ? '<br><span style="color:#b42335;font-size:11px">' + E(x.fail.join('；')) + '</span>' : '') + '</span><b>' + x.got + ' / ' + x.full + '</b></div>';
    }).join('');
    if (sc.penalty.points) {
      scoreLines += '<div class="tq-score-item"><span>逻辑扣分<br><span style="color:#b42335;font-size:11px">' + E(sc.penalty.details.join('；')) + '</span></span><b>−' + sc.penalty.points + '</b></div>';
    }
    var scoreCard = U.grid13(
      U.card('TNM分期质量评分（N2）', U.scoreCard(sc.total, sc.grade, [
        '完整性 40 + 编码规范 30 + 依据合理 30 − 扣分', '等级：≥90 优 / ≥75 良 / ≥60 中 / <60 差'
      ])), U.card('评分构成明细', scoreLines));

    /* 问题清单卡（N1 / N5 / Z4） */
    var issues = D.logicCheck(r).map(function (x) {
      return { type: '逻辑一致性 ' + x.code, level: x.level, detail: x.detail };
    }).concat(D.comboCheck(r).items.filter(function (x) {
      return x.level === '错误' || x.level === '警告';
    }).map(function (x) {
      return { type: '组合码 ' + x.rule, level: x.level, detail: x.detail };
    }));
    evs.forEach(function (e) {
      var tc = D.evidenceTimeCheck(e, r);
      if (tc.level === '预警') issues.push({ type: '佐证时间 ' + e.reportNo, level: '警告', detail: tc.detail });
    });
    var probHtml = issues.length ? issues.map(function (x) {
      var cls = x.level === '错误' ? '' : x.level === '警告' ? ' warn' : ' info';
      return '<div class="tq-prob' + cls + '"><div class="h"><span>' + E(x.type) + ' · ' + E(x.level) + '</span>' + levelBadge(x.level) + '</div>' +
        '<div class="d">' + E(x.detail) + '</div><div class="f">' + U.link('去修正 → 打开修正表单', 'tq:rec:edit:' + r.id) + '</div></div>';
    }).join('') : '<div class="tq-prob info" style="border-color:#cfe8d8;background:#f6fcf8"><div class="h" style="color:#15803d"><span>全部通过</span></div><div class="d">逻辑一致性、组合码有效性与佐证时间合理性均未发现问题，可点击「复校并更新状态」完成闭环。</div></div>';
    var probCard = U.card('校验问题清单（N1 / N5 / Z4）', probHtml + U.note('问题实时计算：L1-L6 逻辑一致性 + N5 三道闸（结构→白名单→AJCC版本）+ Z4 佐证时间窗。'));

    /* 佐证材料卡（Z1/Z2/Z3/Z6/Z7） */
    var reqTypes = D.requiredEvidenceTypes(r.basisType);
    var evCards = '';
    evs.forEach(function (e) {
      var tc = D.evidenceTimeCheck(e, r);
      evCards += '<div class="tq-evlink"><div class="ic">' + (e.type === '影像' ? '🩻' : '🧪') + '</div><div class="bd">' +
        '<div class="t"><code>' + E(e.reportNo) + '</code> ' + U.badge(e.type, e.type === '影像' ? 'info' : 'success') + ' ' + E(e.reportType || '') + (tc.level === '预警' ? ' ' + U.badge('时间不合理', 'caution') : '') + '</div>' +
        '<div class="d">上传时间：' + E(e.uploadAt) + ' · ' + timeBadge(tc) + ' ' + E(tc.detail || '') + '<br>' +
        (e.summary ? '摘要：' + E(e.summary) : '摘要：<span style="color:#b42335">缺失（系统未同步，可人工补录）</span>') + '</div></div>' +
        '<div class="ops">' + U.link('查看', 'tq:ev:view:' + e.id) + ' ' + U.link('补录摘要', 'tq:ev:sum:' + e.id) + ' ' + U.link('删除', 'tq:ev:del:' + e.id) + '</div></div>';
    });
    reqTypes.forEach(function (t) {
      var has = evs.some(function (e) { return e.type === t; });
      if (!has) {
        evCards += '<div class="tq-evlink miss"><div class="ic">' + (t === '影像' ? '🩻' : '🧪') + '</div><div class="bd">' +
          '<div class="t">' + E(t) + '报告 ' + U.badge('未关联', 'caution') + '</div>' +
          '<div class="d">分期依据为「' + E(r.basisType) + '」，按口径应有' + E(t) + '报告佐证（Z5 缺失预警项）。</div></div>' +
          '<div class="ops">' + U.link('+ 绑定' + E(t) + '报告', 'tq:bind:' + E(t) + ':' + E(r.id)) + '</div></div>';
      }
    });
    evCards += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">' +
      '<button class="btn btn-primary btn-sm" data-qc="tq:bind:影像:' + E(r.id) + '">+ 绑定影像报告（Z1）</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="tq:bind:病理:' + E(r.id) + '">+ 绑定病理报告（Z2）</button></div>';
    var evCard = U.card('该病例的全部佐证材料（Z6 · 绑定 / 补录 / 删除就地完成）', evCards +
      U.note('绑定规则：报告号同分期内唯一，重复将被拒绝；上传时间超出诊断日期 ±' + (D.templateEnabledOf(r.cancerType) ? D.templateEnabledOf(r.cancerType).evidenceWindowDays : D.DEFAULT_WINDOW) + ' 天窗口即预警，早于诊断日期超窗标记「时间倒置」。删除佐证或补录摘要会使已通过的记录自动降级为「需重新审核」。'));

    /* 模板规则参照卡（M2-M4 规则来源） */
    var tpl = D.templateEnabledOf(r.cancerType);
    var tplCardHtml;
    if (!tpl) {
      tplCardHtml = U.note(r.cancerType + '癌种当前无启用模板，白名单与时间窗校验按缺省规则（±' + D.DEFAULT_WINDOW + ' 天）执行。', true);
    } else {
      function ruleLines(rules, seg) {
        return rules.map(function (x) {
          return '<div class="tq-logline"><b>' + E(x.code) + '</b> · ' + E(x.desc) + '</div>';
        }).join('');
      }
      tplCardHtml = U.kv([
        ['启用模板', '<code>' + E(tpl.id) + '</code> ' + E(tpl.name) + ' v' + tpl.version],
        ['AJCC版本', E(tpl.ajccVersion)], ['佐证时间窗', '±' + tpl.evidenceWindowDays + ' 天'],
        ['规则行数', 'T ' + tpl.tRules.length + ' / N ' + tpl.nRules.length + ' / M ' + tpl.mRules.length],
        ['配置人 / 更新', E(tpl.editor) + ' / ' + E(tpl.updatedAt)]
      ], 2) +
        '<div style="margin-top:12px;border-top:1px solid #eef2f7;padding-top:10px"><b style="font-size:12.5px">T 分期规则（M2）</b>' + ruleLines(tpl.tRules) + '</div>' +
        '<div style="margin-top:10px;border-top:1px solid #eef2f7;padding-top:10px"><b style="font-size:12.5px">N 分期规则（M3）</b>' + ruleLines(tpl.nRules) + '</div>' +
        '<div style="margin-top:10px;border-top:1px solid #eef2f7;padding-top:10px"><b style="font-size:12.5px">M 分期规则（M4）</b>' + ruleLines(tpl.mRules) + '</div>';
    }
    var tplCard = U.card('分期判定规则参照（M2-M4 · N5 白名单数据源）', tplCardHtml);

    /* 操作日志卡 */
    var logs = D.logs().filter(function (l) { return l.tnmId === r.id; }).slice(0, 20);
    var logRows = logs.map(function (l) {
      return { cells: [{ h: E(l.at), cls: 'num' }, { h: E(l.actor), cls: 'txt' }, { h: E(l.action), cls: 'txt' }, { h: E(l.note || '—'), cls: 'txt' }] };
    });
    var logCard = U.card('该病例操作日志与留痕', U.table(['#时间', '操作人', '动作', '说明'], logRows, { compact: true, fit: true, empty: '暂无日志' }));

    return '<div class="tq-page">' + hd + base + scoreCard + probCard + evCard + tplCard + logCard + '</div>';
  }

  /* ==================== 弹窗 ==================== */
  function modal(title, body, footer) { U.modal(title, body, footer || ''); }

  /* 修正分期记录（N1/N2 基础数据维护 + N6 自动降级） */
  function recordFormModal(r) {
    modal('修正TNM分期记录 · ' + r.id,
      '<div class="tq-form">' +
      '<div class="row2">' + formRow('癌种', sel('tqf-r-cancer', D.CANCERS, r.cancerType)) +
      formRow('TNM组合码', '<input type="text" id="tqf-r-code" value="' + E(r.tnmCode || '') + '" placeholder="如 cT1bN0M0 / pT2aN2aM1">') + '</div>' +
      '<div class="row2">' + formRow('AJCC版本', sel('tqf-r-ajcc', D.AJCC_VERSIONS, r.ajccVersion)) +
      formRow('分期依据', sel('tqf-r-basis', D.BASIS_TYPES, r.basisType)) + '</div>' +
      '<div class="row2">' + formRow('淋巴结转移数（枚，N阳性或病理依据必填）', '<input type="text" id="tqf-r-lymph" value="' + E(r.lymphNodes == null ? '' : r.lymphNodes) + '" placeholder="如 3，留空=未填写">') +
      formRow('远处转移部位（M1 时必填）', '<input type="text" id="tqf-r-meta" value="' + E(r.metastasis || '') + '" placeholder="如 骨转移（L2椎体）；M0 留空">') + '</div>' +
      '<div class="row2">' + formRow('诊断日期', '<input type="date" id="tqf-r-diag" value="' + E(r.diagDate || '') + '">') +
      formRow('评估日期', '<input type="date" id="tqf-r-assess" value="' + E(r.assessedAt || '') + '">') + '</div>' +
      formRow('评估人', '<input type="text" id="tqf-r-asser" value="' + E(r.assessor || '') + '">') +
      '<div class="tq-note2">保存后若该记录原为「校验通过」将自动降级为「需重新审核」，修复后需「复校并更新状态」闭环。填写建议：N 分期为 N1 及以上时必须填写淋巴结转移数；M 分期为 M1 时必须填写转移部位。</div></div>',
      '<button class="btn btn-primary btn-sm" data-qc="tq:rec:save:' + E(r.id) + '">保存修正</button>');
  }

  /* 标记需重新审核（N6） */
  function reauditModal(r) {
    modal('标记需重新审核（N6） · ' + r.id,
      '<div class="tq-form">' + formRow('分期信息', '<div style="font-size:12.5px;color:#475569">' + E(r.patientId) + ' · ' + E(r.cancerType) + '癌 · 当前评分 <b>' + D.scoreOf(r).total + '</b> 分</div>') +
      formRow('责任人（必填，将通知）', '<input type="text" id="tqf-rr-who" value="' + E(r.responsible || '') + '" placeholder="如 李主任">') +
      formRow('标记原因', sel('tqf-rr-reason', ['分期依据材料变更', '发现逻辑矛盾项', '编码不规范需复核', '佐证材料删除/变更', '其它'], '分期依据材料变更')) +
      formRow('补充说明', '<input type="text" id="tqf-rr-note" placeholder="例如：病理报告修订，需复核 N 分期">') +
      '<div class="tq-note2">标记后状态变为「需重新审核」并记录责任人通知留痕；佐证或字段后续任何写操作也会自动降级（N6 自动化）。责任人修复后点击「复校并更新状态」完成闭环。</div></div>',
      '<button class="btn btn-primary btn-sm" data-qc="tq:reaudit:do:' + E(r.id) + '">确认标记并通知责任人</button>');
  }

  /* 绑定佐证弹窗（Z1/Z2） */
  function evFormModal(type, tnmId) {
    var recs = D.records();
    var cid = tnmId || (recs[0] ? recs[0].id : '');
    var fixed = !!tnmId;
    var recOpts = recs.map(function (x) {
      return { v: x.id, l: x.id + ' · ' + x.patientId + ' · ' + x.cancerType + '癌 · ' + x.tnmCode };
    });
    modal('绑定' + type + '报告作为分期佐证（' + (type === '影像' ? 'Z1' : 'Z2') + '）',
      '<div class="tq-form">' +
      formRow('选择TNM分期记录' + (fixed ? '（已锁定）' : ''), sel('tqf-e-tnm', recOpts, cid, fixed)) +
      '<div class="row2">' + formRow('报告号（同分期唯一）', '<input type="text" id="tqf-e-no" placeholder="如 ' + (type === '影像' ? 'YX-20261101-0001' : 'BL-20261101-0001') + '">') +
      formRow('报告类型', sel('tqf-e-rt', D.REPORT_TYPES[type] || [], (D.REPORT_TYPES[type] || [])[0])) + '</div>' +
      formRow('上传日期', '<input type="date" id="tqf-e-at" value="' + E(D.today()) + '">') +
      formRow('内容摘要（可留空，留空则标记待补录）', '<textarea id="tqf-e-sum" placeholder="' + (type === '影像' ? '如：胸部CT：右肺上叶3cm肿块，纵隔多发肿大淋巴结' : '如：（右肺上叶）鳞状细胞癌，淋巴结4/12枚见转移') + '"></textarea>') +
      '<div class="tq-note2">绑定即建索引：同分期同报告号将被拒绝（防重复）；上传时间与诊断日期的时间窗核验（Z4）即时执行并在病例详情佐证卡中呈现。</div></div>',
      '<button class="btn btn-primary btn-sm" data-qc="tq:ev:save:' + E(type) + '">确认绑定</button>');
  }

  /* 查看佐证（Z6） */
  function evViewModal(e) {
    var r = D.recordById(e.tnmId);
    var tc = r ? D.evidenceTimeCheck(e, r) : { level: '提示', detail: '所属分期记录不存在' };
    modal('佐证材料详情（Z6） · ' + e.id,
      U.kv([
        ['佐证ID', '<code>' + E(e.id) + '</code>'], ['类型', U.badge(e.type, e.type === '影像' ? 'info' : 'success')],
        ['报告号', '<code>' + E(e.reportNo) + '</code>'], ['报告类型', E(e.reportType || '—')],
        ['所属分期', '<code>' + E(e.tnmId) + '</code>' + (r ? ' · ' + E(r.patientId) + ' · ' + E(r.cancerType) + '癌 · ' + E(r.tnmCode) : '')],
        ['上传时间', E(e.uploadAt || '—')], ['时间合理性（Z4）', timeBadge(tc) + ' ' + E(tc.detail || '')],
        ['摘要来源', U.badge(e.summarySource, e.summarySource === '人工补录' ? 'caution' : 'neutral')],
        ['内容摘要', e.summary ? E(e.summary) : '<span style="color:#b42335">缺失（可人工补录，Z3）</span>']
      ], 2));
  }

  /* 补录摘要（Z3） */
  function evSummaryModal(e) {
    modal('补录佐证材料摘要（Z3） · ' + e.reportNo,
      '<div class="tq-form">' +
      formRow('佐证信息', '<div style="font-size:12.5px;color:#475569">' + E(e.id) + ' · ' + E(e.type) + ' · ' + E(e.reportType || '') + ' · 上传于 ' + E(e.uploadAt) + '</div>') +
      formRow('补录内容摘要（必填，将标记为人工补录）', '<textarea id="tqf-sum-txt" placeholder="填写报告关键结论，如肿瘤大小、淋巴结转移枚数、远处转移部位">' + E(e.summary || '') + '</textarea>') +
      '<div class="tq-note2">补录会覆盖原摘要并把来源标记为「人工补录」以便追溯；若所属记录已通过校验将自动降级为「需重新审核」。</div></div>',
      '<button class="btn btn-primary btn-sm" data-qc="tq:ev:sumdo:' + E(e.id) + '">保存补录</button>');
  }

  /* 删除佐证（Z7） */
  function evDelModal(e) {
    modal('删除佐证链接（Z7） · ' + e.id,
      '<div class="tq-form">' + formRow('佐证信息', '<div style="font-size:12.5px;color:#475569">' + E(e.reportNo) + '（' + E(e.type) + '·' + E(e.reportType || '') + '）· 所属分期 <code>' + E(e.tnmId) + '</code></div>') +
      formRow('删除原因', sel('tqf-del-reason', ['误操作上传', '重复佐证', '报告已作废', '与该分期无关', '其它'], '误操作上传')) +
      '<div class="tq-note2">删除后索引即刻移除并留痕；若所属记录已通过校验将自动降级为「需重新审核」。重复佐证（同报告号）建议保留先绑定的一条。</div></div>',
      '<button class="btn btn-primary btn-sm" data-qc="tq:ev:del:do:' + E(e.id) + '">确认删除</button>');
  }

  /* 模板表单（M1/M2/M3/M4） */
  function parseRules(txt) {
    return String(txt).split(/\n+/).map(function (line) {
      var i = line.indexOf('|');
      if (i < 0) return null;
      var code = line.slice(0, i).trim(), desc = line.slice(i + 1).trim();
      return code && desc ? { code: code, desc: desc } : null;
    }).filter(Boolean);
  }
  function rulesText(rules) {
    return (rules || []).map(function (x) { return x.code + '|' + x.desc; }).join('\n');
  }
  function tplFormModal(t) {
    var isNew = !t;
    t = t || { name: '', cancerType: '肺', version: 1, ajccVersion: '第8版', tRules: [], nRules: [], mRules: [], evidenceWindowDays: D.DEFAULT_WINDOW, desc: '' };
    modal((isNew ? '新建' : '编辑') + '癌种TNM模板（M1-M4）' + (isNew ? '' : ' · ' + t.id),
      '<div class="tq-form">' +
      '<div class="row2">' + formRow('模板名称', '<input type="text" id="tqf-t-name" value="' + E(t.name) + '" placeholder="如：肺癌TNM分期分册">') +
      formRow('癌种（专属）', sel('tqf-t-cancer', D.CANCERS, t.cancerType)) + '</div>' +
      '<div class="row2">' + formRow('版本号', '<input type="number" id="tqf-t-ver" value="' + (t.version || 1) + '" min="1">') +
      formRow('AJCC版本', sel('tqf-t-ajcc', D.AJCC_VERSIONS, t.ajccVersion)) + '</div>' +
      formRow('佐证时间窗（天，Z4 用）', '<input type="number" id="tqf-t-win" value="' + (t.evidenceWindowDays || D.DEFAULT_WINDOW) + '" min="1" max="365">') +
      formRow('T分期规则（M2，每行：编码|判定逻辑）', '<textarea id="tqf-t-tr" placeholder="T1a|肿瘤最大径>1cm且≤2cm&#10;T2b|肿瘤最大径>4cm且≤5cm">' + E(rulesText(t.tRules)) + '</textarea>') +
      formRow('N分期规则（M3，每行：编码|判定逻辑）', '<textarea id="tqf-t-nr" placeholder="N0|无区域淋巴结转移&#10;N1|1-3枚区域淋巴结转移">' + E(rulesText(t.nRules)) + '</textarea>') +
      formRow('M分期规则（M4，每行：编码|判定逻辑）', '<textarea id="tqf-t-mr" placeholder="M0|无远处转移&#10;M1|有远处转移">' + E(rulesText(t.mRules)) + '</textarea>') +
      formRow('模板说明', '<input type="text" id="tqf-t-desc" value="' + E(t.desc || '') + '">') +
      '<div class="tq-note2">规则行集合即该癌种组合码白名单（N5 第二道闸）；新建模板默认停用，核对后启用。启用时同癌种旧版自动停用（M5 版本过渡）。</div></div>',
      '<button class="btn btn-primary btn-sm" data-qc="tq:tpl:save:' + (isNew ? 'add' : E(t.id)) + '">保存模板</button>');
  }

  /* 模板详情（M7） */
  function tplDetailModal(t) {
    var rp = D.tplLogReport().filter(function (x) { return x.templateId === t.id; })[0];
    function ruleLines(rules) {
      return (rules || []).map(function (x) {
        return '<div class="tq-logline"><b>' + E(x.code) + '</b> · ' + E(x.desc) + '</div>';
      }).join('');
    }
    modal('模板详细配置（M7） · ' + t.name,
      U.kv([
        ['模板ID', '<code>' + E(t.id) + '</code>'], ['模板名称', E(t.name)],
        ['癌种', U.badge(t.cancerType, 'info')], ['版本号', 'v' + t.version],
        ['AJCC版本', E(t.ajccVersion)], ['启用状态', t.state === '启用' ? U.badge('启用', 'success') : U.badge('停用', 'neutral')],
        ['佐证时间窗', '±' + t.evidenceWindowDays + ' 天'], ['复制来源', E(t.fromId || '—')],
        ['配置人 / 更新', E(t.editor) + ' / ' + E(t.updatedAt)],
        ['执行统计（M6）', rp ? '触发 ' + rp.runs + ' 次 · 异常 ' + rp.fails + ' 次（' + rp.rate + '%）· 最近 ' + E(rp.lastAt) : '暂无执行记录'],
        ['说明', E(t.desc || '—')]
      ], 2) +
      '<div style="margin-top:12px;border-top:1px solid #eef2f7;padding-top:10px"><b style="font-size:12.5px">T 分期规则（M2）</b>' + ruleLines(t.tRules) + '</div>' +
      '<div style="margin-top:10px;border-top:1px solid #eef2f7;padding-top:10px"><b style="font-size:12.5px">N 分期规则（M3）</b>' + ruleLines(t.nRules) + '</div>' +
      '<div style="margin-top:10px;border-top:1px solid #eef2f7;padding-top:10px"><b style="font-size:12.5px">M 分期规则（M4）</b>' + ruleLines(t.mRules) + '</div>');
  }

  /* 模板执行日志（M6） */
  function tplLogModal() {
    var report = D.tplLogReport();
    var rows = report.map(function (x) {
      return { cells: [
        { h: '<code>' + E(x.templateId || '—') + '</code>', cls: 'txt' },
        { h: E(x.name), cls: 'txt' },
        { h: String(x.runs), cls: 'num' },
        { h: String(x.fails), cls: 'num' },
        { h: x.rate + '%', cls: 'num' },
        { h: E(x.lastAt), cls: 'num' }
      ] };
    });
    var recent = D.tplLogs().slice(0, 12).map(function (l) {
      return '<div class="tq-logline"><b>' + E(l.time) + '</b> · [' + E(l.action) + (l.ok ? ' ✓' : ' ✗') + '] ' + E(l.templateId ? l.templateId + ' ' : '') + E(l.detail) + '</div>';
    }).join('');
    modal('模板执行日志（M6 · 使用情况 / 触发次数 / 异常率）',
      U.table(['模板ID', '模板名称', '#触发次数', '#异常次数', '#异常率', '#最近执行'], rows, { compact: true, fit: true, empty: '暂无执行记录' }) +
      '<div style="margin-top:12px;border-top:1px solid #eef2f7;padding-top:10px"><b style="font-size:12.5px">最近执行明细</b>' + (recent || '<div style="color:#94a3b8;font-size:12.5px;padding:4px 0">暂无</div>') + '</div>');
  }

  /* 一致性校验结果（N1） */
  function logicModal() {
    var res = D.batchLogicCheck();
    var body = res.rows.length ? res.rows.map(function (x) {
      return x.issues.map(function (it) {
        var cls = it.level === '错误' ? '' : it.level === '警告' ? ' warn' : ' info';
        return '<div class="tq-prob' + cls + '"><div class="h"><span>' + E(x.record.id) + ' · ' + E(x.record.patientId) + ' · ' + E(x.record.tnmCode) + '</span>' + levelBadge(it.level) + '</div>' +
          '<div class="d">' + E(it.detail) + '</div><div class="f">' + U.link('去查看详情', 'tq:detail:' + x.record.id) + '</div></div>';
      }).join('');
    }).join('') : '<div class="tq-prob info" style="border-color:#cfe8d8;background:#f6fcf8"><div class="h" style="color:#15803d"><span>全部通过</span></div><div class="d">当前 ' + res.total + ' 条TNM分期记录未发现逻辑一致性问题（L1-L6）。</div></div>';
    modal('TNM分期逻辑一致性校验（N1 · 错误 ' + res.errCount + ' / 警告 ' + res.warnCount + '）', body +
      U.note('校验只清点展示、不改变状态；逐条处置请进入详情页修正后复校。'));
  }

  /* 组合码校验结果（N5） */
  function comboModal() {
    var res = D.batchComboCheck();
    var body = res.rows.length ? res.rows.map(function (x) {
      return x.items.map(function (it) {
        var cls = it.level === '错误' ? '' : ' warn';
        return '<div class="tq-prob' + cls + '"><div class="h"><span>' + E(x.record.id) + ' · ' + E(x.record.tnmCode) + '</span>' + levelBadge(it.level) + '</div>' +
          '<div class="d">' + E(it.detail) + '</div><div class="f">' + U.link('去查看详情', 'tq:detail:' + x.record.id) + '</div></div>';
      }).join('');
    }).join('') : '<div class="tq-prob info" style="border-color:#cfe8d8;background:#f6fcf8"><div class="h" style="color:#15803d"><span>全部通过</span></div><div class="d">当前 ' + res.total + ' 条TNM分期记录的组合码均通过三道闸（结构→白名单→AJCC版本）。</div></div>';
    modal('TNM组合码有效性校验（N5 · 无效 ' + res.invalid + ' / 告警 ' + res.nonstd + '）', body +
      U.note('三道闸：①结构正则 ②癌种启用模板分项码白名单 ③AJCC版本一致性；结果已按模板归集执行日志（M6）。'));
  }

  /* 时间合理性校验（Z4） */
  function timeCheckModal() {
    var bad = D.evidences().map(evOfRow).filter(function (x) { return x.tc.level === '预警'; });
    var body = bad.length ? bad.map(function (x) {
      return '<div class="tq-warn"><b>' + E(x.ev.reportNo) + '</b>（' + E(x.ev.type) + '·' + E(x.ev.reportType || '') + '）· 所属分期 <code>' + E(x.ev.tnmId) + '</code>（' + (x.rec ? E(x.rec.patientId) : '—') + '）<br>' + E(x.tc.detail) + '　' + U.link('去处置', 'tq:detail:' + x.ev.tnmId) + '</div>';
    }).join('') : '<div style="color:#15803d;font-size:12.5px">全部佐证材料上传时间均在诊断日期前后的合理窗口内</div>';
    modal('佐证材料上传时间合理性校验（Z4 · 预警 ' + bad.length + ' 份）', body +
      U.note('判定口径：|上传时间 − 诊断日期| 超出癌种启用模板的佐证时间窗即预警；早于诊断日期且超窗额外标记「时间倒置」。'));
  }

  /* 缺失预警弹窗（Z5） */
  function missingModal() {
    var miss = D.missingEvidence();
    var body = miss.length ? miss.map(function (m) {
      return '<div class="tq-warn"><b>' + E(m.record.id) + '</b> · ' + E(m.record.patientId) + ' · ' + E(m.record.cancerType) + '癌 · 依据「' + E(m.record.basisType) + '」：缺少 <b>' + E(m.missing.join('、')) + '报告</b>　' + U.link('去补证据', 'tq:detail:' + m.record.id) + '</div>';
    }).join('') : '<div style="color:#15803d;font-size:12.5px">全部病例的关键佐证材料齐备</div>';
    modal('佐证材料缺失预警清单（Z5 · ' + miss.length + ' 例）', body);
  }

  /* 无效组合码快捷清单（N5 KPI） */
  function invalidModal() {
    var bad = D.records().filter(function (r) { return !D.parseTnm(r.tnmCode).ok; });
    var body = bad.length ? bad.map(function (r) {
      return '<div class="tq-prob"><div class="h"><span>' + E(r.id) + ' · ' + E(r.patientId) + '</span>' + U.badge('结构无效', 'danger') + '</div>' +
        '<div class="d">「' + E(r.tnmCode) + '」不符合 TNM 组合码结构（形如 cT1bN0M0 / pT2aN2aM1）</div><div class="f">' + U.link('去修正', 'tq:detail:' + r.id) + '</div></div>';
    }).join('') : '<div style="color:#15803d;font-size:12.5px">无结构无效的TNM组合码</div>';
    modal('无效TNM组合码清单（N5 · ' + bad.length + ' 条）', body);
  }

  /* 摘要缺失快捷清单（Z3 KPI） */
  function nosumModal() {
    var bad = D.evidences().filter(function (e) { return !e.summary; });
    var body = bad.length ? bad.map(function (e) {
      return '<div class="tq-warn"><b>' + E(e.reportNo) + '</b>（' + E(e.type) + '·' + E(e.reportType || '') + '）· 所属分期 <code>' + E(e.tnmId) + '</code>：摘要缺失　' + U.link('去补录', 'tq:ev:sum:' + e.id) + '</div>';
    }).join('') : '<div style="color:#15803d;font-size:12.5px">全部佐证摘要齐备</div>';
    modal('摘要缺失待补录清单（Z3 · ' + bad.length + ' 份）', body);
  }

  /* ==================== 导出 ==================== */
  function exportPending() {
    D.exportCsv('待质控TNM分期数据', ['分期ID', '患者ID', '就诊事件ID', '癌种', 'TNM组合码', 'AJCC版本', '分期依据', '淋巴结转移数', '远处转移部位', '诊断日期', '评估日期', '质控状态', '责任人', '质量评分', '问题清单'],
      D.pendingRows());
    toast('已导出待质控TNM分期数据（CSV，含评分与问题清单，供线下人工核对或系统补录）');
  }
  function exportEvidences() {
    D.exportCsv('TNM分期佐证材料索引', ['佐证ID', '分期ID', '患者ID', '就诊事件ID', '类型', '报告号', '报告类型', '上传时间', '诊断日期', '时间合理性', '内容摘要', '摘要来源'],
      D.evidenceRows());
    toast('已导出佐证材料索引清单（CSV，含映射关系与时间合理性，用于备份或迁移）');
  }
  function exportTemplates() {
    D.exportCsv('TNM分期模板配置清单', ['模板ID', '名称', '癌种', '版本', 'AJCC版本', '状态', 'T规则码', 'T规则数', 'N规则码', 'N规则数', 'M规则码', 'M规则数', '佐证时间窗(天)', '配置人', '更新时间', '说明'],
      D.templateRows());
    toast('已导出TNM模板配置清单（CSV，含T/N/M规则码，用于备案或跨系统同步）');
  }
  function exportDetailReport(r) {
    D.exportJson('TNM分期质控报告_' + r.id, {
      exportedAt: D.now(), record: r, score: D.scoreOf(r),
      logicIssues: D.logicCheck(r), comboCheck: D.comboCheck(r),
      evidences: D.evidencesOf(r.id), missing: D.missingEvidence().filter(function (m) { return m.record.id === r.id; }).map(function (m) { return m.missing; }),
      template: D.templateEnabledOf(r.cancerType)
    });
    toast('已导出该病例TNM质控报告（JSON，含评分、问题清单与佐证索引）');
  }

  /* ==================== 页面分发 / 路由 ==================== */
  function renderWorkbench() {
    if (ST.tab === 'TNM分期模板配置') return renderTemplates();
    return renderRecords();
  }
  function renderPageId(id) {
    if (id.indexOf('tq-case|') === 0) {
      var r = D.recordById(id.slice(8));
      if (!r) return U.head('TNM分期记录不存在', '', '', false, '<button class="btn btn-ghost btn-sm" data-qc="tq:back">← 返回</button>') + U.note('未找到该分期ID对应的记录。', true);
      return renderDetail(r);
    }
    return renderWorkbench();
  }
  function openCase(id) {
    ST.tab = 'DETAIL'; ST.detailId = id;
    try { history.replaceState(null, '', '#tq-case|' + id); } catch (e) {}
    window.renderPage('tq-case|' + id);
  }
  function back() {
    ST.tab = 'TNM分期主记录'; ST.detailId = '';
    try { history.replaceState(null, '', '#tq-workbench'); } catch (e) {}
    if (typeof window.navigateTo === 'function') window.navigateTo('tq-workbench');
  }

  /* ==================== 事件代理 ==================== */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-qc]') : null;
    if (!el) return;
    var a = el.getAttribute('data-qc') || '';
    /* 只处理本模块 tq: 前缀与分页，绝不碰通用 filter:* */
    if (a.indexOf('tq:') !== 0 && !/^(tqrec|tqtpl):page:/.test(a)) return;
    function arg(pre) { return a.slice(pre.length); }
    function has(pre) { return a.indexOf(pre) === 0; }

    if (has('tq:tab:')) { ST.tab = arg('tq:tab:'); ST.detailId = ''; try { history.replaceState(null, '', '#tq-workbench'); } catch (e) {} refresh(); return; }
    if (a === 'tq:back') { back(); return; }
    if (a === 'tq:fp') { fpListModal(); return; }
    if (a === 'tq:reset') {
      if (typeof showConfirm === 'function') showConfirm('重置演示数据', '确认将「TNM分期质控」全部演示数据恢复为初始种子吗？当前会话内的分期记录、佐证材料、模板与操作日志改动都会丢失。', function () {
        D.reset(); ST.tab = 'TNM分期主记录'; ST.detailId = '';
        ST.filter = { cancer: '全部', qc: '全部', kw: '' };
        ST.tplFilter = { cancer: '全部', state: '全部', kw: '' };
        toast('演示数据已重置'); refresh();
      });
      return;
    }

    /* 筛选 */
    if (a === 'tq:filter:apply:rec') { var vf = readFilter(); ST.filter = { cancer: vf.cancer || '全部', qc: vf.qc || '全部', kw: vf.kw || '' }; ST.page.rec = 1; refresh(); return; }
    if (a === 'tq:filter:reset:rec') { ST.filter = { cancer: '全部', qc: '全部', kw: '' }; ST.page.rec = 1; refresh(); return; }
    if (a === 'tq:filter:apply:tpl') { var vt = readFilter(); ST.tplFilter = { cancer: vt.cancer || '全部', state: vt.state || '全部', kw: vt.kw || '' }; ST.page.tpl = 1; refresh(); return; }
    if (a === 'tq:filter:reset:tpl') { ST.tplFilter = { cancer: '全部', state: '全部', kw: '' }; ST.page.tpl = 1; refresh(); return; }

    /* 分页 */
    var pm = /^(tqrec|tqtpl):page:(\d+)$/.exec(a);
    if (pm) { var key = { tqrec: 'rec', tqtpl: 'tpl' }[pm[1]]; ST.page[key] = parseInt(pm[2], 10) || 1; refresh(); return; }

    /* KPI 快捷入口 */
    if (has('tq:kpi:qc:')) { ST.filter.qc = arg('tq:kpi:qc:'); ST.filter.cancer = '全部'; ST.page.rec = 1; ST.tab = 'TNM分期主记录'; refresh(); return; }
    if (a === 'tq:kpi:invalid') { invalidModal(); return; }
    if (a === 'tq:kpi:outwin') { timeCheckModal(); return; }
    if (a === 'tq:kpi:nosum') { nosumModal(); return; }
    if (a === 'tq:kpi:miss') { missingModal(); return; }

    /* 工作台·TNM分期主记录动作 */
    if (a === 'tq:check:logic') { logicModal(); refresh(); return; }
    if (a === 'tq:check:combo') { comboModal(); refresh(); return; }
    if (a === 'tq:score:all') {
      var res = D.scoreBatch();
      toast('批量质量评分完成：' + res.rows.length + ' 条TNM分期记录，平均 ' + res.avg + ' 分（完整性40+编码规范30+依据合理30−逻辑扣分）');
      refresh(); return;
    }
    if (a === 'tq:export:pending') { exportPending(); return; }
    if (has('tq:detail:export:')) { var rde = D.recordById(arg('tq:detail:export:')); if (rde) exportDetailReport(rde); return; }
    if (has('tq:detail:')) { openCase(arg('tq:detail:')); return; }

    if (has('tq:rec:edit:')) { var re = D.recordById(arg('tq:rec:edit:')); if (re) recordFormModal(re); return; }
    if (has('tq:rec:save:')) {
      var rid = arg('tq:rec:save:');
      var patch = {
        cancerType: val('tqf-r-cancer'), tnmCode: val('tqf-r-code'), ajccVersion: val('tqf-r-ajcc'),
        basisType: val('tqf-r-basis'), lymphNodes: val('tqf-r-lymph'), metastasis: val('tqf-r-meta'),
        diagDate: val('tqf-r-diag'), assessedAt: val('tqf-r-assess'), assessor: val('tqf-r-asser')
      };
      var rs = D.saveRecord(rid, patch);
      closeModal(); toast(rs.msg, !rs.ok); if (rs.ok) refresh(); return;
    }
    if (has('tq:validate:')) {
      var rv = D.validateRecord(arg('tq:validate:'));
      toast(rv.ok ? '复校通过：无错误级问题，状态已更新为「校验通过」' : '复校发现错误级问题，状态为「需重新审核」，请先处置问题清单', !rv.ok);
      refresh(); return;
    }
    if (has('tq:reaudit:do:')) {
      var who = val('tqf-rr-who'), why = (val('tqf-rr-reason') || '') + (val('tqf-rr-note') ? '；' + val('tqf-rr-note') : '');
      var rrd = D.markReaudit(arg('tq:reaudit:do:'), who, why);
      closeModal(); toast(rrd.msg, !rrd.ok); if (rrd.ok) refresh(); return;
    }
    if (has('tq:reaudit:')) { var rr = D.recordById(arg('tq:reaudit:')); if (rr) reauditModal(rr); return; }

    /* 佐证材料动作（病例详情就地 + 工作台清单弹窗） */
    if (has('tq:ev:save:')) {
      var etype = arg('tq:ev:save:');
      var ob = { tnmId: val('tqf-e-tnm'), type: etype, reportNo: val('tqf-e-no'), reportType: val('tqf-e-rt'), uploadAt: val('tqf-e-at'), summary: val('tqf-e-sum') };
      var rb = D.bindEvidence(ob);
      if (rb.ok) {
        closeModal();
        toast(rb.msg + (rb.timeCheck && rb.timeCheck.level === '预警' ? '；注意：' + rb.timeCheck.detail : ''));
      } else { toast(rb.msg, true); }
      if (rb.ok) refresh(); return;
    }
    if (has('tq:bind:')) {
      var rest = arg('tq:bind:');
      var parts = rest.split(':');
      var btype = parts[0], brec = parts[1] || '';
      if (D.EVIDENCE_TYPES.indexOf(btype) < 0) return;
      evFormModal(btype, brec); return;
    }
    if (has('tq:ev:sumdo:')) {
      var rsu = D.updateSummary(arg('tq:ev:sumdo:'), val('tqf-sum-txt'));
      closeModal(); toast(rsu.msg, !rsu.ok); if (rsu.ok) refresh(); return;
    }
    if (has('tq:ev:sum:')) { var es = D.evidenceById(arg('tq:ev:sum:')); if (es) evSummaryModal(es); return; }
    if (has('tq:ev:del:do:')) {
      var rdl = D.removeEvidence(arg('tq:ev:del:do:'), val('tqf-del-reason'));
      closeModal(); toast(rdl.msg, !rdl.ok); if (rdl.ok) refresh(); return;
    }
    if (has('tq:ev:del:')) { var ed = D.evidenceById(arg('tq:ev:del:')); if (ed) evDelModal(ed); return; }
    if (has('tq:ev:view:')) { var evv = D.evidenceById(arg('tq:ev:view:')); if (evv) evViewModal(evv); return; }
    if (a === 'tq:check:time') { timeCheckModal(); return; }
    if (a === 'tq:missing') { missingModal(); return; }
    if (a === 'tq:export:ev') { exportEvidences(); return; }

    /* 模板页签动作 */
    if (a === 'tq:tpl:add') { tplFormModal(null); return; }
    if (has('tq:tpl:edit:')) { var te = D.templateById(arg('tq:tpl:edit:')); if (te) tplFormModal(te); return; }
    if (has('tq:tpl:detail:')) { var td = D.templateById(arg('tq:tpl:detail:')); if (td) tplDetailModal(td); return; }
    if (has('tq:tpl:copy:')) {
      var cp = D.copyTemplate(arg('tq:tpl:copy:')); toast(cp.msg, !cp.ok); if (cp.ok) refresh(); return;
    }
    if (has('tq:tpl:save:')) {
      var target = arg('tq:tpl:save:'), isNewT = target === 'add';
      var tpl = {
        name: val('tqf-t-name'), cancerType: val('tqf-t-cancer'), version: parseInt(val('tqf-t-ver'), 10) || 1,
        ajccVersion: val('tqf-t-ajcc'), evidenceWindowDays: Number(val('tqf-t-win')) || D.DEFAULT_WINDOW,
        tRules: parseRules(val('tqf-t-tr')), nRules: parseRules(val('tqf-t-nr')), mRules: parseRules(val('tqf-t-mr')),
        desc: val('tqf-t-desc')
      };
      if (!isNewT) tpl.id = target;
      var tsave = D.saveTemplate(tpl);
      closeModal(); toast(tsave.msg, !tsave.ok); if (tsave.ok) refresh(); return;
    }
    if (a === 'tq:tpl:logs') { tplLogModal(); return; }
    if (a === 'tq:export:tpl') { exportTemplates(); return; }
  });

  /* 模板启停开关（M5） */
  document.addEventListener('change', function (ev) {
    var el = ev.target; if (!el || !el.getAttribute) return;
    var tid = el.getAttribute('data-tqtpl');
    if (tid) {
      var rt = D.toggleTemplate(tid);
      if (rt) toast(rt.msg, !rt.ok);
      refresh(); return;
    }
  });

  /* ==================== 路由接管 ==================== */
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (id === 'tq-workbench' || (typeof id === 'string' && id.indexOf('tq-case|') === 0)) {
      if (id === 'tq-workbench') { ST.tab = ST.tab === 'DETAIL' ? 'TNM分期主记录' : ST.tab; ST.detailId = ''; }
      else { ST.tab = 'DETAIL'; ST.detailId = id.slice(8); }
      document.getElementById('pageContainer').innerHTML = renderPageId(id);
      if (typeof setActiveMenu === 'function') setActiveMenu('tq-workbench');
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb('tq-workbench', id === 'tq-workbench' ? '' : 'TNM分期详情');
      if (typeof autoSizeSelects === 'function') { try { autoSizeSelects(); } catch (e) {} }
      var mc = document.getElementById('mainContent'); if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
      return;
    }
    return baseRender.apply(this, arguments);
  };
  /* hash 直达详情页兜底（initApp 白名单已放行 tq-case| 前缀） */
  document.addEventListener('DOMContentLoaded', function () {
    var h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
    if (h.indexOf('tq-case|') !== 0) return;
    var id = h.slice(8);
    if (ST.tab === 'DETAIL' && ST.detailId === id) return;
    openCase(id);
  });

  window.TQ = { state: ST, renderPageId: renderPageId, openCase: openCase, back: back, refresh: refresh, FP_MAP: FP_MAP };
})();
