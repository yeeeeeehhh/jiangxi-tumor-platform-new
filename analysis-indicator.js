/* analysis-indicator.js — 数据中心 ▸ 统计指标管理
 *
 * 四个页签（菜单入口 analysis-indicator）：
 *   指标字典  指标编码 / 名称 / 公式 / 单位 / 归属部门 / 分类 / 状态，可增改停删
 *   计算结果  指标 × 地区 × 年度 的计算值，重算追加版本，记录更新人与时间
 *   数据与版本 数据源快照，结果记录挂 snapshotId，可查每条快照关联了多少结果
 *   开放接口  对外查询接口目录，可按当前口径试调返回 JSON
 *
 * 数据来源（不另造数）：
 *   元数据 = window.DKH_DATA.kpi（指标总表，65 项，含名称/口径/单位/来源）
 *   计算值 = window.CKData.agg（数据中心地市基线 + 派生口径，11 市 / 6 年 / 15 部位）
 * 存储：
 *   jx.analysis.indicator.dict.v1 / .result.v1 / .snapshot.v1
 */
(function () {
  'use strict';
  if (window.__DA_IND__) return;
  window.__DA_IND__ = true;

  var PAGE = 'analysis-indicator';
  var K_DICT = 'jx.analysis.indicator.dict.v1';
  var K_RES = 'jx.analysis.indicator.result.v1';
  var K_SNAP = 'jx.analysis.indicator.snapshot.v1';

  var state = { tab: 'dict', kw: '', cat: '', resInd: '', resRegion: '360000', resYear: '', apiIdx: 0, edit: null, hist: null };

  /* ==================== 工具 ==================== */
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad3(n) { n = String(n); while (n.length < 3) n = '0' + n; return n; }
  function now() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function dateStamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }
  function who() {
    var el = document.getElementById('currentUserName');
    return (el && String(el.textContent).trim()) || '当前用户';
  }
  function say(m, t) { if (typeof window.toast === 'function') window.toast(m, t || 'success'); }
  function lsLoad(k) { try { var a = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function lsSave(k, a) { try { localStorage.setItem(k, JSON.stringify(a)); } catch (e) { } }
  function val(id) { var el = document.getElementById(id); return el ? String(el.value == null ? '' : el.value) : ''; }

  /* ==================== 数据源（惰性读取） ==================== */
  /* DKH_DATA / CKData 都在本文件之后加载，故用取值函数，不能在加载时快照。 */
  function DKH() { return window.DKH_DATA || {}; }
  function CK() { return window.CKData || null; }

  function years() {
    var c = CK();
    if (c && c.YEARS && c.YEARS.length) return c.YEARS.slice().sort(function (a, b) { return b - a; });
    var n = new Date().getFullYear(), a = [];
    for (var i = n - 5; i <= n; i++) a.push(i);
    return a.sort(function (x, y) { return y - x; });
  }
  function curYear() { return years()[0]; }

  /* 部门归属：按指标总表七大类映射 */
  var DEPT = {
    A: '省肿瘤登记中心', B: '省肿瘤登记中心', C: '省卫健委医政处',
    D: '省肿瘤登记中心', E: '省卫健委医政处', F: '省肿瘤登记中心', G: '省卫健委财务处'
  };

  /* 可参与计算的指标：名称与 CKData 派生字段一一对应 */
  var CALC = {
    inc_cases: { f: function (r) { return r.cases; }, fmt: 'int' },
    inc_rate: { f: function (r) { return r.crude; }, fmt: 'f1' },
    inc_asr: { f: function (r) { return r.asr; }, fmt: 'f1' },
    death_cases: { f: function (r) { return r.deaths; }, fmt: 'int' },
    death_rate: { f: function (r) { return r.crudeD; }, fmt: 'f1' },
    death_asr: { f: function (r) { return r.asrD; }, fmt: 'f1' },
    mi: { f: function (r) { return r.mi; }, fmt: 'f2' },
    mv: { f: function (r) { return r.mv; }, fmt: 'f1' },
    dco: { f: function (r) { return r.dco; }, fmt: 'f1' },
    ub: { f: function (r) { return r.ub; }, fmt: 'f1' },
    fu: { f: function (r) { return r.fu; }, fmt: 'f1' },
    dup: { f: function (r) { return r.dup; }, fmt: 'f1' },
    nccr: { f: function (r) { return r.nccr; }, fmt: 'f1' }
  };
  function calcKeyOf(n) {
    if (/发病率（粗）/.test(n)) return 'inc_rate';
    if (/发病率（中标/.test(n)) return 'inc_asr';
    if (/死亡率（粗）/.test(n)) return 'death_rate';
    if (/死亡率（中标/.test(n)) return 'death_asr';
    if (/M\/I/.test(n)) return 'mi';
    if (/MV%/.test(n)) return 'mv';
    if (/DCO/.test(n)) return 'dco';
    if (/(^|　)UB|UB 占比/.test(n)) return 'ub';
    if (/重复报告率|重卡率/.test(n)) return 'dup';
    if (/上报率/.test(n)) return 'nccr';
    if (/随访完成率/.test(n)) return 'fu';
    return '';
  }
  function fmtVal(v, fmt, unit) {
    if (v == null || !isFinite(v)) return '—';
    var n;
    if (fmt === 'int') n = Math.round(v).toLocaleString('zh-CN');
    else if (fmt === 'f2') n = (Math.round(v * 100) / 100).toFixed(2);
    else n = (Math.round(v * 10) / 10).toFixed(1);
    if (unit === '%') return n + '%';
    if (unit) return n + unit;
    return n;
  }

  /* ==================== 字典 ==================== */
  function seedDict() {
    var out = [], seen = {};
    function push(o) {
      if (!o.name || seen[o.name]) return;
      seen[o.name] = 1;
      o.status = '启用';
      out.push(o);
    }
    push({ code: 'IND-C01', name: '新发病例数', formula: '统计期内新发报告卡例数', unit: '例', dept: '省肿瘤登记中心', cat: '数据汇总', calc: 'inc_cases' });
    push({ code: 'IND-C02', name: '死亡病例数', formula: '统计期内肿瘤死亡例数', unit: '例', dept: '省肿瘤登记中心', cat: '数据汇总', calc: 'death_cases' });
    (DKH().kpi || []).forEach(function (k, i) {
      var cat = k.g || '';
      push({
        code: 'IND-' + pad2(i + 1), name: k.n, formula: k.f || '', unit: k.u || '',
        dept: DEPT[(cat || '').charAt(0)] || '省肿瘤登记中心', cat: cat, calc: calcKeyOf(k.n)
      });
    });
    return out;
  }
  function dict() {
    var d = lsLoad(K_DICT);
    /* 指标总表可能晚于本文件加载：若先前只落下了内置两条，等 DKH 就绪后重建一次 */
    if (d.length < 5 && (DKH().kpi || []).length > 5) d = [];
    if (!d.length) { d = seedDict(); lsSave(K_DICT, d); }
    return d;
  }
  function dictOf(code) {
    var d = dict();
    for (var i = 0; i < d.length; i++) if (d[i].code === code) return d[i];
    return null;
  }

  /* ==================== 结果 ==================== */
  function results() { return lsLoad(K_RES); }
  function regionName(code) {
    if (!code || code === '360000') return '全省';
    var c = CK();
    var m = c && c.META[code];
    return m ? (m.f || m.n) : code;
  }
  function regions() {
    var c = CK(), out = [{ c: '360000', n: '全省' }];
    (c && c.CODES ? c.CODES : []).forEach(function (code) {
      out.push({ c: code, n: regionName(code) });
    });
    return out;
  }
  function compute(indCode, regionCode, year) {
    var it = dictOf(indCode), c = CK();
    if (!it || !it.calc || !CALC[it.calc] || !c) return null;
    var codes = (!regionCode || regionCode === '360000') ? c.CODES : [regionCode];
    var rec = c.agg(codes, Number(year));
    var v = CALC[it.calc].f(rec);
    if (v == null || !isFinite(v)) return null;
    return { value: v, fmt: CALC[it.calc].fmt, unit: it.unit };
  }

  /* ==================== 快照 ==================== */
  function seedSnaps() {
    var meta = DKH().meta || {}, y = meta.statYear || curYear(), at = (meta.asof || (y + '-12-31')) + ' 00:00:00';
    return [
      { id: 'DV-' + y + '-N1', source: '肿瘤登记库', year: y, records: meta.cases || 0, at: at },
      { id: 'DV-' + y + '-N2', source: '死因监测库', year: y, records: meta.deaths || 0, at: at },
      { id: 'DV-' + y + '-N3', source: '人口基数库', year: y, records: Math.round((meta.pop || 0) * 10000), at: at }
    ];
  }
  function snaps() {
    var s = lsLoad(K_SNAP);
    if (!s.length) { s = seedSnaps(); lsSave(K_SNAP, s); }
    return s;
  }
  function snapFor(calc, year) {
    var src = /^death_/.test(calc) ? '死因监测库' : '肿瘤登记库';
    var list = snaps(), hit = null;
    list.forEach(function (s) { if (s.source === src && s.year === Number(year)) hit = s; });
    if (!hit) list.forEach(function (s) { if (s.source === src) hit = s; });
    return hit ? hit.id : '';
  }
  function snapLinks(id) {
    return results().filter(function (r) { return r.snapshotId === id; }).length;
  }

  /* ==================== 样式 ==================== */
  function styles() {
    if (document.getElementById('indStyles')) return;
    var st = document.createElement('style');
    st.id = 'indStyles';
    st.textContent = [
      '#pageContainer .ind-wrap{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:16px 18px}',
      '#pageContainer .ind-tabs{display:flex;gap:2px;border-bottom:1px solid #e6ebf2;margin-bottom:14px}',
      '#pageContainer .ind-tab{padding:9px 16px;font-size:13px;color:#475569;cursor:pointer;border-bottom:2px solid transparent;background:none;border-top:0;border-left:0;border-right:0}',
      '#pageContainer .ind-tab:hover{color:#1d4ed8}',
      '#pageContainer .ind-tab.active{color:#1d4ed8;border-bottom-color:#1d4ed8;font-weight:600}',
      '#pageContainer .ind-bar{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px}',
      '#pageContainer .ind-field{display:flex;flex-direction:column;gap:4px}',
      '#pageContainer .ind-field label{font-size:12px;color:#64748b}',
      '#pageContainer .ind-field select,#pageContainer .ind-field input{height:32px;padding:0 8px;border:1px solid #d6dee8;border-radius:4px;font-size:13px;color:#1f2937;background:#fff;min-width:128px}',
      '#pageContainer .ind-table{width:100%;border-collapse:collapse;font-size:13px}',
      '#pageContainer .ind-table th,#pageContainer .ind-table td{border-bottom:1px solid #e6ebf2;padding:8px 10px;text-align:left;vertical-align:top}',
      '#pageContainer .ind-table th{background:#f7f9fc;color:#475569;font-weight:600;font-size:12px;white-space:nowrap}',
      '#pageContainer .ind-table th.num{text-align:right}',
      '#pageContainer .ind-table td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '#pageContainer .ind-table td.ops{white-space:nowrap}',
      '#pageContainer .ind-table tr:hover td{background:#fafcff}',
      '#pageContainer .ind-empty{padding:28px 10px;text-align:center;color:#94a3b8;font-size:13px}',
      '#pageContainer .ind-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:10010;display:flex;align-items:center;justify-content:center}',
      '#pageContainer .ind-dialog{background:#fff;border-radius:8px;width:560px;max-width:92vw;max-height:86vh;overflow:auto;box-shadow:0 20px 50px rgba(0,0,0,.25)}',
      '#pageContainer .ind-dh{padding:14px 18px;border-bottom:1px solid #e6ebf2;font-weight:600;font-size:14px;display:flex;justify-content:space-between;align-items:center}',
      '#pageContainer .ind-db{padding:16px 18px;display:grid;grid-template-columns:1fr 1fr;gap:12px}',
      '#pageContainer .ind-db .full{grid-column:1/-1}',
      '#pageContainer .ind-df{padding:12px 18px;border-top:1px solid #e6ebf2;display:flex;justify-content:flex-end;gap:8px}',
      '#pageContainer .ind-pre{margin:0;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:12px;line-height:1.6;max-height:320px;overflow:auto;white-space:pre-wrap;word-break:break-all}',
      '#pageContainer .ind-hint{font-size:12px;color:#64748b;margin:6px 0 0}',
      '#pageContainer .ind-field label .req{color:#dc2626;margin-left:2px}',
      '#pageContainer .ind-tokens{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
      '#pageContainer .ind-tok-h{font-size:12px;color:#94a3b8;padding:3px 2px}',
      '#pageContainer .ind-tok{border:1px solid #d6dee8;background:#fff;border-radius:4px;padding:3px 8px;font-size:12px;color:#334155;cursor:pointer;line-height:1.4}',
      '#pageContainer .ind-tok:hover{border-color:#3b82f6;color:#1d4ed8;background:#f5f9ff}'
    ].join('');
    document.head.appendChild(st);
  }

  /* ==================== 字典页 ==================== */
  function dictTab() {
    var all = dict();
    var cats = [];
    all.forEach(function (x) { if (x.cat && cats.indexOf(x.cat) < 0) cats.push(x.cat); });
    var kw = (state.kw || '').trim();
    var list = all.filter(function (x) {
      if (state.cat && x.cat !== state.cat) return false;
      if (!kw) return true;
      return (x.code + x.name + (x.formula || '') + (x.dept || '')).indexOf(kw) >= 0;
    });
    var rows = list.map(function (x, i) {
      var act = x.status === '启用'
        ? '<button class="btn btn-outline btn-sm" onclick="DAInd.toggleDict(\'' + esc(x.code) + '\')">停用</button>'
        : '<button class="btn btn-outline btn-sm" onclick="DAInd.toggleDict(\'' + esc(x.code) + '\')">启用</button>';
      return '<tr>' +
        '<td>' + esc(x.code) + '</td>' +
        '<td>' + esc(x.name) + '</td>' +
        '<td>' + esc(x.formula || '—') + '</td>' +
        '<td>' + esc(x.unit || '—') + '</td>' +
        '<td>' + esc(x.dept || '—') + '</td>' +
        '<td>' + esc(x.cat || '—') + '</td>' +
        '<td>' + esc(x.status) + '</td>' +
        '<td class="ops"><button class="btn btn-outline btn-sm" onclick="DAInd.editDict(\'' + esc(x.code) + '\')">编辑</button> ' + act +
        ' <button class="btn btn-ghost btn-sm" onclick="DAInd.delDict(\'' + esc(x.code) + '\')">删除</button></td>' +
        '</tr>';
    }).join('');

    return '<div class="ind-bar">' +
      '<div class="ind-field"><label>分类</label><select onchange="DAInd.setCat(\'cat\',this.value)">' +
      '<option value="">全部</option>' + cats.map(function (c) {
        return '<option value="' + esc(c) + '"' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="ind-field"><label>检索</label><input value="' + esc(state.kw) + '" placeholder="编码 / 名称 / 公式" oninput="DAInd.setKw(this.value)"></div>' +
      '<div style="flex:1"></div>' +
      '<button class="btn btn-primary btn-sm" onclick="DAInd.editDict(\'\')">新增指标</button>' +
      '</div>' +
      (rows ? '<table class="ind-table"><thead><tr><th>编码</th><th>名称</th><th>公式</th><th>单位</th><th>归属部门</th><th>分类</th><th>状态</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<div class="ind-empty">无匹配指标</div>');
  }

  /* ==================== 结果页 ==================== */
  function resTab() {
    if (!state.resYear) state.resYear = String(curYear());
    var calced = dict().filter(function (x) { return x.calc && x.status === '启用'; });
    if (!state.resInd && calced.length) state.resInd = calced[0].code;
    var yrs = years();
    var list = results().slice().sort(function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); });

    var rows = list.map(function (r) {
      return '<tr>' +
        '<td>' + esc(r.indName) + '</td>' +
        '<td>' + esc(r.regionName) + '</td>' +
        '<td class="num">' + r.year + '</td>' +
        '<td class="num"><b>' + fmtVal(r.value, r.fmt, r.unit) + '</b></td>' +
        '<td>' + esc(r.snapshotId || '—') + '</td>' +
        '<td class="num">v' + (r.version || 1) + '</td>' +
        '<td>' + esc(r.updatedBy || '—') + '</td>' +
        '<td>' + esc(r.updatedAt || '—') + '</td>' +
        '<td class="ops"><button class="btn btn-outline btn-sm" onclick="DAInd.recalc(\'' + esc(r.key) + '\')">重算</button> ' +
        '<button class="btn btn-ghost btn-sm" onclick="DAInd.showHistory(\'' + esc(r.key) + '\')">历史</button></td>' +
        '</tr>';
    }).join('');

    return '<div class="ind-bar">' +
      '<div class="ind-field"><label>指标</label><select onchange="DAInd.setRes(\'resInd\',this.value)">' +
      calced.map(function (x) {
        return '<option value="' + esc(x.code) + '"' + (state.resInd === x.code ? ' selected' : '') + '>' + esc(x.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="ind-field"><label>地区</label><select onchange="DAInd.setRes(\'resRegion\',this.value)">' +
      regions().map(function (r) {
        return '<option value="' + r.c + '"' + (state.resRegion === r.c ? ' selected' : '') + '>' + esc(r.n) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="ind-field"><label>年度</label><select onchange="DAInd.setRes(\'resYear\',this.value)">' +
      yrs.map(function (y) {
        return '<option value="' + y + '"' + (String(state.resYear) === String(y) ? ' selected' : '') + '>' + y + '</option>';
      }).join('') + '</select></div>' +
      '<button class="btn btn-primary btn-sm" onclick="DAInd.runCalc()">执行计算</button>' +
      '</div>' +
      (rows ? '<table class="ind-table"><thead><tr><th>指标</th><th>地区</th><th class="num">年度</th><th class="num">结果</th><th>数据版本</th><th class="num">版本</th><th>更新人</th><th>更新时间</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<div class="ind-empty">暂无计算结果</div>');
  }

  /* ==================== 数据与版本页 ==================== */
  function snapTab() {
    var list = snaps().slice().sort(function (a, b) { return (b.at || '').localeCompare(a.at || ''); });
    var rows = list.map(function (s) {
      return '<tr>' +
        '<td>' + esc(s.id) + '</td>' +
        '<td>' + esc(s.source) + '</td>' +
        '<td class="num">' + s.year + '</td>' +
        '<td class="num">' + Number(s.records || 0).toLocaleString('zh-CN') + '</td>' +
        '<td>' + esc(s.at) + '</td>' +
        '<td class="num">' + snapLinks(s.id) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="ind-bar"><button class="btn btn-primary btn-sm" onclick="DAInd.newSnap()">生成快照</button></div>' +
      (rows ? '<table class="ind-table"><thead><tr><th>快照ID</th><th>来源</th><th class="num">数据年度</th><th class="num">记录数</th><th>生成时间</th><th class="num">关联结果</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<div class="ind-empty">暂无快照</div>');
  }

  /* ==================== 开放接口页 ==================== */
  var APIS = [
    { m: 'GET', p: '/api/indicator/dict', d: '指标字典查询', auth: '令牌', params: 'code?, cat?, status?' },
    { m: 'GET', p: '/api/indicator/values', d: '指标值查询', auth: '令牌', params: 'ind, region, year' },
    { m: 'GET', p: '/api/indicator/results', d: '计算结果与版本查询', auth: '令牌', params: 'ind?, region?, year?' }
  ];
  function apiPayload(i) {
    if (i === 0) {
      return { total: dict().length, items: dict().slice(0, 3).map(function (x) {
        return { code: x.code, name: x.name, formula: x.formula, unit: x.unit, dept: x.dept, status: x.status };
      }) };
    }
    if (i === 1) {
      var it = dictOf(state.resInd) || dict()[0];
      var r = compute(it.code, state.resRegion, state.resYear || curYear());
      return {
        ind: it.code, name: it.name, region: regionName(state.resRegion), year: Number(state.resYear || curYear()),
        value: r ? r.value : null, unit: it.unit, snapshotId: it.calc ? snapFor(it.calc, state.resYear || curYear()) : ''
      };
    }
    var rs = results().slice(0, 3).map(function (x) {
      return { ind: x.indCode, region: x.regionName, year: x.year, value: x.value, version: x.version, updatedBy: x.updatedBy, updatedAt: x.updatedAt, snapshotId: x.snapshotId };
    });
    return { total: results().length, items: rs };
  }
  function apiTab() {
    var rows = APIS.map(function (a, i) {
      return '<tr style="cursor:pointer' + (state.apiIdx === i ? ';background:#f5f9ff' : '') + '" onclick="DAInd.pickApi(' + i + ')">' +
        '<td>' + a.m + '</td><td>' + esc(a.p) + '</td><td>' + esc(a.d) + '</td><td>' + esc(a.params) + '</td><td>' + a.auth + '</td></tr>';
    }).join('');
    var i = state.apiIdx || 0, body = JSON.stringify(apiPayload(i), null, 2);
    return '<table class="ind-table"><thead><tr><th>方法</th><th>路径</th><th>用途</th><th>参数</th><th>鉴权</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="ind-bar" style="margin-top:14px;justify-content:flex-end">' +
      '<button class="btn btn-outline btn-sm" onclick="DAInd.tryApi()">试调</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="DAInd.copyApi()">复制</button></div>' +
      '<pre class="ind-pre" id="indApiOut">' + esc(body) + '</pre>';
  }

  /* ==================== 渲染 ==================== */
  var TABS = [['dict', '指标字典'], ['res', '计算结果'], ['snap', '数据与版本'], ['api', '开放接口']];
  function render() {
    styles();
    dict(); snaps(); /* 惰性初始化 */
    var tab = state.tab || 'dict';
    var body = tab === 'res' ? resTab() : tab === 'snap' ? snapTab() : tab === 'api' ? apiTab() : dictTab();
    var html = '<div class="ind-wrap"><div class="ind-tabs">' +
      TABS.map(function (t) {
        return '<button class="ind-tab' + (tab === t[0] ? ' active' : '') + '" onclick="DAInd.tab(\'' + t[0] + '\')">' + t[1] + '</button>';
      }).join('') + '</div>' + body + '</div>';
    html += modalHtml();
    return html;
  }

  /* 公式变量与运算符（与登记口径的真实字段同名） */
  var F_VARS = ['新发例数', '死亡例数', '常住人口', '报告卡数', '病理确诊例数', '应随访例数'];
  var F_OPS = [['÷', ' ÷ '], ['×', ' × '], ['−', ' − '], ['(', '('], [')', ')'], ['×10万', ' × 10 万'], ['×100%', ' × 100%']];
  function jsStr(s) { return "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }
  function tokensHtml() {
    var out = '<span class="ind-tok-h">变量</span>';
    F_VARS.forEach(function (v) {
      out += '<button type="button" class="ind-tok" onclick="DAInd.insFormula(' + jsStr(v) + ')">' + esc(v) + '</button>';
    });
    out += '<span class="ind-tok-h">符号</span>';
    F_OPS.forEach(function (o) {
      out += '<button type="button" class="ind-tok" onclick="DAInd.insFormula(' + jsStr(o[1]) + ')">' + esc(o[0]) + '</button>';
    });
    return '<div class="ind-tokens">' + out + '</div>';
  }

  function modalHtml() {
    if (!state.edit) return '';
    var e = state.edit;
    var isNew = !e._code;
    return '<div class="ind-mask" onclick="if(event.target===this)DAInd.closeModal()"><div class="ind-dialog">' +
      '<div class="ind-dh"><span>' + (isNew ? '新增指标' : '编辑指标') + '</span><span style="cursor:pointer;color:#94a3b8" onclick="DAInd.closeModal()">×</span></div>' +
      '<div class="ind-db">' +
      '<div class="ind-field"><label>编码<span class="req">*</span></label><input id="indCode" value="' + esc(e.code) + '"></div>' +
      '<div class="ind-field"><label>单位</label><input id="indUnit" value="' + esc(e.unit) + '" placeholder="% / /10万 / 例"></div>' +
      '<div class="ind-field full"><label>名称<span class="req">*</span></label><input id="indName" value="' + esc(e.name) + '"></div>' +
      '<div class="ind-field full"><label>公式<span class="req">*</span></label><input id="indFormula" value="' + esc(e.formula) + '">' + tokensHtml() + '</div>' +
      '<div class="ind-field"><label>归属部门<span class="req">*</span></label><input id="indDept" value="' + esc(e.dept) + '"></div>' +
      '<div class="ind-field"><label>分类</label><input id="indCat" value="' + esc(e.cat) + '"></div>' +
      '</div>' +
      '<div class="ind-df"><button class="btn btn-ghost btn-sm" onclick="DAInd.closeModal()">取消</button>' +
      '<button class="btn btn-primary btn-sm" onclick="DAInd.saveDict()">保存</button></div>' +
      '</div></div>';
  }

  function historyHtml() {
    if (!state.hist) return '';
    var r = state.hist, hs = (r.history || []).slice().reverse();
    var rows = hs.map(function (h, i) {
      return '<tr><td class="num">v' + h.version + '</td><td class="num">' + fmtVal(h.value, r.fmt, r.unit) + '</td><td>' + esc(h.by || '—') + '</td><td>' + esc(h.at || '—') + '</td><td>' + esc(h.snapshotId || '—') + '</td></tr>';
    }).join('');
    return '<div class="ind-mask" onclick="if(event.target===this)DAInd.closeHistory()"><div class="ind-dialog">' +
      '<div class="ind-dh"><span>' + esc(r.indName) + ' · ' + esc(r.regionName) + ' · ' + r.year + '</span><span style="cursor:pointer;color:#94a3b8" onclick="DAInd.closeHistory()">×</span></div>' +
      '<div class="ind-db" style="grid-template-columns:1fr">' +
      (rows ? '<table class="ind-table"><thead><tr><th>版本</th><th>结果</th><th>更新人</th><th>更新时间</th><th>数据版本</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<div class="ind-empty">暂无历史版本</div>') +
      '</div></div></div>';
  }

  /* ==================== 交互 ==================== */
  function refresh() {
    if (typeof window.renderPage === 'function') window.renderPage(PAGE);
    else {
      var box = document.getElementById('pageContainer');
      if (box) box.innerHTML = render();
    }
  }

  window.DAInd = {
    render: render,

    tab: function (t) { state.tab = t; refresh(); },
    setKw: function (v) { state.kw = v; refresh(); },
    setCat: function (k, v) { state[k] = v; refresh(); },
    setRes: function (k, v) { state[k] = v; refresh(); },

    /* 字典增改停删 */
    editDict: function (code) {
      var it = code ? dictOf(code) : { code: '', name: '', formula: '', unit: '', dept: '省肿瘤登记中心', cat: '', calc: '' };
      if (!it) return say('指标不存在', 'error');
      state.edit = { _code: code || '', code: it.code, name: it.name, formula: it.formula || '', unit: it.unit || '', dept: it.dept || '', cat: it.cat || '' };
      refresh();
    },
    closeModal: function () { state.edit = null; refresh(); },
    saveDict: function () {
      var e = state.edit;
      if (!e) return;
      var code = val('indCode').trim(), name = val('indName').trim();
      var formula = val('indFormula').trim(), dept = val('indDept').trim();
      if (!code || !name) return say('编码、名称必填', 'error');
      if (!formula) return say('公式必填', 'error');
      if (!dept) return say('归属部门必填', 'error');
      var all = dict();
      for (var i = 0; i < all.length; i++) {
        if (all[i].code === code && all[i].code !== e._code) return say('编码已存在', 'error');
      }
      if (e._code) {
        var hit = dictOf(e._code);
        if (!hit) return say('指标不存在', 'error');
        hit.code = code;
        hit.name = name;
        hit.formula = formula;
        hit.unit = val('indUnit').trim();
        hit.dept = dept;
        hit.cat = val('indCat').trim();
        hit.calc = calcKeyOf(name);
      } else {
        all.push({
          code: code, name: name, formula: formula,
          unit: val('indUnit').trim(), dept: dept, cat: val('indCat').trim(),
          calc: calcKeyOf(name), status: '启用'
        });
      }
      lsSave(K_DICT, all);
      state.edit = null;
      say('已保存');
      refresh();
    },
    /* 公式拼接：在光标处插入变量或运算符 */
    insFormula: function (t) {
      var el = document.getElementById('indFormula');
      if (!el) return;
      var s = el.selectionStart == null ? el.value.length : el.selectionStart;
      var e2 = el.selectionEnd == null ? s : el.selectionEnd;
      var v = el.value;
      el.value = v.slice(0, s) + t + v.slice(e2);
      var pos = s + String(t).length;
      el.focus();
      try { el.setSelectionRange(pos, pos); } catch (err) { }
    },
    toggleDict: function (code) {
      var all = dict(), hit = dictOf(code);
      if (!hit) return;
      hit.status = hit.status === '启用' ? '停用' : '启用';
      lsSave(K_DICT, all);
      refresh();
    },
    delDict: function (code) {
      var run = function () {
        var all = dict().filter(function (x) { return x.code !== code; });
        lsSave(K_DICT, all);
        say('已删除');
        refresh();
      };
      if (typeof window.showConfirm === 'function') window.showConfirm('删除指标', '删除后该指标不再出现在计算结果与接口中。', run);
      else if (window.confirm('确认删除该指标？')) run();
    },

    /* 计算与重算 */
    runCalc: function () {
      var t0 = Date.now();
      var it = dictOf(state.resInd);
      if (!it) return say('请选择指标', 'error');
      if (!it.calc) return say('该指标未接入计算', 'error');
      var year = Number(state.resYear || curYear());
      var r = compute(it.code, state.resRegion, year);
      if (!r) return say('计算失败', 'error');
      var list = results(), key = it.code + '#' + state.resRegion + '#' + year, hit = null;
      list.forEach(function (x) { if (x.key === key) hit = x; });
      var snap = snapFor(it.calc, year);
      if (hit) {
        hit.history = hit.history || [];
        hit.history.push({ version: hit.version, value: hit.value, by: hit.updatedBy, at: hit.updatedAt, snapshotId: hit.snapshotId });
        hit.value = r.value;
        hit.version = (hit.version || 1) + 1;
        hit.updatedBy = who();
        hit.updatedAt = now();
        hit.snapshotId = snap;
        hit.fmt = r.fmt;
        hit.unit = r.unit;
        say('已重算 v' + hit.version);
      } else {
        list.push({
          key: key, indCode: it.code, indName: it.name, regionCode: state.resRegion, regionName: regionName(state.resRegion),
          year: year, value: r.value, unit: r.unit, fmt: r.fmt, snapshotId: snap,
          version: 1, updatedBy: who(), updatedAt: now(), history: []
        });
        say('已计算');
      }
      lsSave(K_RES, list);
      /* 查询操作日志：指标计算＝一次查询动作，L1~L5 自动留痕 */
      if (window.DA && window.DA.logOp) {
        window.DA.logOp('执行查询', { costMs: Math.max(1, Date.now() - t0), rows: 1 });
      }
      refresh();
    },
    recalc: function (key) {
      var list = results(), hit = null;
      list.forEach(function (x) { if (x.key === key) hit = x; });
      if (!hit) return;
      state.resInd = hit.indCode;
      state.resRegion = hit.regionCode;
      state.resYear = String(hit.year);
      window.DAInd.runCalc();
    },
    showHistory: function (key) {
      var list = results(), hit = null;
      list.forEach(function (x) { if (x.key === key) hit = x; });
      if (!hit) return;
      state.hist = hit;
      var box = document.getElementById('pageContainer');
      if (!box) return;
      var d = document.createElement('div');
      d.innerHTML = historyHtml();
      box.appendChild(d.firstChild);
    },
    closeHistory: function () { state.hist = null; refresh(); },

    /* 快照 */
    newSnap: function () {
      var list = snaps(), meta = DKH().meta || {};
      var y = Number(state.resYear || curYear());
      var n = list.filter(function (s) { return s.year === y; }).length + 1;
      list.push({
        id: 'DV-' + y + '-N' + pad2(n), source: '肿瘤登记库', year: y,
        records: meta.cases || 0, at: now()
      });
      lsSave(K_SNAP, list);
      say('已生成快照');
      refresh();
    },

    /* 接口 */
    pickApi: function (i) { state.apiIdx = i; refresh(); },
    tryApi: function () {
      var out = document.getElementById('indApiOut');
      if (!out) return;
      out.textContent = JSON.stringify(apiPayload(state.apiIdx || 0), null, 2);
      say('已按当前口径返回');
    },
    copyApi: function () {
      var out = document.getElementById('indApiOut');
      if (!out) return;
      var t = out.textContent || '';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t).then(function () { say('已复制'); }, function () { say('复制失败', 'error'); });
      } else {
        say('当前环境不支持复制', 'error');
      }
    }
  };
})();