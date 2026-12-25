/* ============================================================================
 * xc2-registration.js — 筛查中心2 · 筛查项目与居民登记
 *
 * 仅基于《江西省癌症筛查平台数据对接清单》15 个业务字段的人员维度视图：
 * 按身份证号/评估编号汇总体检与筛查过程，不采集清单外字段（地址、联系人、
 * 高危评分、预约状态等一律不出现）。与「高危因素评估明细」共用 xc2-db-v2。
 * ========================================================================== */
(function () {
  'use strict';
  var XR2 = window.XR2, XC2 = window.XC2;
  if (!XR2 || !XC2) return;
  var E = XC2.E, ENUMS = XC2.DOCKING_ENUMS;

  var F = { keyword: '', gender: '', cancerType: '', assessmentResult: '', assessmentOrg: '' };
  if (XC2.db.ui && XC2.db.ui.regF2) F = Object.assign(F, XC2.db.ui.regF2);
  var RG = { dim: 'region', val: '', gran: 'month', from: '', to: '' };
  function saveF() { XC2.db.ui = XC2.db.ui || {}; XC2.db.ui.regF2 = F; XC2.save(); }
  function changeF(k, v) { F[k] = v; saveF(); XR2.rerender(); }
  function clearF() { XR2.clearFilter(F); saveF(); XR2.rerender(); }
  window.xc2RegFilter = changeF;
  window.xc2RegFilterClear = clearF;

  /* 按身份证号归并同一人多次评估；无身份证号时按问卷评估编号单列 */
  function byAssessmentTime(a, b) {
    var ta = String(a.assessmentTime || ''), tb = String(b.assessmentTime || '');
    if (!ta && tb) return 1;
    if (ta && !tb) return -1;
    return ta.localeCompare(tb);
  }
  function people() {
    var map = {}, list = [];
    XC2.db.records.forEach(function (r) {
      var key = r.idCard || r.assessmentNo;
      if (!map[key]) {
        map[key] = { idCard: r.idCard, assessmentNo: r.assessmentNo, name: r.name, gender: r.gender,
          age: r.age, phone: r.phone, records: [] };
        list.push(map[key]);
      }
      map[key].records.push(r);
    });
    list.forEach(function (p) {
      p.records.sort(byAssessmentTime);
      var first = p.records[0];
      if (!first) return;
      p.idCard = first.idCard; p.assessmentNo = first.assessmentNo;
      p.name = first.name; p.gender = first.gender; p.age = first.age; p.phone = first.phone;
    });
    return list;
  }
  function matched(p) {
    if (F.keyword) {
      var kw = F.keyword.trim().toLowerCase();
      var hit = p.records.some(function (rec) {
        return [rec.name, rec.idCard, rec.phone, rec.assessmentNo].join(' ').toLowerCase().indexOf(kw) >= 0;
      });
      if (!hit) return false;
    }
    if (F.gender && p.gender !== F.gender) return false;
    if (F.cancerType && !p.records.some(function (r) { return r.cancerType === F.cancerType; })) return false;
    if (F.assessmentResult && !p.records.some(function (r) { return r.assessmentResult === F.assessmentResult; })) return false;
    if (F.assessmentOrg && !p.records.some(function (r) { return r.assessmentOrg === F.assessmentOrg; })) return false;
    return true;
  }
  function orgs() {
    return Array.from(new Set(XC2.db.records.map(function (r) { return r.assessmentOrg; }).filter(Boolean))).sort();
  }
  function cancerTypes() {
    return Array.from(new Set(XC2.db.records.map(function (r) { return r.cancerType; }).filter(Boolean))).sort();
  }
  function badge(v) {
    return v ? XR2.badge(v, v === '高危' ? 'badge-danger' : 'badge-success') : '<span class="xc2-muted">—</span>';
  }

  /* 统计维度：地区从评估机构名称提取，年龄组由年龄推导，趋势按首次评估月份 */
  function primary(p) {
    return p.records.slice().sort(byAssessmentTime)[0];
  }
  function regionOf(org) {
    var s = String(org || '').trim();
    var m = /([\u4e00-\u9fa5]{2,6}(?:区|县|旗))/.exec(s);
    return m ? m[1] : (s || '未填');
  }
  var AGE_ORDER = ['40岁以下', '40-49岁', '50-59岁', '60-69岁', '70-79岁', '80岁及以上', '未填'];
  function ageGroupOf(age) {
    var n = Number(age);
    if (age === '' || age == null || !isFinite(n)) return '未填';
    if (n < 40) return '40岁以下';
    if (n >= 80) return '80岁及以上';
    var lo = Math.floor(n / 10) * 10;
    return lo + '-' + (lo + 9) + '岁';
  }
  function distOf(list, fn, order) {
    var m = {};
    list.forEach(function (p) { var k = fn(p) || '未填'; m[k] = (m[k] || 0) + 1; });
    var keys = Object.keys(m);
    keys.sort(order ? function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    } : function (a, b) { return a.localeCompare(b, 'zh-CN'); });
    return keys.map(function (k) { return { key: k, n: m[k] }; });
  }

  function renderList() {
    var all = people();
    var rows = all.filter(matched);
    var perm = XC2.perm();

    var fields = [
      { id: 'keyword', label: '姓名/身份证/手机号', ph: '模糊搜索', wide: true },
      { id: 'gender', label: '性别', type: 'select', options: ['男', '女'] },
      { id: 'cancerType', label: '参与评估癌种', type: 'select', options: cancerTypes() },
      { id: 'assessmentResult', label: '评估结果', type: 'select', options: ENUMS.assessmentResult },
      { id: 'assessmentOrg', label: '问卷评估机构', type: 'select', options: orgs() }
    ];
    var actions = (perm.exportAll ? '<button class="btn btn-outline btn-sm" data-xc2="regExport">导出数据</button>' : '') +
      (perm.asm ? '<button class="btn btn-outline btn-sm" data-xc2="regImport">批量导入</button>' : '');

    var tbody = rows.map(function (p, i) {
      var rs = p.records;
      var results = Array.from(new Set(rs.map(function (r) { return r.assessmentResult; }).filter(Boolean)));
      var cancers = Array.from(new Set(rs.map(function (r) { return r.cancerType; }).filter(Boolean)));
      var orgsList = Array.from(new Set(rs.map(function (r) { return r.assessmentOrg; }).filter(Boolean)));
      var ops = '<div class="xc2-actions-cell">' +
        '<button class="btn btn-ghost btn-xs" data-xc2="regDetail" data-arg="' + E(p.idCard || p.assessmentNo) + '">详情</button>' +
        '</div>';
      return '<tr><td>' + (i + 1) + '</td><td><b>' + E(p.name) + '</b></td>' +
        '<td class="code">' + E(p.idCard) + '</td><td>' + E(p.gender) + '</td>' +
        '<td>' + E(p.age) + '</td><td class="code">' + E(p.phone) + '</td>' +
        '<td>' + E(cancers.join('、')) + '</td><td>' + E(orgsList.join('、')) + '</td>' +
        '<td>' + results.map(badge).join('、') + '</td>' +
        '<td>' + rs.length + ' 次</td><td>' + ops + '</td></tr>';
    }).join('');
    var headers = ['序号', '姓名', '身份证号', '性别', '年龄', '手机号', '参与评估癌种', '问卷评估机构', '评估结果', '评估次数', '操作'];
    var table = rows.length ? '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + tbody + '</tbody></table></div>' : XR2.empty('暂无评估人员，可点击「批量导入」');

    actions += '<button class="btn btn-outline btn-sm" data-xc2="regChart" data-arg="dist">多维度分布</button>' +
      '<button class="btn btn-outline btn-sm" data-xc2="regChart" data-arg="trend">变化趋势</button>';

    var body = XR2.filterBar(fields, F, 'xc2RegFilter', actions) +
      XR2.panel('评估人员清单（' + rows.length + '/' + all.length + '）', table);
    return XR2.page({ id: 'xc2-registration', title: '评估记录', body: body });
  }

  var REG_DIMS = [
    { key: 'region', label: '按地区' },
    { key: 'age', label: '按年龄组' },
    { key: 'gender', label: '按性别' },
    { key: 'cancer', label: '按癌种' }
  ];
  function regPeriodKey(month, gran) {
    if (!month) return '未填';
    if (gran === 'year') return month.slice(0, 4);
    if (gran === 'quarter') return month.slice(0, 4) + '-Q' + (Math.floor((Number(month.slice(5, 7)) - 1) / 3) + 1);
    return month;
  }
  function regMonthOf(p) {
    var t = String(primary(p).assessmentTime || '').trim();
    return /^\d{4}-\d{2}/.test(t) ? t.slice(0, 7) : '';
  }
  function regDimKey(p, dim) {
    if (dim === 'age') return ageGroupOf(primary(p).age);
    if (dim === 'gender') return p.gender || '未填';
    if (dim === 'cancer') {
      var cs = Array.from(new Set(p.records.map(function (r) { return r.cancerType; }).filter(Boolean)));
      return cs.length ? cs.join('、') : '未填';
    }
    return regionOf(primary(p).assessmentOrg);
  }
  function regDimOrder(dim) { return dim === 'age' ? AGE_ORDER : null; }
  function regPct(v) { return (Math.round(v * 1000) / 10).toFixed(1) + '%'; }
  function renderRegDist() {
    var all = people().filter(matched);
    var dim = RG.dim;
    var dimButtons = '<div style="margin-bottom:12px;display:flex;gap:8px;flex-wrap:wrap">' + REG_DIMS.map(function (d) {
      return '<button type="button" class="btn btn-' + (dim === d.key ? 'primary' : 'outline') + ' btn-sm" data-xc2="regDim" data-arg="' + d.key + '">' + d.label + '</button>';
    }).join('') + '</div>';
    var vals = Array.from(new Set(all.map(function (p) { return regDimKey(p, dim); }).filter(Boolean))).sort(function (a, b) { return String(a).localeCompare(String(b), 'zh-CN'); });
    var opts = '<option value="">全部</option>' + vals.map(function (v) {
      return '<option value="' + E(v) + '"' + (String(v) === RG.val ? ' selected' : '') + '>' + E(v) + '</option>';
    }).join('');
    var dimLabel = '按地区';
    REG_DIMS.forEach(function (d) { if (d.key === dim) dimLabel = d.label; });
    var filterBar = '<div class="filter-bar xc2-filter" style="margin-bottom:12px"><div class="form-group"><label>筛选维度值</label>' +
      '<select onchange="xc2RegSet(\'val\',this.value)">' + opts + '</select></div></div>';
    var list = RG.val ? all.filter(function (p) { return String(regDimKey(p, dim)) === RG.val; }) : all;
    var bars = distOf(list, function (p) { return regDimKey(p, dim); }, regDimOrder(dim));
    var chart = XR2.columnChart(bars, { title: '登记人数（' + dimLabel + '）' });
    var table = '<div class="table-wrap" style="margin-top:14px"><table class="data-table"><thead><tr><th>维度</th><th>登记人数</th><th>占比</th></tr></thead><tbody>' +
      bars.map(function (g) {
        var r = list.length ? g.n / list.length : 0;
        return '<tr><td><b>' + E(g.key) + '</b></td><td>' + g.n + '</td><td>' + regPct(r) + ' <span class="xc2-mini-track"><i style="width:' + Math.round(r * 100) + '%"></i></span></td></tr>';
      }).join('') + '</tbody></table></div>';
    return dimButtons + filterBar +
      '<div class="xc2-callout">按身份证号归并居民，当前统计范围为筛选后的 ' + list.length + ' 名居民；地区按问卷评估机构所在区县归并。</div>' +
      '<div class="xc2-chart-cell"><div class="xc2-chart-cell-title">登记人数分布（' + E(dimLabel) + '）</div>' + chart + '</div>' +
      (bars.length ? table : XR2.empty('暂无数据'));
  }
  function renderRegTrend() {
    var all = people().filter(matched);
    var controls = '<div class="filter-bar xc2-filter" style="margin-bottom:12px">' +
      '<div class="form-group"><label>统计粒度</label><select onchange="xc2RegSet(\'gran\',this.value)">' +
      [['month', '按月'], ['quarter', '按季度'], ['year', '按年']].map(function (o) {
        return '<option value="' + o[0] + '"' + (RG.gran === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="form-group"><label>开始月份</label><input type="month" value="' + E(RG.from) + '" onchange="xc2RegSet(\'from\',this.value)"></div>' +
      '<div class="form-group"><label>结束月份</label><input type="month" value="' + E(RG.to) + '" onchange="xc2RegSet(\'to\',this.value)"></div></div>';
    var map = {}, total = 0;
    all.forEach(function (p) {
      var m = regMonthOf(p);
      if (!m) return;
      if (RG.from && m < RG.from) return;
      if (RG.to && m > RG.to) return;
      var k = regPeriodKey(m, RG.gran);
      map[k] = (map[k] || 0) + 1; total++;
    });
    var keys = Object.keys(map).sort();
    if (!keys.length) return controls + XR2.empty('当前筛选范围暂无可用于趋势分析的评估时间数据');
    var series = keys.map(function (k) { return { key: k, n: map[k] }; });
    var maxN = Math.max.apply(null, series.map(function (s) { return s.n; })) || 1;
    var table = '<div class="table-wrap" style="margin-top:14px"><table class="data-table"><thead><tr><th>周期</th><th>登记人数</th><th>占比</th></tr></thead><tbody>' +
      series.map(function (s) {
        var r = total ? s.n / total : 0;
        return '<tr><td><b>' + E(s.key) + '</b></td><td>' + s.n + '</td><td>' + regPct(r) + ' <span class="xc2-mini-track"><i style="width:' + Math.round(s.n / maxN * 100) + '%"></i></span></td></tr>';
      }).join('') + '</tbody></table></div>';
    var granLabel = RG.gran === 'year' ? '按年' : (RG.gran === 'quarter' ? '按季度' : '按月');
    return controls +
      '<div class="xc2-callout">按居民首次问卷评估时间所属月份统计登记人数，支持切换统计粒度与起止月份。</div>' +
      '<div class="xc2-chart-cell"><div class="xc2-chart-cell-title">登记人数变化趋势（' + granLabel + '）</div>' +
      XR2.trendChart(series, { title: '登记人数变化趋势' }) + '</div>' + table;
  }
  function refreshRegChart() {
    var host = document.getElementById('xc2-reg-chart-body');
    if (!host) return;
    host.innerHTML = host.getAttribute('data-reg-kind') === 'trend' ? renderRegTrend() : renderRegDist();
  }
  window.xc2RegSet = function (k, v) {
    RG[k] = v;
    refreshRegChart();
  };
  function openRegChart(kind) {
    if (typeof QCC === 'undefined' || !QCC.modal) return;
    var title = kind === 'trend' ? '登记人数变化趋势' : '登记人数多维度分布';
    QCC.modal({
      title: title, wide: true,
      body: '<div id="xc2-reg-chart-body" data-reg-kind="' + kind + '">' + (kind === 'trend' ? renderRegTrend() : renderRegDist()) + '</div>',
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>'
    });
  }

  function findRecords(key) {
    return XC2.db.records.filter(function (r) { return (r.idCard || r.assessmentNo) === key; });
  }
  function openDetail(key) {
    var rs = findRecords(key);
    if (!rs.length) return;
    var p = rs[0];
    var rows = rs.map(function (r, i) {
      return '<tr><td>' + (i + 1) + '</td><td class="code">' + E(r.assessmentNo) + '</td>' +
        '<td class="code">' + E(XC2.fmtDateTime(r.assessmentTime)) + '</td><td>' + E(r.assessmentOrg) + '</td>' +
        '<td>' + E(r.cancerType) + '</td><td>' + badge(r.assessmentResult) + '</td>' +
        '<td class="code">' + E(XC2.fmtDateTime(r.screeningTime)) + '</td><td>' + E(r.screeningOrg) + '</td></tr>';
    }).join('');
    var body = '<dl class="xc2-kv" style="margin:0 0 14px">' +
      '<dt>姓名</dt><dd>' + E(p.name) + '</dd><dt>性别</dt><dd>' + E(p.gender) + '</dd>' +
      '<dt>年龄</dt><dd>' + E(p.age) + '</dd><dt>身份证号</dt><dd>' + E(p.idCard) + '</dd>' +
      '<dt>手机号</dt><dd>' + E(p.phone) + '</dd></dl>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>序号</th><th>问卷评估编号</th><th>问卷评估时间</th><th>问卷评估机构</th>' +
      '<th>参与评估癌种</th><th>评估结果</th><th>筛查时间</th><th>筛查机构</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    QCC.modal({ title: '人员评估详情 · ' + p.name, wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>' });
  }

  function openForm(existing) {
    var isNew = !existing;
    var d = existing || { name: '', gender: '女', age: '', idCard: '', phone: '', assessmentNo: '',
      assessmentTime: '', assessmentOrg: '', cancerType: '', assessmentResult: '', screeningTime: '',
      screeningOrg: '', lungResult: '', colonoscopyResult: '', colorectalPathology: '' };
    var m = QCC.modal({
      title: isNew ? '新增评估人员' : '编辑评估人员 · ' + d.name, wide: true,
      body: '<div class="xc2-callout">仅可维护对接清单 15 个字段；同一身份证号的多条评估记录请在「高危因素评估明细」逐条编辑。</div>' +
        '<div class="xc2-form-grid">' +
        '<div><label class="req">姓名</label><input id="xc2r-name" value="' + E(d.name) + '"></div>' +
        '<div><label>性别</label><select id="xc2r-gender"><option' + (d.gender === '女' ? ' selected' : '') + '>女</option><option' + (d.gender === '男' ? ' selected' : '') + '>男</option></select></div>' +
        '<div><label>年龄</label><input id="xc2r-age" type="number" min="0" max="130" value="' + E(d.age) + '" placeholder="留空按身份证推算"></div>' +
        '<div><label class="req">身份证号</label><input id="xc2r-idcard" value="' + E(d.idCard) + '"' + (isNew ? '' : ' readonly') + '></div>' +
        '<div><label>手机号</label><input id="xc2r-phone" value="' + E(d.phone) + '"></div>' +
        '</div>',
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc2r-save">保存</button>'
    });
    m.el.querySelector('#xc2r-save').addEventListener('click', function () {
      var name = m.el.querySelector('#xc2r-name').value.trim();
      var idCard = m.el.querySelector('#xc2r-idcard').value.trim();
      if (!name || !idCard) { toast('姓名和身份证号为必填项', 'error'); return; }
      if (isNew) {
        var rec = { name: name, idCard: idCard, gender: m.el.querySelector('#xc2r-gender').value,
          age: m.el.querySelector('#xc2r-age').value.trim(), phone: m.el.querySelector('#xc2r-phone').value.trim(),
          assessmentNo: XC2.nextSeqNo('Q' + new Date().getFullYear(), 6),
          assessmentResult: '非高危' };
        XC2.upsertRecord(XC2.normalizeRec(rec, XC2.db.records.length));
        toast('已新增评估人员');
      } else {
        rs.forEach(function (x) {
          x.name = name; x.gender = m.el.querySelector('#xc2r-gender').value;
          x.age = m.el.querySelector('#xc2r-age').value.trim() || XC2.ageFromIdCard(idCard) || '';
          x.phone = m.el.querySelector('#xc2r-phone').value.trim();
          XC2.upsertRecord(x);
        });
        toast('已保存：' + name);
      }
      m.close();
      XR2.rerender();
    });
  }

  /* ---------------- 批量导入（CSV 模板下载 + 解析写入） ---------------- */
  var IMPORT_HEADERS = XC2.FIELDS.map(function (f) { return f.label; });
  function openBatchImport() {
    var body = '<div class="xc2-callout">CSV 首行需含表头（支持 15 字段模板及常见别名，列顺序不限）；「姓名」「身份证号」必填，缺失的行会跳过。按「问卷评估编号」去重：同编号覆盖，新编号追加。</div>' +
      '<div class="xc2-form-grid"><div class="full"><label>选择 CSV 文件</label><input type="file" id="xc2r-import-input" accept=".csv,text/csv"></div>' +
      '<div class="full"><label>或粘贴 CSV 内容</label><textarea id="xc2r-import-paste" style="min-height:100px" placeholder="姓名,性别,年龄,身份证号,手机号,问卷评估编号,…"></textarea></div></div>' +
      '<div id="xc2r-import-preview" class="xc2-muted" style="font-size:12.5px;margin-top:6px">尚未选择文件</div>';
    var m = QCC.modal({
      title: '批量导入登记数据', wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button class="btn btn-outline" id="xc2r-import-template">下载CSV模板</button>' +
        '<button class="btn btn-primary" id="xc2r-import-go" disabled>开始导入</button>'
    });
    var fileInput = m.el.querySelector('#xc2r-import-input');
    var paste = m.el.querySelector('#xc2r-import-paste');
    var preview = m.el.querySelector('#xc2r-import-preview');
    var goBtn = m.el.querySelector('#xc2r-import-go');
    m.el.querySelector('#xc2r-import-template').addEventListener('click', function () {
      XC2.toCsv('居民登记批量导入模板.csv', IMPORT_HEADERS, []);
      toast('已下载空白模板，请按模板表头填好数据后再选择导入');
    });
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      goBtn.disabled = true;
      if (!file) { preview.textContent = '尚未选择文件'; return; }
      var reader = new FileReader();
      reader.onload = function () {
        paste.value = String(reader.result || '');
        preview.textContent = '已读取文件：' + file.name + '（' + paste.value.length + ' 字符），点击「开始导入」确认';
        goBtn.disabled = false;
      };
      reader.readAsText(file, 'utf-8');
    });
    paste.addEventListener('input', function () {
      preview.textContent = '内容已修改，点击「开始导入」解析并写入';
      goBtn.disabled = false;
    });
    goBtn.addEventListener('click', function () {
      var table = XC2.parseCsv(paste.value);
      if (table.length < 2) { toast('CSV 内容为空或缺少数据行', 'error'); return; }
      var det = XC2.detectColumns(table[0]);
      if (det.map.name == null || det.map.idCard == null) {
        preview.textContent = '表头缺少「姓名」或「身份证号」列，请核对模板后重新选择文件';
        toast('表头缺少「姓名」或「身份证号」列', 'error'); return;
      }
      var rows = table.slice(1);
      var ok = 0, skipped = 0;
      rows.forEach(function (line) {
        if (!line || !line.some(function (c) { return String(c || '').trim(); })) { skipped++; return; }
        var raw = {};
        XC2.FIELDS.forEach(function (f) { raw[f.key] = det.map[f.key] != null ? line[det.map[f.key]] : ''; });
        if (!String(raw.name || '').trim() || !String(raw.idCard || '').trim()) { skipped++; return; }
        if (!String(raw.assessmentNo || '').trim()) raw.assessmentNo = XC2.nextSeqNo('ASSESS-', 5);
        var rec = XC2.normalizeRec(raw, XC2.db.records.length);
        XC2.upsertRecord(rec);
        if (typeof window.xc2ExamReset === 'function') {
          try { window.xc2ExamReset(rec.assessmentNo); } catch (e) {}
        }
        ok++;
      });
      toast('批量导入完成：写入 ' + ok + ' 条，跳过空行/缺必填 ' + skipped + ' 条');
      m.close();
      XR2.rerender();
    });
    preview.textContent = '可下载 CSV 模板，或选择文件 / 粘贴内容后点击「开始导入」';
  }

  var A = XR2.actions;
  A.regDetail = function (key) { openDetail(key); };
  A.regCreate = function () { openForm(null); };
  A.regEdit = function (key) {
    var rs = findRecords(key);
    if (rs.length) openForm(rs[0]);
  };
  A.regImport = function () { openBatchImport(); };
  A.regChart = function (kind) { openRegChart(kind === 'trend' ? 'trend' : 'dist'); };
  A.regDim = function (dim) {
    if (!REG_DIMS.some(function (d) { return d.key === dim; })) return;
    RG.dim = dim;
    RG.val = '';
    refreshRegChart();
  };
  A.regExport = function () {
    var list = people().filter(matched), keys = [];
    list.forEach(function (p) { p.records.forEach(function (r) { keys.push(r); }); });
    XC2.toCsv('筛查项目与居民登记.csv', XC2.FIELDS.map(function (f) { return f.label; }),
      keys.map(function (r) { return XC2.FIELDS.map(function (f) { return r[f.key] || ''; }); }));
    toast('已导出 ' + list.length + ' 人');
  };

  XR2.register('xc2-registration', renderList);
})();
