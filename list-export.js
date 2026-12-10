/* 病案首页导入（HIS 临时表）列表的「导出」悬浮下拉：
   导出源文件 / 导出脱敏文件 / 导出JSON / 导出配置清单。
   纯 CSS 悬浮展开（:hover / :focus-within），.lex-export-menu:before 是透明搭桥，
   鼠标从按钮移进菜单时不会中途断开。 */
(function () {
  'use strict';

  var css = document.createElement('style');
  css.textContent = [
    '.lex-export{position:relative;display:inline-flex}',
    '.lex-export-menu{position:absolute;top:100%;right:0;z-index:600;min-width:230px;padding:6px;margin-top:8px;background:#fff;border:1px solid var(--border);border-radius:8px;box-shadow:0 12px 28px rgba(15,23,42,.16);display:none}',
    '.lex-export:hover .lex-export-menu,.lex-export:focus-within .lex-export-menu{display:block}',
    '.lex-export-menu:before{content:"";position:absolute;left:0;right:0;top:-9px;height:9px}',
    '.lex-export-item{display:block;width:100%;border:0;background:transparent;padding:8px 10px;border-radius:6px;text-align:left;font-size:13px;color:#1f2937;cursor:pointer;line-height:1.5}',
    '.lex-export-item:hover,.lex-export-item:focus{background:#eef4fb;color:var(--primary);outline:0}',
    '.lex-export-item small{display:block;font-size:11px;color:#94a3b8;font-weight:400}',
    '.lex-export-item:hover small{color:#7d97b3}',
    '.lex-export-caret{font-size:10px;opacity:.75;margin-left:2px}',
    /* 列表外层 .panel 是 overflow:hidden，会把下拉菜单下半截裁掉；
       这里放开这一层（仅针对含本下拉的面板），其余面板保持原样 */
    '.panel:has(.lex-export){overflow:visible}'
  ].join('');
  document.head.appendChild(css);

  /* 兜底：不支持 :has 的浏览器里，悬浮期间用内联样式临时放开裁剪，移开后还原 */
  document.addEventListener('mouseover', function (e) {
    var box = e.target && e.target.closest ? e.target.closest('.lex-export') : null;
    if (!box) return;
    var panel = box.closest('.panel');
    if (!panel || panel.dataset.lexOverflow) return;
    panel.dataset.lexOverflow = panel.style.overflow || 'auto';
    panel.style.overflow = 'visible';
  });
  document.addEventListener('mouseout', function (e) {
    var box = e.target && e.target.closest ? e.target.closest('.lex-export') : null;
    if (!box || (e.relatedTarget && box.contains(e.relatedTarget))) return;
    var panel = box.closest('.panel');
    if (!panel || !panel.dataset.lexOverflow) return;
    panel.style.overflow = panel.dataset.lexOverflow === 'auto' ? '' : panel.dataset.lexOverflow;
    delete panel.dataset.lexOverflow;
  });

  /* ---------------- 通用工具 ---------------- */

  function csvCell(value) {
    var text = value == null ? '' : String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }
  function csvLine(cells) { return cells.map(csvCell).join(','); }

  function download(fileName, text, mime) {
    var blob = new Blob([text], { type: mime });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); link.remove(); }, 500);
  }

  function maskName(name) {
    var text = String(name == null ? '' : name).trim();
    if (!text) return '-';
    if (text.length === 1) return '*';
    return text.slice(0, 1) + '**';
  }
  function maskIdNo(idNo) {
    var text = String(idNo == null ? '' : idNo).trim();
    if (!text) return '-';
    if (text.length < 8) return new Array(text.length + 1).join('*');
    return text.slice(0, 6) + '********' + text.slice(-4);
  }
  function stampOf(date) { return date.toISOString().slice(0, 10).replace(/-/g, ''); }
  function nowText(date) { return date.toLocaleString('zh-CN', { hour12: false }).replace(/\//g, '-'); }

  /* 当前筛选结果：与列表共用 getVisibleHisRecords，导出条数永远等于屏幕上看到的条数 */
  function rows() {
    if (typeof getVisibleHisRecords === 'function') return getVisibleHisRecords();
    return (window.hisRecords || []).filter(function (r) { return r.validation !== '已处理'; });
  }
  function scoreOf(row) {
    if (typeof window.scoreHis !== 'function') return '-';
    try { return window.scoreHis(row).score; } catch (e) { return '-'; }
  }
  function submitOf(row) { return typeof hisSubmitState === 'function' ? hisSubmitState(row) : '未提交'; }

  /* CSV 与 JSON 共用同一套字段映射，避免两边口径漂移 */
  function fieldsOf(row, masked) {
    return {
      行号: row.rowNo,
      姓名: masked ? maskName(row.name) : row.name,
      身份证号码: masked ? maskIdNo(row.idNo) : row.idNo,
      性别: row.sex || '-',
      年龄: row.age || '-',
      出生日期: row.birth || '-',
      发病部位: row.site || '-',
      病理类型: row.pathology || '-',
      ICD10: row.icd10 || '-',
      确诊日期: row.diagnosisDate || '-',
      报告日期: row.reportDate || '-',
      报告单位: row.reportUnit || '-',
      报告医师: row.doctor || '-',
      门诊号: row.outpatientNo || '-',
      住院号: row.inpatientNo || '-',
      校验状态: row.validation || '-',
      质量分: scoreOf(row),
      重卡状态: row.duplicate || '-',
      提交状态: submitOf(row),
      报卡类型: row.cardType || '-',
      来源类型: row.uploadType || 'HIS',
      上传时间: row.uploadTime || '-',
      来源文件: row.fileName || '-',
      错误原因: row.error || ''
    };
  }
  var HEADER = ['行号', '姓名', '身份证号码', '性别', '年龄', '出生日期', '发病部位', '病理类型', 'ICD10',
    '确诊日期', '报告日期', '报告单位', '报告医师', '门诊号', '住院号', '校验状态', '质量分', '重卡状态',
    '提交状态', '报卡类型', '来源类型', '上传时间', '来源文件', '错误原因'];

  /* ---------------- 下拉按钮 ---------------- */

  window.lexExportButtonHtml = function () {
    return '<div class="lex-export">' +
      '<button type="button" class="btn btn-outline btn-sm" aria-haspopup="true" onclick="hisExportSource()" ' +
        'title="悬浮显示导出方式：源文件 / 脱敏文件 / JSON / 配置清单">导出<span class="lex-export-caret">▾</span></button>' +
      '<div class="lex-export-menu" role="menu">' +
        '<button type="button" class="lex-export-item" role="menuitem" onclick="hisExportSource()">导出源文件' +
          '<small>保持导入原值，含完整姓名与身份证号码</small></button>' +
        '<button type="button" class="lex-export-item" role="menuitem" onclick="hisExportMasked()">导出脱敏文件' +
          '<small>姓名脱敏、身份证保留前 6 后 4 位</small></button>' +
        '<button type="button" class="lex-export-item" role="menuitem" onclick="hisExportJson()">导出JSON' +
          '<small>按字段名结构化输出，含质量分与错误原因</small></button>' +
        '<button type="button" class="lex-export-item" role="menuitem" onclick="hisExportConfig()">导出配置清单' +
          '<small>当前筛选条件、字段口径与来源文件</small></button>' +
      '</div>' +
    '</div>';
  };

  /* ---------------- 四种导出 ---------------- */

  function exportCsv(masked) {
    var list = rows();
    if (!list.length) { if (typeof toast === 'function') toast('当前筛选条件下没有可导出的记录', 'error'); return; }
    var body = list.map(function (row) {
      var fields = fieldsOf(row, masked);
      return HEADER.map(function (key) { return fields[key]; });
    });
    download('病案首页导入' + (masked ? '脱敏文件' : '源文件') + '_' + stampOf(new Date()) + '.csv',
      '\uFEFF' + [HEADER].concat(body).map(csvLine).join('\r\n'), 'text/csv;charset=utf-8');
    if (typeof toast === 'function') {
      toast(masked
        ? '已导出脱敏文件，共 ' + list.length + ' 条（姓名、身份证号码已脱敏）'
        : '已导出源文件，共 ' + list.length + ' 条（含完整身份证号码，请妥善保管）');
    }
  }

  window.hisExportSource = function () { exportCsv(false); };
  window.hisExportMasked = function () { exportCsv(true); };

  window.hisExportJson = function () {
    var list = rows();
    if (!list.length) { if (typeof toast === 'function') toast('当前筛选条件下没有可导出的记录', 'error'); return; }
    var now = new Date();
    var payload = {
      导出时间: nowText(now),
      数据范围: '报告卡管理 › 批量登记 › 病案首页导入 · 当前筛选结果',
      条数: list.length,
      字段: HEADER.slice(),
      records: list.map(function (row) { return fieldsOf(row, false); })
    };
    download('病案首页导入_' + stampOf(now) + '.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    if (typeof toast === 'function') toast('已导出 JSON，共 ' + list.length + ' 条（含完整身份证号码，请妥善保管）');
  };

  /* 配置清单：交代这批数据是怎么筛出来的、字段什么口径、来自哪些文件，
     随数据一起交付，对方能据此复现同一份结果。 */
  var FIELD_DOC = [
    ['行号', '数字', '该条记录在原文件中的行号，回溯原值用'],
    ['姓名 / 身份证号码', '文本', '源文件保留原值；脱敏文件替换为「姓氏 + **」与前 6 后 4 位'],
    ['性别 / 年龄 / 出生日期', '文本 / 数字', '由身份证号推导，与导入文件一致'],
    ['发病部位 / 病理类型 / ICD10', '文本', '来自病案首页，ICD10 为空即校验不通过'],
    ['确诊日期 / 报告日期', '日期', '病案首页诊断日期与报告日期'],
    ['报告单位 / 报告医师', '文本', '诊断机构与填报医师'],
    ['门诊号 / 住院号', '文本', '与 LIS / PACS 报告编号关联时使用住院号'],
    ['校验状态', '枚举', '通过 / 警告 / 错误，入库质检结果'],
    ['质量分', '数字', '按质控规则计算，满分 100；低于阈值会在列表标红'],
    ['重卡状态', '枚举', '无重卡 / 疑似重卡'],
    ['提交状态', '枚举', '未提交 / 已提交，仅校验通过的可上传至报告卡列表'],
    ['报卡类型 / 来源类型', '文本', '原始卡 / 补报卡等；来源类型为 HIS 或批量导入'],
    ['上传时间 / 来源文件', '文本', '导入批次时间与原始文件名'],
    ['错误原因', '文本', '校验失败或警告的具体原因，多条以「；」分隔']
  ];

  window.hisExportConfig = function () {
    var list = rows();
    if (!list.length) { if (typeof toast === 'function') toast('当前筛选条件下没有可导出的记录', 'error'); return; }
    var now = new Date();
    var f = window.hisFilters || {};
    var validationText = f.validation || '全部';
    var duplicateText = f.duplicate || '全部';
    var submitText = f.submitState || '全部';
    var errorText = f.errorReason || '全部';
    var dateType = f.dateType || '确诊日期';
    var dateRange = f.dateStart ? f.dateStart + '（单日筛选）' : '不限';

    var files = {};
    list.forEach(function (row) {
      var key = row.fileName || '（未记录来源文件）';
      if (!files[key]) files[key] = { fileName: key, count: 0, rows: [], units: {} };
      files[key].count++;
      files[key].rows.push(row.rowNo);
      files[key].units[row.reportUnit || '-'] = 1;
    });

    var statusCount = {};
    list.forEach(function (row) { statusCount[row.validation] = (statusCount[row.validation] || 0) + 1; });
    var dupCount = 0;
    list.forEach(function (row) { if (row.duplicate === '疑似重卡') dupCount++; });
    var withIcd = list.filter(function (row) { return row.icd10; }).length;

    var lines = [];
    lines.push(csvLine(['【病案首页导入导出配置清单】']));
    lines.push(csvLine(['配置项', '当前取值', '说明']));
    [
      ['导出时间', nowText(now), '生成本清单的时间'],
      ['导出模块', '报告卡管理 › 批量登记 › 病案首页导入', '—'],
      ['数据范围', '当前筛选结果', '清单描述的就是这批数据，不是全库'],
      ['命中条数', String(list.length), '与导出的源文件 / 脱敏文件 / JSON 条数一致'],
      ['校验状态', validationText, '来自筛选区「校验状态」'],
      ['重卡状态', duplicateText, '来自筛选区「重卡状态」'],
      ['提交状态', submitText, '来自筛选区「提交状态」'],
      ['错误原因', errorText, '来自筛选区「错误原因」，按原因关键字匹配'],
      ['日期类型', dateType, '筛选按该日期字段取值'],
      ['日期区间', dateRange, '单日筛选；未选则为不限'],
      ['检索内容', f.keyword || '（空）', '模糊匹配姓名 / 身份证号 / 登记编号 / ICD10'],
      ['校验状态分布', Object.keys(statusCount).map(function (k) { return k + ' ' + statusCount[k] + ' 条'; }).join('；'), '由数据本身统计，非筛选条件'],
      ['疑似重卡条数', String(dupCount), '重卡状态为「疑似重卡」的记录数'],
      ['ICD10 已填条数', withIcd + ' / ' + list.length, 'ICD10 为空的记录无法通过校验'],
      ['来源文件数', String(Object.keys(files).length), '末段逐文件列出条数与行号'],
      ['脱敏口径', '姓名「姓氏 + **」；身份证前 6 位 + ******** + 后 4 位', '仅「导出脱敏文件」生效，源文件与 JSON 为原值'],
      ['文件编码', 'CSV 为 UTF-8 带 BOM；JSON 为 UTF-8 缩进 2 空格', '用 Excel 直接双击打开 CSV 不乱码']
    ].forEach(function (row) { lines.push(csvLine(row)) });

    lines.push('');
    lines.push(csvLine(['【字段口径】']));
    lines.push(csvLine(['字段', '类型', '说明']));
    FIELD_DOC.forEach(function (row) { lines.push(csvLine(row)) });

    lines.push('');
    lines.push(csvLine(['【来源文件明细】']));
    lines.push(csvLine(['来源文件', '条数', '行号', '报告单位']));
    Object.keys(files).forEach(function (key) {
      var item = files[key];
      lines.push(csvLine([item.fileName, String(item.count), item.rows.join('、'), Object.keys(item.units).join('、')]));
    });

    download('病案首页导入配置清单_' + stampOf(now) + '.csv', '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    if (typeof toast === 'function') {
      toast('已导出配置清单（含筛选条件、字段口径与 ' + Object.keys(files).length + ' 个来源文件）');
    }
  };
})();
