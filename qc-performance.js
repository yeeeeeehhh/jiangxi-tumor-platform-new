/* ============================================================================
 * qc-performance.js — 六大绩效质控（六维三级菜单 + 行×列交叉版，2026-10-12）
 *
 * 定位：对「地区（设区市）与医院（医疗机构）」的绩效考核，围绕国考六项
 *      肿瘤专业质控指标展开。六个维度各算一个导航栏三级菜单页面
 *      （qc-pf-nq01…nq06），无总览页；旧链接 qc-performance 兜底到第一维。
 *
 * 单一数据源：所有数字取自 window.qcSpine，不新建数据。
 * 关联关系：
 *   · 每项绩效对应一组判定规则（见 quality-control.js 的 qc-p1 … qc-p6）——
 *     被质控数据下钻到病例后，可查看触发规则，配与看形成闭环；
 *   · 部分病例异常根因是报告卡字段缺陷，明细里提供「前往报卡质量监测」出口，
 *     交由登记条线在其页面内处置（报告卡质量本身不在本页管理）。
 *
 * 页面结构（每维一页）：
 *   [筛选条] 年度 / 设区市 / 医疗机构 / 癌种   ← 范围：限定参与统计的数据
 *   [概览 KPI] 当前值 · 达标判定 · 癌种达标 · 分子分母 · 异常病例
 *   [交叉控制] 行 [设区市|医疗机构|癌种]   列 [无|癌种|设区市|医疗机构]
 *   [交叉表 / 明细表]   行×列透视；列=无时退化为单维指标明细表
 *   [被质控数据明细] 弹层（病例级证据链，带判定页签与分页）
 *
 * 口径 vs 范围（关键设计）：
 *   · 「范围」是要看哪些数据（年度 / 设区市 / 机构 / 癌种），由顶部筛选条收敛；
 *   · 「口径」是要按什么维度看，且是**两个轴可交叉**的（行 × 列），不是互斥页签。
 *     典型用法：行=设区市、列=癌种 → 直接得到「南昌市的每个癌种」这一矩阵；
 *     单元格点击进入的明细同时带地区与癌种两个条件（不再只能"地区全部"或"癌种全部"）。
 *
 * 癌种口径：六大绩效指标各由《国家三级公立医院绩效考核操作手册》规定适用癌种，
 *   同一指标须按癌种分别判定达标，不能只看合计。
 *   · 各指标适用癌种见 qc-data.js 的 L1_IND[].cancers（10/9/8/5/4/5 个）；
 *   · 合计值仅作参考，「癌种达标 n/m」才是考核口径。
 * 暴露：window.qcPerformance = { pageIds:[qc-pf-nq01…06, qc-performance], render, state }
 * ========================================================================== */
(function () {
  'use strict';
  var S = window.qcSpine, U = window.qcUI;

  var P = {
    year: '2026', ind: 'NQ-01',        /* 单指标页：ind 固定为当前维度，不再有六项全览 */
    city: '', county: '', org: '', cancer: '',  /* 筛选条 = 唯一的口径入口（表格随之自动下钻） */
    /* 级联选到街道/社区时记录层级：质控数据只到机构，这两级按所属区县统计 */
    street: '', community: '',
    /* 被质控数据（独立页面 qc-pf-detail）的状态：scope 可同时带 {city?}{county?}{org?}{cancer?} */
    scope: null, verdict: 'ALL', page: 1,
    /* 病例质控详情（独立页面 qc-pf-case） */
    caseKey: '', caseInd: ''
  };
  /* 2026-10-12 六大绩效质控改为三级菜单：六个维度各算一个页面（pageId qc-pf-nq01…06），
     无总览页。PAGEMAP 把页面 id 映射到指标；未匹配的 id 兜底为第一维。 */
  var PAGEMAP = {
    'qc-pf-nq01': 'NQ-01', 'qc-pf-nq02': 'NQ-02', 'qc-pf-nq03': 'NQ-03',
    'qc-pf-nq04': 'NQ-04', 'qc-pf-nq05': 'NQ-05', 'qc-pf-nq06': 'NQ-06',
    'qc-performance': 'NQ-01'    /* 旧链接兜底 */
  };
  /* 六维序号的中文写法：列表「指标 / 编码」列按「指标一、临床分期评估率」展示，
     与登记系统台账里「指标八、肺癌患者精确放疗率」的编号法一致。 */
  var IND_CN = { 'NQ-01': '一', 'NQ-02': '二', 'NQ-03': '三', 'NQ-04': '四', 'NQ-05': '五', 'NQ-06': '六' };

  function curInd() { return S.ind(P.ind) || S.L1_IND[0]; }
  /* 当前维度对应的菜单 pageId；六维以外的兜底到第一维 */
  function pageOf(indId) {
    var id = indId || P.ind;
    for (var k in PAGEMAP) if (PAGEMAP[k] === id) return k;
    return 'qc-pf-nq01';
  }
  /* 重绘当前指标页：必须走 qcRender（只重绘质控容器），
     不能走全局 window.renderPage —— 那个已被 app.html 的新版实现覆盖，
     会把页面渲染成别的模块（曾导致点「查询」跳到 MDT 页）。 */
  function rerender() {
    if (window.qcRender) { window.qcRender(pageOf()); return; }
    window.renderPage(pageOf());
  }

  /* ---------- 级联选择器回调（U.cascader 选中/清除时触发） ----------
     路径形如 ['南昌市','东湖区','董家窑街道','民巷社区']。
     把「市 / 区县」映射到筛选状态；街道与社区本级没有病例数据（质控数据只到机构），
     选到街道/社区时按所属区县统计，并在下钻条里如实标注当前层级。
     两个宿主共用：考核页 pf-region、明细页 pf-detail-region。
     审查修复：改用 qcUI.onCascade 注册，不再直接给 window.onQcCascade 赋值 ——
     原来的单一全局槽位会让后加载的模块（MDT质控）把本模块的地区筛选顶掉，
     或反之，且不报错、只是筛选静默失效。 */
  function onPfCascade(id, path, box) {
    var p = path || [];
    var cityName = p[0] || '';
    var countyName = p[1] || '';
    var code = '';
    for (var i = 0; i < S.CITIES.length; i++) {
      if (S.CITIES[i].name === cityName) { code = S.CITIES[i].code; break; }
    }

    if (id === 'pf-detail-region') {
      /* 明细页：写 P.scope，不污染顶部筛选条 */
      var sc = {};
      if (code) sc.city = code;
      if (countyName) sc.county = countyName;
      if (p[2]) sc.street = p[2];
      if (p[3]) sc.community = p[3];
      /* 保留未被地区覆盖的条件（癌种）；机构要校验是否落在新范围内 */
      if (P.scope && P.scope.cancer) sc.cancer = P.scope.cancer;
      if (P.scope && P.scope.org) {
        var o0 = S.org(P.scope.org);
        if (o0 && (!sc.city || o0.city === sc.city) && (!sc.county || o0.county === sc.county)) {
          sc.org = P.scope.org;
        }
      }
      P.scope = Object.keys(sc).length ? sc : null;
      P.page = 1;
      window.qcRender('qc-pf-detail');
      return true;
    }

    if (id !== 'pf-region') return false;
    var prevCity = P.city, prevCounty = P.county;
    P.city = code;
    P.county = countyName;
    /* 街道 / 社区：记录一下，用于界面提示"已按所属区县统计" */
    P.street = p[2] || '';
    P.community = p[3] || '';
    /* 上级变了 → 机构隶属关系失效，必须一起清掉（机构 ⊆ 地区）；
       否则「地区=南昌市 + 机构=赣州市某院」这种互斥组合会静默按机构算数。
       清空地区（p 为空）同样视为离开原范围。 */
    if (P.city !== prevCity) {
      dropOrgByRegion(P.org ? '已切换所属地区，原医疗机构不在新范围内，机构条件已清空' : '');
    } else if (P.county !== prevCounty && P.org) {
      var po = S.org(P.org);
      if (!po || (P.county && po.county !== P.county)) {
        dropOrgByRegion('所选区县不包含原医疗机构，机构条件已清空');
      }
    }
    rerender();
    return true;
  }
  /* 注册到级联注册表（qcUI 可能尚未加载时留一个兼容兜底） */
  if (U && U.onCascade) U.onCascade('qc-performance', onPfCascade);
  else window.onQcCascade = onPfCascade;

  function cancerFilter() { return P.cancer ? [P.cancer] : null; }
  /* 指定设区市下的机构；传了 county 再收敛到该区县内的机构 */
  function cityOrgIds(city, county) {
    var c = city == null ? P.city : city;
    var k = county == null ? P.county : county;
    if (!c) return null;
    return S.ORGS.filter(function (o) {
      return o.city === c && (!k || o.county === k);
    }).map(function (o) { return o.id; });
  }
  /* 当前选中的区县列表（供下拉联动） */
  function countiesOf(cityCode) {
    for (var i = 0; i < S.CITIES.length; i++) {
      if (S.CITIES[i].code === cityCode) return S.CITIES[i].counties || [];
    }
    return [];
  }
  /* 范围的有效机构：优先单机构，其次区县，再次设区市，最后全省（null = 不限） */
  function effOrgIds() {
    if (P.org) return [P.org];
    if (P.city) return cityOrgIds();
    return null;
  }

  /* ---------- 所属地区 × 医疗机构 的取数规则（2026-10-28 明确并落地） ----------
     两者不是两个独立维度，而是**层级包含**：一家机构只隶属于一个设区市 / 区县，
     所以「地区 + 机构」同时选择时，取数是
        范围 = 该机构（分子分母都只算这家机构）
        地区 = 该机构必须落在其中的框（等价于 机构 ∈ 地区）
     由此得到三条硬规则，全部在这里收敛，避免界面写着 A、算的却是 B：
       1) 只选了机构、地区还是「全部地区」→ 地区自动回填成该机构所属市 / 区县
          （界面不出现"全省 + 某机构"这种看起来矛盾的组合）；
       2) 机构不在所选地区内 → 视为无效组合，清空机构并按地区取数，同时提示；
       3) 地区改到不含当前机构的范围 → 同上，由 onPfCascade 清空并提示。
     会被 render 的每个入口调用，保证 P 里的状态永远自洽。 */
  function syncRegionWithOrg(quiet) {
    if (!P.org) return;
    var o = S.org(P.org);
    if (!o) { P.org = ''; return; }
    var outOfScope = (P.city && (o.city !== P.city || (P.county && o.county !== P.county)));
    if (outOfScope) {
      P.org = '';
      if (!quiet && U.toast) U.toast('所选医疗机构不在当前地区内，已清空机构条件（按地区统计）');
      return;
    }
    /* 地区还没选 → 跟着机构定位，保证界面与取数一致 */
    if (!P.city) {
      P.city = o.city || '';
      P.county = o.county || '';
    }
  }
  /* 级联把地区清空 / 换市时，机构隶属关系变了，同步提示一次 */
  function dropOrgByRegion(reason) {
    if (!P.org) return false;
    P.org = '';
    if (reason && U.toast) U.toast(reason);
    return true;
  }

  function scopeName() {
    if (P.org) return (S.org(P.org) || {}).name || P.org;
    if (P.city && P.county) return S.cityName(P.city) + ' · ' + P.county;
    if (P.city) return S.cityName(P.city);
    return '全省';
  }
  /* ---------- 公共小件 ---------- */
  function badge(p) { return p ? '<span class="badge badge-success">达标</span>' : '<span class="badge badge-danger">未达标</span>'; }
  /* 达标线：判定仍走脊柱的 l1Pass / l1PassLineOf（口径见《六大绩效质控_口径与计算规则.md》），
     但界面只给结论 —— 不展示达标线数值、来源、依据，也不提供来源切换。 */
  function lineOf(i) {
    var L = S.l1PassLineOf(i.id || P.ind);
    return (i.dir === 'down' ? '≤' : '≥') + L.value + '%';
  }
  /* lineCell（表格里的「≥xx%」数值列）已移除：达标线数值本身属于计算口径，
     页面只给「达标 / 未达标」结论。lineOf 保留给内部导出与说明文案使用。 */
  /* 指标在某机构范围内「达标癌种数 / 覆盖癌种数」——同一指标不同癌种分别判定 */
  function coverStat(indId, orgIds) {
    var i = S.ind(indId);
    if (!i) return { n: 0, m: 0 };
    var ids = (orgIds && orgIds.length) ? orgIds : S.ORGS.map(function (o) { return o.id; });
    var n = 0;
    i.cancers.forEach(function (c) {
      var a = S.agg(indId, ids, [c]);
      if (a.den > 0 && S.l1Pass(indId, a.value)) n++;
    });
    return { n: n, m: i.cancers.length };
  }
  function covCell(st) {
    var tone = st.m && st.n === st.m ? '#2e7d32' : (st.n === 0 ? '#b42335' : '#b54708');
    return '<span style="color:' + tone + ';font-weight:600">' + st.n + '/' + st.m + '</span>';
  }

  /* ---------- 范围与轴的求交 ----------
     轴单元格带 orgIds / cancerIds（null = 该轴不限定此维度）。两个轴 + 顶部范围
     三者求交，才能算出"南昌市 × 肺癌"这种既限地区又限癌种的格子。
     注意：交集为空必须返回 ['__none__'] 而不是 []——agg 把空数组当"不限"，
     传 [] 会静默变成全省，这是最容易出错的地方。 */
  function both(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    var out = a.filter(function (x) { return b.indexOf(x) >= 0; });
    return out.length ? out : ['__none__'];
  }
  /* 单元格：行轴 × 列轴 × 顶部范围 */
  function crossAgg(r, c) {
    return S.agg(curInd().id,
      both(both(r && r.orgIds, c && c.orgIds), effOrgIds()),
      both(both(r && r.cancerIds, c && c.cancerIds), cancerFilter()));
  }

  /* ---------- 轴定义：把一个维度展开成若干可交叉的单元格 ---------- */
  var AXIS_LABEL = { city: '设区市', org: '医疗机构', cancer: '癌种' };
  function buildAxis(dim) {
    var i = curInd();
    if (dim === 'city') {
      var cs = S.CITIES;
      if (P.city) cs = cs.filter(function (c) { return c.code === P.city; });
      return cs.map(function (c) {
        return {
          key: c.code, label: c.name, scope: { city: c.code }, cancerIds: null,
          orgIds: S.ORGS.filter(function (o) { return o.city === c.code; }).map(function (o) { return o.id; })
        };
      });
    }
    if (dim === 'org') {
      /* 机构轴随「设区市 → 区县」收敛：选了区县就只列该区县的机构 */
      var os = S.ORGS.filter(function (o) {
        if (P.city && o.city !== P.city) return false;
        if (P.county && o.county !== P.county) return false;
        return true;
      });
      if (P.org) os = os.filter(function (o) { return o.id === P.org; });
      return os.map(function (o) {
        /* 行标签带上区县，方便在同市多区县对比时区分 */
        return { key: o.id, label: o.name, sub: o.county || o.level,
          scope: { org: o.id, city: o.city, county: o.county }, cancerIds: null, orgIds: [o.id] };
      });
    }
    if (dim === 'cancer') {
      var ids = i.cancers.slice();
      if (P.cancer) ids = ids.filter(function (x) { return x === P.cancer; });
      return ids.map(function (cid) {
        var c = S.cancer(cid);
        return { key: cid, label: c.name, sub: c.icd, scope: { cancer: cid }, orgIds: null, cancerIds: [cid] };
      });
    }
    return [];
  }

  /* ---------- 口径：癌种下拉（选项由当前指标的适用癌种决定） ---------- */
  function cancerOptionsForInd() {
    var i = S.ind(P.ind);
    var ids = i ? i.cancers : S.CANCERS.map(function (c) { return c.id; });
    return [{ v: '', l: '全部癌种' }].concat(ids.map(function (c) {
      return { v: c, l: S.cancer(c).name };
    }));
  }
  function optHtml(list, cur) {
    return list.map(function (o) {
      return '<option value="' + S.esc(o.v) + '"' + (String(cur) === String(o.v) ? ' selected' : '') + '>' + S.esc(o.l) + '</option>';
    }).join('');
  }
  /* 机构下拉：随设区市 / 区县收敛（选了区县就只列该区县的机构） */
  function orgOptions() {
    return S.ORGS.filter(function (o) {
      if (P.city && o.city !== P.city) return false;
      if (P.county && o.county !== P.county) return false;
      return true;
    }).map(function (o) { return { v: o.id, l: o.name }; });
  }
  /* 顶部筛选条：年度 / 所属地区（级联：设区市→区县→街道→社区）/ 医疗机构 / 癌种。
     原先「设区市」「区县」两个下拉合并为一个级联控件：
       · 选完市就立即级联出区县（原来选市后不重绘，区县永远显示"请先选择设区市"）；
       · 一个控件承载五级，筛选条不再被下级下拉越挤越窄。 */
  function scopeBar() {
    var yearOpts = ['2026', '2025', '2024'].map(function (y) { return { v: y, l: y }; });
    function sel(key, label, list, cur, style, attr) {
      return '<div class="fg' + (style ? ' ' + style : '') + '"><label>' + S.esc(label) + '</label>' +
        '<select ' + (attr || 'data-qcp') + '="' + S.esc(key) + '">' + optHtml(list, cur) + '</select></div>';
    }
    /* 级联当前路径：市 → 区县（街道/社区本级无数据，但控件支持继续下钻） */
    var path = [];
    if (P.city) path.push(S.cityName(P.city));
    if (P.county) path.push(P.county);
    return '<div class="qc-filter qc-scope">' +
      sel('year', '统计年度', yearOpts, P.year, 'w-year', 'data-qcf') +
      '<div class="fg w-mid"><label>所属地区</label>' +
      U.cascader('pf-region', path, '全部地区') +
      '</div>' +
      sel('org', '医疗机构', [{ v: '', l: '全部机构' }].concat(orgOptions()), P.org, 'w-mid', 'data-qcf') +
      sel('cancer', '癌种', cancerOptionsForInd(), P.cancer, 'w-mid') +
      '<div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="filter:reset:pf">重置</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="filter:apply:pf">查询</button>' +
      '</div>' +
      '</div>';
  }

  /* ---------- 表格规范 ----------
     列宽不再写死：交给 qcUI.table 的 fit 模式按内容测算（含表头与全部单元格）。
     之前写死 110px 装不下「首次治疗前临床分期评估率」（13 字 ≈ 198px），
     表头 nowrap 溢出压到「达标线」列上——这类错只要指标名长一点就复现，
     因此统一改为内容自适应；容器过窄时由 min-width 触发横向滚动。 */
  /* 操作列的链接：表头「操作」会自动右对齐，单元格用同一对齐类 */
  function actLink(text, action) {
    return { h: U.link(text, action), cls: 'num act' };
  }

  /* ---------- 自动下钻：表格形态完全由筛选条决定，不再有「行/列」控件 ----------
     下钻链 设区市 → 区县 → 医疗机构 → 癌种：筛选选到哪一级，就展开它的下一级。
       全省              → 行=设区市，列=癌种（11 市 × 癌种矩阵）
       设区市=南昌市     → 行=南昌市各机构，列=癌种（机构 × 癌种矩阵）
       区县=东湖区       → 行=东湖区各机构，列=癌种（机构数变少，仍是矩阵）
       再选定某机构      → 行=该机构各癌种（单维表，癌种已无法再细分）
       选了具体癌种      → 矩阵退化：列塌掉，行按上一级展开（单维表）
     区县属于「范围」的一部分（收窄机构集合），不单独构成一层行轴。 */
  function autoAxis() {
    /* 癌种一旦被筛选条锁定，列轴就没有可拆分的余地了 */
    var cancerLocked = !!P.cancer;
    /* 机构锁定后行轴落到癌种（机构内部只剩癌种可拆） */
    if (P.org) return { row: 'cancer', col: 'none' };
    /* 设区市 / 区县锁定 → 行=该范围内的机构，列=癌种（保留交叉能力） */
    if (P.city) return { row: 'org', col: cancerLocked ? 'none' : 'cancer' };
    /* 全省 → 行=设区市，列=癌种 */
    return { row: 'city', col: cancerLocked ? 'none' : 'cancer' };
  }
  /* 行维的中文标题（矩阵表头用） */
  function axisTitle(dim) { return AXIS_LABEL[dim]; }

  /* ---------- 交叉矩阵：行 × 列，单元格同时受两轴约束 ---------- */
  function valHtml(a, i, bold) {
    if (!a.den) return '<span style="color:#cbd5e1">—</span>';
    var pass = S.l1Pass(i.id, a.value);
    return '<span style="font-weight:' + (bold ? '700' : '600') + ';color:' +
      (pass ? '#2e7d32' : '#b42335') + ';font-variant-numeric:tabular-nums">' + S.f1(a.value) + '%</span>';
  }
  /* 单元格可点：带着「本行 + 本列」的双重条件打开明细 */
  function crossCell(a, i, r, c) {
    if (!a.den) return '<span style="color:#cbd5e1">—</span>';
    var pass = S.l1Pass(i.id, a.value);
    var col = pass ? '#2e7d32' : '#b42335';
    var sc = encScope(mergeScope(r.scope, c.scope));
    return '<button class="qc-link" style="color:' + col + ';font-variant-numeric:tabular-nums" ' +
      'data-qc="pf:x:' + sc + '" title="查看该行列交叉下的被质控数据">' + S.f1(a.value) + '%</button>';
  }
  function rowHead(r, dim) {
    var html = S.esc(r.label);
    if (r.sub) html += '<span style="color:#94a3b8;font-size:11px"> ' + S.esc(r.sub) + '</span>';
    return html;
  }

  /* 交叉矩阵：行 × 列，单元格同时受两轴约束（轴由筛选条自动决定） */
  function matrixTable(ax) {
    var i = curInd();
    var rows = buildAxis(ax.row), cols = buildAxis(ax.col);
    var head = [axisTitle(ax.row)]
      .concat(cols.map(function (c) { return '#' + c.label; }))
      .concat(['#合计', '操作']);
    /* 矩阵列数随癌种数变化，交给 fit 按内容测算（癌种名 + 百分比格子都算进去） */
    var body = rows.map(function (r) {
      var cells = [{ h: rowHead(r), cls: 'txt' }];
      cols.forEach(function (cc) {
        cells.push({ h: crossCell(crossAgg(r, cc), i, r, cc), cls: 'num' });
      });
      cells.push({ h: valHtml(S.agg(i.id, both(r.orgIds, effOrgIds()), cancerFilter()), i, true), cls: 'num' });
      cells.push(actLink('被质控数据', 'pf:x:' + encScope(r.scope)));
      return { cells: cells };
    });
    /* 列合计行：该列在所有行上的汇总 */
    var tCells = [{ h: '合计', cls: 'txt' }];
    cols.forEach(function (cc) {
      tCells.push({ h: valHtml(S.agg(i.id, both(cc.orgIds, effOrgIds()), both(cc.cancerIds, cancerFilter())), i, true), cls: 'num' });
    });
    tCells.push({ h: valHtml(S.agg(i.id, effOrgIds(), cancerFilter()), i, true), cls: 'num' });
    tCells.push({ h: '', cls: 'num act' });
    body.push({ cls: 'sum-row', cells: tCells });

    /* 卡片不带标题栏（标题/副标题信息已在下钻条与面包屑里） */
    return U.card('',
      U.note('范围：' + S.esc(scopeName()) + '。行 = ' + axisTitle(ax.row) + '，列 = ' + axisTitle(ax.col) +
        '；每格为该行该列<b>交叉条件</b>下的指标值，绿=达标、红=未达标、「—」=该癌种不适用本指标。' +
        '格子可点，进入的被质控数据<b>同时带行、列两个条件</b>。') +
      U.table(head, body, { compact: true, fit: true }));
  }

  /* ==================== 单维指标明细表 ==================== */
  /* 三个单维表：设区市明细 / 机构明细 / 癌种明细。轴由筛选条自动决定。 */
  function regionTable(ax) {
    var i = curInd();
    var rows = buildAxis('city');
    var total = S.agg(i.id, cityOrgIds(), cancerFilter());
    var totalPass = total.den > 0 && S.l1Pass(i.id, total.value);
    function valCell(v) { return '<span style="font-variant-numeric:tabular-nums;font-weight:600">' + S.f1(v) + '%</span>'; }
    var bodyRows = rows.map(function (r) {
      var ct = { code: r.key, name: r.label };
      var a = S.agg(i.id, r.orgIds, cancerFilter());
      var pass = a.den > 0 && S.l1Pass(i.id, a.value);
      var abn = S.abnCount(i.id, P.cancer || null, r.orgIds);
      var yoy = S.yoy(i.id, r.orgIds, cancerFilter());
      var cov = coverStat(i.id, r.orgIds);
      return {
        cells: [
          { h: S.esc(ct.name), cls: 'txt' },
          { h: valCell(a.value), cls: 'num' },
          { h: badge(pass), cls: 'center' },
          { h: covCell(cov), cls: 'num', title: '该地区覆盖的 ' + cov.m + ' 个癌种中已达标数' },
          { h: S.fmt(a.num), cls: 'num' },
          { h: S.fmt(a.den), cls: 'num' },
          { h: S.fmt(abn), cls: 'num' },
          { h: (yoy == null ? '—' : (yoy >= 0 ? '+' : '') + yoy + '%'), cls: 'num' },
          actLink('被质控数据', 'pf:x:city=' + r.key)
        ],
        cls: pass ? '' : 'abn-row'
      };
    });
    var totalRow = {
      cls: 'sum-row',
      cells: [
        { h: P.city ? S.cityName(P.city) + ' 合计' : '全省合计', cls: 'txt' },
        { h: valCell(total.value), cls: 'num' },
        { h: badge(totalPass), cls: 'num' },
        { h: covCell(coverStat(i.id, cityOrgIds())), cls: 'num' },
        { h: S.fmt(total.num), cls: 'num' },
        { h: S.fmt(total.den), cls: 'num' },
        { h: S.fmt(S.abnCount(i.id, P.cancer || null, cityOrgIds())), cls: 'num' },
        { h: '—', cls: 'num' },
        { h: '', cls: 'num act' }
      ]
    };
    return U.card('',
      U.note('适用癌种：' + i.cancers.map(function (c) { return S.esc(S.cancer(c).name); }).join('、') + '。') +
      U.table(['设区市', '#' + i.name, '达标', '癌种达标', '#分子', '#分母', '#异常病例', '#同比', '操作'],
        bodyRows.concat([totalRow]), { compact: true, fit: true }));
  }

  function orgTable(ax) {
    var i = curInd();
    var rows = buildAxis('org').map(function (r) {
      var o = S.org(r.key);
      var a = S.agg(i.id, [r.key], cancerFilter());
      return { o: o, a: a, pass: S.l1Pass(i.id, a.value) && a.den > 0, abn: S.abnCount(i.id, P.cancer || null, [r.key]), cov: coverStat(i.id, [r.key]) };
    }).sort(function (x, y) { return (i.dir === 'down' ? 1 : -1) * (x.a.value - y.a.value); });
    var bodyRows = rows.map(function (r) {
      return {
        cells: [
          { h: S.esc(r.o.name), cls: 'txt' },
          { h: S.esc(r.o.county || '—'), cls: 'txt' },
          { h: S.esc(r.o.level), cls: 'txt' },
          { h: '<b>' + S.f1(r.a.value) + '%</b>', cls: 'num' },
          { h: badge(r.pass), cls: 'center' },
          { h: covCell(r.cov), cls: 'num', title: '该机构覆盖的 ' + r.cov.m + ' 个癌种中已达标数' },
          { h: S.fmt(r.a.num), cls: 'num' },
          { h: S.fmt(r.a.den), cls: 'num' },
          { h: S.fmt(r.abn), cls: 'num' },
          actLink('被质控数据', 'pf:x:org=' + r.o.id)
        ],
        cls: r.pass ? '' : 'abn-row'
      };
    });
    return U.card('',
      U.note('筛选范围：' + S.esc(scopeName()) + '，' + rows.length + ' 家机构；按指标值' +
        (i.dir === 'down' ? '从低到高' : '从高到低') + '排序。适用癌种：' +
        i.cancers.map(function (c) { return S.esc(S.cancer(c).name); }).join('、') + '。') +
      U.table(['医疗机构', '区县', '级别', '#' + i.name, '达标', '癌种达标', '#分子', '#分母', '#异常病例', '操作'],
        bodyRows, { compact: true, fit: true }));
  }

  function cancerTable(ax) {
    var i = curInd();
    var ids = buildAxis('cancer');
    var ofs = effOrgIds();
    var bodyRows = ids.map(function (r) {
      var cid = r.key;
      var a = S.agg(i.id, ofs, [cid]);
      var pass = a.den > 0 && S.l1Pass(i.id, a.value);
      var abn = S.abnCount(i.id, cid, ofs);
      var on = P.cancer === cid;
      return {
        cells: [
          { h: (on ? '<b>' : '') + S.esc(r.label) + '<span style="color:#94a3b8;font-size:11px"> ' + S.esc(r.sub) + '</span>' + (on ? '</b>' : ''), cls: 'txt' },
          { h: '<b>' + S.f1(a.value) + '%</b>', cls: 'num' },
          { h: badge(pass), cls: 'center' },
          { h: S.fmt(a.num), cls: 'num' },
          { h: S.fmt(a.den), cls: 'num' },
          { h: S.fmt(abn), cls: 'num' },
          actLink('被质控数据', 'pf:x:cancer=' + cid)
        ],
        cls: pass ? '' : 'abn-row'
      };
    });
    var tot = S.agg(i.id, ofs, cancerFilter());
    bodyRows.push({
      cls: 'sum-row',
      cells: [
        { h: '合计（当前筛选）', cls: 'txt' },
        { h: '<b>' + S.f1(tot.value) + '%</b>', cls: 'num' },
        { h: badge(S.l1Pass(i.id, tot.value)), cls: 'center' },
        { h: S.fmt(tot.num), cls: 'num' },
        { h: S.fmt(tot.den), cls: 'num' },
        { h: S.fmt(S.abnCount(i.id, P.cancer || null, ofs)), cls: 'num' },
        { h: '', cls: 'num act' }
      ]
    });
    return U.card('',
      U.note('当前范围：' + S.esc(scopeName()) +
        '。下表按癌种拆分，用于定位拉低合计的短板癌种。') +
      U.table(['癌种', '#' + i.name, '达标', '#分子', '#分母', '#异常病例', '操作'],
        bodyRows, { compact: true, fit: true }));
  }

  /* 分母口径验证卡已从界面移除 —— 分母入组/排除规则、潜在分母与纳入率、
     病案号级清单导出都属于计算口径，统一收进《六大绩效质控_口径与计算规则.md》，
     页面只呈现指标值与达标结论。数据层 denBreakdown / denCases / denCsv 保留，
     供后台核对与导出工具调用。 */

  /* 单维表：轴由筛选条自动决定（癌种锁定/机构锁定都会落到单维表） */
  function singleTable(ax) {
    return ax.row === 'org' ? orgTable(ax)
      : ax.row === 'cancer' ? cancerTable(ax)
        : regionTable(ax);
  }

  /* ==================== 被质控数据（独立页面 qc-pf-detail） ==================== */
  /* scope 可同时带 city / org / cancer —— 这才是"既按地区又按癌种"的落点。
     行内下钻传的 scope 存在页面状态里（不污染顶部筛选条）；null = 沿用筛选条。 */
  function mergeScope(a, b) {
    var o = {};
    for (var k in (a || {})) if (a[k]) o[k] = a[k];
    for (var k2 in (b || {})) if (b[k2]) o[k2] = b[k2];
    return o;
  }
  function encScope(sc) {
    var parts = [];
    for (var k in (sc || {})) if (sc[k]) parts.push(k + '=' + sc[k]);
    return parts.join(';');
  }
  function parseScope(s) {
    var o = {};
    String(s == null ? '' : s).split(';').forEach(function (kv) {
      if (!kv) return;
      var p = kv.split('=');
      if (p[0] && p[1]) o[p[0]] = p[1];
    });
    return o;
  }
  function scopeOrgIds(scope) {
    scope = scope || {};
    if (scope.org) return [scope.org];
    if (scope.city) {
      return S.ORGS.filter(function (o) {
        return o.city === scope.city && (!scope.county || o.county === scope.county);
      }).map(function (o) { return o.id; });
    }
    return effOrgIds();
  }
  function scopeCancerIds(scope) {
    scope = scope || {};
    if (scope.cancer) return [scope.cancer];
    return cancerFilter();
  }
  function scopeLabel(scope) {
    scope = scope || {};
    var parts = [];
    if (scope.org) parts.push((S.org(scope.org) || {}).name || scope.org);
    else if (scope.city) {
      parts.push(scope.county ? S.cityName(scope.city) + ' · ' + scope.county : S.cityName(scope.city));
    }
    if (scope.cancer) parts.push(S.cancer(scope.cancer).name);
    /* 合并清单新增的两个条件也要进面包屑，否则"查了却看不出筛了什么" */
    if (scope.ind) parts.push((S.ind(scope.ind) || {}).short || scope.ind);
    if (scope.keyword) parts.push('关键字「' + scope.keyword + '」');
    return parts.length ? parts.join(' · ') : scopeName();
  }

  /* 打开被质控数据页：scope 为对象则用该交叉口径，null 则沿用筛选条 */
  /* 打开被质控数据页。scope 为对象则用该交叉口径，null 则沿用筛选条。
     【必须带指标】合并台账混着六个指标的行，列表里点第一条详情可能是别的指标，
     于是"从哪个指标进去都跳到第五个指标"。所以无论从哪个入口进来
     （工具栏按钮 pf:detailOpen，还是表格里的交叉下钻 pf:x:city=… ），
     都要把 scope.ind 补成当前指标；用户仍可在「指标」下拉里改回全部。
     交叉下钻带来的 city/org/cancer 条件照常保留，只补 ind，不覆盖。 */
  function openDetail(scope) {
    var sc = {};
    for (var k in (scope || {})) if (scope[k]) sc[k] = scope[k];
    if (!sc.ind) sc.ind = P.ind || 'NQ-01';
    P.scope = sc;
    P.verdict = 'ALL'; P.page = 1;
    window.navigateTo('qc-pf-detail');
  }

  /* 明细页的条件条：可在页内改 所属地区/机构/癌种（保持交叉口径），
     与考核页筛选条同风格（.qc-filter），但独立于 P.city/county/org，写在 P.scope 上。
     地区同样用一个级联控件（与考核页一致），不再拆成两个下拉。
     2026-12-08：列表改为跨六指标合并台账，条件条补「指标」「关键字」两项——
     指标默认「全部指标」（与截图一致），关键字按居民/身份证/编码/医院/医生检索。 */
  /* 明细页条件条：地区 / 机构 / 癌种 / 指标 / 判定 / 关键字 + 查询。
     2026-12-08：判定页签（全部数据·符合·不符合·数据缺失·数据异常）改为下拉筛选项，
     与其它条件同排，选项文案带各状态计数（与列表同源）；表格卡只放表格。
     verdictHtml 由 renderDetailPage 传入（计数要先算数据）。 */
  function detailScopeBar(verdictOpts, verdict) {
    var i = curInd();
    var sc = P.scope || {};
    /* 机构选项：随市 / 区县收敛 */
    var orgOpts = [{ v: '', l: '全部机构' }].concat(
      S.ORGS.filter(function (o) {
        if (sc.city && o.city !== sc.city) return false;
        if (sc.county && o.county !== sc.county) return false;
        return true;
      }).map(function (o) { return { v: o.id, l: o.name }; })
    );
    /* 癌种选项：合并清单要跨指标，这里给全站癌种（不再限于当前指标） */
    var canOpts = [{ v: '', l: '全部癌种' }].concat(S.CANCERS.map(function (c) {
      return { v: c.id, l: c.name };
    }));
    var indOpts = [{ v: '', l: '全部指标' }].concat(S.MIX_INDS.map(function (id) {
      return { v: id, l: (S.ind(id) || {}).short || id };
    }));
    function sel(key, label, list, cur, style) {
      var opts = list.map(function (o) {
        return '<option value="' + S.esc(o.v) + '"' + (String(cur) === String(o.v) ? ' selected' : '') + '>' + S.esc(o.l) + '</option>';
      }).join('');
      return '<div class="fg' + (style ? ' ' + style : '') + '"><label>' + S.esc(label) + '</label>' +
        '<select data-qcs="' + S.esc(key) + '">' + opts + '</select></div>';
    }
    /* 级联当前路径（市 → 区县） */
    var path = [];
    if (sc.city) {
      var ct = null;
      for (var ci = 0; ci < S.CITIES.length; ci++) if (S.CITIES[ci].code === sc.city) ct = S.CITIES[ci];
      if (ct) path.push(ct.name);
    }
    if (sc.county) path.push(sc.county);
    /* 筛选卡：所有条件同一排，判定也在这里（下拉），不再单独占一行页签 */
    return '<div class="qc-filter-card">' +
      '<div class="qc-filter qc-scope" data-qcscope="1">' +
      '<div class="fg w-mid"><label>所属地区</label>' +
      U.cascader('pf-detail-region', path, '全部地区') +
      '</div>' +
      sel('org', '医疗机构', orgOpts, sc.org || '', 'w-mid') +
      sel('cancer', '癌种', canOpts, sc.cancer || '', 'w-mid') +
      sel('ind', '指标', indOpts, sc.ind || '', 'w-mid') +
      /* 判定：下拉筛选（原表格上方的页签），选项带各状态计数 */
      '<div class="fg w-mid"><label>判定</label>' +
      '<select data-qcv="verdict">' +
      (verdictOpts || []).map(function (o) {
        return '<option value="' + S.esc(o.v) + '"' + (String(verdict) === String(o.v) ? ' selected' : '') +
          '>' + S.esc(o.l) + '</option>';
      }).join('') +
      '</select></div>' +
      '<div class="fg w-mid"><label>关键字</label>' +
      '<input type="text" data-qcs="keyword" placeholder="居民 / 身份证 / 患者ID / 就诊事件ID / 编码 / 医院 / 医生" value="' +
      S.esc(sc.keyword || '') + '"></div>' +
      '<div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="pf:scope:reset">重置条件</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="pf:scope:apply">查询</button>' +
      '</div>' +
      '</div>' +
      '</div>';
  }

  /* 页面：被质控数据（某指标在某个/某几个交叉条件下列出的病例） */
  function renderDetailPage() {
    var i = curInd();
    var ofs = scopeOrgIds(P.scope);
    var cfs = scopeCancerIds(P.scope);
    var sc = P.scope || {};
    /* 2026-12-08 列表口径改为「跨六指标合并台账」（对齐登记系统被质控数据列表）：
       列 = 居民/身份证 · 指标/编码 · 癌种 · 医院 · 科室/医生 · 分子 · 业务日期 · 判定原因 · 操作。
       同一患者可因不同指标各出现一行；指标列各自显示指标名 + 指标编码（CA-XX-NN）。 */
    var data = S.mixCases({
      orgIds: ofs, cancerIds: cfs, verdict: P.verdict,
      keyword: sc.keyword || '', ind: sc.ind || '',
      limit: 20, offset: (P.page - 1) * 20
    });
    var vc = data.counts;
    /* 判定下拉选项：全部数据 / 符合 / 不符合 / 数据缺失 / 数据异常，各带计数（与列表同源） */
    var verdictOpts = [
      { v: 'ALL', l: '全部数据（' + S.fmt(vc.ALL || 0) + '）' },
      { v: 'ok', l: '符合（' + S.fmt(vc.ok || 0) + '）' },
      { v: 'bad', l: '不符合（' + S.fmt(vc.bad || 0) + '）' },
      { v: 'miss', l: '数据缺失（' + S.fmt(vc.miss || 0) + '）' },
      { v: 'abn', l: '数据异常（' + S.fmt(vc.abn || 0) + '）' }
    ];

    /* 分页以数据层完整 total 为准，用 offset 取当前页窗口（同原有 B06 修复口径）。 */
    var maxP = Math.max(1, Math.ceil(data.total / 20));
    if (P.page > maxP) P.page = maxP;
    if (P.page < 1) P.page = 1;

    var rows = data.rows.map(function (r) {
      var ok = r.v === 'ok';
      /* 指标编码带癌种：同一指标在不同癌种下编码不同，所以按行内指标 + 癌种现算 */
      var code = S.indCodeOf(r.ind, r.cancer);
      /* 指标名 = 「指标X、简称」：序号取六维次序（一~六），与截图「指标八、…」的
         写法一致；癌种已在独立列里，指标名不再重复「肺癌患者…」前缀。
         简称 + 编码两行，一眼可读，也不会把这一列挤成省略号。 */
      var indName = '指标' + IND_CN[r.ind] + '、' + ((S.ind(r.ind) || {}).short || r.ind);
      var orgLabel = S.esc(r.orgShort || r.orgName) + '（' + S.esc(r.orgCode || '—') + '）';
      return {
        cls: ok ? '' : 'abn-row',
        cells: [
          /* 居民 / 身份证：姓名 + 脱敏身份证，两行显示 */
          { h: '<div class="qc-pf-cell"><span class="l1">' + S.esc(r.name) + '</span>' +
               '<span class="l2">' + S.esc(S.maskIdNo(r.idNo)) + '</span></div>', cls: 'txt' },
          /* 指标 / 编码 */
          { h: '<div class="qc-pf-cell"><span class="l1">' + S.esc(indName) + '</span>' +
               '<span class="l2">' + S.esc(code) + '</span></div>', cls: 'txt' },
          { h: S.esc(r.cancerName), cls: 'txt' },
          { h: orgLabel, cls: 'txt' },
          /* 科室 / 医生（工号） */
          { h: '<div class="qc-pf-cell"><span class="l1">' + S.esc(r.dept) + '（' + S.esc(r.deptCode) + '）</span>' +
               '<span class="l2">' + S.esc(r.doctor) + '（' + S.esc(r.doctorCode) + '）</span></div>', cls: 'txt' },
          /* 分子：是否计入分子（符合=是），用徽标表达，不写百分比 */
          { h: ok ? U.badge('是', 'success') : U.badge('否', 'caution'), cls: 'center' },
          { h: S.esc(r.bizDate), cls: 'txt' },
          { h: ok ? '—' : '<span class="qc-pf-reason" title="' + S.esc(r.reason || '') + '">' + S.esc(r.reason || '—') + '</span>', cls: 'txt qc-pf-reason-cell' },
          /* 操作列只保留「详情」：被质控记录是质控证据链，不提供删除（避免误删判定依据） */
          { h: U.link('详情', 'pf:case:' + r.ind + ':' + r.key), cls: 'num act' }
        ]
      };
    });

    var card = U.card('被质控数据',
      U.table(['居民/身份证', '指标/编码', '癌种', '医院', '科室/医生', '分子', '业务日期', '判定原因', '操作'], rows,
        {
          compact: true, empty: '当前条件下暂无被质控数据',
          /* 九列用像素列宽（合计 1160px），配 minWidth：容器够宽时铺满，
             窄屏时横向滚动 —— 宁可滚动，也不把身份证/业务日期/判定原因压成省略号。
             判定原因 200px：它是复核时唯一要读的正文，其余列只需识别。 */
          widths: ['132px', '188px', '74px', '136px', '136px', '54px', '96px', '188px', '70px'],
          minWidth: 1074,
          align: { 5: 'center' }
        }) +
      U.pager(data.total, P.page, 20, 'pf'));

    return '<div class="qc-page">' +
      U.head('被质控数据',
        scopeLabel(P.scope) + ' · 六项指标合并台账，共 ' + S.fmt(data.total) + ' 条（抽样）',
        '', false,
        '<button class="btn btn-ghost btn-sm" data-qc="pf:back">← 返回考核表</button>' +
        (P.ind === 'NQ-01' || (P.scope && P.scope.ind === 'NQ-01')
          ? '<button class="btn btn-ghost btn-sm" data-qc="pf:miss">缺关键佐证病例</button>' +
            '<button class="btn btn-ghost btn-sm" data-qc="pf:pending">导出待质控TNM记录</button>'
          : '') +
        '<button class="btn btn-ghost btn-sm" data-qc="pf:toReport">前往报卡质量监测</button>') +
      detailScopeBar(verdictOpts, P.verdict) +
      card +
      '</div>';
  }

  /* 六大绩效 ↔ TNM分期质控：按病案号（mrn）关联同一位患者的分期记录。   有记录→显示组合码与质控状态，可点进 TNM 病例详情；无记录→「无分期记录」，
   这正是 NQ-01/NQ-03 分子缺口在病例级的呈现。 */
function tnmCell(r) {
  var D = window.TQD;
  var rec = (D && D.findByMrn) ? D.findByMrn(r.mrn) : null;
  if (!rec) return '<span style="color:#94a3b8">无分期记录</span>';
  var tone = { '待质控': 'caution', '需重新审核': 'danger', '校验通过': 'success' }[rec.status] || 'neutral';
  return '<button class="qc-link" data-qc="tq:detail:' + rec.id + '">' + S.esc(rec.tnmCode) + '</button> ' + U.badge(rec.status, tone);
}
/* 与指标相关的关键字段（按指标裁剪，不做全病历展示）。
     NQ-01 只保留可直取的字段：初次诊断日期 / 临床分期 / 首次治疗日期。
     已移除「分期评估日期」——它需要从病程记录文本提炼，不在本系统的取数口径内。 */
  function keyFieldsOf(r) {
    var src = '云健康';
    if (r.ind === 'NQ-01') {
      /* 分期评估日期：接口未接入时标注「待接口扩展」，接入后自动出值 */
      var evSrc = r.stageEvalOn ? (r.stageEvalSrc || '云健康 · 病历') : '待接口扩展（需从病程记录文本提炼）';
      return [['初次诊断日期', r.diagDate, src], ['临床分期', r.stageVal, src],
        ['分期评估日期', r.stageEvalOn ? (r.stageEvalDate || '') : '（未取数）', evSrc],
        ['首次治疗日期', r.treatDate, src]];
    }
    if (r.ind === 'NQ-02') {
      return [['首次治疗日期', r.treatDate, src], ['首次治疗方式', '非手术治疗', src],
        ['病理诊断', r.pathology, '病理系统'], ['病理报告日期', r.pathDate, '病理系统']];
    }
    if (r.ind === 'NQ-03') {
      return [['手术日期', r.surgDate, src], ['术后病理 pTNM', r.ptnm, '病理系统'],
        ['病理诊断', r.pathology, '病理系统']];
    }
    if (r.ind === 'NQ-04') {
      return [['手术日期', r.surgDate, src], ['死亡日期', r.deathDate || '（无）', '死因监测'],
        ['出院去向', r.v === 'miss' ? '（缺失，无法判定）' : '有记录', '病案首页']];
    }
    if (r.ind === 'NQ-05') {
      /* NQ-05 深化：把"必检项目 / 已检项目 / 缺项"摊开，缺什么一目了然 */
      var md = r.molDetect || { items: [], detected: [], missing: [] };
      var def = r.molItems || S.molItemsOf(r.cancer);
      var rows5 = [
        ['首次治疗日期', r.treatDate, src], ['首次治疗方式', '靶向/免疫治疗', src],
        ['分子病理检测结果', r.mol, '分子病理实验室'], ['检测报告日期', r.pathDate, '分子病理实验室']
      ];
      if (def) {
        rows5.push(['本癌种必检项目', def.items.join(' / '), '癌种质控规范（' + (def.label || S.cancer(r.cancer).name) + '）']);
        rows5.push(['已检项目', md.detected.length ? md.detected.join(' / ') : '（无）', '分子病理实验室']);
        rows5.push(['缺检项目', md.missing.length ? md.missing.join(' / ') : '无', '判定用']);
      }
      return rows5;
    }
    /* NQ-06：本癌种淋巴结清扫下限（结直肠 ≥12、胃癌 ≥16…） */
    var lm = r.lymphMin;
    return [['手术日期', r.surgDate, src], ['淋巴结清扫数目', r.lymph, '病理报告'],
      ['本癌种规范下限', lm ? ('≥ ' + lm.min + ' 枚（' + S.cancer(r.cancer).name + '）') : '≥ 12 枚', lm ? lm.basis : '癌种质控规范'],
      ['病理诊断', r.pathology, '病理系统']];
  }

  /* 页面：居民指标结果详情（独立页面，不是弹层）。
     三段：字段表 → TNM 分期质控 → 分期佐证材料索引（材料直接内嵌，不弹层）。 */
  function renderCasePage() {
    var indId = P.caseInd || P.ind;
    var i = S.ind(indId) || curInd();
    var r = S.caseByKey(indId, P.caseKey);
    if (!r) {
      return '<div class="qc-page">' +
        U.head('居民指标结果详情', '结果级质控证据', '', false,
          '<button class="btn btn-ghost btn-sm" data-qc="pf:backList">← 返回被质控数据</button>') +
        U.card('未找到该质控结果', '<div class="qc-empty">请从「被质控数据」列表点击「详情」进入。</div>') +
        '</div>';
    }
    var ok = r.v === 'ok';
    var evi = S.evidenceOf(r.key, r.ind || indId, r) || [];
    var st = S.evidenceStat(r.key, r.ind || indId, r);
    return '<div class="qc-page">' +
      U.head('居民指标结果详情', '结果ID ' + S.esc(String(r.resultId)) + ' · ' + S.esc(r.name) +
        '（' + S.esc(r.orgName) + ' · ' + S.esc(r.cancerName) + '）',
        '', false,
        '<button class="btn btn-ghost btn-sm" data-qc="pf:backList">← 返回被质控数据</button>' +
        '<button class="btn btn-ghost btn-sm" data-qc="pf:mark">标记质控问题</button>' +
        (pfReauditGet(r)
          ? '<span class="badge badge-danger" style="margin-right:6px">需重新审核</span>'
          : '<button class="btn btn-ghost btn-sm" data-qc="pf:reaudit:' + S.esc((r.ind || indId) + ':' + r.key) + '">标记需重新审核</button>') +
        '<button class="btn btn-primary btn-sm" data-qc="pf:fix:' + S.esc(r.key) + '">纳入整改</button>') +
      U.card('居民指标结果详情', resultDetailBody(r, indId, ok),
        '结果ID ' + S.esc(String(r.resultId)) + ' · 来源版本 ' + S.esc(r.srcVersion || '—') +
        ' · 更新时间 ' + S.esc(r.updatedAt || '—')) +
      (pfReauditGet(r)
        ? U.note('该病例已标记<b>需重新审核</b>：' + S.esc(pfReauditGet(r).reason) + '，已通知责任人 <b>' +
          S.esc(pfReauditGet(r).who) + '</b>（' + S.esc(pfReauditGet(r).at) + '）', true)
        : '') +
      /* 分期佐证材料索引：材料原文直接内嵌 */
      U.card('分期佐证材料索引', evidenceBody(r, evi),
        '共 ' + S.fmt(st.total) + ' 条 · 时间校验通过 ' + S.fmt(st.pass) +
        ' · 错付 ' + S.fmt(st.bad) + ' · 按发生时间先后排列',
        '<button class="btn btn-ghost btn-sm" data-qc="pf:evi:add:' + S.esc((r.ind || indId) + ':' + r.key) + '">+ 新增材料</button>' +
        '<button class="btn btn-ghost btn-sm" data-qc="pf:evi:exp:' + S.esc((r.ind || indId) + ':' + r.key) + '">导出材料</button>') +
      '</div>';
  }

  /* 居民指标结果详情的字段表（详情页与弹层共用一套，避免两处口径分叉）。
     字段与登记系统台账一致：
       居民姓名 / 身份证 · 指标编码 / 指标名称 · 判定原因（整行）·
       癌种 / 医院 · 业务日期 / 科室 · 医生 / 分母 · 分子（可改）/ 来源版本 ·
       患者ID / 就诊事件ID · TNM分期码 / AJCC版本 · 质量评分 / 质控状态 ·
       更新时间 / 关联证据
     分子是"是否计入本指标分子"：判定符合即为是；不符合/缺失/异常为否，
     并提供「修改」让质控员在复核时纠正（演示口径，仅本次会话生效）。 */
  /* 居民指标结果详情的字段表。
     【2026-12-08 两套字段】只有「首次治疗前临床分期评估率（NQ-01）」和
     「术后病理 TNM 分期率（NQ-03）」用新字段（患者ID / TNM分期码 / AJCC版本 /
     质量评分 / 质控问题），因为这两项本身就是分期指标，TNM 是它们的判定依据；
     其余四个指标回到台账那套字段（截图口径），不掺分期专属信息。

     新字段（NQ-01 / NQ-03）：
       居民姓名 / 患者ID · 身份证 / 就诊事件ID · 指标编码 / 指标名称 ·
       癌种 / 医院 · 业务日期 / 科室 · 医生 / 分母 · 分子 / 来源版本 ·
       TNM分期码 / AJCC版本 · 质量评分 / 更新时间 · 关联证据 · 判定原因 · 质控问题
     台账字段（其余四项）：
       居民姓名 / 身份证 · 指标编码 / 指标名称 · 判定原因（整行）· 癌种 / 医院 ·
       业务日期 / 科室 · 医生 / 分母 · 分子 / 来源版本 · 更新时间 / 关联证据 */
  var TNM_DETAIL_INDS = { 'NQ-01': 1, 'NQ-03': 1 };
  function resultDetailBody(r, indId, ok) {
    var curInd = r.ind || indId;
    var code = S.indCodeOf(curInd, r.cancer);
    var indName = '指标' + IND_CN[curInd] + '、' + ((S.ind(curInd) || {}).short || curInd);
    var numFlag = r.inNumerator == null ? ok : r.inNumerator;
    /* 关联证据取实际材料条数（增删后会变） */
    var eviN = S.evidenceOf(r.key, curInd, r).length;
    function flagHtml(v, action) {
      return (v ? U.badge('是', 'success') : U.badge('否', 'caution')) +
        (action ? ' <button class="qc-link" data-qc="' + S.esc(action) + '">修改</button>' : '');
    }
    var rows;
    if (TNM_DETAIL_INDS[curInd]) {
      /* ---- 分期指标（NQ-01 / NQ-03）：新字段 ---- */
      var tq = tnmSummaryOf(r);
      rows = [
        ['居民姓名', S.esc(r.name), '患者ID', tq ? S.esc(tq.rec.patientId || '—') : '—'],
        ['身份证', S.esc(S.maskIdNo(r.idNo) || '—'), '就诊事件ID', tq ? S.esc(tq.rec.visitId || '—') : '—'],
        ['指标编码', S.esc(code), '指标名称', S.esc(indName)],
        ['癌种', S.esc(r.cancerName), '医院',
          S.esc(r.orgShort || r.orgName) + '（' + S.esc(r.orgCode || '—') + '）'],
        ['业务日期', S.esc(r.bizDate || '—'), '科室',
          S.esc(r.dept) + '（' + S.esc(r.deptCode) + '）'],
        ['医生', S.esc(r.doctor) + '（' + S.esc(r.doctorCode) + '）', '分母', U.badge('是', 'info')],
        ['分子', flagHtml(numFlag, 'pf:num:' + curInd + ':' + r.key), '来源版本', S.esc(r.srcVersion || '—')],
        ['TNM分期码', tq ? tnmCodeCell(tq.rec.tnmCode) : '—',
          'AJCC版本', tq ? S.esc(tq.rec.ajccVersion || '—') : '—'],
        ['质量评分', tq ? tq.scoreHtml : '—', '质控状态', tq ? tq.stateHtml : '—'],
        ['更新时间', S.esc(r.updatedAt || '—'), '', ''],
        ['关联证据', '<span style="color:#334155">' + S.fmt(eviN) + ' 条（见下方「分期佐证材料索引」）</span>',
          '', ''],
        ['判定原因', ok ? '—' : '<span style="color:#b42335">' + S.esc(r.reason || '—') + '</span>', '', ''],
        ['质控问题', tnmIssueCell(r), '', '']
      ];
    } else {
      /* ---- 其余四个指标：台账字段（截图口径） ---- */
      rows = [
        ['居民姓名', S.esc(r.name), '身份证', S.esc(S.maskIdNo(r.idNo) || '—')],
        ['指标编码', S.esc(code), '指标名称', S.esc(indName)],
        ['判定原因', ok ? '—' : '<span style="color:#b42335">' + S.esc(r.reason || '—') + '</span>', '', ''],
        ['癌种', S.esc(r.cancerName), '医院',
          S.esc(r.orgShort || r.orgName) + '（' + S.esc(r.orgCode || '—') + '）'],
        ['业务日期', S.esc(r.bizDate || '—'), '科室',
          S.esc(r.dept) + '（' + S.esc(r.deptCode) + '）'],
        ['医生', S.esc(r.doctor) + '（' + S.esc(r.doctorCode) + '）', '分母', U.badge('是', 'info')],
        ['分子', flagHtml(numFlag, 'pf:num:' + curInd + ':' + r.key), '来源版本', S.esc(r.srcVersion || '—')],
        ['更新时间', S.esc(r.updatedAt || '—'), '关联证据',
          '<button class="qc-link" data-qc="pf:evi:' + S.esc(curInd + ':' + r.key) + '">查看 ' +
          S.fmt(eviN) + ' 条证据诊疗记录</button>']
      ];
    }
    var html = rows.map(function (x) {
      if (!x[2]) {
        return '<tr><th>' + x[0] + '</th><td colspan="3">' + x[1] + '</td></tr>';
      }
      return '<tr><th>' + x[0] + '</th><td>' + x[1] + '</td><th>' + x[2] + '</th><td>' + x[3] + '</td></tr>';
    }).join('');
    return '<table class="qc-res-tbl"><colgroup><col class="c-k"><col><col class="c-k"><col></colgroup>' +
      '<tbody>' + html + '</tbody></table>';
  }

  /* 「质控问题」通栏单元格：列出该病例 TNM 分期的逻辑一致性矛盾项
     （N 阳性但无淋巴结转移数、M1 无转移部位、M0 却填了转移部位…）。
     与下方「分期佐证材料索引」的佐证口径一致；无矛盾时显示「未发现问题」。 */
  function tnmIssueCell(r) {
    var D = window.TQD;
    if (!D) return '<span style="color:#94a3b8">TNM 分期质控模块未加载</span>';
    var pack = tnmRecOf(r);
    if (!pack) return '<span style="color:#94a3b8">未找到 TNM 分期记录</span>';
    var lg = D.logicCheck(pack.rec, tnmEvsOf(r, S.evidenceOf(r.key, r.ind || P.ind, r)));
    var cb = D.comboCheck ? D.comboCheck(pack.rec).items.filter(function (x) { return x.level === '警告'; }) : [];
    var all = lg.concat(cb);
    if (!all.length) return '<span style="color:#15803d">✓ 未发现质控问题</span>';
    var order = { '错误': 0, '警告': 1, '提示': 2 };
    all.sort(function (a, b) { return (order[a.level] || 9) - (order[b.level] || 9); });
    return '<div class="qc-issue-list">' + all.map(function (x) {
      var t = { '错误': 'danger', '警告': 'caution', '提示': 'info' }[x.level] || 'neutral';
      return '<div class="it ' + t + '">' + U.badge(x.level, t) +
        '<span class="src">' + S.esc(x.code || x.rule || '') + '</span>' +
        '<span class="d">' + S.esc(x.detail) + '</span></div>';
    }).join('') + '</div>';
  }

  /* TNM 组合码的格式校验单元格：先按 AJCC 结构（c/p + T + N + M）判格式，
     通过的显示绿色「通过」，不通过的标红并写明哪里不符合。
     结构校验复用 TNM 模块的 parseTnm（同一条正则，避免两套口径）。 */
  function tnmCodeCell(code) {
    var s = String(code == null ? '' : code).trim();
    var html = '<code>' + S.esc(s || '—') + '</code>';
    if (!s) return html + ' ' + U.badge('格式缺失', 'danger');
    var D = window.TQD;
    var p = D && D.parseTnm ? D.parseTnm(s) : null;
    if (!p) {
      /* TNM 模块未加载时退回本地正则，与 TNM_RE 同形 */
      var ok = /^[cp]t(is|[0-4][a-h]?)n([0-3][a-c]?)m([01][a-b]?)$/i.test(s);
      return html + ' ' + (ok ? U.badge('通过', 'success') : U.badge('格式错误', 'danger'));
    }
    if (p.ok) return html + ' ' + U.badge('通过', 'success');
    return html + ' ' + U.badge('格式错误', 'danger') +
      ' <span class="qc-tnm-bad" title="应形如 cT1bN0M0 / pT2aN2aM1">不符合 AJCC 组合码结构</span>';
  }

  /* 打开居民指标结果详情页面（列表「详情」入口）。 */
  function openResultPage(indId, key) {
    P.caseInd = indId; P.caseKey = key;
    window.navigateTo('qc-pf-case');
  }

  /* ---------- 分期佐证材料索引 ---------- */
  /* TNM 三要素（分期码 / AJCC 版本 / 质量评分 / 质控状态）的取值：
     与 tnmQcBlock 共用 tnmRecOf + scoreOf，保证两张卡上的数字完全一致。 */
  function tnmSummaryOf(r) {
    var D = window.TQD;
    if (!D) return null;
    var pack = tnmRecOf(r);
    if (!pack) return null;
    var evs = tnmEvsOf(r, S.evidenceOf(r.key, r.ind || P.ind, r));
    var sc = D.scoreOf(pack.rec, evs);
    var lg = D.logicCheck(pack.rec, evs);
    var cb = D.comboCheck(pack.rec);
    var issues = lg.concat(cb.items.filter(function (x) { return x.level !== '通过'; }));
    var state = issues.some(function (x) { return x.level === '错误'; })
      ? '需重新审核' : ((pack.virtual ? '待质控' : pack.rec.status));
    /* 绩效页本地的「需重新审核」标记（依据变更/人工判定）同样体现在该行 */
    if (pfReauditGet(r)) state = '需重新审核';
    var tone = { '待质控': 'caution', '需重新审核': 'danger', '校验通过': 'success' }[state] || 'neutral';
    var gradeCls = sc.total >= 90 ? 'ok' : sc.total >= 75 ? 'mid' : 'bad';
    return {
      rec: pack.rec, virtual: pack.virtual, score: sc, issues: issues, state: state,
      scoreHtml: '<span class="qc-tq-mini"><b>' + sc.total + '</b> 分' +
        '<span class="g ' + gradeCls + '">' + S.esc(sc.grade) + '</span></span>',
      stateHtml: U.badge(state, tone)
    };
  }

  /* 新增材料弹窗：材料类型 / 发生时间 / 上传时间 / 正文。
     时间校验在保存时做（发生时间晚于上传时间 → 仍保存，但标「错付」并提示）。 */
  var EVI_TYPES = ['首次病程记录', '入院记录', '查房记录', '手术记录', '病理报告',
    '影像检查报告', '检验报告', '分子病理检测报告', '死亡记录', '分期评估记录', '外院会诊单'];
  function openAddEvidence(r, indId) {
    var now = new Date();
    function pad2(n) { return n < 10 ? '0' + n : '' + n; }
    var today = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) +
      ' ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes()) + ':00';
    var opts = EVI_TYPES.map(function (t) {
      return '<option value="' + S.esc(t) + '">' + S.esc(t) + '</option>';
    }).join('');
    var body =
      '<div class="qc-form">' +
      '<label class="row"><span class="k">材料类型 <i>*</i></span>' +
      '<select id="qcEviType">' + opts + '</select></label>' +
      '<label class="row"><span class="k">报告号</span>' +
      '<input id="qcEviNo" type="text" placeholder="如 CT-2026-0001、病理-2026-0001"></label>' +
      '<label class="row"><span class="k">发生时间 <i>*</i></span>' +
      '<input id="qcEviOccur" type="text" placeholder="YYYY-MM-DD HH:mm:ss" value="' + S.esc(r.diagDate) + ' 09:00:00"></label>' +
      '<label class="row"><span class="k">上传时间 <i>*</i></span>' +
      '<input id="qcEviUpload" type="text" placeholder="YYYY-MM-DD HH:mm:ss" value="' + S.esc(today) + '"></label>' +
      '<label class="row"><span class="k">材料正文</span>' +
      '<textarea id="qcEviBody" rows="5" placeholder="可粘贴材料原文；留空则按材料类型生成默认正文"></textarea></label>' +
      '<div class="qc-note">校验规则：<b>发生时间不得晚于上传时间</b>；晚于则标记为「错付」，' +
      '不阻止保存，但会在材料卡片上标红提示。</div>' +
      '</div>';
    U.modal('新增分期佐证材料（结果ID: ' + r.resultId + '）', body,
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="pf:evi:save">保存材料</button>');
  }
  function saveEvidenceForm() {
    var el = function (id) { return document.getElementById(id); };
    var t = el('qcEviType'), o = el('qcEviOccur'), u = el('qcEviUpload'), b = el('qcEviBody'), no = el('qcEviNo');
    if (!t || !o || !u) return;
    var res = S.addEvidence(P.caseKey, P.caseInd || P.ind, {
      type: t.value, reportNo: no ? no.value : '', occurTime: o.value, uploadTime: u.value,
      body: b ? b.value : ''
    }, S.caseByKey(P.caseInd || P.ind, P.caseKey));
    if (!res.ok) { U.toast('保存失败：' + res.error); return; }
    U.closeModal();
    U.toast(res.check.ok
      ? '已新增材料（时间校验通过，当前共 ' + res.total + ' 条）'
      : '已新增材料，但时间校验不通过：' + res.check.reason + '，已标记「错付」');
    if (window.qcRender) window.qcRender('qc-pf-case');
    if (P.caseInd === 'NQ-01') {
      var cur = S.caseByKey('NQ-01', P.caseKey);
      if (cur) pfBasisChanged(cur, '新增分期佐证材料（依据变更）');
    }
  }

  /* 分期佐证材料索引：一材料一卡片（编号 / 类型 / 发生时间 / 上传时间 / 校验 + 正文）。
     list 可传入已算好的材料，避免重复生成。 */
  function evidenceBody(r, list) {
    var indId = r.ind || P.ind;
    list = list || S.evidenceOf(r.key, indId, r) || [];
    if (!list.length) {
      return U.note('该结果暂未关联分期佐证材料。可点右上角「新增材料」补录。');
    }
    var cards = list.map(function (ev) {
      var ps = (ev.paragraphs || []).map(function (p) {
        if (/^[一二三四五六七八九十]+、/.test(p)) {
          return '<p class="qc-evi-sec">' + S.esc(p) + '</p>';
        }
        return '<p>' + S.esc(p) + '</p>';
      }).join('');
      var chk = ev.check || S.eviCheck(ev.occurTime, ev.uploadTime);
      return '<article class="qc-evi' + (chk.ok ? '' : ' bad') + '">' +
        '<header class="qc-evi-hd">' +
        '<span class="no">' + S.esc(ev.no) + '</span>' +
        '<span class="t">' + S.esc(ev.type) + '</span>' +
        (ev.reportNo ? '<span class="tm">报告号 ' + S.esc(ev.reportNo) + '</span>' : '') +
        '<span class="tm">发生 ' + S.esc(ev.occurTime) + '</span>' +
        '<span class="tm">上传 ' + S.esc(ev.uploadTime) + '</span>' +
        (chk.ok ? U.badge('通过', 'success') : U.badge('错付', 'danger')) +
        '<span class="acts">' +
        '<button class="qc-link danger" data-qc="pf:evi:del:' + S.esc((r.ind || indId) + ':' + r.key + ':' + ev.no) + '">删除</button>' +
        '</span>' +
        '</header>' +
        (chk.ok ? '' : '<div class="qc-evi-warn">时间校验不通过：' + S.esc(chk.reason) + '</div>') +
        '<div class="qc-evi-bd">' + ps + '</div>' +
        '</article>';
    }).join('');
    return '<div class="qc-evi-list">' + cards + '</div>';
  }

  /* ---------- TNM 分期质控（嵌在居民指标结果详情里） ---------- */
  var TQ_CANCER = { C34: '肺', C50: '乳腺', C18: '结直肠', C16: '胃', C22: '肝', C53: '宫颈' };
  /* 病例 → TNM 记录（优先取真实记录，否则按病例事实构造一条待质控记录） */
  function tnmRecOf(r) {
    var D = window.TQD;
    if (!D) return null;
    var real = D.findByMrn ? D.findByMrn(r.mrn) : null;
    if (real) return { rec: real, virtual: false };
    var code = String(r.ptnm || '').trim();
    if (!/^[cp]?T/i.test(code)) code = 'p' + (code || 'T2N0M0');
    if (!/^[cp]T/i.test(code)) code = 'p' + code;
    var ln = r.lymph == null || String(r.lymph).trim() === '' ? '' : String(r.lymph).trim();
    var rec = {
      id: 'TNM-V-' + (r.resultId || r.key),
      mrn: r.mrn, patientId: 'P-' + String(r.resultId || ''),
      visitId: 'V-' + String(r.resultId || '') + '-01',
      cancerType: TQ_CANCER[r.cancer] || '肺',
      tnmCode: code,
      ajccVersion: '第8版',
      /* 临床分期以临床/影像资料为依据；术后病理分期以病理报告为依据 */
      basisType: r.ind === 'NQ-03' ? '病理' : (r.ind === 'NQ-01' ? '临床' : '影像+病理'),
      lymphNodes: ln,
      metastasis: /M1/i.test(code) ? '见影像报告（远处转移）' : '',
      diagDate: r.diagDate || '',
      assessedAt: r.treatDate || r.diagDate || '',
      assessor: r.doctor || '质控员',
      status: '待质控',
      responsible: r.doctor || ''
    };
    return { rec: rec, virtual: true };
  }
  /* 病例的「分期佐证材料索引」→ TNM 校验用的佐证形状（type 只认 影像/病理） */
  function tnmEvsOf(r, list) {
    return (list || []).filter(function (e) {
      return /影像|CT|MRI|PET|超声|胃镜|肠镜/.test(e.type) || /病理|会诊/.test(e.type);
    }).map(function (e) {
      return {
        id: e.no, type: /病理|会诊/.test(e.type) ? '病理' : '影像',
        reportNo: e.no, uploadAt: (e.uploadTime || '').slice(0, 10),
        summary: (e.paragraphs || []).join(' ').slice(0, 60)
      };
    });
  }
  /* TNM 分期质控区（N1/N2/N5 结论 + N3 主记录） */
  /* TNM 分期质控区：只呈现「逻辑一致性」质控问题（N1）。
     自动检查 T/N/M 分期是否符合临床或病理依据的逻辑关系，识别如
     「N 分期为阳性但无淋巴结转移数」「M1 但无转移部位」这类矛盾项。
     主记录字段、质量评分、组合码校验都已分别上移或移除，本卡只列矛盾项。 */
  function tnmQcBlock(r, eviList) {
    var D = window.TQD;
    if (!D) return U.note('TNM 分期质控模块未加载，暂无法校验。');
    var pack = tnmRecOf(r);
    if (!pack) return U.note('未找到该病例的 TNM 分期记录。');
    var evs = tnmEvsOf(r, eviList);
    /* 只要逻辑一致性问题（L1~L6），不含组合码与评分提示 */
    var lg = D.logicCheck(pack.rec, evs);
    if (!lg.length) {
      return '<div class="qc-tq-pass">✓ 未发现逻辑一致性矛盾项：' +
        'T/N/M 分期与分期依据、淋巴结转移数、远处转移部位相互一致。</div>';
    }
    /* 错误在前、警告次之、提示最后 */
    var order = { '错误': 0, '警告': 1, '提示': 2 };
    lg.sort(function (a, b) { return (order[a.level] || 9) - (order[b.level] || 9); });
    var rows = lg.map(function (x) {
      var t = { '错误': 'danger', '警告': 'caution', '提示': 'info' }[x.level] || 'neutral';
      return '<div class="it ' + t + '">' + U.badge(x.level, t) +
        '<span class="src">' + S.esc(x.code || '') + '</span>' +
        '<span class="d">' + S.esc(x.detail) + '</span></div>';
    }).join('');
    var errs = lg.filter(function (x) { return x.level === '错误'; }).length;
    var warns = lg.filter(function (x) { return x.level === '警告'; }).length;
    return '<div class="qc-tq">' +
      '<div class="qc-tq-sum">共 <b>' + lg.length + '</b> 个质控问题' +
      (errs ? ' · <span style="color:#a3253b">错误 ' + errs + '</span>' : '') +
      (warns ? ' · <span style="color:#8a6314">警告 ' + warns + '</span>' : '') +
      ' · 按严重程度排列</div>' +
      '<div class="qc-tq-issues">' + rows + '</div>' +
      '</div>';
  }

  /* ==================== 下钻指示条 ==================== */
  /* 不再有「行/列」控件：表格形态由筛选条自动决定。这条只负责让用户知道
     当前处于哪一级下钻，并提供返回上一级 + 明细入口。 */
  function drillBar() {
    var trail = '<span class="qc-pf-trail"><span class="lb">当前范围</span>' +
      '<span class="lv on">全省</span>';
    if (P.city) trail += '<span class="sep">▸</span><span class="lv on">' + S.esc(S.cityName(P.city)) + '</span>';
    if (P.county) trail += '<span class="sep">▸</span><span class="lv on">' + S.esc(P.county) + '</span>';
    /* 街道 / 社区：展示但标注按区县统计（质控数据只到机构） */
    if (P.street) trail += '<span class="sep">▸</span><span class="lv">' + S.esc(P.street) + '</span>';
    if (P.community) trail += '<span class="sep">▸</span><span class="lv">' + S.esc(P.community) + '</span>';
    if (P.org) trail += '<span class="sep">▸</span><span class="lv on">' + S.esc((S.org(P.org) || {}).name || P.org) + '</span>';
    if (P.cancer) trail += '<span class="sep">▸</span><span class="lv on">' + S.esc(S.cancer(P.cancer).name) + '</span>';
    trail += '</span>';
    /* 选到街道/社区时说明数据口径，避免误以为数据精确到该社区 */
    var hint = (P.street || P.community)
      ? '<span class="qc-pf-hint">已选到' + (P.community ? '社区' : '街道') +
        '，质控数据仅到机构层级，按所属' + (P.county ? P.county : '设区市') + '统计</span>'
      : '';
    /* 地区 + 机构同时存在时，把取数口径写在界面上（口径见 syncRegionWithOrg）：
       明细只算这家机构，地区只起"机构必须落在其中"的限定作用。 */
    if (P.org && P.city) {
      hint += '<span class="qc-pf-hint" style="color:#244765;background:#f2f7fd;border-color:#d7e5f5">' +
        '已选地区 + 机构：按<b>该机构</b>取数（机构隶属所选地区，不再叠加地区合计）</span>';
    }
    var back = (P.org || P.county || P.street || P.city || P.cancer)
      ? '<button class="btn btn-ghost btn-sm" data-qc="pf:upOne">← 返回上一级</button>' +
        '<button class="btn btn-ghost btn-sm" data-qc="filter:reset:pf2">回到全省</button>'
      : '';
    return '<div class="qc-pf-dimbar">' + trail + hint +
      '<span class="qc-pf-db-acts">' + back +
      '<button class="btn btn-ghost btn-sm" data-qc="pf:detailOpen">被质控数据明细</button></span>' +
      '</div>';
  }

  /* ==================== NQ-01 · TNM 分期质控三项增量能力 ==================== */
  /* 三项能力长在「临床分期评估率」链路里，面向同一批被质控病例：
     不依赖 TNM 台账种子（两边病案号不是同一套），基于病例本身 + 本页佐证计算。 */
  var PF_REAUDIT = {};

  /* TNM 记录快照：优先真实台账记录，否则按病例事实构造待质控记录 */
  function pfTnmRec(r) {
    var D = window.TQD;
    if (D && D.virtualRecordFromCase) {
      var rec = D.virtualRecordFromCase(r);
      /* 临床分期以影像/临床资料为依据；术后病理分期以病理报告为依据 */
      if (r.ind === 'NQ-01' || r.ind === 'NQ-03') {
        rec.basisType = r.ind === 'NQ-03' ? '病理' : '临床';
      }
      return rec;
    }
    var p = tnmRecOf(r);
    return p ? p.rec : null;
  }
  /* 本页佐证 → TNM 校验形状（影像/病理） */
  function pfTnmEvs(r) {
    var D = window.TQD;
    var list = S.evidenceOf(r.key, r.ind || P.ind, r) || [];
    if (D && D.virtualEvidencesFromCase) return D.virtualEvidencesFromCase(list);
    return tnmEvsOf(r, list);
  }
  /* 该病例的 TNM 质控状态（与详情页「质控问题」同一套口径） */
  function pfCaseState(r) {
    var D = window.TQD;
    if (!D) return { state: '待质控', issues: [], rec: null };
    var rec = pfTnmRec(r);
    if (!rec) return { state: '待质控', issues: [], rec: null };
    var evs = pfTnmEvs(r);
    var lg = D.logicCheck(rec, evs), cb = D.comboCheck(rec);
    var issues = lg.concat(cb.items.filter(function (x) { return x.level !== '通过'; }));
    var err = issues.some(function (x) { return x.level === '错误'; });
    return { state: err ? '需重新审核' : '待质控', issues: issues, rec: rec, evs: evs };
  }
  /* 是否缺关键佐证：分期依据要求的影像/病理，没有该类佐证或该类全部时间校验不通过 */
  function pfMissingEvidence(r) {
    var D = window.TQD;
    var list = S.evidenceOf(r.key, r.ind || P.ind, r) || [];
    var rec = pfTnmRec(r);
    var req = D && D.requiredEvidenceTypes ? D.requiredEvidenceTypes(rec && rec.basisType) : ['影像', '病理'];
    var miss = [], badOnly = [];
    var isPathEv = function (e) { return /病理|会诊/.test(e.type); };
    var isImgEv = function (e) { return !isPathEv(e) && /影像|CT|MRI|PET|超声|胃镜|肠镜/.test(e.type); };
    req.forEach(function (t) {
      var isPath = t === '病理';
      var same = list.filter(function (e) { return isPath ? isPathEv(e) : isImgEv(e); });
      if (!same.length) { miss.push(t); return; }
      if (!same.some(function (e) { return e.check && e.check.ok; })) badOnly.push(t);
    });
    return { miss: miss, badOnly: badOnly };
  }
  /* 当前在哪个页面：考核页用顶部筛选条，明细页用页面条件条 */
  function pfOnDetail() { return !!document.querySelector('[data-qcscope]'); }
  function pfInd() { return (pfOnDetail() && P.scope && P.scope.ind) || P.ind || 'NQ-01'; }
  /* 本页范围内的全部被质控病例（与考核页同一套筛选：地区/机构/癌种） */
  function pfScopeCases(indId) {
    var ofs = pfOnDetail() ? scopeOrgIds(P.scope) : effOrgIds();
    var cfs = pfOnDetail() ? scopeCancerIds(P.scope) : cancerFilter();
    var idx = S.mixIndex(ofs, cfs).filter(function (x) { return x.ind === indId; });
    var out = [];
    idx.forEach(function (e) {
      var r = S.caseByKey(indId, e.k);
      if (r) out.push(r);
    });
    return out;
  }
  /* 通用 CSV 下载 */
  function downloadCsv(csv, fileName) {
    try {
      var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url; link.download = fileName;
      document.body.appendChild(link); link.click();
      setTimeout(function () { URL.revokeObjectURL(url); link.remove(); }, 400);
    } catch (e) { U.toast('导出失败：' + (e && e.message ? e.message : '浏览器不支持')); }
  }
  function csvCell(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }

  /* ---- N4：批量导出未完成质控的 TNM 分期记录 ---- */
  function exportPendingTnm() {
    var indId = pfInd();
    var cases = pfScopeCases(indId);
    var rows = [];
    cases.forEach(function (r) {
      var st = pfCaseState(r);
      if (st.state === '校验通过') return;
      var rec = st.rec;
      if (!rec) return;
      var sc = window.TQD && rec ? window.TQD.scoreOf(rec, st.evs) : null;
      var probs = st.issues.map(function (x) { return x.detail; }).join('；');
      rows.push([rec.id, r.resultId, r.name, r.mrn, r.cancerName, rec.tnmCode,
        rec.ajccVersion, rec.basisType, sc ? sc.total : '', probs || '待质控']);
    });
    if (!rows.length) { U.toast('当前范围内没有未完成质控的 TNM 分期记录'); return; }
    var head = ['TNM记录ID', '结果ID', '居民姓名', '病案号', '癌种', 'TNM分期码', 'AJCC版本', '分期依据', '质量评分', '质控问题'];
    var csv = [head.map(csvCell).join(',')].concat(rows.map(function (x) { return x.map(csvCell).join(','); })).join('\r\n');
    downloadCsv(csv, 'TNM分期_待质控记录_' + indId + '_' + rows.length + '条.csv');
    U.toast('已导出待质控 TNM 分期记录 ' + rows.length + ' 条（CSV）');
  }

  /* ---- Z5：缺少关键佐证的病例清单 ---- */
  function missingEvidenceCases() {
    var indId = pfInd();
    var out = [];
    pfScopeCases(indId).forEach(function (r) {
      var m = pfMissingEvidence(r);
      if (!m.miss.length && !m.badOnly.length) return;
      out.push({ r: r, miss: m.miss, badOnly: m.badOnly });
    });
    return out;
  }
  function pfMissDesc(x) {
    var desc = [];
    if (x.miss.length) desc.push('缺少' + x.miss.join('、') + '报告');
    if (x.badOnly.length) desc.push(x.badOnly.join('、') + '报告时间校验未通过');
    return desc.join('；');
  }
  function missingEvidenceModal() {
    var list = missingEvidenceCases();
    if (!list.length) { U.toast('当前范围内没有缺少关键佐证的病例'); return; }
    var rows = list.slice(0, 200).map(function (x) {
      var r = x.r;
      return { cells: [
        { h: S.esc(r.name), cls: 'txt' },
        { h: S.esc(r.mrn), cls: 'txt' },
        { h: S.esc(r.cancerName), cls: 'txt' },
        { h: S.esc(r.orgShort || r.orgName), cls: 'txt' },
        { h: S.esc(r.diagDate), cls: 'txt' },
        { h: '<span style="color:#a3253b">' + S.esc(pfMissDesc(x)) + '</span>', cls: 'txt' },
        { h: '<button class="qc-link" data-qc="pf:case:' + S.esc(r.ind + ':' + r.key) + '">去处理</button>', cls: 'act' }
      ] };
    });
    U.modal('缺少关键佐证的病例（共 ' + list.length + ' 条）',
      '<div class="qc-note">按本页当前筛选范围统计：分期依据要求的影像/病理佐证缺失或时间校验未通过。' +
      (list.length > 200 ? '当前仅显示前 200 条，请缩小筛选范围。' : '') + '</div>' +
      U.table(['居民', '病案号', '癌种', '医院', '诊断日期', '缺失项', '操作'], rows, { compact: true }),
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="pf:miss:exp">导出清单</button>');
  }
  function exportMissingEvidence() {
    var list = missingEvidenceCases();
    if (!list.length) { U.toast('当前范围内没有缺少关键佐证的病例'); return; }
    var head = ['居民姓名', '病案号', '癌种', '医院', '诊断日期', '缺失项'];
    var csv = [head.map(csvCell).join(',')].concat(list.map(function (x) {
      return [x.r.name, x.r.mrn, x.r.cancerName, x.r.orgName, x.r.diagDate, pfMissDesc(x)].map(csvCell).join(',');
    })).join('\r\n');
    downloadCsv(csv, '缺关键佐证病例_' + (P.ind || 'NQ-01') + '_' + list.length + '条.csv');
    U.toast('已导出缺少关键佐证的病例 ' + list.length + ' 条（CSV）');
  }

  /* ---- N6：依据变更/人工判定 → 标记「需重新审核」并通知责任人 ---- */
  function pfReauditGet(r) { return PF_REAUDIT[r.ind + '|' + r.key] || null; }
  function pfReauditDo(r, who, reason) {
    var name = String(who == null ? '' : who).trim() || r.doctor || '质控员';
    var why = reason || '质控员判定需重新审核';
    PF_REAUDIT[r.ind + '|' + r.key] = { at: new Date().toISOString().slice(0, 16).replace('T', ' '), who: name, reason: why };
    return { ok: true, responsible: name, msg: '已标记「' + r.name + '」为需重新审核，已通知责任人 ' + name };
  }
  function pfReauditModal(indId, key) {
    var r = S.caseByKey(indId, key);
    if (!r) { U.toast('未找到该质控结果'); return; }
    var st = pfCaseState(r);
    var defaultWho = (st.rec && st.rec.responsible) || r.doctor || '';
    U.modal('标记需重新审核 · ' + S.esc(r.name),
      '<div class="qc-form">' +
      '<label class="row"><span class="k">责任人</span>' +
      '<input id="pfReauditWho" type="text" value="' + S.esc(defaultWho) + '" placeholder="如：李主任"></label>' +
      '<label class="row"><span class="k">重审原因</span>' +
      '<select id="pfReauditReason">' +
      ['分期依据变更（新增/删除佐证）', '分期依据变更（修改分期字段）', '质控员发现分期错误', '其他'].map(function (x) {
        return '<option value="' + S.esc(x) + '">' + S.esc(x) + '</option>';
      }).join('') +
      '</select></label>' +
      '<div class="qc-note">确认后该病例质控状态置为「需重新审核」，并按所选责任人写入通知留痕；责任人可修改。</div></div>',
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn btn-primary btn-sm" data-qc="pf:reaudit:do:' + S.esc(indId + ':' + key) + '">确认标记并通知</button>');
  }
  /* 依据变更：写操作（新增/删除佐证）后自动把病例标记为需重新审核并通知责任人 */
  function pfBasisChanged(r, reason) {
    var res = pfReauditDo(r, r.doctor || (pfCaseState(r).rec || {}).responsible || '', reason || '分期依据发生变更');
    if (res && res.ok) U.toast(res.msg);
    return res;
  }
  function pfReauditBadge(r) {
    var x = pfReauditGet(r);
    if (!x) return '';
    return ' ' + U.badge('需重新审核', 'danger');
  }

  /* ==================== 主渲染（三页共用入口） ==================== */
  /* qc-pf-nq0x：考核页（表格形态随筛选条自动下钻）
   * qc-pf-detail：被质控数据明细（独立页面）
   * qc-pf-case：病例质控详情（独立页面）
   * 三个页面同属本模块，pageId→指标由 P.ind 贯穿（明细/详情页沿用来源指标）。 */
  /* 深链恢复病例对象：支持手动粘贴 "#qc-pf-case|NQ-01|<病例键>"；
     键本身含 | 分隔，取第三段之后的全部。 */
  function parseCaseDeepLink() {
    if (P.caseInd && P.caseKey) return;
    var h = decodeURIComponent((location.hash || '').replace(/^#/, ''));
    if (h.indexOf('qc-pf-case|') === 0) {
      var seg = h.split('|');
      if (seg.length >= 4) { P.caseInd = seg[1]; P.caseKey = seg.slice(2).join('|'); }
    }
  }

  function render(pageId) {
    /* 审核修复 P0-02：报告期绑定 —— 年度筛选真正进入数据层，
       分子分母、判定抽样与病例日期都随年度变化（换回原年度数字可复现）。 */
    if (S.setPeriod) S.setPeriod(P.year || '2026');
    if (pageId && PAGEMAP[pageId]) P.ind = PAGEMAP[pageId];
    if (!P.ind) P.ind = 'NQ-01';
    /* 渲染前把「地区 × 机构」收敛到自洽状态（详见 syncRegionWithOrg）：
       静默执行，提示统一在用户操作（选机构 / 换地区）时给一次。 */
    syncRegionWithOrg(true);
    U.closeModal();

    if (pageId === 'qc-pf-detail') return renderDetailPage();
    if (pageId === 'qc-pf-case') { parseCaseDeepLink(); return renderCasePage(); }

    /* 表格形态由筛选条自动决定（设区市 → 医疗机构 → 癌种 自动下钻） */
    var i = curInd();
    var ax = autoAxis();
    var table = ax.col === 'none' ? singleTable(ax) : matrixTable(ax);

    /* 页头只留指标名 + 「查看判定规则」按钮：
       副标题（指标定义/分子/分母长文案）与右上角「六大绩效质控 · xxx」标签已按需求移除。
       指标定义与分子分母口径改在表格上方的 range note 里按需交代。 */
    return '<div class="qc-page">' +
      U.head(i.name, '', '', false,
        (P.ind === 'NQ-01'
          ? '<button class="btn btn-ghost btn-sm" data-qc="pf:miss">缺关键佐证病例</button>' +
            '<button class="btn btn-ghost btn-sm" data-qc="pf:pending">导出待质控TNM记录</button>'
          : '') +
        '<button class="btn btn-ghost btn-sm" data-qc="pf:toRules">查看判定规则</button>') +
      scopeBar() +
      drillBar() +
      table +
      '</div>';
  }

  /* ==================== 样式 ==================== */
  var CSS = [
    /* 筛选条 flex 单行：四项字段 + 重置/查询挤在同一行。
       .qc-scope 的通用规则（含「不要 overflow 裁剪」的说明）已上收到 qc-ui.js ——
       MDT 质控也复用同一个类，规则放这里会因为加载顺序时有时无。
       2026-10-28：本处原来写的是 overflow-x:auto，父级成了滚动容器后
       「所属地区」的级联面板被整条裁掉（只剩一条白边），故删除该声明。 */
    '#pageContainer .qc-scope{display:flex;flex-wrap:nowrap;align-items:flex-end;gap:10px;overflow:visible}',
    /* 下钻指示条：口径面包屑 + 返回上一级 + 明细入口（无「行/列」控件） */
    '#pageContainer .qc-pf-dimbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}',
    '#pageContainer .qc-pf-trail{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;color:#475569}',
    '#pageContainer .qc-pf-trail .lb{font-size:12px;color:#94a3b8;font-weight:600}',
    '#pageContainer .qc-pf-trail .lv{display:inline-flex;align-items:center;height:26px;padding:0 10px;border-radius:13px;background:#eef4fb;color:#244765;font-weight:600}',
    '#pageContainer .qc-pf-trail .sep{color:#cbd5e1}',
    /* 街道/社区级：只作层级展示（灰），因为数据到机构为止 */
    '#pageContainer .qc-pf-trail .lv:not(.on){background:#f4f7fa;color:#94a3b8}',
    '#pageContainer .qc-pf-hint{font-size:11.5px;color:#b54708;background:#fffbf5;border:1px solid #f0e0c8;border-radius:4px;padding:3px 8px;line-height:1.5}',
    '#pageContainer .qc-pf-db-acts{display:inline-flex;align-items:center;gap:8px;margin-left:auto}',
    /* 明细页判定页签沿用站内 .qc-tabs，这里只需保证与卡片间距 */
    '#pageContainer .qc-tabs+.qc-note{margin-top:0}',
    '#pageContainer .qc-tbl .abn-row td{background:#fdf3f4}',
    '#pageContainer .qc-tbl .sum-row td{background:#f8fafc;font-weight:600;border-top:2px solid #e2e8f0}',
    /* 交叉矩阵：单元格是链接按钮，去掉默认内边距让它贴着列头右对齐 */
    '#pageContainer .qc-tbl td.num .qc-link{padding:2px 0}',
    /* 被质控数据列表：居民/指标/科室三列是「主行 + 次行」双行单元格。
       主行深色 13px，次行浅灰 11.5px 等宽（身份证、编码、工号对齐好看），
       两行都 nowrap + ellipsis，靠 fit 测宽保证不挤压邻列。 */
    '#pageContainer .qc-tbl td .qc-pf-cell{display:flex;flex-direction:column;gap:2px;min-width:0}',
    '#pageContainer .qc-tbl td .qc-pf-cell .l1{font-size:13px;color:#1f2d3d;line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#pageContainer .qc-tbl td .qc-pf-cell .l2{font-size:11.5px;color:#8a94a6;line-height:1.3;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    /* 判定原因列允许两行换行（长文案不撑破表格，也不被截成半句）。
       必须压过 qc-ui.js 的 `#pageContainer table.qc-tbl.fixed td.txt{white-space:nowrap}`
       —— 那条是 (1,3,2) 权重，这里写成 td.txt.qc-pf-reason-cell 得 (1,4,2) 才生效。 */
    '#pageContainer table.qc-tbl.fixed td.txt.qc-pf-reason-cell{white-space:normal;line-height:1.45;color:#b42335}',
    '#pageContainer .qc-tbl td .qc-pf-reason{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
    /* 操作列「详情」按钮在窄列里不换行 */
    '#pageContainer .qc-tbl td.act .qc-link{white-space:nowrap}',
    /* 居民指标结果详情：四列键值表（键浅灰底、值白底），与登记系统台账同一观感。
       窄屏（<900px）缩小键列宽度，值仍完整换行。 */
    '#pageContainer .qc-res-tbl{width:100%;border-collapse:collapse;table-layout:fixed}',
    '#pageContainer .qc-res-tbl th{width:96px;padding:9px 12px;background:#f8fafc;border:1px solid #e8edf3;' +
      'font-size:12.5px;font-weight:600;color:#5b6673;text-align:left;vertical-align:middle;white-space:nowrap}',
    '#pageContainer .qc-res-tbl td{padding:9px 12px;border:1px solid #e8edf3;font-size:13px;color:#1f2d3d;' +
      'line-height:1.5;word-break:break-all;vertical-align:middle}',
    /* 值列宽窄配比：键窄、值宽（居民姓名/指标名称/判定原因都要能读完整） */
    '#pageContainer .qc-res-tbl col.c-k{width:104px}',
    '#pageContainer .qc-res-tbl col.c-v{width:auto}',
    '#pageContainer .qc-res-tbl td .badge{margin-right:2px}',
    '@media(max-width:900px){#pageContainer .qc-res-tbl th{width:86px;padding:8px 10px;font-size:12px}' +
      '#pageContainer .qc-res-tbl td{padding:8px 10px;font-size:12.5px}}',
    /* 筛选卡：条件行 + 判定页签行合并成一张卡，表格卡只放表格 */
    '#pageContainer .qc-filter-card{background:#fff;border:1px solid var(--border);border-radius:8px;' +
      'padding:14px 16px 8px;margin-bottom:12px}',
    '#pageContainer .qc-filter-card .qc-filter{margin-bottom:0}',
    /* 判定下拉的选项文案较长（带计数），窄屏时 select 会撑宽导致这一排折行；
       限定 max-width 让它与其它条件同排，超长由 text-overflow 省略。 */
    '#pageContainer .qc-filter-card [data-qcv="verdict"]{max-width:190px}',
    '#pageContainer .qc-filter-card .fg.w-mid{flex:1 1 0;min-width:0}',
    '#pageContainer .qc-filter-card .qc-tabs-inbar{margin:10px 0 0;border-bottom:0;gap:2px}',
    '#pageContainer .qc-filter-card .qc-tabs-inbar button{height:34px}',
    /* 分期佐证材料索引：一材料一卡片（头部编号/类型/发生时间/上传时间/校验 + 正文） */
    '.qc-evi-list{display:flex;flex-direction:column;gap:12px}',
    '.qc-evi{border:1px solid #e6ebf2;border-radius:6px;background:#fff;overflow:hidden}',
    '.qc-evi.bad{border-color:#f3c9ce;background:#fffbfb}',
    '.qc-evi-hd{display:flex;align-items:center;gap:10px;padding:9px 14px;background:#f7f9fc;' +
      'border-bottom:1px solid #eef2f7;flex-wrap:wrap}',
    '.qc-evi.bad .qc-evi-hd{background:#fdf3f4;border-bottom-color:#f3c9ce}',
    '.qc-evi-hd .no{font-size:12px;font-weight:700;color:#244765;background:#e8f0fa;' +
      'border-radius:3px;padding:1px 7px;font-variant-numeric:tabular-nums}',
    '.qc-evi-hd .t{font-size:13.5px;font-weight:700;color:#1f2d3d}',
    '.qc-evi-hd .tm{font-size:12px;color:#5b6673;font-variant-numeric:tabular-nums}',
    '.qc-evi-hd .acts{margin-left:auto;display:inline-flex;gap:10px}',
    '.qc-evi-hd .acts .qc-link{font-size:12px}',
    '.qc-evi-hd .acts .qc-link.danger{color:#b42335}',
    '.qc-evi-warn{padding:7px 14px;background:#fdf3f4;border-bottom:1px solid #f3c9ce;' +
      'font-size:12px;color:#b42335}',
    '.qc-evi-bd{padding:12px 16px 14px;font-size:13px;color:#334155;line-height:1.85}',
    '.qc-evi-bd p{margin:0 0 2px;text-indent:2em}',
    '.qc-evi-bd p.qc-evi-sec{text-indent:0;font-weight:700;color:#1f2d3d;margin:8px 0 2px}',
    '.qc-evi-bd p.qc-evi-sec:first-child{margin-top:0}',
    '@media(max-width:900px){.qc-evi-bd{padding:10px 12px 12px;font-size:12.5px;line-height:1.8}' +
      '.qc-evi-hd .tm{display:none}}',
    /* 新增材料弹窗的表单 */
    '.qc-form{display:flex;flex-direction:column;gap:12px}',
    '.qc-form .row{display:flex;align-items:flex-start;gap:12px}',
    '.qc-form .row .k{flex:0 0 88px;padding-top:7px;font-size:12.5px;color:#5b6673;text-align:right}',
    '.qc-form .row .k i{color:#b42335;font-style:normal}',
    '.qc-form .row select,.qc-form .row input,.qc-form .row textarea{flex:1;min-width:0;' +
      'height:32px;padding:0 10px;border:1px solid #d6dee8;border-radius:4px;font-size:13px;' +
      'color:#1f2d3d;background:#fff;font-family:inherit}',
    '.qc-form .row textarea{height:auto;padding:8px 10px;line-height:1.6;resize:vertical}',
    /* TNM 分期质控区：评分条 + 校验结论清单 */
    '.qc-tq-h{font-size:12.5px;font-weight:700;color:#5b6673;margin:16px 0 8px;' +
      'padding-left:8px;border-left:3px solid #244765;line-height:1.2}',
    '.qc-tq-score{display:flex;gap:20px;align-items:flex-start;padding:12px 14px;' +
      'background:#f8fafc;border:1px solid #e8edf3;border-radius:6px}',
    '.qc-tq-score .v{flex:0 0 auto;text-align:center;padding-right:16px;border-right:1px solid #e2e8f0}',
    '.qc-tq-score .v b{font-size:30px;color:#244765;font-variant-numeric:tabular-nums;line-height:1}',
    '.qc-tq-score .v .u{font-size:12px;color:#8a94a6;margin-left:2px}',
    '.qc-tq-score .v .g{display:block;margin-top:6px;font-size:12px;font-weight:700;' +
      'border-radius:10px;padding:1px 8px}',
    '.qc-tq-score .v .g.ok{background:#e8f6ec;color:#2b6b34}',
    '.qc-tq-score .v .g.mid{background:#fff7e6;color:#8a6314}',
    '.qc-tq-score .v .g.bad{background:#fdecef;color:#a3253b}',
    '.qc-tq-score .items{flex:1;display:flex;flex-direction:column;gap:7px;min-width:0}',
    '.qc-tq-score .it{display:flex;align-items:center;gap:10px;font-size:12.5px}',
    '.qc-tq-score .it .n{flex:0 0 84px;color:#475569}',
    '.qc-tq-score .it .bar{flex:0 0 120px;height:6px;background:#e6ebf2;border-radius:3px;overflow:hidden}',
    '.qc-tq-score .it .bar i{display:block;height:100%;background:#4b7bb5;border-radius:3px}',
    '.qc-tq-score .it .s{flex:0 0 54px;color:#1f2d3d;font-variant-numeric:tabular-nums}',
    '.qc-tq-score .it .f{flex:1;color:#b54708;font-size:11.5px;overflow:hidden;' +
      'text-overflow:ellipsis;white-space:nowrap;min-width:0}',
    '.qc-tq-score .pen{font-size:12px;color:#a3253b;margin-top:2px}',
    '.qc-tq-issues{display:flex;flex-direction:column;gap:6px}',
    '.qc-tq-issues .it{display:flex;align-items:baseline;gap:10px;padding:7px 12px;' +
      'border-radius:4px;font-size:12.5px;line-height:1.6}',
    '.qc-tq-issues .it.danger{background:#fdf3f4;border:1px solid #f3c9ce}',
    '.qc-tq-issues .it.caution{background:#fffbf5;border:1px solid #f0e0c8}',
    '.qc-tq-issues .it.info{background:#f5f8fc;border:1px solid #dde7f2}',
    '.qc-tq-issues .it .src{flex:0 0 60px;color:#8a94a6;font-size:11.5px}',
    '.qc-tq-issues .it .d{flex:1;color:#334155;min-width:0}',
    '.qc-tq-pass{padding:12px 14px;background:#f6fcf8;border:1px solid #cfe8d8;' +
      'border-radius:6px;color:#15803d;font-size:13px}',
    /* TNM 逻辑质控卡：问题条数汇总行 */
    '.qc-tq-sum{font-size:12.5px;color:#5b6673;margin-bottom:10px}',
    '.qc-tq-sum b{color:#1f2d3d;font-size:14px}',
    /* 详情表里的「质量评分」小徽标 */
    '.qc-tq-mini{display:inline-flex;align-items:baseline;gap:6px}',
    '.qc-tq-mini b{font-size:15px;color:#244765;font-variant-numeric:tabular-nums}',
    '.qc-tq-mini .g{font-size:11.5px;font-weight:700;border-radius:9px;padding:1px 7px}',
    '.qc-tq-mini .g.ok{background:#e8f6ec;color:#2b6b34}',
    '.qc-tq-mini .g.mid{background:#fff7e6;color:#8a6314}',
    '.qc-tq-mini .g.bad{background:#fdecef;color:#a3253b}',
    /* TNM 组合码格式不合法时的补充说明 */
    '.qc-tnm-bad{font-size:11.5px;color:#b42335;margin-left:2px}',
    /* 字段表里的「质控问题」通栏列表（与判定原因同为整行） */
    '.qc-issue-list{display:flex;flex-direction:column;gap:6px;padding:2px 0}',
    '.qc-issue-list .it{display:flex;align-items:baseline;gap:10px;padding:6px 12px;' +
      'border-radius:4px;font-size:12.5px;line-height:1.6}',
    '.qc-issue-list .it.danger{background:#fdf3f4;border:1px solid #f3c9ce}',
    '.qc-issue-list .it.caution{background:#fffbf5;border:1px solid #f0e0c8}',
    '.qc-issue-list .it.info{background:#f5f8fc;border:1px solid #dde7f2}',
    '.qc-issue-list .it .src{flex:0 0 60px;color:#8a94a6;font-size:11.5px}',
    '.qc-issue-list .it .d{flex:1;color:#334155;min-width:0}'
  ].join('\n');
  var styleEl = document.createElement('style');
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  /* ==================== 交互 ==================== */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-qc]') : null;
    if (!el) return;
    var a = el.getAttribute('data-qc');
    if (a.indexOf('pf:') !== 0 && a.indexOf('filter:') !== 0) return;

    /* 筛选条（统一读取）：year/city/county/org 走 data-qcf，cancer 走 data-qcp。
       表格形态随筛选条自动下钻，所以这里不需要再管任何「轴」状态。
       注意：「回到全省」用的 filter:reset:pf2 只清范围，不碰 P.ind。
       逐级联动：换了设区市 → 清区县与机构；换了区县 → 清该区县之外的机构。 */
    if (a.indexOf('filter:') === 0) {
      if (a.indexOf('reset') > 0) {
        P.city = ''; P.county = ''; P.org = ''; P.cancer = ''; P.year = '2026';
        P.street = ''; P.community = '';
        /* P.ind 不重置（维度由菜单页决定）；表格形态会随范围自动回落 */
      } else {
        var box = el.closest('.qc-filter');
        var reads = box ? box.querySelectorAll('[data-qcf],[data-qcp]') : [];
        for (var k = 0; k < reads.length; k++) {
          var attr = reads[k].hasAttribute('data-qcf') ? 'data-qcf' : 'data-qcp';
          var kk = reads[k].getAttribute(attr);
          var vv = reads[k].value;
          P[kk] = vv === '' || vv === '全部' || vv === '全部机构' || vv === '全部癌种' ? '' : vv;
        }
        /* 机构变了要校验是否落在当前市/区县内（地区改由级联控件负责）。
           取数规则见 syncRegionWithOrg：机构 ⊆ 地区；只选了机构时地区自动跟随机构。 */
        syncRegionWithOrg();
      }
      rerender();
      return;
    }

    /* 返回上一级：社区 → 街道 → 区县 → 设区市（再往下才是机构/癌种）
       地区层级由级联控件承载，这里同步清掉并重绘，控件会回到对应层级。 */
    if (a === 'pf:upOne') {
      if (P.cancer) P.cancer = '';
      else if (P.org) P.org = '';
      else if (P.community) P.community = '';
      else if (P.street) P.street = '';
      else if (P.county) P.county = '';
      else if (P.city) P.city = '';
      rerender(); return;
    }

    /* 跳转被质控数据（独立页面 qc-pf-detail）：
       不带条件 → 沿用当前筛选条范围；核对条件 → 用该行的交叉条件
       （如 city=3601;cancer=C34 = "南昌市 × 肺癌"）。 */
    if (a === 'pf:detailOpen') { openDetail(null); return; }
    if (a.indexOf('pf:x:') === 0) { openDetail(parseScope(a.slice('pf:x:'.length))); return; }
    /* 明细页内的判定页签 / 分页：只改状态重绘，不重置口径 */
    if (a.indexOf('pf:verdict:') === 0) {
      P.verdict = a.slice('pf:verdict:'.length); P.page = 1;
      window.qcRender('qc-pf-detail'); return;
    }
    if (a.indexOf('pf:page:') === 0) {
      P.page = parseInt(a.slice('pf:page:'.length), 10) || 1;
      window.qcRender('qc-pf-detail'); return;
    }
    if (a === 'pf:backList') { window.navigateTo('qc-pf-detail'); return; }
    if (a === 'pf:back') { window.navigateTo(pageOf()); return; }

    /* 居民指标结果详情（独立页面 qc-pf-case，不是弹层）：
       列表「详情」→ 页内展开字段表 + TNM 分期质控 + 分期佐证材料索引。 */
    if (a.indexOf('pf:case:') === 0) {
      var p = a.split(':');
      openResultPage(p[2], p.slice(3).join(':'));
      return;
    }
    /* 分子「修改」：复核时纠正"是否计入本指标分子"（演示口径，本次会话生效），
       改完就地重绘当前详情页。 */
    if (a.indexOf('pf:num:') === 0) {
      var np = a.split(':');
      var nInd = np[2], nKey = np.slice(3).join(':');
      var cur = S.caseByKey(nInd, nKey);
      if (!cur) { U.toast('未找到该质控结果'); return; }
      var nv = !(cur.inNumerator == null ? cur.v === 'ok' : cur.inNumerator);
      S.setCaseNumerator(nInd, nKey, nv);
      U.toast('分子已改为「' + (nv ? '是' : '否') + '」，判定结论按复核口径保留');
      if (window.qcRender) window.qcRender('qc-pf-case');
      return;
    }

    /* ---------- 分期佐证材料索引：新增 / 删除 / 导出 ---------- */
    if (a.indexOf('pf:evi:add:') === 0) {
      var ap = a.slice('pf:evi:add:'.length).split(':');
      var aInd = ap[0], aKey = ap.slice(1).join(':');
      var ar = S.caseByKey(aInd, aKey);
      if (!ar) { U.toast('未找到该质控结果'); return; }
      openAddEvidence(ar, aInd);
      return;
    }
    if (a.indexOf('pf:evi:del:') === 0) {
      var dp = a.slice('pf:evi:del:'.length).split(':');
      var dInd = dp[0], dKey = dp[1], dNo = dp[2];
      var dr = S.caseByKey(dInd, dKey);
      if (!dr) { U.toast('未找到该质控结果'); return; }
      U.modal('删除材料 ' + dNo,
        '<div class="qc-note warn">确定删除索引编号 <b>' + S.esc(dNo) + '</b> 的材料？' +
        '删除后该材料不再作为本结果的佐证依据（演示口径：本次会话内生效）。</div>',
        '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
        '<button class="btn btn-danger btn-sm" data-qc="pf:evi:delok:' + S.esc(dInd + ':' + dKey + ':' + dNo) + '">确定删除</button>');
      return;
    }
    if (a.indexOf('pf:evi:delok:') === 0) {
      var kp = a.slice('pf:evi:delok:'.length).split(':');
      var kInd = kp[0], kKey = kp[1], kNo = kp[2];
      var kr = S.caseByKey(kInd, kKey);
      if (!kr) { U.toast('未找到该质控结果'); return; }
      var del = S.delEvidence(kKey, kInd, kr, kNo);
      U.closeModal();
      U.toast(del.ok ? '已删除材料 ' + kNo + '（剩余 ' + del.total + ' 条）' : '删除失败：' + del.error);
      if (del.ok && window.qcRender) window.qcRender('qc-pf-case');
      if (del.ok && kInd === 'NQ-01') {
        var ra = pfReauditDo(kr, kr.doctor, '删除分期佐证材料（依据变更）');
        if (ra && ra.ok) U.toast('，已标记为需重新审核并通知责任人 ' + ra.responsible);
      }
      return;
    }
    if (a.indexOf('pf:evi:exp:') === 0) {
      var xp = a.slice('pf:evi:exp:'.length).split(':');
      var xInd = xp[0], xKey = xp.slice(1).join(':');
      var xr = S.caseByKey(xInd, xKey);
      if (!xr) { U.toast('未找到该质控结果'); return; }
      var csv = S.evidenceCsv(xKey, xInd, xr);
      try {
        var blob = new Blob(['\ufeff' + csv.csv], { type: 'text/csv;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url; link.download = csv.fileName;
        document.body.appendChild(link); link.click();
        setTimeout(function () { URL.revokeObjectURL(url); link.remove(); }, 400);
        U.toast('已导出材料索引 ' + csv.rows.length + ' 条（' + csv.fileName + '）');
      } catch (e) {
        U.toast('导出失败：' + (e && e.message ? e.message : '浏览器不支持'));
      }
      return;
    }
    if (a === 'pf:evi:save') {
      saveEvidenceForm();
      return;
    }
    /* 「查看 N 条证据诊疗记录」（台账字段版详情用）：弹层展示材料原文，
       与下方「分期佐证材料索引」同一份材料，只是不占页面高度。 */
    if (a.indexOf('pf:evi:') === 0) {
      var vp = a.slice('pf:evi:'.length).split(':');
      var vInd = vp[0], vKey = vp.slice(1).join(':');
      var vr = S.caseByKey(vInd, vKey);
      if (!vr) { U.toast('未找到该质控结果'); return; }
      U.modal('证据诊疗记录（结果ID: ' + vr.resultId + '）', evidenceBody(vr),
        '<button class="btn btn-ghost btn-sm" data-qc="modal:close">关闭</button>');
      return;
    }
    /* 审核修复 B02：「标记质控问题」「纳入整改」不再是纯 toast——
       按 病例键+规则 幂等创建病例级问题入台账（整改问题中心可见、可流转）。
       刷新后由正式后端落库；重复点击不会重复建单。 */
    if (a === 'pf:mark') {
      var mkInd = P.caseInd || P.ind;
      var mkr = S.addCaseProblems(mkInd, P.caseKey);
      if (mkr.error) { U.toast('未创建：' + mkr.error); return; }
      U.toast(mkr.created
        ? '已创建质控问题 ' + mkr.code + '（病例级问题共 ' + mkr.total + ' 条）'
        : '该病例已在问题台账（' + mkr.code + '），未重复创建');
      return;
    }
    /* 三项增量：缺关键佐证清单 / 导出待质控 / 标记重审 */
    if (a === 'pf:miss') { missingEvidenceModal(); return; }
    if (a === 'pf:miss:exp') { exportMissingEvidence(); return; }
    if (a === 'pf:pending') { exportPendingTnm(); return; }
    if (a.indexOf('pf:reaudit:do:') === 0) {
      var rp = a.slice('pf:reaudit:do:'.length).split(':');
      var rInd = rp[0], rKey = rp.slice(1).join(':');
      var rr = S.caseByKey(rInd, rKey);
      U.closeModal();
      if (!rr) { U.toast('未找到该质控结果'); return; }
      var whoEl = document.getElementById('pfReauditWho');
      var reasonEl = document.getElementById('pfReauditReason');
      var res2 = pfReauditDo(rr, whoEl ? whoEl.value : '', reasonEl ? reasonEl.value : '');
      U.toast(res2.msg, !res2.ok);
      if (res2.ok && window.qcRender) window.qcRender('qc-pf-case');
      return;
    }
    if (a.indexOf('pf:reaudit:') === 0) {
      var rq = a.slice('pf:reaudit:'.length).split(':');
      pfReauditModal(rq[0], rq.slice(1).join(':'));
      return;
    }
    if (a.indexOf('pf:fix:') === 0) {
      var fInd = P.caseInd || P.ind;
      var res = S.addCaseProblems(fInd, a.slice('pf:fix:'.length));
      if (res.error) { U.toast('未纳入整改：' + res.error); return; }
      U.toast(res.created
        ? '已创建整改问题 ' + res.code + '（病例级整改共 ' + res.total + ' 条，前往「整改问题」处理）'
        : '该病例已在整改清单（' + res.code + '），未重复创建');
      return;
    }

    /* 明细页条件条：应用/重置（设区市→机构联动由 change 事件即时重绘） */
    if (a === 'pf:scope:apply') { readDetailScope(el); window.qcRender('qc-pf-detail'); return; }
    if (a === 'pf:scope:reset') { P.scope = null; P.verdict = 'ALL'; P.page = 1; window.qcRender('qc-pf-detail'); return; }

    if (a === 'pf:toRules') { window.navigateTo('qc-rules'); return; }
    if (a === 'pf:toReport') { window.navigateTo('analysis-quality'); return; }
    /* 导出分母清单（病案号级 CSV，供试点机构核对圈定逻辑） */
    if (a.indexOf('pf:exportDen:') === 0) {
      var did = a.slice('pf:exportDen:'.length);
      var csv = S.denCsv(did, { orgIds: effOrgIds(), cancerIds: cancerFilter() });
      try {
        var blob = new Blob(['\ufeff' + csv.csv], { type: 'text/csv;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url; link.download = csv.fileName;
        document.body.appendChild(link); link.click();
        setTimeout(function () { URL.revokeObjectURL(url); link.remove(); }, 400);
        U.toast('已导出分母清单 ' + csv.rows.length + ' 条（' + csv.fileName + '）');
      } catch (e) {
        U.toast('导出失败：' + (e && e.message ? e.message : '浏览器不支持'));
      }
      return;
    }
  });

  /* 达标线来源切换已从界面移除（口径收敛到文档）：不再监听 data-qcl 的 change。
     若后台需要切换来源，直接调 S.setL1PassSource(indId, src) 后 rerender 即可。 */

  /* 读取明细页条件条里的下拉与关键字，写回 P.scope。
     地区条件由级联控件 onQcCascade 负责写 P.scope.city/county，这里读取时保留它们。 */
  function readDetailScope() {
    var box = document.querySelector('[data-qcscope]');
    if (!box) return;
    var sc = {};
    /* 保留级联已写好的地区条件 */
    if (P.scope) {
      ['city', 'county', 'street', 'community'].forEach(function (k) {
        if (P.scope[k]) sc[k] = P.scope[k];
      });
    }
    var sels = box.querySelectorAll('[data-qcs]');
    for (var k = 0; k < sels.length; k++) {
      var key = sels[k].getAttribute('data-qcs');
      /* 关键字输入框用 value 原样取值（去首尾空格），其余是下拉 */
      var val = String(sels[k].value == null ? '' : sels[k].value).trim();
      if (val) sc[key] = val;
    }
    /* 机构必须落在当前市/区县内；没选地区时让地区跟随机构（与考核页同一口径，
       见 syncRegionWithOrg）—— 否则条件是"全省 + 某机构"，级联框却显示"全部地区"，
       界面与实际取数对不上。 */
    if (sc.org) {
      var o = S.org(sc.org);
      if (!o || (sc.city && o.city !== sc.city) || (sc.county && o.county !== sc.county)) {
        delete sc.org;
        if (!o || sc.city) U.toast('所选医疗机构不在当前地区内，已清空机构条件（按地区统计）');
      } else if (!sc.city) {
        sc.city = o.city || '';
        sc.county = o.county || '';
      }
    }
    P.scope = Object.keys(sc).length ? sc : null;
    P.page = 1;
  }
  /* 明细页条件条：机构下拉变化时即时重绘（癌种/指标只是暂存，点「查询」才生效）；
     判定下拉同样即时生效（原来是一排页签，点了就切，现在也要保持"点了就切"的手感）。 */
  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) return;
    if (!document.querySelector('[data-qcscope]')) return;
    /* 判定下拉：直接切状态重绘，不经过 readDetailScope（它只读 data-qcs） */
    if (el.getAttribute('data-qcv') === 'verdict') {
      P.verdict = el.value || 'ALL';
      P.page = 1;
      if (window.qcRender) window.qcRender('qc-pf-detail');
      return;
    }
    if (el.getAttribute('data-qcs') !== 'org') return;
    readDetailScope();
    if (window.qcRender) window.qcRender('qc-pf-detail');
  });
  /* 关键字输入框回车即查询（与站内其他检索框一致，不必再点按钮） */
  document.addEventListener('keydown', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) return;
    if (el.getAttribute('data-qcs') !== 'keyword') return;
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    if (!document.querySelector('[data-qcscope]')) return;
    readDetailScope();
    if (window.qcRender) window.qcRender('qc-pf-detail');
  });

  window.qcPerformance = {
    pageIds: [
      'qc-pf-nq01', 'qc-pf-nq02', 'qc-pf-nq03', 'qc-pf-nq04', 'qc-pf-nq05', 'qc-pf-nq06',
      'qc-performance',
      'qc-pf-detail', 'qc-pf-case'
    ],
    render: render,
    state: P,
    /* 隐藏页的面包屑锚点：挂在"来源指标"那一页下，extra 为当前条件/病例。
       app.html 的 updateBreadcrumb 包装层调用它（找不到返回 null 走默认逻辑）。
       2026-12-08：详情页的父级必须用**记录自己的指标**（P.caseInd），
       不能用当前页面指标（P.ind）—— 合并台账里点开的可能是别的指标的行，
       否则会出现"临床分期评估率 › 分子病理检测率 · 病例详情"这种自相矛盾的面包屑。 */
    crumb: function (id) {
      if (id === 'qc-pf-detail') return { menuId: pageOf(P.ind), extra: scopeLabel(P.scope) };
      if (id === 'qc-pf-case') {
        var ci = P.caseInd || P.ind;
        var i = S.ind(ci) || curInd();
        return { menuId: pageOf(ci), extra: i.short + ' · 病例详情' };
      }
      return null;
    }
  };
})();
