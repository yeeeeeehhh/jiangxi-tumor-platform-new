/* wv2-model.js — 模型智能预警 · 渲染层（window.MW）
 * 多源特征 → 模型训练 → 风险预测 → 评估干预 · 模型驱动的预警闭环
 *
 * 页面 id: wv2-model（接管 window.renderPage，hash 钉回 #wv2-model）
 * 命名空间: CSS 前缀 mw-（scoped #pageContainer；弹窗 fixed 类除外）；
 *           动作前缀 mw:（data-qc）；筛选条与表单弹窗控件统一 data-mwf="<key>"；
 *           分页 pageKey mwfeat/mwmreg/mwjob/mwrep/mwsnap/mwwo（U.pager 生成
 *           data-qc="pageKey:page:N"）。
 * 依赖（按 app.html 加载顺序，均在本脚本之前）:
 *   1. qc-ui.js           → window.qcUI（head/kpis/card/table/pager/slice/kv/note/badge/link/btn）
 *   2. wv2-model-data.js  → window.MWD（§8 数据层契约，另一工程师并行开发；
 *                            未加载时本模块渲染占位说明，不抛错）
 * 事件代理只认 mw: 前缀与 mwfeat|mwmreg|mwjob|mwrep|mwsnap|mwwo:page:N 分页动作，
 * 绝不处理其它模块的 data-qc 动作。
 */
(function () {
  'use strict';

  var D = window.MWD;   /* §8 数据层契约；安装时捕获，可能为 undefined（占位保护） */
  var U = window.qcUI;  /* 通用 UI 组件库 */
  var UI_OK = !!(U && U.head && U.kpis && U.card && U.table && U.pager &&
    U.slice && U.kv && U.note && U.badge && U.link && U.btn);

  var PAGE_ID = 'wv2-model';
  var SUBTITLE = '多源特征 → 模型训练 → 风险预测 → 评估干预 · 模型驱动的预警闭环';
  var PER = 10;   /* 每页行数 */

  /* ==================== 基础工具 ==================== */

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(msg, bad) {
    try { if (U && typeof U.toast === 'function') { U.toast(msg, bad ? 'error' : 'success'); return; } } catch (e) {}
    try { if (typeof window.toast === 'function') { window.toast(msg, bad ? 'error' : 'success'); return; } } catch (e) {}
    try {
      var d = document.createElement('div');
      d.className = 'mw-toast' + (bad ? ' bad' : '');
      d.textContent = String(msg == null ? '' : msg);
      document.body.appendChild(d);
      setTimeout(function () { try { d.remove(); } catch (e2) {} }, 2200);
    } catch (e) {}
  }

  function download(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
      var a = document.createElement('a');
      var url = URL.createObjectURL(blob);
      a.href = url; a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 400);
    } catch (e) { toast('导出失败：' + name, true); }
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportCsv(name, headers, rows) {
    download(name + '.csv',
      '\ufeff' + (headers || []).map(csvCell).join(',') + '\n' +
      (rows || []).map(function (r) { return r.map(csvCell).join(','); }).join('\n'),
      'text/csv;charset=utf-8');
  }

  function val(id) {
    var el = document.getElementById(id);
    return el ? String(el.value == null ? '' : el.value).trim() : '';
  }

  function cloneRec(o) {
    try { if (D && typeof D.clone === 'function') return D.clone(o); } catch (e) {}
    var out = {}; if (o) Object.keys(o).forEach(function (k) { out[k] = o[k]; });
    return out;
  }

  /* 当前系统月份（YYYY-MM）：优先数据层 D.today()，异常回退本地时钟（KPI 口径展示用） */
  function monthNow() {
    var s = '';
    try { if (D && typeof D.today === 'function') s = String(D.today()); } catch (e) {}
    if (!s) { try { var d = new Date(); s = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); } catch (e2) {} }
    var m = /^(\d{4}-\d{2})/.exec(s);
    return m ? m[1] : String(s).slice(0, 7);
  }

  /* showConfirm 宿主全局兜底（假 DOM / 极端环境无该函数时直接执行） */
  function confirmDo(title, msg, fn) {
    if (typeof window.showConfirm === 'function') { window.showConfirm(title, msg, fn); return; }
    fn();
  }

  /* 写操作结果统一出口：ok→关弹窗+toast+刷新；!ok→errors 逐条 toast，弹窗保留 */
  function errsToast(rs) {
    if (rs && rs.errors && rs.errors.length) {
      rs.errors.forEach(function (e) { toast(e, true); });
    } else {
      toast((rs && rs.msg) || '操作失败', true);
    }
  }
  function saveDone(rs) {
    if (!rs || !rs.ok) { errsToast(rs); return false; }
    closeModal();
    toast(rs.msg || '已保存');
    refresh();
    return true;
  }

  /* ==================== 样式 ==================== */
  try {
    var style = document.createElement('style');
    style.textContent = '\
#pageContainer .mw-page{min-width:0}\
#pageContainer .mw-tabs{display:flex;gap:0;border-bottom:2px solid #e2e8f0;margin:16px 0 0}\
#pageContainer .mw-tab{padding:9px 20px;border:0;background:none;font-size:14px;font-weight:600;color:#64748b;cursor:pointer;border-bottom:3px solid transparent;margin-bottom:-2px;font-family:inherit}\
#pageContainer .mw-tab.on{color:#0b65c2;border-bottom-color:#0b65c2}\
#pageContainer .mw-tab:hover{color:#0b65c2}\
#pageContainer .mw-sub{display:flex;gap:6px;align-items:center;margin:14px 0 12px;flex-wrap:wrap}\
#pageContainer .mw-sub .st{font-size:12px;color:#94a3b8;font-weight:600}\
#pageContainer .mw-sub button{padding:5px 14px;border:1px solid #e2e8f0;background:#fff;border-radius:999px;font-size:12px;color:#64748b;cursor:pointer;font-family:inherit}\
#pageContainer .mw-sub button.on{background:#0b65c2;border-color:#0b65c2;color:#fff;font-weight:600}\
#pageContainer .mw-filter{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;margin-bottom:12px}\
#pageContainer .mw-filter .fg{display:flex;flex-direction:column;gap:4px}\
#pageContainer .mw-filter label{font-size:11px;color:#64748b;font-weight:600}\
#pageContainer .mw-filter select,#pageContainer .mw-filter input{height:32px;padding:0 8px;border:1px solid #d6dee8;border-radius:4px;font-size:12.5px;color:#1e293b;box-sizing:border-box;font-family:inherit;background:#fff;min-width:118px}\
#pageContainer .mw-filter .fa{display:flex;gap:8px;margin-left:auto}\
#pageContainer td.act{white-space:nowrap}\
.mw-modal-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:1200;padding:24px}\
.mw-modal{background:#fff;border-radius:8px;width:min(640px,100%);max-height:88vh;display:flex;flex-direction:column;box-shadow:0 20px 45px rgba(15,23,42,.25)}\
.mw-modal.wide{width:min(880px,100%)}\
.mw-modal-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #e2e8f0}\
.mw-modal-title{font-size:15px;font-weight:700;color:#1e293b}\
.mw-modal-close{background:none;border:0;font-size:22px;line-height:1;color:#94a3b8;cursor:pointer;font-family:inherit}\
.mw-modal-body{padding:15px 16px;overflow:auto;flex:1}\
.mw-modal-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid #e2e8f0;background:#fbfcfe}\
.mw-form{display:grid;gap:10px}\
.mw-fi{display:flex;flex-direction:column;gap:4px}\
.mw-fi label{font-size:12px;color:#667085;font-weight:600}\
.mw-fi label .req{color:#dc2626;font-style:normal;margin-left:2px}\
.mw-fi .ct input,.mw-fi .ct select{height:34px;padding:0 10px;border:1px solid #e2e8f0;border-radius:4px;font-size:13px;color:#1e293b;box-sizing:border-box;font-family:inherit;background:#fff;width:100%}\
.mw-fi .ct input:disabled{background:#f1f5f9;color:#94a3b8}\
.mw-fi .ct b.mw-ro{display:inline-block;padding:7px 10px;background:#f8fafc;border:1px dashed #e2e8f0;border-radius:4px;font-size:13px;color:#0f172a;font-weight:600}\
.mw-fp{display:grid;gap:4px}\
.mw-fp .sec{font-size:12px;color:#0b65c2;font-weight:700;margin:10px 0 4px}\
.mw-fp .fr{display:flex;gap:10px;font-size:12.5px;line-height:1.7}\
.mw-fp .fr b{color:#0f172a;min-width:38px;flex-shrink:0}\
.mw-fp .fr span{color:#64748b}\
.mw-toast{position:fixed;top:60px;left:50%;transform:translateX(-50%);background:#0f172a;color:#fff;padding:8px 18px;border-radius:6px;font-size:13px;z-index:1300;box-shadow:0 8px 20px rgba(15,23,42,.3)}\
.mw-toast.bad{background:#b91c1c}\
';
    document.head.appendChild(style);
  } catch (e) {}

  /* ==================== 状态 ==================== */

  var ST = {
    tab: 'feat',   /* feat | model | exec */
    sub2: 'reg',   /* 模型资产二级导航: reg | job | rep */
    sub3: 'snap',  /* 预警执行二级导航: snap | wo */
    filter: { feat: {}, mreg: {}, mjob: {}, mrep: {}, snap: {}, wo: {} },
    page: { feat: 1, mreg: 1, mjob: 1, mrep: 1, snap: 1, wo: 1 }
  };

  var TABS = [['feat', '特征数据'], ['model', '模型资产'], ['exec', '预警执行']];
  var SUB2 = [['reg', '模型注册'], ['job', '训练任务'], ['rep', '评估报告']];
  var SUB3 = [['snap', '预测快照'], ['wo', '预警工单']];

  /* 分页 pageKey → ST.page 键 */
  var PAGE_KEYS = { mwfeat: 'feat', mwmreg: 'mreg', mwjob: 'mjob', mwrep: 'mrep', mwsnap: 'snap', mwwo: 'wo' };

  var formRef = null;   /* 当前表单弹窗上下文 { key, id?, predId? } */

  /* ==================== FP_MAP（29 项）与 G_ACTIONS ==================== */

  var FP_MAP = {
    F1a: '特征数据页签「新增特征」打开表单弹窗（§2.1 全字段），提交调 MWD.saveFeature',
    F1b: '特征表行「编辑」按 id 回填表单（id 只读），提交带 id 调 saveFeature（有 id 且存在即编辑）',
    F1c: '特征表行「删除」经 showConfirm 确认后调 MWD.removeFeature',
    F1d: '特征筛选条（区域/人群/窗口/类型/关键词）「查询」data-qc=mw:filter:apply:feat 过滤列表',
    F1e: '特征表行「详情」打开 U.kv 只读弹窗展示全部字段',
    F1f: '特征工具栏「导出 CSV」按当前筛选调 MWD.featureRows + exportCsv（\\ufeff BOM + csvCell 转义）',
    F2a: '模型注册页「注册模型」打开表单弹窗（§2.2 字段），提交调 MWD.saveModel',
    F2b: '模型表行「编辑」按 id 回填（id 只读），提交调 saveModel',
    F2c: '模型表行「删除」showConfirm 确认后调 removeModel（V10 训练任务引用保护由数据层把关）',
    F2d: '模型筛选条（癌种/状态/算法/关键词）「查询」data-qc=mw:filter:apply:mreg 过滤列表',
    F2e: '模型表行「详情」U.kv 弹窗展示全字段 + MWD.modelRefs 训练任务引用统计',
    F3a: '训练任务页「新建任务」打开表单（§2.3 字段 + 模型下拉），提交调 MWD.saveJob',
    F3b: '任务表行「编辑」按 id 回填（id 只读），提交调 saveJob',
    F3c: '任务表行「删除」showConfirm 确认后调 removeJob',
    F3d: '任务筛选条（模型/状态/关键词）「查询」data-qc=mw:filter:apply:mjob 过滤列表',
    F3e: '任务表行「详情」U.kv 弹窗展示全字段（含 artifact/auc/acc/sens 登记指标）',
    F4a: '预测快照筛选条（模型/级别/窗口/关键词）「查询」data-qc=mw:filter:apply:snap 过滤（快照系统生成只读）',
    F4b: '快照表行「详情」U.kv 弹窗展示全字段（含置信区间与「（评估用观测标记）」说明）',
    F4c: '快照工具栏「导出 CSV」按当前筛选调 MWD.snapshotRows + exportCsv',
    F5a: '评估报告页「生成报告」打开表单（模型下拉 + 周期 YYYY-MM），提交调 MWD.genReport',
    F5b: '报告筛选条（模型/周期/状态/关键词）「查询」data-qc=mw:filter:apply:mrep 过滤列表',
    F5c: '报告表行「详情」U.kv 弹窗展示指标与 advice',
    F5d: '报告表行「导出 Word」download(r.id+\'.doc\', MWD.reportDoc(r), \'application/msword\')',
    F6a: '预警工单页「新建工单」打开表单（快照下拉 + advice/pushTo/feedback），带出字段由 MWD.ticketFromSnapshot 填充，提交调 saveTicket',
    F6b: '工单表行「编辑」predId 锁定只读，advice/pushTo/feedback 可改，提交调 saveTicket',
    F6c: '工单表行「删除」showConfirm 确认后调 removeTicket',
    F6d: '工单筛选条（状态/级别/关键词）「查询」data-qc=mw:filter:apply:wo 过滤列表',
    F6e: '工单表行「详情」U.kv 弹窗展示全字段与处理反馈',
    F6f: '工单工具栏「导出 CSV」从 MWD.tickets() 组装行 exportCsv（契约无 ticketRows，CSV 行渲染层拼装）'
  };

  var G_ACTIONS = {
    G1: '执行风险预测：「执行预测」表单选择已上线模型调 MWD.runPrediction，按 (region,group) 网格批量生成快照，成功后跳预警执行页签',
    G2: '快照转工单：高危快照行「转工单」按 MWD.ticketFromSnapshot 预填带出字段打开锁定表单（predId 只读），提交 saveTicket',
    G3: '生成评估报告：repForm(modelId, period) 调 MWD.genReport 汇总快照指标落库待审核报告（周期无快照 ok:false）',
    G4: '审核评估报告：待审核报告「审核」填审核人调 MWD.reviewReport（reviewer 必填）',
    G5: '训练完成自动上线：训练中任务「登记结果」填 auc/acc/sens/artifact 调 MWD.finishJob，成功后所属模型自动置已上线',
    G6: '模型启停：已上线模型「停用」/已停用模型「启用」调 MWD.toggleModel（登记结果成功即上线，形成模型资产闭环）',
    G7: '工单推进：工单行「推进」按状态机调 MWD.advanceTicket 逐级推进；处理中→已处理无 feedback 时先弹编辑表单补录'
  };

  /* ==================== 表单 / 筛选小件 ==================== */

  function selOpts(opts, v) {
    var h = '';
    (opts || []).forEach(function (o) {
      var ov, ol;
      if (Array.isArray(o)) { ov = o[0]; ol = o[1]; }
      else if (o && typeof o === 'object') { ov = o.v; ol = o.l; }
      else { ov = o; ol = o; }
      h += '<option value="' + esc(ov) + '"' + (String(ov) === String(v == null ? '' : v) ? ' selected' : '') + '>' + esc(ol) + '</option>';
    });
    return h;
  }

  function sel(field, opts, v, disabled) {
    return '<select id="mwf-' + field + '" data-mwf="' + field + '"' + (disabled ? ' disabled' : '') + '>' +
      selOpts(opts, v) + '</select>';
  }

  function inp(field, ph, v, type) {
    return '<input id="mwf-' + field + '" data-mwf="' + field + '" type="' + (type || 'text') +
      '" value="' + esc(v == null ? '' : v) + '" placeholder="' + esc(ph || '') + '">';
  }

  function formRow(label, inner, req) {
    return '<div class="mw-fi"><label>' + esc(label) + (req ? '<i class="req">*</i>' : '') + '</label>' +
      '<div class="ct">' + inner + '</div></div>';
  }

  function roVal(v) { return '<b class="mw-ro">' + esc(v == null ? '' : v) + '</b>'; }

  function foot(formKey) {
    return '<button type="button" class="btn btn-ghost btn-sm" data-qc="mw:modal:close">取消</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-qc="mw:form:submit:' + formKey + '">保存</button>';
  }

  /* 自建筛选条：fields=[{key,label,opts?,ph?}]（opts 存在 → select，否则 text） */
  function filterBar(key, fields) {
    var f = ST.filter[key] || {};
    var h = '<div class="mw-filter">';
    fields.forEach(function (fd) {
      h += '<div class="fg"><label>' + esc(fd.label) + '</label>';
      if (fd.opts) h += '<select data-mwf="' + fd.key + '">' + selOpts(fd.opts, f[fd.key]) + '</select>';
      else h += '<input data-mwf="' + fd.key + '" value="' + esc(f[fd.key] || '') + '" placeholder="' + esc(fd.ph || '') + '">';
      h += '</div>';
    });
    h += '<div class="fa">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qc="mw:filter:reset:' + key + '">重置</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-qc="mw:filter:apply:' + key + '">查询</button>' +
      '</div></div>';
    return h;
  }

  /* 读筛选条（#pageContainer 内 [data-mwf]；表单弹窗挂在 body 下，不受影响） */
  function readFilter() {
    var out = {};
    try {
      var pc = document.getElementById('pageContainer');
      if (!pc || !pc.querySelectorAll) return out;
      var els = pc.querySelectorAll('[data-mwf]');
      for (var i = 0; i < els.length; i++) {
        var k = els[i].getAttribute('data-mwf') || '';
        if (k) out[k] = String(els[i].value == null ? '' : els[i].value).trim();
      }
    } catch (e) {}
    return out;
  }

  function distinct(list, key) {
    var seen = {}, out = [];
    (list || []).forEach(function (r) {
      var v = String(r[key] == null ? '' : r[key]);
      if (v && !seen[v]) { seen[v] = 1; out.push(v); }
    });
    return out.sort();
  }

  function modelOpts() {
    return (D.models() || []).map(function (m) { return [m.id, m.id + ' · ' + m.name]; });
  }

  /* ==================== 弹窗 ==================== */

  var maskEl = null;

  function destroyModal() {
    if (maskEl) {
      try {
        if (maskEl.remove) maskEl.remove();
        else if (maskEl.parentNode && maskEl.parentNode.removeChild) maskEl.parentNode.removeChild(maskEl);
      } catch (e) {}
      maskEl = null;
    }
  }

  function closeModal() {
    destroyModal();
    formRef = null;
  }

  function openModal(title, body, footHtml, wide) {
    destroyModal();
    var mask = document.createElement('div');
    mask.className = 'mw-modal-mask';
    mask.innerHTML = '<div class="mw-modal' + (wide ? ' wide' : '') + '">' +
      '<div class="mw-modal-head"><span class="mw-modal-title">' + esc(title) + '</span>' +
      '<button type="button" class="mw-modal-close" data-qc="mw:modal:close">&times;</button></div>' +
      '<div class="mw-modal-body">' + body + '</div>' +
      (footHtml ? '<div class="mw-modal-foot">' + footHtml + '</div>' : '') +
      '</div>';
    document.body.appendChild(mask);
    maskEl = mask;
    if (mask.addEventListener) {
      mask.addEventListener('click', function (ev) { if (!ev || ev.target === mask) closeModal(); });
    }
  }

  document.addEventListener('keydown', function (ev) {
    if (ev && ev.key === 'Escape') closeModal();
  });

  /* ==================== 详情弹窗（六域 · U.kv 只读） ==================== */

  function featDetail(id) {
    var r = D.featureById(id);
    if (!r) { toast('特征不存在或已被删除', true); return; }
    openModal('特征详情 · ' + r.id,
      '<div class="mw-form">' + U.kv([
        ['特征 ID', esc(r.id)], ['区域编码', esc(r.region)],
        ['人群', esc(r.group)], ['统计窗口', esc(r.window)],
        ['特征类型', esc(r.type)], ['指标名称', esc(r.name)],
        ['数值', esc(r.value) + (r.unit ? ' ' + esc(r.unit) : '')], ['数据来源', esc(r.source)],
        ['更新时间', esc(r.updatedAt || '—')]
      ], 2) + '</div>');
  }

  function modelDetail(id) {
    var r = D.modelById(id);
    if (!r) { toast('模型不存在或已被删除', true); return; }
    var refs = { count: 0, detail: '' };
    try { if (typeof D.modelRefs === 'function') refs = D.modelRefs(id) || refs; } catch (e) {}
    openModal('模型详情 · ' + r.id,
      '<div class="mw-form">' + U.kv([
        ['模型 ID', esc(r.id)], ['模型名称', esc(r.name)],
        ['适用癌种', esc(r.cancer)], ['预测目标', esc(r.target)],
        ['风险期', esc(r.horizon)], ['算法', esc(r.algo)],
        ['训练数据区间', esc(r.trainRange)], ['创建人', esc(r.creator)],
        ['状态', U.badge(r.status, r.status === '已上线' ? 'success' : r.status === '已停用' ? 'neutral' : 'info')],
        ['训练任务引用', esc(refs.count) + ' 个' + (refs.detail ? '（' + esc(refs.detail) + '）' : '')],
        ['创建时间', esc(r.createdAt || '—')]
      ], 2) + '</div>');
  }

  function jobDetail(id) {
    var r = D.jobById(id);
    if (!r) { toast('训练任务不存在或已被删除', true); return; }
    openModal('训练任务详情 · ' + r.id,
      '<div class="mw-form">' + U.kv([
        ['任务 ID', esc(r.id)], ['模型', esc(r.modelId)],
        ['数据起始窗口', esc(r.start)], ['数据结束窗口', esc(r.end)],
        ['样本量', esc(r.scale)], ['数据划分', esc(r.split)],
        ['折数（K 折）', esc(r.folds)], ['超参数', esc(r.hyper || '—')],
        ['模型产物', esc(r.artifact || '—')], ['AUC / 准确率 / 敏感度',
          esc(r.auc != null ? r.auc : '—') + ' / ' + esc(r.acc != null ? r.acc : '—') + ' / ' + esc(r.sens != null ? r.sens : '—')],
        ['状态', U.badge(r.status, r.status === '已完成' ? 'success' : r.status === '训练中' ? 'info' : r.status === '失败' ? 'danger' : 'neutral')],
        ['创建时间', esc(r.createdAt || '—')]
      ], 2) + '</div>');
  }

  function snapDetail(id) {
    var r = D.snapshotById(id);
    if (!r) { toast('预测快照不存在', true); return; }
    openModal('预测快照详情 · ' + r.id,
      '<div class="mw-form">' + U.kv([
        ['快照 ID', esc(r.id)], ['模型', esc(r.modelId)],
        ['区域编码', esc(r.region)], ['人群', esc(r.group)],
        ['统计窗口', esc(r.window)], ['风险值（prob）', esc(r.prob)],
        ['置信区间', '[' + esc(r.ciLow) + ', ' + esc(r.ciHigh) + ']'],
        ['级别', U.badge(r.level, r.level === '高危' ? 'danger' : r.level === '中危' ? 'caution' : 'neutral')],
        ['触发预警', r.triggered ? U.badge('已触发', 'danger') : '—'],
        ['观测标记', esc(r.observed) + '（评估用观测标记）'],
        ['生成时间', esc(r.createdAt || '—')]
      ], 2) + U.note('快照由 G1 执行预测按 (region,group) 网格批量生成，系统只读，不可人工编辑。') + '</div>');
  }

  function repDetail(id) {
    var r = D.reportById(id);
    if (!r) { toast('评估报告不存在', true); return; }
    openModal('评估报告详情 · ' + r.id,
      '<div class="mw-form">' + U.kv([
        ['报告 ID', esc(r.id)], ['模型', esc(r.modelId)],
        ['评估周期', esc(r.period)], ['观察数（obs）', esc(r.obsTotal)],
        ['预测数（pred）', esc(r.predTotal)], ['MAE', esc(r.mae)],
        ['敏感度', esc(r.sens)], ['特异度', esc(r.spec)],
        ['准确率', esc(r.acc)], ['达标判定', r.pass ? U.badge('达标', 'success') : U.badge('未达标', 'danger')],
        ['处置建议', esc(r.advice || '—')],
        ['审核人', esc(r.reviewer || '—')], ['状态', U.badge(r.status, r.status === '已审核' ? 'success' : 'caution')],
        ['创建时间', esc(r.createdAt || '—')]
      ], 2) + U.note('达标口径：敏感度 ≥ 0.75 且准确率 ≥ 0.70；报告由模板生成，Word 导出为 application/msword 兼容 HTML。') + '</div>');
  }

  function woDetail(id) {
    var r = D.ticketById(id);
    if (!r) { toast('预警工单不存在或已被删除', true); return; }
    openModal('预警工单详情 · ' + r.id,
      '<div class="mw-form">' + U.kv([
        ['工单 ID', esc(r.id)], ['关联快照', esc(r.predId)],
        ['模型', esc(r.modelId)], ['预警级别', U.badge(r.level, r.level === '高危' ? 'danger' : r.level === '中危' ? 'caution' : 'neutral')],
        ['区域编码', esc(r.region)], ['适用癌种', esc(r.cancer)],
        ['处置建议', esc(r.advice || '—')], ['推送对象', esc(r.pushTo || '—')],
        ['状态', U.badge(r.status, r.status === '已关闭' ? 'success' : r.status === '已处理' ? 'info' : r.status === '处理中' ? 'orange' : 'caution')],
        ['处理反馈', esc(r.feedback || '—')],
        ['创建时间', esc(r.createdAt || '—')]
      ], 2) + U.note('工单状态机：待处理 → 处理中 → 已处理 → 已关闭；处理中 → 已处理要求反馈非空。') + '</div>');
  }

  /* ==================== 表单弹窗 ==================== */

  function featForm(rec) {
    var r = rec || {};
    formRef = { key: 'feat', id: r.id || null };
    var h = '<div class="mw-form">' +
      formRow('特征 ID', r.id ? roVal(r.id) : '<span style="font-size:12px;color:#94a3b8">自动生成（FT-YYYY-NNNN）</span>') +
      formRow('区域编码（6 位数字）', inp('region', '如 360102', r.region), true) +
      formRow('人群', sel('group', (D.ENUMS && D.ENUMS.GROUPS) || [], r.group), true) +
      formRow('统计窗口（YYYY-MM）', inp('window', '如 2026-10', r.window), true) +
      formRow('特征类型', sel('type', (D.ENUMS && D.ENUMS.FTYPES) || [], r.type), true) +
      formRow('指标名称', inp('name', '如 肺癌发病率', r.name), true) +
      formRow('数值', inp('value', '数值', r.value), true) +
      formRow('单位', inp('unit', '如 1/10万、μg/m³', r.unit)) +
      formRow('数据来源', inp('source', '如 慢性病监测系统', r.source), true) +
      '</div>';
    openModal(rec ? '编辑特征' : '新增特征', h, foot('feat'));
  }

  function modelForm(rec) {
    var r = rec || {};
    formRef = { key: 'model', id: r.id || null };
    var h = '<div class="mw-form">' +
      formRow('模型 ID', r.id ? roVal(r.id) : '<span style="font-size:12px;color:#94a3b8">自动生成（MD-NNN）</span>') +
      formRow('模型名称', inp('name', '如 江西肺癌 3 年发病风险预测模型', r.name), true) +
      formRow('适用癌种', sel('cancer', (D.ENUMS && D.ENUMS.CANCERS) || [], r.cancer), true) +
      formRow('预测目标', sel('target', (D.ENUMS && D.ENUMS.TARGETS) || [], r.target), true) +
      formRow('风险期', sel('horizon', (D.ENUMS && D.ENUMS.HORIZONS) || [], r.horizon), true) +
      formRow('算法', sel('algo', (D.ENUMS && D.ENUMS.ALGOS) || [], r.algo), true) +
      formRow('训练数据区间（YYYY~YYYY）', inp('trainRange', '如 2018~2025', r.trainRange), true) +
      formRow('创建人', inp('creator', '如 省肿瘤防办', r.creator), true) +
      '</div>' + U.note('注册后状态为「已注册」；训练任务登记结果成功后模型自动置「已上线」。');
    openModal(rec ? '编辑模型' : '注册模型', h, foot('model'));
  }

  function jobForm(rec) {
    var r = rec || {};
    formRef = { key: 'job', id: r.id || null };
    var h = '<div class="mw-form">' +
      formRow('任务 ID', r.id ? roVal(r.id) : '<span style="font-size:12px;color:#94a3b8">自动生成（TR-YYYYMMDD-NN）</span>') +
      formRow('训练模型', sel('modelId', modelOpts(), r.modelId), true) +
      formRow('数据起始窗口（YYYY-MM）', inp('start', '如 2018-01', r.start), true) +
      formRow('数据结束窗口（YYYY-MM，≥ 起始）', inp('end', '如 2025-12', r.end), true) +
      formRow('样本量（正整数）', inp('scale', '如 50000', r.scale), true) +
      formRow('数据划分', sel('split', (D.ENUMS && D.ENUMS.SPLITS) || [], r.split), true) +
      formRow('折数（K 折，2~10）', inp('folds', '如 5', r.folds), true) +
      formRow('超参数（自由文本）', inp('hyper', '如 n_estimators=300, max_depth=6', r.hyper)) +
      '</div>' + U.note('任务创建后为「待训练」；「启动训练」→「训练中」，登记结果（auc/acc/sens/artifact）后「已完成」并自动上线所属模型。');
    openModal(rec ? '编辑训练任务' : '新建训练任务', h, foot('job'));
  }

  function finishForm(id) {
    var j = D.jobById(id);
    if (!j) { toast('训练任务不存在', true); return; }
    formRef = { key: 'finish', id: id };
    var h = '<div class="mw-form">' +
      U.kv([
        ['任务 ID', esc(j.id)], ['模型', esc(j.modelId)],
        ['数据区间', esc(j.start) + ' ~ ' + esc(j.end)], ['样本量', esc(j.scale)]
      ], 2) +
      formRow('AUC（0~1）', inp('auc', '如 0.82', ''), true) +
      formRow('准确率 ACC（0~1）', inp('acc', '如 0.79', ''), true) +
      formRow('敏感度 SENS（0~1）', inp('sens', '如 0.81', ''), true) +
      formRow('模型产物标识', inp('artifact', '如 model_lung_xgb_v3.bin', ''), true) +
      '</div>' + U.note('登记成功后任务置「已完成」，所属模型自动置「已上线」（G5）。');
    openModal('登记训练结果 · 完成任务', h, foot('finish'));
  }

  function repForm() {
    formRef = { key: 'rep' };
    var h = '<div class="mw-form">' +
      formRow('评估模型', sel('modelId', modelOpts(), ''), true) +
      formRow('评估周期（YYYY-MM）', inp('period', '如 2026-10', ''), true) +
      '</div>' + U.note('按模型在评估周期内的预测快照汇总指标生成报告（G3）；该周期无快照时将提示错误。');
    openModal('生成评估报告', h, foot('rep'));
  }

  function reviewForm(id) {
    var r = D.reportById(id);
    if (!r) { toast('评估报告不存在', true); return; }
    formRef = { key: 'review', id: id };
    var h = '<div class="mw-form">' +
      U.kv([
        ['报告 ID', esc(r.id)], ['模型', esc(r.modelId)], ['评估周期', esc(r.period)],
        ['敏感度 / 准确率', esc(r.sens) + ' / ' + esc(r.acc)],
        ['达标判定', r.pass ? U.badge('达标', 'success') : U.badge('未达标', 'danger')]
      ], 2) +
      formRow('审核人', inp('reviewer', '如 省肿瘤防办·评审组', r.reviewer || ''), true) +
      '</div>' + U.note('审核通过后报告状态置「已审核」（G4）。');
    openModal('审核评估报告', h, foot('review'));
  }

  function woForm(rec) {
    var edit = !!rec;
    formRef = { key: 'wo', id: edit ? rec.id : null };
    var predOpts = (D.snapshots() || []).map(function (s) { return [s.id, s.id + ' · ' + s.level + ' · ' + s.region]; });
    var h = '<div class="mw-form">';
    if (edit) {
      h += formRow('工单 ID', roVal(rec.id)) +
        formRow('关联快照（锁定）', roVal(rec.predId)) +
        formRow('模型 / 级别 / 区域 / 癌种', roVal(rec.modelId + ' / ' + rec.level + ' / ' + rec.region + ' / ' + rec.cancer)) +
        formRow('处置建议', inp('advice', '干预处置建议', rec.advice), true) +
        formRow('推送对象', inp('pushTo', '如 区疾控慢病科', rec.pushTo), true) +
        formRow('处理反馈', inp('feedback', '处理中可后补；处理中→已处理必填', rec.feedback || ''));
    } else {
      h += formRow('关联快照（快照带出模型/级别/区域/癌种）', sel('predId', predOpts, ''), true) +
        formRow('处置建议', inp('advice', '干预处置建议', ''), true) +
        formRow('推送对象', inp('pushTo', '如 区疾控慢病科', ''), true) +
        formRow('处理反馈', inp('feedback', '可在处理后再填写', '')) +
        '</div>' + U.note('提交时按所选快照经 G2（ticketFromSnapshot）带出 modelId/level/region/cancer 创建工单。');
      openModal('新建预警工单', h, foot('wo'));
      return;
    }
    h += '</div>' + U.note('关联快照与带出字段锁定只读；仅可修改建议 / 推送 / 反馈。');
    openModal('编辑预警工单', h, foot('wo'));
  }

  function towoForm(predId) {
    var base = null;
    try { base = D.ticketFromSnapshot(predId); } catch (e) {}
    if (!base) { toast('快照不存在或无法生成工单预填', true); return; }
    formRef = { key: 'towo', predId: predId };
    var h = '<div class="mw-form">' +
      formRow('关联快照（锁定）', roVal(base.predId)) +
      formRow('模型 / 级别 / 区域 / 癌种', roVal(base.modelId + ' / ' + base.level + ' / ' + base.region + ' / ' + base.cancer)) +
      formRow('处置建议', inp('advice', '干预处置建议', base.advice || ''), true) +
      formRow('推送对象', inp('pushTo', '如 区疾控慢病科', base.pushTo || ''), true) +
      formRow('处理反馈', inp('feedback', '可在处理后再填写', base.feedback || '')) +
      '</div>' + U.note('高危快照转工单（G2）：带出字段由数据层预填并锁定，提交创建工单。');
    openModal('快照转预警工单', h, foot('towo'));
  }

  function runForm() {
    var online = (D.models() || []).filter(function (m) { return m.status === '已上线'; });
    if (!online.length) { toast('暂无已上线模型：请先通过训练任务「登记结果」完成模型上线', true); return; }
    formRef = { key: 'run' };
    var opts = online.map(function (m) { return [m.id, m.id + ' · ' + m.name + '（' + m.cancer + '）']; });
    var h = '<div class="mw-form">' +
      formRow('选择模型（仅已上线）', sel('modelId', opts, ''), true) +
      '</div>' + U.note('G1：按 (region, group) 网格取各特征类型最新窗口值归一打分，批量生成预测快照；prob = clamp(0.25 + 0.55×score)；≥0.70 高危触发预警。');
    openModal('执行风险预测', h, foot('run'));
  }

  function fpModal() {
    var h = '<div class="mw-fp"><div class="sec">功能点覆盖对照（FP_MAP · 29 项）</div>';
    Object.keys(FP_MAP).forEach(function (code) {
      h += '<div class="fr"><b>' + esc(code) + '</b><span>' + esc(FP_MAP[code]) + '</span></div>';
    });
    h += '<div class="sec">闭环引擎动作（G_ACTIONS · 7 项）</div>';
    Object.keys(G_ACTIONS).forEach(function (code) {
      h += '<div class="fr"><b>' + esc(code) + '</b><span>' + esc(G_ACTIONS[code]) + '</span></div>';
    });
    openModal('功能点覆盖对照', h + '</div>', '', true);
  }

  /* ==================== 筛选与列表 ==================== */

  function filtFeat(list) {
    var f = ST.filter.feat || {};
    return (list || []).filter(function (r) {
      if (f.region && String(r.region || '').indexOf(f.region) < 0) return false;
      if (f.group && r.group !== f.group) return false;
      if (f.window && String(r.window || '').indexOf(f.window) < 0) return false;
      if (f.type && r.type !== f.type) return false;
      if (f.kw) {
        var k = f.kw.toLowerCase();
        if (String(r.name || '').toLowerCase().indexOf(k) < 0 &&
          String(r.source || '').toLowerCase().indexOf(k) < 0 &&
          String(r.id || '').toLowerCase().indexOf(k) < 0) return false;
      }
      return true;
    });
  }

  function filtModel(list) {
    var f = ST.filter.mreg || {};
    return (list || []).filter(function (r) {
      if (f.cancer && r.cancer !== f.cancer) return false;
      if (f.status && r.status !== f.status) return false;
      if (f.algo && r.algo !== f.algo) return false;
      if (f.kw) {
        var k = f.kw.toLowerCase();
        if (String(r.name || '').toLowerCase().indexOf(k) < 0 &&
          String(r.id || '').toLowerCase().indexOf(k) < 0 &&
          String(r.creator || '').toLowerCase().indexOf(k) < 0) return false;
      }
      return true;
    });
  }

  function filtJob(list) {
    var f = ST.filter.mjob || {};
    return (list || []).filter(function (r) {
      if (f.modelId && r.modelId !== f.modelId) return false;
      if (f.status && r.status !== f.status) return false;
      if (f.kw) {
        var k = f.kw.toLowerCase();
        if (String(r.id || '').toLowerCase().indexOf(k) < 0 &&
          String(r.hyper || '').toLowerCase().indexOf(k) < 0 &&
          String(r.artifact || '').toLowerCase().indexOf(k) < 0) return false;
      }
      return true;
    });
  }

  function filtRep(list) {
    var f = ST.filter.mrep || {};
    return (list || []).filter(function (r) {
      if (f.modelId && r.modelId !== f.modelId) return false;
      if (f.period && String(r.period || '').indexOf(f.period) < 0) return false;
      if (f.status && r.status !== f.status) return false;
      if (f.kw) {
        var k = f.kw.toLowerCase();
        if (String(r.id || '').toLowerCase().indexOf(k) < 0 &&
          String(r.reviewer || '').toLowerCase().indexOf(k) < 0 &&
          String(r.advice || '').toLowerCase().indexOf(k) < 0) return false;
      }
      return true;
    });
  }

  function filtSnap(list) {
    var f = ST.filter.snap || {};
    return (list || []).filter(function (r) {
      if (f.modelId && r.modelId !== f.modelId) return false;
      if (f.level && r.level !== f.level) return false;
      if (f.window && String(r.window || '').indexOf(f.window) < 0) return false;
      if (f.kw) {
        var k = f.kw.toLowerCase();
        if (String(r.id || '').toLowerCase().indexOf(k) < 0 &&
          String(r.region || '').toLowerCase().indexOf(k) < 0) return false;
      }
      return true;
    });
  }

  function filtWo(list) {
    var f = ST.filter.wo || {};
    return (list || []).filter(function (r) {
      if (f.status && r.status !== f.status) return false;
      if (f.level && r.level !== f.level) return false;
      if (f.kw) {
        var k = f.kw.toLowerCase();
        if (String(r.id || '').toLowerCase().indexOf(k) < 0 &&
          String(r.predId || '').toLowerCase().indexOf(k) < 0 &&
          String(r.pushTo || '').toLowerCase().indexOf(k) < 0) return false;
      }
      return true;
    });
  }

  /* ---- KPI（每页签 4 枚 · §6 口径） ---- */

  function kpisFeat() {
    var list = D.features() || [];
    var regions = {}, groups = {}, byWin = {};
    list.forEach(function (r) {
      if (r.region) regions[r.region] = 1;
      if (r.group) groups[r.group] = 1;
      var w = String(r.window || '');
      if (w) byWin[w] = (byWin[w] || 0) + 1;
    });
    var wins = Object.keys(byWin).sort();
    var cur = monthNow();
    var use = byWin[cur] ? cur : (wins[wins.length - 1] || cur);
    var cnt = byWin[use] || 0;
    return U.kpis([
      { l: '特征总量', v: list.length, m: '多源特征数据（§2.1）' },
      { l: '覆盖区域数', v: Object.keys(regions).length, m: 'region 去重' },
      { l: '覆盖人群数', v: Object.keys(groups).length, m: 'group 去重' },
      { l: '本月窗口特征数', v: cnt, m: use === cur ? '窗口 = ' + cur : '本月暂无 · 展示最新窗口 ' + use }
    ], 4);
  }

  function kpisModel() {
    var models = D.models() || [];
    var jobs = D.jobs() || [];
    var reps = D.reports() || [];
    var online = models.filter(function (m) { return m.status === '已上线'; }).length;
    var done = jobs.filter(function (j) { return j.status === '已完成'; }).length;
    var passRate = reps.length
      ? Math.round(reps.filter(function (r) { return r.pass; }).length * 100 / reps.length) + '%'
      : '—';
    return U.kpis([
      { l: '注册模型数', v: models.length, m: '全部模型资产（§2.2）' },
      { l: '已上线数', v: online, m: 'status = 已上线' },
      { l: '训练完成数', v: done, m: '训练任务 status = 已完成' },
      { l: '报告达标率', v: passRate, m: reps.length ? '达标 pass / 报告总数' : '暂无评估报告' }
    ], 4);
  }

  function kpisExec() {
    var snaps = D.snapshots() || [];
    var tickets = D.tickets() || [];
    var trig = snaps.filter(function (s) { return s.triggered; }).length;
    var pending = tickets.filter(function (t) { return t.status === '待处理'; }).length;
    var closed = tickets.filter(function (t) { return t.status === '已处理' || t.status === '已关闭'; }).length;
    return U.kpis([
      { l: '快照总数', v: snaps.length, m: 'G1 批量预测生成' },
      { l: '触发预警数', v: trig, m: 'triggered（prob ≥ 0.70 高危）' },
      { l: '待处理工单数', v: pending, m: 'status = 待处理' },
      { l: '已闭环工单数', v: closed, m: '已处理 + 已关闭' }
    ], 4);
  }

  /* ---- 页签条 / 二级导航 ---- */

  function tabsBar() {
    var h = '<div class="mw-tabs">';
    TABS.forEach(function (t) {
      h += '<button type="button" class="mw-tab' + (ST.tab === t[0] ? ' on' : '') +
        '" data-qc="mw:tab:' + t[0] + '">' + esc(t[1]) + '</button>';
    });
    return h + '</div>';
  }

  function subBar(items, cur, actPre) {
    var h = '<div class="mw-sub"><span class="st">二级导航：</span>';
    items.forEach(function (t) {
      h += '<button type="button" class="' + (cur === t[0] ? 'on' : '') +
        '" data-qc="' + actPre + t[0] + '">' + esc(t[1]) + '</button>';
    });
    return h + '</div>';
  }

  /* ---- 各域区块（筛选条 + 工具栏 + 表格卡 + 分页） ---- */

  function featSection() {
    var list = filtFeat(D.features() || []);
    var sg = U.slice(list, ST.page.feat, PER);
    var rows = sg.rows.map(function (r) {
      return {
        cells: [
          { h: '<b>' + esc(r.id) + '</b>' },
          esc(r.region), esc(r.group), esc(r.window), esc(r.type), esc(r.name),
          { h: esc(r.value) + (r.unit ? ' <span style="color:#94a3b8">' + esc(r.unit) + '</span>' : ''), cls: 'num' },
          esc(r.source || '—'), esc(r.updatedAt || '—'),
          {
            cls: 'act',
            h: U.link('详情', 'mw:feat:detail:' + r.id) + ' ' +
              U.link('编辑', 'mw:feat:edit:' + r.id) + ' ' +
              U.link('删除', 'mw:feat:del:' + r.id)
          }
        ]
      };
    });
    var tbl = U.table(
      ['特征ID', '区域', '人群', '窗口', '类型', '指标名称', '#数值', '来源', '更新时间', '操作'],
      rows, { compact: true, fit: true, empty: '暂无特征数据，点击「新增特征」录入第一条多源特征' });
    var winOpts = [{ v: '', l: '全部窗口' }].concat(distinct(D.features() || [], 'window'));
    var filter = filterBar('feat', [
      { key: 'region', label: '区域编码', ph: '模糊匹配' },
      { key: 'group', label: '人群', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.GROUPS) || []) },
      { key: 'window', label: '窗口', opts: winOpts },
      { key: 'type', label: '类型', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.FTYPES) || []) },
      { key: 'kw', label: '关键词', ph: '名称 / 来源 / ID' }
    ]);
    var tools = U.btn('新增特征', 'mw:feat:add', 'btn-primary btn-sm') + ' ' +
      U.btn('导出 CSV', 'mw:feat:export', 'btn-ghost btn-sm');
    return filter + U.card('特征数据', tbl +
      U.pager(list.length, sg.page, PER, 'mwfeat'),
      '筛选后 ' + list.length + ' 条', tools);
  }

  function modelSection() {
    var list = filtModel(D.models() || []);
    var sg = U.slice(list, ST.page.mreg, PER);
    var rows = sg.rows.map(function (r) {
      var toggleAct = r.status === '已上线'
        ? U.link('停用', 'mw:model:toggle:' + r.id)
        : (r.status === '已停用' ? U.link('启用', 'mw:model:toggle:' + r.id) : '');
      return {
        cells: [
          { h: '<b>' + esc(r.id) + '</b>' },
          esc(r.name), esc(r.cancer), esc(r.target), esc(r.horizon), esc(r.algo), esc(r.trainRange), esc(r.creator),
          U.badge(r.status, r.status === '已上线' ? 'success' : r.status === '已停用' ? 'neutral' : 'info'),
          {
            cls: 'act',
            h: U.link('详情', 'mw:model:detail:' + r.id) + ' ' +
              U.link('编辑', 'mw:model:edit:' + r.id) + ' ' +
              U.link('删除', 'mw:model:del:' + r.id) +
              (toggleAct ? ' ' + toggleAct : '')
          }
        ]
      };
    });
    var tbl = U.table(
      ['模型ID', '名称', '癌种', '预测目标', '风险期', '算法', '训练区间', '创建人', '状态', '操作'],
      rows, { compact: true, fit: true, empty: '暂无模型，点击「注册模型」开始' });
    var filter = filterBar('mreg', [
      { key: 'cancer', label: '癌种', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.CANCERS) || []) },
      { key: 'status', label: '状态', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.MODEL_STATES) || []) },
      { key: 'algo', label: '算法', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.ALGOS) || []) },
      { key: 'kw', label: '关键词', ph: '名称 / ID / 创建人' }
    ]);
    var tools = U.btn('注册模型', 'mw:model:add', 'btn-primary btn-sm');
    return filter + U.card('模型注册', tbl +
      U.pager(list.length, sg.page, PER, 'mwmreg'),
      '筛选后 ' + list.length + ' 条', tools);
  }

  function jobSection() {
    var list = filtJob(D.jobs() || []);
    var sg = U.slice(list, ST.page.mjob, PER);
    var rows = sg.rows.map(function (r) {
      var acts = '';
      if (r.status === '待训练') acts = U.link('启动训练', 'mw:job:start:' + r.id);
      else if (r.status === '训练中') {
        acts = U.link('登记结果', 'mw:job:finish:' + r.id) + ' ' + U.link('标记失败', 'mw:job:fail:' + r.id);
      }
      var metrics = r.status === '已完成'
        ? esc(r.auc) + ' / ' + esc(r.acc) + ' / ' + esc(r.sens)
        : '—';
      return {
        cells: [
          { h: '<b>' + esc(r.id) + '</b>' },
          esc(r.modelId), esc(r.start) + ' ~ ' + esc(r.end),
          { h: esc(r.scale), cls: 'num' }, esc(r.split), { h: esc(r.folds), cls: 'num' },
          esc(r.hyper || '—'), { h: metrics, cls: 'num' },
          U.badge(r.status, r.status === '已完成' ? 'success' : r.status === '训练中' ? 'info' : r.status === '失败' ? 'danger' : 'neutral'),
          {
            cls: 'act',
            h: U.link('详情', 'mw:job:detail:' + r.id) + ' ' +
              U.link('编辑', 'mw:job:edit:' + r.id) + ' ' +
              U.link('删除', 'mw:job:del:' + r.id) +
              (acts ? ' ' + acts : '')
          }
        ]
      };
    });
    var tbl = U.table(
      ['任务ID', '模型', '数据区间', '#样本量', '划分', '#折数', '超参', 'AUC/ACC/SENS', '状态', '操作'],
      rows, { compact: true, fit: true, empty: '暂无训练任务，点击「新建任务」开始' });
    var filter = filterBar('mjob', [
      { key: 'modelId', label: '模型', opts: [{ v: '', l: '全部' }].concat(modelOpts()) },
      { key: 'status', label: '状态', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.JOB_STATES) || []) },
      { key: 'kw', label: '关键词', ph: '任务ID / 超参 / 产物' }
    ]);
    var tools = U.btn('新建任务', 'mw:job:add', 'btn-primary btn-sm');
    return filter + U.card('训练任务', tbl +
      U.pager(list.length, sg.page, PER, 'mwjob'),
      '筛选后 ' + list.length + ' 条', tools);
  }

  function repSection() {
    var list = filtRep(D.reports() || []);
    var sg = U.slice(list, ST.page.mrep, PER);
    var rows = sg.rows.map(function (r) {
      var reviewAct = r.status === '待审核' ? U.link('审核', 'mw:rep:review:' + r.id) : '';
      return {
        cells: [
          { h: '<b>' + esc(r.id) + '</b>' },
          esc(r.modelId), esc(r.period),
          { h: esc(r.obsTotal), cls: 'num' }, { h: esc(r.predTotal), cls: 'num' },
          { h: esc(r.mae), cls: 'num' }, { h: esc(r.sens), cls: 'num' },
          { h: esc(r.spec), cls: 'num' }, { h: esc(r.acc), cls: 'num' },
          r.pass ? U.badge('达标', 'success') : U.badge('未达标', 'danger'),
          esc(r.reviewer || '—'),
          U.badge(r.status, r.status === '已审核' ? 'success' : 'caution'),
          {
            cls: 'act',
            h: U.link('详情', 'mw:rep:detail:' + r.id) + ' ' +
              U.link('导出 Word', 'mw:rep:export:' + r.id) +
              (reviewAct ? ' ' + reviewAct : '')
          }
        ]
      };
    });
    var tbl = U.table(
      ['报告ID', '模型', '评估周期', '#观察数', '#预测数', 'MAE', '敏感度', '特异度', '准确率', '达标', '审核人', '状态', '操作'],
      rows, { compact: true, fit: true, empty: '暂无评估报告，点击「生成报告」按周期汇总快照指标' });
    var filter = filterBar('mrep', [
      { key: 'modelId', label: '模型', opts: [{ v: '', l: '全部' }].concat(modelOpts()) },
      { key: 'period', label: '评估周期', ph: 'YYYY-MM 模糊' },
      { key: 'status', label: '状态', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.REP_STATES) || []) },
      { key: 'kw', label: '关键词', ph: '报告ID / 审核人' }
    ]);
    var tools = U.btn('生成报告', 'mw:rep:gen', 'btn-primary btn-sm');
    return filter + U.card('评估报告', tbl +
      U.pager(list.length, sg.page, PER, 'mwrep'),
      '筛选后 ' + list.length + ' 条', tools);
  }

  function snapSection() {
    var list = filtSnap(D.snapshots() || []);
    var sg = U.slice(list, ST.page.snap, PER);
    var rows = sg.rows.map(function (r) {
      return {
        cells: [
          { h: '<b>' + esc(r.id) + '</b>' },
          esc(r.modelId), esc(r.region), esc(r.group), esc(r.window),
          { h: esc(r.prob), cls: 'num' },
          '[' + esc(r.ciLow) + ', ' + esc(r.ciHigh) + ']',
          U.badge(r.level, r.level === '高危' ? 'danger' : r.level === '中危' ? 'caution' : 'neutral'),
          r.triggered ? U.badge('已触发', 'danger') : '—',
          { h: esc(r.observed), cls: 'center' },
          esc(r.createdAt || '—'),
          {
            cls: 'act',
            h: U.link('详情', 'mw:snap:detail:' + r.id) +
              (r.triggered ? ' ' + U.link('转工单', 'mw:snap:towo:' + r.id) : '')
          }
        ]
      };
    });
    var tbl = U.table(
      ['快照ID', '模型', '区域', '人群', '窗口', '#风险值', '置信区间', '级别', '触发预警', '观测标记', '生成时间', '操作'],
      rows, { compact: true, fit: true, empty: '暂无预测快照，点击「执行预测」按已上线模型批量生成' });
    var filter = filterBar('snap', [
      { key: 'modelId', label: '模型', opts: [{ v: '', l: '全部' }].concat(modelOpts()) },
      { key: 'level', label: '级别', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.LEVELS) || []) },
      { key: 'window', label: '窗口', ph: 'YYYY-MM 模糊' },
      { key: 'kw', label: '关键词', ph: '快照ID / 区域' }
    ]);
    var tools = U.btn('执行预测', 'mw:snap:run', 'btn-primary btn-sm') + ' ' +
      U.btn('导出 CSV', 'mw:snap:export', 'btn-ghost btn-sm');
    return filter + U.card('预测快照', tbl +
      U.pager(list.length, sg.page, PER, 'mwsnap'),
      '筛选后 ' + list.length + ' 条', tools);
  }

  function woSection() {
    var list = filtWo(D.tickets() || []);
    var sg = U.slice(list, ST.page.wo, PER);
    var rows = sg.rows.map(function (r) {
      var advAct = r.status !== '已关闭' ? U.link('推进', 'mw:wo:adv:' + r.id) : '';
      return {
        cells: [
          { h: '<b>' + esc(r.id) + '</b>' },
          esc(r.predId), esc(r.modelId),
          U.badge(r.level, r.level === '高危' ? 'danger' : r.level === '中危' ? 'caution' : 'neutral'),
          esc(r.region), esc(r.cancer),
          esc(r.advice || '—'), esc(r.pushTo || '—'),
          U.badge(r.status, r.status === '已关闭' ? 'success' : r.status === '已处理' ? 'info' : r.status === '处理中' ? 'orange' : 'caution'),
          {
            cls: 'act',
            h: U.link('详情', 'mw:wo:detail:' + r.id) + ' ' +
              U.link('编辑', 'mw:wo:edit:' + r.id) + ' ' +
              U.link('删除', 'mw:wo:del:' + r.id) +
              (advAct ? ' ' + advAct : '')
          }
        ]
      };
    });
    var tbl = U.table(
      ['工单ID', '快照ID', '模型', '级别', '区域', '癌种', '处置建议', '推送对象', '状态', '操作'],
      rows, { compact: true, fit: true, empty: '暂无预警工单：高危快照「转工单」或点击「新建工单」' });
    var filter = filterBar('wo', [
      { key: 'status', label: '状态', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.WO_STATES) || []) },
      { key: 'level', label: '级别', opts: [{ v: '', l: '全部' }].concat((D.ENUMS && D.ENUMS.LEVELS) || []) },
      { key: 'kw', label: '关键词', ph: '工单ID / 快照ID / 推送对象' }
    ]);
    var tools = U.btn('新建工单', 'mw:wo:add', 'btn-primary btn-sm') + ' ' +
      U.btn('导出 CSV', 'mw:wo:export', 'btn-ghost btn-sm');
    return filter + U.card('预警工单', tbl +
      U.pager(list.length, sg.page, PER, 'mwwo'),
      '筛选后 ' + list.length + ' 条', tools);
  }

  /* ==================== 页面组装 ==================== */

  function fallbackHead() {
    return '<div style="margin:16px 0 4px"><div style="font-size:20px;font-weight:700;color:#0f172a">模型智能预警</div>' +
      '<div style="font-size:12.5px;color:#64748b;margin-top:4px">' + esc(SUBTITLE) + '</div></div>';
  }

  function placeholderHtml(msg) {
    var headHtml = fallbackHead();
    try { if (U && U.head) headHtml = U.head('模型智能预警', SUBTITLE, '', '预警检测'); } catch (e) {}
    var noteHtml = '<div style="margin:12px 0;padding:10px 12px;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;color:#991b1b;font-size:13px">' + esc(msg) + '</div>';
    try { if (U && U.note) noteHtml = U.note(msg, true); } catch (e) {}
    return '<div class="mw-page">' + headHtml + noteHtml + '</div>';
  }

  function renderPageId() {
    if (!D) return placeholderHtml('数据层未加载：wv2-model-data.js（window.MWD）不存在，本页仅渲染占位。请检查脚本加载顺序（数据层须在本渲染层之前）。');
    if (!UI_OK) return placeholderHtml('UI 组件库未加载：qc-ui.js（window.qcUI）不完整，本页仅渲染占位。请检查脚本加载顺序。');

    /* 页内状态防御：非法值回落默认 */
    if (TABS.map(function (t) { return t[0]; }).indexOf(ST.tab) < 0) ST.tab = 'feat';
    if (SUB2.map(function (t) { return t[0]; }).indexOf(ST.sub2) < 0) ST.sub2 = 'reg';
    if (SUB3.map(function (t) { return t[0]; }).indexOf(ST.sub3) < 0) ST.sub3 = 'snap';

    var h = '<div class="mw-page">';
    h += U.head('模型智能预警', SUBTITLE, '', '预警检测',
      U.btn('功能点覆盖对照', 'mw:fp', 'btn-ghost btn-sm'));
    h += tabsBar();

    if (ST.tab === 'feat') {
      h += kpisFeat();
      h += featSection();
      h += U.note('特征数据为多源汇集底座：区域（6 位行政区划码）× 人群 × 窗口（YYYY-MM）× 特征类型四维定位一条特征值；保存后 updatedAt 自动刷新。');
    } else if (ST.tab === 'model') {
      h += kpisModel();
      h += subBar(SUB2, ST.sub2, 'mw:sub2:');
      h += (ST.sub2 === 'reg' ? modelSection() : ST.sub2 === 'job' ? jobSection() : repSection());
      if (ST.sub2 === 'reg') {
        h += U.note('模型资产闭环：注册（已注册）→ 训练任务「登记结果」成功自动上线（已上线）⇄ 停用（已停用）；删除受训练任务引用保护（V10）。');
      } else if (ST.sub2 === 'job') {
        h += U.note('训练任务状态机：待训练 →（启动）训练中 →（登记结果）已完成 /（标记失败）失败；登记结果须填 artifact 与 auc/acc/sens（0~1）。');
      } else {
        h += U.note('评估报告按模型 × 周期从预测快照汇总指标（G3），达标口径 sens ≥ 0.75 且 acc ≥ 0.70；Word 导出为 Word 兼容 HTML（.doc）。');
      }
    } else {
      h += kpisExec();
      h += subBar(SUB3, ST.sub3, 'mw:sub3:');
      h += (ST.sub3 === 'snap' ? snapSection() : woSection());
      if (ST.sub3 === 'snap') {
        h += U.note('快照由 G1 执行预测批量生成（系统只读）：prob ≥ 0.70 高危并触发预警，[0.40, 0.70) 中危，其余低危；观测标记（observed 0/1）为评估用演示字段。');
      } else {
        h += U.note('预警工单闭环：待处理 → 处理中 → 已处理 → 已关闭（G7 按序推进）；处理中 → 已处理前必须填写处理反馈摘要；新建/转单的模型、级别、区域、癌种由快照带出。');
      }
    }
    return h + '</div>';
  }

  /* ==================== 导出 ==================== */

  function exportFeat() {
    var list = filtFeat(D.features() || []);
    if (!list.length) { toast('当前筛选无特征数据可导出', true); return; }
    var rows = [];
    try { rows = D.featureRows(list) || []; } catch (e) {}
    /* 契约 featureRows 含表头行 */
    exportCsv('特征数据', rows[0] || ['特征ID', '区域', '人群', '窗口', '类型', '指标名称', '数值', '单位', '来源', '更新时间'], rows.slice(1));
    toast('已导出 ' + list.length + ' 条特征数据（CSV）');
  }

  function exportSnap() {
    var list = filtSnap(D.snapshots() || []);
    if (!list.length) { toast('当前筛选无预测快照可导出', true); return; }
    var rows = [];
    try { rows = D.snapshotRows(list) || []; } catch (e) {}
    exportCsv('预测快照', rows[0] || ['快照ID', '模型', '区域', '人群', '窗口', '风险值', '置信下限', '置信上限', '级别', '触发预警', '观测标记', '生成时间'], rows.slice(1));
    toast('已导出 ' + list.length + ' 条预测快照（CSV）');
  }

  function exportWo() {
    var list = filtWo(D.tickets() || []);
    if (!list.length) { toast('当前筛选无预警工单可导出', true); return; }
    var rows = list.map(function (r) {
      return [r.id, r.predId, r.modelId, r.level, r.region, r.cancer, r.advice, r.pushTo, r.status, r.feedback || '', r.createdAt];
    });
    exportCsv('预警工单',
      ['工单ID', '快照ID', '模型', '级别', '区域', '癌种', '处置建议', '推送对象', '状态', '处理反馈', '创建时间'], rows);
    toast('已导出 ' + list.length + ' 条预警工单（CSV）');
  }

  /* ==================== dispatch ==================== */

  function dispatch(a) {
    function has(pre) { return a.indexOf(pre) === 0; }
    function arg(pre) { return a.slice(pre.length); }

    /* ---- 分页（pageKey:page:N） ---- */
    var pm = /^(mwfeat|mwmreg|mwjob|mwrep|mwsnap|mwwo):page:(\d+)$/.exec(a);
    if (pm) {
      var pk = PAGE_KEYS[pm[1]];
      if (pk) { ST.page[pk] = parseInt(pm[2], 10) || 1; refresh(); }
      return;
    }

    /* ---- 全局 ---- */
    if (a === 'mw:fp') { fpModal(); return; }
    if (a === 'mw:modal:close') { closeModal(); return; }

    if (has('mw:tab:')) {
      var t = arg('mw:tab:');
      if (TABS.some(function (x) { return x[0] === t; })) { ST.tab = t; refresh(); }
      return;
    }
    if (has('mw:sub2:')) {
      var s2 = arg('mw:sub2:');
      if (SUB2.some(function (x) { return x[0] === s2; })) { ST.sub2 = s2; ST.page[s2 === 'reg' ? 'mreg' : s2 === 'job' ? 'mjob' : 'mrep'] = 1; refresh(); }
      return;
    }
    if (has('mw:sub3:')) {
      var s3 = arg('mw:sub3:');
      if (SUB3.some(function (x) { return x[0] === s3; })) { ST.sub3 = s3; ST.page[s3 === 'snap' ? 'snap' : 'wo'] = 1; refresh(); }
      return;
    }

    /* ---- 筛选条 ---- */
    if (has('mw:filter:apply:')) {
      var fk = arg('mw:filter:apply:');
      if (ST.filter[fk] !== undefined) { ST.filter[fk] = readFilter(); ST.page[fk] = 1; refresh(); }
      return;
    }
    if (has('mw:filter:reset:')) {
      var rk = arg('mw:filter:reset:');
      if (ST.filter[rk] !== undefined) { ST.filter[rk] = {}; ST.page[rk] = 1; refresh(); }
      return;
    }

    /* ---- 表单提交 ---- */
    if (a === 'mw:form:submit:feat') {
      var frec = {
        region: val('mwf-region'), group: val('mwf-group'), window: val('mwf-window'),
        type: val('mwf-type'), name: val('mwf-name'), value: val('mwf-value'),
        unit: val('mwf-unit'), source: val('mwf-source')
      };
      if (formRef && formRef.id) frec.id = formRef.id;
      saveDone(D.saveFeature(frec));
      return;
    }
    if (a === 'mw:form:submit:model') {
      var mrec = {
        name: val('mwf-name'), cancer: val('mwf-cancer'), target: val('mwf-target'),
        horizon: val('mwf-horizon'), algo: val('mwf-algo'),
        trainRange: val('mwf-trainRange'), creator: val('mwf-creator')
      };
      if (formRef && formRef.id) mrec.id = formRef.id;
      saveDone(D.saveModel(mrec));
      return;
    }
    if (a === 'mw:form:submit:job') {
      var jrec = {
        modelId: val('mwf-modelId'), start: val('mwf-start'), end: val('mwf-end'),
        scale: val('mwf-scale'), split: val('mwf-split'), hyper: val('mwf-hyper'), folds: val('mwf-folds')
      };
      if (formRef && formRef.id) jrec.id = formRef.id;
      saveDone(D.saveJob(jrec));
      return;
    }
    if (a === 'mw:form:submit:finish') {
      if (!formRef || !formRef.id) { toast('任务上下文丢失，请重新登记', true); return; }
      saveDone(D.finishJob(formRef.id, {
        auc: val('mwf-auc'), acc: val('mwf-acc'), sens: val('mwf-sens'), artifact: val('mwf-artifact')
      }));
      return;
    }
    if (a === 'mw:form:submit:rep') {
      var rrs = D.genReport(val('mwf-modelId'), val('mwf-period'));
      if (!rrs || !rrs.ok) { errsToast(rrs); return; }
      closeModal();
      toast((rrs.report && rrs.report.id ? '已生成报告 ' + rrs.report.id + '：' : '') + (rrs.msg || '报告已生成'));
      refresh();
      return;
    }
    if (a === 'mw:form:submit:review') {
      if (!formRef || !formRef.id) { toast('报告上下文丢失，请重新审核', true); return; }
      saveDone(D.reviewReport(formRef.id, val('mwf-reviewer')));
      return;
    }
    if (a === 'mw:form:submit:wo') {
      if (formRef && formRef.id) {
        /* 编辑：predId 与带出字段锁定，仅改 advice/pushTo/feedback */
        var old = D.ticketById(formRef.id);
        if (!old) { toast('工单不存在或已被删除', true); return; }
        var wrec = cloneRec(old);
        wrec.advice = val('mwf-advice');
        wrec.pushTo = val('mwf-pushTo');
        wrec.feedback = val('mwf-feedback');
        saveDone(D.saveTicket(wrec));
      } else {
        var base = null;
        try { base = D.ticketFromSnapshot(val('mwf-predId')); } catch (e) {}
        if (!base) { toast('请选择有效的预测快照（快照须已存在）', true); return; }
        var nrec = cloneRec(base);
        nrec.advice = val('mwf-advice');
        nrec.pushTo = val('mwf-pushTo');
        nrec.feedback = val('mwf-feedback');
        saveDone(D.saveTicket(nrec));
      }
      return;
    }
    if (a === 'mw:form:submit:towo') {
      if (!formRef || !formRef.predId) { toast('快照上下文丢失，请重新转单', true); return; }
      var tbase = null;
      try { tbase = D.ticketFromSnapshot(formRef.predId); } catch (e) {}
      if (!tbase) { toast('快照不存在，无法转工单', true); return; }
      var trec = cloneRec(tbase);
      trec.advice = val('mwf-advice');
      trec.pushTo = val('mwf-pushTo');
      trec.feedback = val('mwf-feedback');
      saveDone(D.saveTicket(trec));
      return;
    }
    if (a === 'mw:form:submit:run') {
      var prs = D.runPrediction(val('mwf-modelId'));
      if (!prs || !prs.ok) { errsToast(prs); return; }
      closeModal();
      toast(prs.msg || ('预测完成，共生成 ' + (prs.count || 0) + ' 条快照'));
      ST.tab = 'exec'; ST.sub3 = 'snap'; ST.page.snap = 1;
      refresh();
      return;
    }

    /* ---- 特征域 ---- */
    if (a === 'mw:feat:add') { featForm(null); return; }
    if (a === 'mw:feat:export') { exportFeat(); return; }
    if (has('mw:feat:detail:')) { featDetail(arg('mw:feat:detail:')); return; }
    if (has('mw:feat:edit:')) {
      var fe = D.featureById(arg('mw:feat:edit:'));
      if (!fe) { toast('特征不存在或已被删除', true); return; }
      featForm(fe);
      return;
    }
    if (has('mw:feat:del:')) {
      var fdId = arg('mw:feat:del:');
      var fd = D.featureById(fdId);
      if (!fd) { toast('特征不存在或已被删除', true); return; }
      confirmDo('删除特征', '确认删除特征 ' + fdId + '（' + (fd.name || '') + '）？该操作不可恢复。', function () {
        var rs = D.removeFeature(fdId);
        toast((rs && rs.msg) || (rs && rs.ok ? '已删除' : '删除失败'), !(rs && rs.ok));
        if (rs && rs.ok) refresh();
      });
      return;
    }

    /* ---- 模型域 ---- */
    if (a === 'mw:model:add') { modelForm(null); return; }
    if (has('mw:model:detail:')) { modelDetail(arg('mw:model:detail:')); return; }
    if (has('mw:model:edit:')) {
      var me = D.modelById(arg('mw:model:edit:'));
      if (!me) { toast('模型不存在或已被删除', true); return; }
      modelForm(me);
      return;
    }
    if (has('mw:model:del:')) {
      var mdId = arg('mw:model:del:');
      var md = D.modelById(mdId);
      if (!md) { toast('模型不存在或已被删除', true); return; }
      confirmDo('删除模型', '确认删除模型 ' + mdId + '（' + (md.name || '') + '）？存在训练任务引用时将被拒绝（V10 保护）。', function () {
        var rs = D.removeModel(mdId);
        toast((rs && rs.msg) || (rs && rs.ok ? '已删除' : '删除失败'), !(rs && rs.ok));
        if (rs && rs.ok) refresh();
      });
      return;
    }
    if (has('mw:model:toggle:')) {
      var rs2 = D.toggleModel(arg('mw:model:toggle:'));
      toast((rs2 && rs2.msg) || (rs2 && rs2.ok ? '模型状态已切换' : '操作失败'), !(rs2 && rs2.ok));
      if (rs2 && rs2.ok) refresh();
      return;
    }

    /* ---- 训练任务域 ---- */
    if (a === 'mw:job:add') { jobForm(null); return; }
    if (has('mw:job:detail:')) { jobDetail(arg('mw:job:detail:')); return; }
    if (has('mw:job:edit:')) {
      var je = D.jobById(arg('mw:job:edit:'));
      if (!je) { toast('训练任务不存在或已被删除', true); return; }
      jobForm(je);
      return;
    }
    if (has('mw:job:del:')) {
      var jdId = arg('mw:job:del:');
      confirmDo('删除训练任务', '确认删除训练任务 ' + jdId + '？该操作不可恢复。', function () {
        var rs = D.removeJob(jdId);
        toast((rs && rs.msg) || (rs && rs.ok ? '已删除' : '删除失败'), !(rs && rs.ok));
        if (rs && rs.ok) refresh();
      });
      return;
    }
    if (has('mw:job:start:')) {
      var rs3 = D.startJob(arg('mw:job:start:'));
      toast((rs3 && rs3.msg) || (rs3 && rs3.ok ? '已启动训练' : '操作失败'), !(rs3 && rs3.ok));
      if (rs3 && rs3.ok) refresh();
      return;
    }
    if (has('mw:job:finish:')) {
      finishForm(arg('mw:job:finish:'));
      return;
    }
    if (has('mw:job:fail:')) {
      var rs4 = D.failJob(arg('mw:job:fail:'));
      toast((rs4 && rs4.msg) || (rs4 && rs4.ok ? '已标记失败' : '操作失败'), !(rs4 && rs4.ok));
      if (rs4 && rs4.ok) refresh();
      return;
    }

    /* ---- 评估报告域 ---- */
    if (a === 'mw:rep:gen') { repForm(); return; }
    if (has('mw:rep:detail:')) { repDetail(arg('mw:rep:detail:')); return; }
    if (has('mw:rep:review:')) { reviewForm(arg('mw:rep:review:')); return; }
    if (has('mw:rep:export:')) {
      var rp = D.reportById(arg('mw:rep:export:'));
      if (!rp) { toast('评估报告不存在', true); return; }
      download(rp.id + '.doc', D.reportDoc(rp), 'application/msword');
      toast('已导出评估报告 ' + rp.id + '（Word 兼容 .doc）');
      return;
    }

    /* ---- 预测快照域 ---- */
    if (a === 'mw:snap:run') { runForm(); return; }
    if (a === 'mw:snap:export') { exportSnap(); return; }
    if (has('mw:snap:detail:')) { snapDetail(arg('mw:snap:detail:')); return; }
    if (has('mw:snap:towo:')) { towoForm(arg('mw:snap:towo:')); return; }

    /* ---- 预警工单域 ---- */
    if (a === 'mw:wo:add') { woForm(null); return; }
    if (a === 'mw:wo:export') { exportWo(); return; }
    if (has('mw:wo:detail:')) { woDetail(arg('mw:wo:detail:')); return; }
    if (has('mw:wo:edit:')) {
      var we = D.ticketById(arg('mw:wo:edit:'));
      if (!we) { toast('预警工单不存在或已被删除', true); return; }
      woForm(we);
      return;
    }
    if (has('mw:wo:del:')) {
      var wdId = arg('mw:wo:del:');
      confirmDo('删除预警工单', '确认删除预警工单 ' + wdId + '？该操作不可恢复。', function () {
        var rs = D.removeTicket(wdId);
        toast((rs && rs.msg) || (rs && rs.ok ? '已删除' : '删除失败'), !(rs && rs.ok));
        if (rs && rs.ok) refresh();
      });
      return;
    }
    if (has('mw:wo:adv:')) {
      var waId = arg('mw:wo:adv:');
      var wt = D.ticketById(waId);
      if (!wt) { toast('预警工单不存在或已被删除', true); return; }
      if (wt.status === '处理中' && !wt.feedback) {
        toast('处理中 → 已处理要求反馈非空：请先在编辑表单补录处理反馈摘要', true);
        woForm(wt);
        return;
      }
      var rs5 = D.advanceTicket(waId);
      toast((rs5 && rs5.msg) || (rs5 && rs5.ok ? '工单已推进' : '推进失败'), !(rs5 && rs5.ok));
      if (rs5 && rs5.ok) refresh();
      return;
    }
  }

  /* ==================== 事件代理 ==================== */

  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-qc]') : null;
    if (!el) return;
    var a = el.getAttribute('data-qc') || '';
    /* 只认本模块：mw: 前缀 或 六域分页 pageKey，绝不处理其它模块动作 */
    if (a.indexOf('mw:') !== 0 && !/^(mwfeat|mwmreg|mwjob|mwrep|mwsnap|mwwo):page:\d+$/.test(a)) return;
    dispatch(a);
  });

  /* ==================== 路由接管 ==================== */

  function refresh() {
    try { window.renderPage(PAGE_ID); } catch (e) {}
  }

  /* 接住安装时刻的 window.renderPage（不能用早先快照，否则抹掉整条包装链） */
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (id === PAGE_ID) {
      var pc = document.getElementById('pageContainer');
      if (pc) pc.innerHTML = renderPageId();
      if (typeof window.setActiveMenu === 'function') window.setActiveMenu(PAGE_ID);
      if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb(PAGE_ID);
      if (typeof window.autoSizeSelects === 'function') { try { window.autoSizeSelects(); } catch (e) {} }
      var mc = document.getElementById('mainContent');
      if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
      /* 深链 / 刷新一致性：被渲染时把 hash 钉回本模块入口，其它模块不触碰 */
      try { if (location.hash !== '#' + PAGE_ID) history.replaceState(null, '', '#' + PAGE_ID); } catch (e) {}
      return;
    }
    return baseRender.apply(this, arguments);
  };

  /* ==================== 出口 ==================== */

  window.MW = {
    state: ST,
    FP_MAP: FP_MAP,
    G_ACTIONS: G_ACTIONS,
    refresh: refresh,
    act: dispatch,
    openModal: openModal,
    closeModal: closeModal,
    renderPageId: 'wv2-model'
  };
})();
