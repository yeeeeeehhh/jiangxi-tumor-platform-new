/* ============================================================================
 * registration-qc-log.js — 报告卡管理 ▸ 登记质控日志
 *
 * 只做一件事：把三种登记方式（单条录入 / 批量添加 / 病案首页导入）在登记过程中
 * 产生的「校验错误」原文落成一条日志。没有审核流、没有规则字典、没有额外设计。
 *
 * 数据：localStorage['registration-qc-log-v1']，字段固定为
 *   { time, source, mode, caseId, name, summary, errors:[{field,msg}], operator }
 * 日志由三个登记入口自动写入：
 *   · 单条录入：点击提交后逻辑校验未通过（showEntryLogicErrors）
 *   · 单条录入：从报告卡列表点「编辑」进入且该卡已有校验错误（cardListEdit）
 *   · 临时表：从 HIS 临时行点「编辑」且行 validation 为「错误」（hisRecordEdit）
 *   · 批量添加 / 病案首页导入：解析完成后临时表存在校验错误行（biParseFile）
 * 同一来源 + 同一批次（来源文件名 + 病例标识 + 错误摘要）只写一条，避免重复。
 * ========================================================================== */
(function () {
  'use strict';
  var KEY = 'registration-qc-log-v1';
  var PAGE = 'collection-reg-qc-log';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function now() {
    var d = new Date(), p2 = function (x) { return ('0' + x).slice(-2); };
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }
  function clean(v) { return String(v == null ? '' : v).trim(); }
  function operator() {
    try { return clean(document.getElementById('currentUserName')?.textContent) || '张三'; } catch (e) { return '张三'; }
  }
  function read() {
    try { var a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function save(rows) {
    /* 日志只保留最近 200 条，防止登记校验日志无上限增长撑爆配额 */
    if (rows.length > 200) rows = rows.slice(-200);
    try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch (e) {}
  }
  function modeOf(mode) {
    return mode === 'mrms' ? '病案首页导入' : mode === 'batch' ? '批量添加' : '单条录入';
  }

  /** 记录一条校验错误。opt: {source, mode, caseId, name, errors} */
  function logErrors(opt) {
    var errors = (opt.errors || []).map(function (e) {
      return { field: clean(e.field) || '系统校验', msg: clean(e.msg) };
    }).filter(function (e) { return e.msg; });
    if (!errors.length) return false;
    var rows = read();
    var caseId = clean(opt.caseId), name = clean(opt.name), source = clean(opt.source) || '登记过程';
    var summary = errors.map(function (e) { return e.field + '：' + e.msg; }).join('；');
    var fingerprint = source + '|' + caseId + '|' + name + '|' + summary;
    var last = rows[rows.length - 1];
    if (last && last.fingerprint === fingerprint) return false;
    rows.push({
      time: now(), source: source, mode: modeOf(opt.mode), caseId: caseId, name: name,
      summary: summary, errors: errors, operator: operator(), fingerprint: fingerprint
    });
    save(rows);
    return true;
  }
  window.regQcLogErrors = logErrors;

  // ---------- 三个登记入口的自动记录（薄包装，不改原函数内部逻辑） ----------
  function wrapOnce(obj, name, wrapperKey, fn) {
    if (!obj || typeof obj[name] !== 'function' || obj[wrapperKey]) return;
    var original = obj[name];
    obj[wrapperKey] = original;
    obj[name] = function () { return fn.apply(this, [original].concat(Array.prototype.slice.call(arguments))); };
  }
  function seedFromCards() {
    /* 截图示例：报告卡 JX-2026-000093（张伟）的两条校验错误。
       固定种子保证直接深链进日志页也能看到这条登记报错。 */
    logErrors({
      source: 'JX-2026-000093', mode: 'single', caseId: 'JX-2026-000093', name: '张伟',
      errors: [
        { field: 'ICD10', msg: 'ICD10编码 C34.1 与发病部位"肺上叶"不匹配，C34.1应为肺上叶恶性肿瘤，但病理类型"鳞状细胞癌"应归C34.9，请确认编码' },
        { field: '联系人电话', msg: '未填写联系人电话，疑似重卡核对时无法联系' }
      ]
    });
    var cards = window.reportCardListData || [];
    cards.forEach(function (c) {
      if (!c || !Array.isArray(c.errors) || !c.errors.length) return;
      logErrors({ source: c.id, mode: 'single', caseId: c.id, name: c.name, errors: c.errors });
    });
    seedFromCards.done = true;
  }
  function initHooks() {
    wrapOnce(window, 'showEntryLogicErrors', '__regQcLogOrigShowLogic', function (orig, errors) {
      if (Array.isArray(errors) && errors.length) {
        logErrors({
          source: window.editCardId || window.editCardData?.id || '当前报告卡',
          mode: window.entryFlowMode || 'single',
          caseId: window.editCardId || window.editCardData?.id || '',
          name: window.editCardData?.name || '', errors: errors
        });
      }
      return orig.apply(this, Array.prototype.slice.call(arguments, 1));
    });
    wrapOnce(window, 'cardListEdit', '__regQcLogOrigCardEdit', function (orig, id) {
      var c = (window.reportCardListData || []).find(function (r) { return r.id === id; });
      if (c && Array.isArray(c.errors) && c.errors.length) {
        logErrors({ source: c.id, mode: 'single', caseId: c.id, name: c.name, errors: c.errors });
      }
      return orig.apply(this, Array.prototype.slice.call(arguments, 1));
    });
    wrapOnce(window, 'hisRecordEdit', '__regQcLogOrigHisEdit', function (orig, id) {
      var r = (typeof hisRecords !== 'undefined' ? hisRecords : []).find(function (x) { return String(x.id) === String(id); });
      if (r && r.validation === '错误') {
        logErrors({
          source: r.fileName || '病案首页导入', mode: window.entryFlowMode || 'batch',
          caseId: r.rowNo || r.id, name: r.name, errors: [{ field: '校验错误', msg: r.error || '临时数据校验错误' }]
        });
      }
      return orig.apply(this, Array.prototype.slice.call(arguments, 1));
    });
    wrapOnce(window, 'biParseFile', '__regQcLogOrigBiParse', function (orig) {
      var result = orig.apply(this, Array.prototype.slice.call(arguments, 1));
      var rows = (typeof hisRecords !== 'undefined' ? hisRecords : []).filter(function (r) { return r.validation === '错误'; });
      if (rows.length) {
        var batch = (typeof biState !== 'undefined' && biState.fileName) || '批量导入';
        rows.forEach(function (r) {
          logErrors({
            source: batch, mode: window.entryFlowMode || 'batch', caseId: r.rowNo || r.id, name: r.name,
            errors: [{ field: '校验错误', msg: r.error || '临时数据校验错误' }]
          });
        });
      }
      return result;
    });
    wrapOnce(window, 'renderPage', '__regQcLogOrigRenderPage', function (orig, id) {
      if (id === PAGE) {
        if (!seedFromCards.done) seedFromCards();
        renderPageLog();
        return;
      }
      return orig.apply(this, Array.prototype.slice.call(arguments, 1));
    });
  }

  // ---------- 极简日志页：筛选（登记方式）+ 清单 ----------
  var filterMode = '全部';
  var filterKeyword = '';
  function ruleTextOf(r) {
    return (r.errors || []).map(function (e) { return e.field + ' ' + e.msg; }).join(' ') + ' ' + (r.summary || '');
  }
  function renderPageLog() {
    var host = document.getElementById('pageContainer');
    if (!host) return;
    var rows = read().slice().reverse();
    var modes = ['全部', '单条录入', '批量添加', '病案首页导入'];
    var kw = filterKeyword.trim().toLowerCase();
    var shown = rows.filter(function (r) {
      if (filterMode !== '全部' && r.mode !== filterMode) return false;
      return !kw || ruleTextOf(r).toLowerCase().indexOf(kw) >= 0;
    });
    var filter = '<div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group"><label>登记方式</label><select onchange="window.setRegQcLogMode(this.value)">'
      + modes.map(function (m) { return '<option value="' + m + '" ' + (m === filterMode ? 'selected' : '') + '>' + m + '</option>'; }).join('')
      + '</select></div><div class="form-group search-group"><label>规则 / 错误信息</label><input type="text" placeholder="如：ICD10、联系人电话、校验位" value="' + esc(filterKeyword) + '" oninput="window.setRegQcLogKeyword(this.value)"></div><div class="filter-actions"><button class="btn btn-ghost btn-sm" onclick="window.resetRegQcLogFilters()">重置</button></div></div>';
    var head = '<div class="table-wrap"><table class="data-table"><thead><tr><th>记录时间</th><th>登记方式</th><th>登记编号</th><th>姓名</th><th>校验错误</th><th>操作人</th></tr></thead><tbody>';
    var body = shown.map(function (r) {
      var errText = (r.errors || []).map(function (e) { return e.field + '：' + e.msg; }).join('；') || r.summary || '—';
      return '<tr><td>' + esc(r.time) + '</td><td>' + esc(r.mode) + '</td><td>' + esc(r.caseId || '—') + '</td><td>' + esc(r.name || '—') + '</td><td style="white-space:pre-wrap;max-width:560px">' + esc(errText) + '</td><td>' + esc(r.operator) + '</td></tr>';
    }).join('');
    var empty = shown.length ? '' : '<tr><td colspan="6" style="text-align:center;padding:36px;color:#98a2b3">暂无登记质控日志</td></tr>';
    var tail = '</tbody></table></div><div class="void-pagination"><span class="void-pagination-info">共 ' + shown.length + ' 条记录</span></div></div></div>';
    host.innerHTML = filter + head + body + empty + tail;
    if (typeof setActiveMenu === 'function') setActiveMenu(PAGE);
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb(PAGE);
  }
  window.setRegQcLogMode = function (v) { filterMode = v || '全部'; renderPageLog(); };
  window.setRegQcLogKeyword = function (v) {
    filterKeyword = v || '';
    renderPageLog();
    var input = document.querySelector('#pageContainer .filter-toolbar .search-group input');
    if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  };
  window.resetRegQcLogFilters = function () { filterMode = '全部'; filterKeyword = ''; renderPageLog(); };
  window.renderRegQcLogPage = renderPageLog;
  window.exportRegQcLog = function () {
    var rows = read().slice().reverse();
    if (!rows.length) { if (typeof toast === 'function') toast('暂无可导出的登记质控日志', 'error'); return; }
    var head = ['记录时间', '登记方式', '登记编号', '姓名', '校验错误', '操作人'];
    var body = rows.map(function (r) {
      return [r.time, r.mode, r.caseId || '', r.name || '', r.summary || '', r.operator || ''];
    });
    var html = '<table><thead><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>'
      + body.map(function (row) { return '<tr>' + row.map(function (v) { return '<td>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('')
      + '</tbody></table>';
    var blob = new Blob(['\ufeff' + html], { type: 'application/vnd.ms-excel;charset=utf-8' });
    var url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = '登记质控日志.xls'; link.click(); URL.revokeObjectURL(url);
  };

  function boot() {
    initHooks();
    if (location.hash.indexOf(PAGE) >= 0 && typeof renderPage === 'function') renderPage(PAGE);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
