/* ============================================================================
   远程会诊质控（window.RCQ）
   ----------------------------------------------------------------------------
   三个视图：
     ① 质控待处置队列（默认）—— 按处置优先级分组的待办列表，不是筛选+表格模板
     ② 会诊质控处置单 #rcq-case|<会诊ID> —— 一次会诊的三段台账 + 审计流水
     ③ 统计与报表 —— 三区各标分母，导出范围 = 当前筛选
   数据层：window.RCQD（remote-consult-qc-data.js）
   样式件：window.qcUI（qc-ui.js），只复用，不另写一套视觉
   事件：全部走本模块前缀 rcq:，文档级代理只认自己的前缀，绝不碰别的模块
   ========================================================================== */
(function () {
  'use strict';

  var D = window.RCQD;
  var U = window.qcUI;
  if (!D || !U) { return; }


  var ST = {
    tab: 'ledger',           /* ledger 会诊台账 | queue 质控待处置 | stats 统计与报表 */
    /* 一套筛选条件，三个视图共用：台账用 name/patient/from/to，待处置与统计用 org/range/keyword。
       哪个视图改了筛选，别的视图也会跟着变——但页面上始终显示当前生效的条件，不会悄悄少数据。 */
    filter: { org: '', range: '', keyword: '', name: '', patient: '', from: '', to: '' },
    page: { ledger: 1 },     /* 台账分页 */
    newFiles: [],            /* 「发起会诊」已选附件文件名（只存名字，不存内容） */
    detailId: '',
    retTab: '',              /* 进处置单前所在的页签，返回时回到原页签 */
    tip: '',                 /* 提交后的一次性提示（说明本单去了哪个分组） */
    nextCid: '',             /* 提交后「查看下一件」的目标 */
    collapsed: {},           /* 分组折叠状态 */
    scroll: 0                /* 进处置单前的队列滚动位置，返回时恢复（不让人重新找位置） */
  };
  var PER_LEDGER = 20;       /* 台账每页 20 条，与业务系统列表口径一致 */

  /* ==================== 小工具 ==================== */
  function E(s) { return D.esc(s); }
  /* qcUI.table 对字符串单元格做 esc()，只有 {h:html} 对象单元格才原样输出 HTML。
     凡是单元格里要放按钮/徽标/带样式的片段，必须用 H() 包一层，否则页面上会显示源码。 */
  function H(html) { return { h: html }; }
  function el(id) { return document.getElementById(id); }
  function grid2(a, b) { return U.grid2(a, b); }
  /* 缺失项统一成「标签字符串」：申请阶段的 missing 是字符串数组（必备资料名），
     反馈/归档阶段是 {k,label} 对象数组。直接 indexOf(字符串) 在对象数组上恒为 -1，
     会让所有必备项徽标都显示成绿色通过 —— 所以展示/比对前一律先归一化。 */
  function missLabels(list) {
    return (list || []).map(function (x) {
      return (x && typeof x === 'object') ? (x.label || x.k || '') : String(x);
    }).filter(function (s) { return s; });
  }
  function val(id) { var n = el(id); return n ? String(n.value || '').trim() : ''; }
  function has(k) { var m = (location.hash || '').replace(/^#/, ''); return decodeURIComponent(m).indexOf(k) === 0; }
  function arg(k) { var m = decodeURIComponent((location.hash || '').replace(/^#/, '')); return m.slice(k.length); }

  function bucketOf(k) {
    var bs = D.RULES.BUCKETS, i;
    for (i = 0; i < bs.length; i++) { if (bs[i].k === k) return bs[i]; }
    return { k: k, t: k, tone: 'warn', hint: '' };
  }
  function toneTone(t) { return t === 'bad' ? 'danger' : t === 'ok' ? 'success' : 'caution'; }

  /* 台账 15 列里，「质控状态」列放不下长桶名（「反馈要素 / 方案问题」会折成 4 行），
     台账用短标签 + title 带全称；「待处置」页签与处置单仍用完整桶名，不影响判定语义。 */
  var SHORT_BUCKET = {
    timeout: '超时未响应', highrisk: '高风险', rectify: '整改中', confirm: '待确认',
    lowq: '低质量', fbprob: '反馈问题', unclosed: '未闭环', passed: '已通过'
  };

  /* 一次会诊对外的状态标记：直接表达「现在卡在哪一步」 */
  function stateBadge(c) {
    var b = bucketOf(c.bucket);
    return U.badge(b.t, toneTone(b.tone));
  }
  function stateBadgeShort(c) {
    var b = bucketOf(c.bucket);
    return '<span title="' + E(b.t) + '">' + U.badge(SHORT_BUCKET[c.bucket] || b.t, toneTone(b.tone)) + '</span>';
  }

  /* ==================== 筛选（自建，避免与其它质控模块抢通用 filter:*） ==================== */
  var ORG_ANY = '__any__';

  function orgSelect() {
    var orgs = D.orgOptions(), cur = ST.filter.org;
    var opts = '<option value="">全部申请机构</option>';
    for (var i = 0; i < orgs.length; i++) {
      opts += '<option value="' + E(orgs[i]) + '"' + (orgs[i] === cur ? ' selected' : '') + '>' + E(orgs[i]) + '</option>';
    }
    return opts;
  }
  function rangeSelect() {
    var rs = D.RULES.RANGES, cur = ST.filter.range, opts = '';
    for (var i = 0; i < rs.length; i++) {
      opts += '<option value="' + E(rs[i][0]) + '"' + (rs[i][0] === cur ? ' selected' : '') + '>' + E(rs[i][1]) + '</option>';
    }
    return opts;
  }
  /* 台账筛选条：会诊名称（模糊）/ 患者姓名（模糊）/ 会诊时间（开始-结束日期）；
     左侧「+ 新建远程会诊」，右侧「搜索」「重置」——与业务系统列表页一致的排布。 */
  function ledgerFilterBar() {
    var f = ST.filter;
    return '<div class="qc-filter rcq-ledger-filter" data-rcq-filter="1">' +
      '<div class="fg"><label>会诊名称</label><input type="text" data-rcqf="name" value="' + E(f.name) + '" placeholder="模糊查询"></div>' +
      '<div class="fg"><label>患者姓名</label><input type="text" data-rcqf="patient" value="' + E(f.patient) + '" placeholder="模糊查询"></div>' +
      '<div class="fg"><label>会诊时间</label>' +
      '<div class="rcq-dates"><input type="date" data-rcqf="from" value="' + E(f.from) + '" title="开始日期">' +
      '<span class="rcq-dash">-</span>' +
      '<input type="date" data-rcqf="to" value="' + E(f.to) + '" title="结束日期"></div></div>' +
      '<div class="acts">' +
      '<button class="btn btn-primary btn-sm" data-qc="rcq:search">搜索</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:filter:reset">重置</button>' +
      '</div></div>' +
      '<div class="rcq-ledger-acts"><button class="btn btn-primary" data-qc="rcq:new">+ 新建</button>' +
      '<span class="rcq-dim">新建会诊后立即按规则自动质控，可在「待处置」或本表「操作」列进入处置单</span></div>';
  }
  /* 待处置 / 统计用的筛选条（机构 / 请求时间 / 关键字），与台账筛选互相独立地展示 */
  function filterBar() {
    var kw = ST.filter.keyword;
    return '<div class="qc-filter" data-rcq-filter="1">' +
      '<div class="fg"><label>申请机构</label><select data-rcqf="org">' + orgSelect() + '</select></div>' +
      '<div class="fg"><label>请求时间</label><select data-rcqf="range">' + rangeSelect() + '</select></div>' +
      '<div class="fg"><label>会诊 / 患者 / 反馈 / 归档 ID</label>' +
      '<input type="text" data-rcqf="keyword" value="' + E(kw) + '" placeholder="如 C004、P36010004、F003、A005"></div>' +
      '<div class="acts">' +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:filter:reset">重置筛选</button>' +
      '</div></div>';
  }
  function readFilter() {
    var box = el('pageContainer');
    var out = { org: '', range: '', keyword: '', name: '', patient: '', from: '', to: '' };
    if (!box) return out;
    var els = box.querySelectorAll('[data-rcqf]'), i, k;
    for (i = 0; i < els.length; i++) {
      k = els[i].getAttribute('data-rcqf');
      if (k in out) out[k] = String(els[i].value || '').trim();
    }
    /* 视图里没有的筛选控件不要把手里的条件抹成空：只覆盖页面上真实出现的字段 */
    var shown = {};
    for (i = 0; i < els.length; i++) shown[els[i].getAttribute('data-rcqf')] = 1;
    Object.keys(ST.filter).forEach(function (key) { if (!shown[key]) out[key] = ST.filter[key]; });
    return out;
  }
  function sameFilter(a, b) {
    return a.org === b.org && a.range === b.range && a.keyword === b.keyword &&
      a.name === b.name && a.patient === b.patient && a.from === b.from && a.to === b.to;
  }
  function filterLabel(f, count) {
    f = f || ST.filter;
    var parts = [];
    parts.push('机构：' + (f.org || '全部'));
    var rn = '全部时间';
    D.RULES.RANGES.forEach(function (r) { if (r[0] === f.range) rn = r[1]; });
    parts.push('请求时间：' + rn);
    if (f.name) parts.push('会诊名称：' + f.name);
    if (f.patient) parts.push('患者姓名：' + f.patient);
    if (f.from || f.to) parts.push('会诊日期：' + (f.from || '不限') + ' 至 ' + (f.to || '不限'));
    if (f.keyword) parts.push('关键字：' + f.keyword);
    parts.push('范围：' + count + ' 次会诊');
    return parts.join(' · ');
  }

  /* ==================== 数据源与同步（3 个「加载」功能点的入口） ==================== */
  function sourceCard() {
    var rows = [
      ['request', '远程会诊请求', '申请机构 / 申请人 / 患者 / 上传资料清单 / 请求时间 / 状态'],
      ['feedback', '专家反馈', '会诊ID / 专家ID / 指导意见 / 音视频记录ID / 结构化结论 / 反馈时间'],
      ['archive', '会诊归档', '归档ID / 关联转诊ID / 治疗流程更新标记 / 归档时间']
    ];
    var trs = rows.map(function (r) {
      var m = D.sourceMeta(r[0]);
      return '<tr><td><b>' + E(r[1]) + '</b></td>' +
        '<td class="rcq-dim">' + E(r[2]) + '</td>' +
        '<td>' + E(String(m.count)) + ' 条</td>' +
        '<td class="rcq-dim">' + E(m.lastLoaded || '—') + '</td>' +
        '<td>' + U.btn('重新加载', 'rcq:reload:' + r[0]) + '</td></tr>';
    }).join('');
    return U.card('数据源与同步',
      '<div class="qc-tw"><table class="qc-tbl"><thead><tr>' +
      '<th>数据表</th><th>字段</th><th>当前条数</th><th>最近装载</th><th>操作</th>' +
      '</tr></thead><tbody>' + trs + '</tbody></table></div>' +
      '<div class="rcq-gap">数据来源为内置演示种子 + 浏览器本地持久化（无后端接口）。「重新加载」= 重新读取该表种子并重算法定规则，已有质控处置记录不会丢失。</div>',
      '', '', true);
  }

  /* ==================== 视图 ① 质控待处置队列 ==================== */
  function queueKpis(q) {
    var cnt = {};
    q.groups.forEach(function (g) { cnt[g.k] = g.items.length; });
    var g = function (k) { return cnt[k] || 0; };
    var pending = q.total - g('passed');
    return U.kpis([
      { l: '待处置会诊', v: String(pending), unit: '件', tone: pending ? 'warn' : 'up', m: '队列内 ' + q.total + ' 件，其中全流程已通过 ' + g('passed') + ' 件' },
      { l: '超时未响应', v: String(g('timeout')), unit: '件', tone: g('timeout') ? 'bad' : 'up', m: '超过 ' + D.RULES.TIMEOUT_HOURS + ' 小时未响应' },
      { l: '高风险待审查', v: String(g('highrisk')), unit: '件', tone: g('highrisk') ? 'bad' : 'up', m: '已自动触发紧急审查' },
      { l: '整改 / 待确认', v: String(g('rectify') + g('confirm')), unit: '件', tone: 'warn', m: '整改中 ' + g('rectify') + ' · 待专家确认 ' + g('confirm') },
      { l: '反馈 / 归档问题', v: String(g('lowq') + g('fbprob') + g('unclosed')), unit: '件', tone: 'warn', m: '低质量 ' + g('lowq') + ' · 要素方案 ' + g('fbprob') + ' · 未闭环 ' + g('unclosed') }
    ], 5);
  }

  /* ==================== 视图 ① 会诊台账（模块默认页，从「发起会诊」看起） ==================== */
  /* 台账一行 = 一次会诊的基本信息 + 当前质控结论。列与业务系统的远程会诊列表一致，
     只是多了「质控状态」列与「处置单」入口——质控结论必须和会诊同一行出现，否则用户
     看到一条会诊却不知道它有没有问题。 */
  function ledgerRows() {
    return D.filtered(ST.filter);
  }
  function ledgerTable(list) {
    var pg = U.slice(list, ST.page.ledger, PER_LEDGER);
    var rows = pg.rows.map(function (c, i) {
      var r = c.r;
      return {
        cells: [
          { h: E(String((pg.page - 1) * PER_LEDGER + i + 1)), cls: 'num' },
          H('<b>' + E(r.patientName || '—') + '</b>'),
          { h: E(r.idCard || '—'), cls: 'txt' },
          { h: E(r.gender || '—'), cls: 'center' },
          E(r.phone || '—'),
          { h: E(r.consultName || '—'), cls: 'txt' },
          { h: E(r.consultDate || '—'), cls: 'txt' },
          { h: E(r.startTime || '—'), cls: 'txt' },
          { h: E(r.endTime || '—'), cls: 'txt' },
          { h: E(r.host || '—'), cls: 'txt' },
          { h: E(r.experts || '—'), cls: 'txt' },
          { h: E(r.place || '—'), cls: 'txt' },
          { h: '<span class="rcq-clamp" title="' + E(r.content || '') + '">' + E(r.content || '—') + '</span>', cls: 'txt' },
          { h: stateBadgeShort(c) },
          { h: U.btn('处置单', 'rcq:open:' + c.cid) }
        ]
      };
    });
    /* 列宽按百分比给（不是 fit 算宽度）：15 列用 fit 会到 1800px 以上，台账必须横向滚动才能
       看到「操作」列，与「一屏看全台账」的用法不符。固定列宽后窄屏也不重叠，内容列自己截断。 */
    /* 列宽总和必须精确 =100%：超过 100% 浏览器会按比例压缩所有列，徽标列就会折行。
       质控状态列需 ≥ (5字徽标76px + 单元格内边距24px) / 表宽967px ≈ 10.3%，给 11%。 */
    return U.table(['序号', '患者姓名', '身份证号', '性别', '联系电话', '会诊名称', '会诊日期', '开始时间', '结束时间', '主持人', '参会专家', '会诊地点', '会诊内容', '质控状态', '操作'],
      rows, {
        widths: ['3%', '6%', '8%', '3%', '6%', '9%', '8%', '7%', '7%', '6.5%', '7%', '6%', '7.5%', '11%', '5%'],
        align: { 1: 'center', 3: 'center', 13: 'center', 14: 'center' },
        empty: '暂无数据'
      }) + (list.length ? U.pager(list.length, pg.page, PER_LEDGER, 'rcq:ledgerpage') : '');
  }
  function ledgerView() {
    var list = ledgerRows();
    var out = U.head('远程会诊质控',
      '从发起远程会诊开始，逐条检查申请资料 / 专家反馈 / 归档闭环 · ' + filterLabel(ST.filter, list.length),
      '', false,
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:list:timeout">超时预警清单</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:list:unclosed">未闭环清单</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:rules">判定口径</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:fp">功能点覆盖对照</button>');
    out += tabs();
    out += ledgerFilterBar();
    out += U.card('', list.length ? ledgerTable(list) : U.note('暂无数据。可以「+ 新建」发起一次远程会诊，或「重置」筛选条件回到全部会诊。', true), '', '', true);
    return out;
  }

  /* ---- 发起远程会诊弹窗（居民信息 + 远程会诊信息 + 附件材料） ---- */
  function newConsultModal() {
    ST.newFiles = [];
    var t = todayStr();
    var body =
      '<div class="rcq-sub-t">居民信息</div>' +
      grid2(
        formRow('身份证号', '<input id="rcqN-idCard" type="text" maxlength="18" placeholder="请输入18位身份证号">') +
        formRow('姓名', '<input id="rcqN-patientName" type="text" placeholder="请输入姓名">'),
        formRow('性别', '<select id="rcqN-gender"><option value="">请选择性别</option><option value="男">男</option><option value="女">女</option></select>') +
        formRow('联系电话', '<input id="rcqN-phone" type="text" maxlength="11" placeholder="请输入联系电话">')
      ) +
      '<div class="rcq-sub-t">远程会诊信息</div>' +
      grid2(
        formRow('会诊名称', '<input id="rcqN-consultName" type="text" placeholder="请输入会诊名称">') +
        formRow('主持人', '<input id="rcqN-host" type="text" value="' + E(D.INITIATOR.host) + '">'),
        formRow('开始时间', '<input id="rcqN-startTime" type="datetime-local" value="' + E(t) + 'T10:00">') +
        formRow('结束时间', '<input id="rcqN-endTime" type="datetime-local" value="' + E(t) + 'T11:00">')
      ) +
      formRow('参会专家', '<input id="rcqN-experts" type="text" placeholder="请输入参会专家，如 E01·张教授、E03·李主任">') +
      formRow('会诊地点', '<textarea id="rcqN-place" placeholder="请输入会诊地点"></textarea>') +
      formRow('会诊内容', '<textarea id="rcqN-content" placeholder="请输入会诊内容"></textarea>') +
      '<div class="rcq-sub-t">附件材料</div>' +
      '<div class="rcq-upload">' +
      '<label class="rcq-drop" for="rcqN-files"><span class="rcq-plus">+</span></label>' +
      '<input id="rcqN-files" type="file" multiple accept=".jpg,.jpeg,.png,.gif" style="display:none">' +
      '<div class="rcq-dim">支持图片文件（.jpg,.jpeg,.png,.gif）。文件名含「病理 / 影像·CT·MR·X线·超声 / 病历·摘要·出院记录」的会自动归入对应的必备材料项。</div>' +
      '</div>' +
      '<div id="rcqN-fileList" class="rcq-chips"></div>' +
      '<div class="rcq-gap">申请机构与申请人取当前会诊中心（' + E(D.INITIATOR.org) + ' / ' + E(D.INITIATOR.applicant) +
      '）。附件只登记文件名清单，不上传文件内容——真实接口接通后替换本条即可。</div>';
    U.modal('新增远程会诊', body,
      '<button class="btn btn-primary btn-sm" data-qc="rcq:submitnew">提交</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>');
  }
  function submitNewConsult() {
    var o = {
      idCard: val('rcqN-idCard'), patientName: val('rcqN-patientName'), gender: val('rcqN-gender'),
      phone: val('rcqN-phone'), consultName: val('rcqN-consultName'), host: val('rcqN-host'),
      startTime: val('rcqN-startTime'), endTime: val('rcqN-endTime'),
      experts: val('rcqN-experts'), place: val('rcqN-place'), content: val('rcqN-content'),
      consultDate: (val('rcqN-startTime') || '').slice(0, 10) || todayStr(),
      attachments: ST.newFiles.slice()
    };
    var rr = D.createConsult(o);
    if (!rr || rr.ok === false) { U.toast((rr && rr.message) || '提交失败，请检查必填项'); return; }
    U.closeModal();
    ST.tab = 'ledger';
    ST.page.ledger = 1;
    ST.detailId = '';
    ST.tip = '';
    ST.nextCid = '';
    /* 附件清单是这一次「新建」的输入，提交成功后必须清空：
       否则下次打开新建弹窗会沿用上一单的文件名，把别的患者的材料算进本单必备项。 */
    ST.newFiles = [];
    try { history.replaceState(null, '', '#rcq-workbench'); } catch (e) {}
    refresh();
    U.toast('已发起远程会诊 ' + rr.id + '，当前归入「' + bucketOf(rr.bucket).t + '」');
  }

  function queueTable(items) {
    var rows = items.map(function (c) {
      return {
        cells: [
          H(U.link(c.cid, 'rcq:open:' + c.cid)),
          H(E(c.r.org) + (c.rc && c.rc.orgOk ? '' : ' ' + U.badge('白名单外', 'danger'))),
          E(c.r.patientId),
          E(c.r.applicant),
          E(D.esc(c.r.requestAt)),
          H(c.ageHours >= 0 ? '<span class="rcq-dim">' + c.ageHours + 'h</span>' : '—'),
          E(c.block),
          H(U.btn('查看处置单', 'rcq:open:' + c.cid))
        ]
      };
    });
    return U.table(['会诊ID', '申请机构', '患者ID', '申请人', '请求时间', '已等待', '当前阻断', ''], rows, {
      fit: true, align: { 5: 'center' }, empty: '该分组在当前筛选下没有会诊'
    });
  }

  function queueView() {
    var q = D.queue(ST.filter);
    var out = '';
    out += U.head('远程会诊质控',
      '按处置优先级排队的待办会诊 · ' + filterLabel(ST.filter, q.total) +
      (q.total !== q.allTotal ? '（库内共 ' + q.allTotal + ' 次）' : ''),
      '', false,
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:list:timeout">超时预警清单</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:list:unclosed">未闭环清单</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:rules">判定口径</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:fp">功能点覆盖对照</button>');

    out += tabs();
    out += filterBar();
    out += queueKpis(q);

    if (!q.total) {
      out += U.card('', U.note('当前筛选下没有会诊：' + E(filterLabel(ST.filter, 0)) +
        '。可以「重置筛选」回到全部会诊，或调整机构 / 时间 / 关键字。', true));
      out += sourceCard();
      return out;
    }

    q.groups.forEach(function (g) {
      var open = !ST.collapsed[g.k];
      var head = '<span class="rcq-grp-t">' + E(g.t) + '</span>' +
        U.badge(g.items.length + ' 件', g.items.length ? toneTone(g.tone) : 'neutral') +
        '<span class="rcq-grp-h">' + E(g.hint) + '</span>';
      var body = g.items.length
        ? queueTable(g.items)
        : '<div class="qc-empty">该分组在当前筛选下没有会诊</div>';
      out += U.card('', '<div class="rcq-grp' + (open ? '' : ' off') + '">' +
        '<button class="rcq-grp-hd" data-qc="rcq:fold:' + g.k + '">' +
        '<span class="rcq-caret">' + (open ? '▾' : '▸') + '</span>' + head + '</button>' +
        '<div class="rcq-grp-bd">' + body + '</div></div>', '', '', true);
    });

    out += sourceCard();
    return out;
  }

  function tabs() {
    return '<div class="qc-tabs">' +
      '<button class="' + (ST.tab === 'ledger' ? 'on' : '') + '" data-qc="rcq:tab:ledger">会诊台账</button>' +
      '<button class="' + (ST.tab === 'queue' ? 'on' : '') + '" data-qc="rcq:tab:queue">质控待处置</button>' +
      '<button class="' + (ST.tab === 'stats' ? 'on' : '') + '" data-qc="rcq:tab:stats">统计与报表</button>' +
      '</div>';
  }

  /* ==================== 视图 ② 会诊质控处置单 ==================== */
  function caseViews() {
    var cid = ST.detailId;
    var c = D.consult(cid);
    if (!c || !c.r) {
      return U.head('会诊质控处置单', '会诊 ' + cid, '', false, U.btn('返回列表', 'rcq:back')) +
        U.card('', U.note('关联数据缺失：库内找不到会诊 <b>' + E(cid) + '</b> 的申请记录，无法开展质控。' +
          '可能出现的原因：会诊ID 输错、数据被重置、或该会诊已被删除。已清空当前选择，请返回列表重新选择。', true));
    }
    var out = caseHead(c);
    out += caseTip(c);
    out += stageApply(c);
    out += stageFeedback(c);
    out += stageArchive(c);
    out += auditTrail(c);
    return out;
  }

  function caseHead(c) {
    var b = bucketOf(c.bucket);
    var kv = [
      ['会诊ID', c.cid], ['患者ID', c.r.patientId],
      ['申请机构', c.r.org + (c.rc.orgOk ? '' : '（不在白名单）')], ['申请人', c.r.applicant],
      ['请求时间', c.r.requestAt], ['已等待', c.ageHours + ' 小时'],
      ['当前分组', b.t], ['质控结论', c.conclusion]
    ];
    return U.head('会诊质控处置单 · ' + c.cid, c.r.org + ' · ' + c.r.applicant + ' 于 ' + c.r.requestAt + ' 发起', '', false,
      U.btn('返回列表', 'rcq:back') +
      (ST.nextCid ? U.btn('查看下一件 ' + ST.nextCid, 'rcq:open:' + ST.nextCid, 'btn btn-sm') : '') +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:rules">判定口径</button>') +
      U.card('', U.kv(kv, 4), '', '', true);
  }

  function caseTip(c) {
    if (!ST.tip) return '';
    return U.note(E(ST.tip) + (ST.nextCid ? ' 可点右上「查看下一件 ' + E(ST.nextCid) + '」继续处理。' : ''), true);
  }

  /* ---- 阶段一：申请 ---- */
  function stageApply(c) {
    var rc = c.rc;
    var mats = D.RULES.REQUIRED_MATERIALS.map(function (m) {
      return U.badge(m, missLabels(rc.missing).indexOf(m) >= 0 ? 'danger' : 'success') + ' ';
    }).join('');
    var body = '';
    body += U.kv([
      ['上传资料清单', (c.r.materials || []).join('、') || '（空）'],
      ['必备项核对', mats],
      ['机构资质', rc.orgOk ? U.badge('在白名单内', 'success') : U.badge('不在白名单', 'danger')],
      ['响应时限', rc.timeout
        ? U.badge('已超时 ' + rc.hours + 'h', 'danger')
        : U.badge('未超时（' + rc.hours + 'h）', 'success')],
      ['请求状态', E(c.r.status)],
      ['申请阶段判定', rc.passed ? U.badge('通过', 'success') : U.badge('待处置', 'caution')]
    ], 3);

    if (rc.problems.length) {
      body += U.note(rc.problems.map(function (p) {
        return '<b>' + E(p.type) + '</b>：' + E(p.detail);
      }).join('<br>'), true);
    } else {
      body += U.note('必备资料齐全、申请机构在白名单内、未超时，申请阶段无阻断项。');
    }

    body += pendBlock(c, '申请');
    body += dispoList(c, '申请');

    var acts = '';
    acts += '<button class="btn btn-sm" data-qc="rcq:op:申请:' + c.cid + '">提交请求质控意见</button>';
    if (c.pendReq) acts += '<button class="btn btn-ghost btn-sm" data-qc="rcq:resolve:申请:' + c.cid + '">责任人已处理完成</button>';

    return U.card('阶段一 · 会诊申请', body, '校验申请资料完整性 / 验证申请机构资质 / 输出请求超时预警 / 标记需整改',
      acts);
  }

  /* ---- 阶段二：专家反馈 ---- */
  function stageFeedback(c) {
    if (!c.fbs.length) {
      return U.card('阶段二 · 专家反馈', U.note(
        '关联数据缺失：该会诊已完成申请，但库内没有任何专家反馈记录（专家尚未反馈或未回传）。' +
        '反馈阶段的完整性校验、方案合理性校验、一致性评估均无可评估对象；' +
        '流程闭环判定相应停在「反馈」节点。申请阶段仍可正常处置。', true),
        '校验反馈完整性 / 验证指导方案合理性 / 反馈一致性评估', '', true);
    }

    var body = '';
    body += U.note('同一会诊存在 ' + c.fbs.length + ' 条反馈，一致性评估：<b>' + E(c.cons.level) + '</b>' +
      ((c.cons.conflicts || []).length ? '（识别出 ' + c.cons.conflicts.length + ' 处矛盾建议）' : '') +
      (c.cons.revised ? '（' + c.cons.revised + ' 次修改留痕）' : '') + '。');
    body += U.btn('查看一致性评估报告', 'rcq:cons:' + c.cid);

    c.fcs.forEach(function (x) {
      var f = x.f, fc = x.c;
      var stTone = f.status === '已确认' ? 'success' : f.status === '低质量' ? 'danger' : f.status === '待专家确认' ? 'caution' : 'neutral';
      var miss = D.RULES.REQUIRED_FEEDBACK.map(function (r) {
        return U.badge(r.label, missLabels(fc.missing).indexOf(r.label) >= 0 ? 'danger' : 'success') + ' ';
      }).join('');
      var st0 = f.structured || {};
      var concl = [st0.diagnosis, st0.treatment, st0.followup].filter(function (s) { return String(s || '').trim(); }).join(' / ');
      var rowKv = [
        ['专家ID', f.expertId], ['反馈时间', f.feedbackAt], ['反馈状态', U.badge(f.status, stTone)],
        ['音视频记录ID', f.avId || '（无）'], ['结构化结论', concl || '（空）'],
        ['反馈版本', 'v' + f.version + (f.revisions && f.revisions.length ? '（' + f.revisions.length + ' 次修改）' : '')]
      ];
      var det = U.kv(rowKv, 3) +
        U.kv([['必要要素', miss],
          ['方案合理性', fc.guidelineOk
            ? U.badge('符合规则表', 'success')
            : U.badge('不符合规则表', 'danger') + ' <span class="rcq-dim">' + E(fc.guidelineNote || '') + '</span>']], 2);
      if (!fc.guidelineOk) {
        det += U.note('方案合规性判定不符合：' + E(fc.guidelineNote || '推荐方案与演示规则表不一致') +
          '（判定依据为可替换的演示规则表，非真实临床指南推理）。', true);
      }
      if (f.guidance) det += '<div class="rcq-advice">' + E(f.guidance) + '</div>';
      if (fc.missing.length) {
        det += U.note('缺失要素：' + E(missLabels(fc.missing).join('、')) + '——反馈要素不完整，需补正。', true);
      }

      var acts = '<button class="btn btn-sm" data-qc="rcq:op:反馈:' + c.cid + ':' + f.feedbackId + '">提交反馈质控修正意见</button>';
      if (f.status === '待专家确认') acts += '<button class="btn btn-ghost btn-sm" data-qc="rcq:confirm:' + f.feedbackId + '">登记专家已确认</button>';
      if (f.status !== '低质量' && (fc.lowQuality || fc.missing.length)) {
        acts += '<button class="btn btn-ghost btn-sm" data-qc="rcq:lowq:' + f.feedbackId + '">标记低质量</button>';
      }

      body += '<div class="rcq-fb"><div class="rcq-fb-hd">' + E(f.feedbackId) + ' · ' + E(f.expertId) +
        ' ' + U.badge(f.status, stTone) + '</div>' + det + (acts ? '<div class="rcq-acts">' + acts + '</div>' : '') + '</div>';
    });

    return U.card('阶段二 · 专家反馈', body,
      '校验反馈完整性 / 验证指导方案合理性 / 输出反馈一致性评估 / 标记低质量反馈', '', true);
  }

  /* ---- 阶段三：归档 ---- */
  function stageArchive(c) {
    if (!c.a) {
      return U.card('阶段三 · 会诊归档', U.note(
        '关联数据缺失：该会诊没有归档记录（未归档），因此归档完整性、流程闭环状态、风险等级均无法判定。' +
        '流程闭环四节点里「执行 → 归档」为断裂，需人工介入。', true),
        '校验归档完整性 / 验证流程闭环状态 / 标记高风险归档', '', true);
    }
    var a = c.a, ac = c.ac;
    var fields = D.RULES.REQUIRED_ARCHIVE.map(function (r) {
      var v = '';
      if (r.k === 'treatmentUpdated') v = a.treatmentUpdated ? '是' : '';
      else v = a[r.k] == null ? '' : String(a[r.k]);
      var miss = missLabels(ac.missing).indexOf(r.label) >= 0;
      return U.badge(r.label + (miss ? '（缺）' : ''), miss ? 'danger' : 'success') + ' ';
    }).join('');

    var body = U.kv([
      ['归档ID', a.archiveId], ['关联转诊ID', a.referralId || '（缺）'],
      ['治疗流程更新', a.treatmentUpdated ? U.badge('已更新', 'success') : U.badge('未标记', 'danger')],
      ['归档时间', a.archiveAt || '（缺）'],
      ['归档状态', E(a.status)], ['完整性评分', ac.score + ' / 100']
    ], 3);
    body += U.kv([['必要字段核对', fields],
      ['风险 / 审查', (a.risk === '高风险' ? U.badge('高风险', 'danger') : U.badge('常规', 'neutral')) + ' ' +
        (a.review ? U.badge(a.review, a.review === '已审查' ? 'success' : 'caution') : '')]], 2);

    /* 节点说明必须说清「为什么卡在这」，不能是静态文案：
       A005 这种情况字段全齐、评分 100，卡的是归档状态「流程中断」，若照抄
       「归档字段不完整或未归档」，就会和上面的 100/100 自相矛盾。 */
    var pendFb = (c.fbs || []).some(function (f) { return f.status !== '已确认'; });
    var whyApply = !c.rc.orgOk ? '申请机构不在白名单'
      : c.rc.missing.length ? '缺必备资料：' + c.rc.missing.join('、')
        : c.rc.timeout ? '超时 ' + c.rc.hours + 'h 未响应'
          : c.pendReq ? '申请阶段质控意见待责任人处理' : '申请阶段存在未处置的重大缺陷';
    var whyFeed = !c.fbs.length ? '该会诊尚无专家反馈'
      : pendFb ? '存在未终版反馈（待专家确认 / 低质量），执行依据未锁定'
        : c.fcs.filter(function (x) { return x.c.missing.length; }).length ? '反馈缺必要要素'
          : '专家方案与规则表不符';
    /* 执行节点的失败原因有三种：没打更新标记 / 反馈没终版 / 反馈要素方案没过。
       不能一律落到「会诊未执行」——C014 明明打了更新标记，说没执行会误导。 */
    var whyExec = a.treatmentUpdated !== true ? '治疗流程更新标记缺失（未标记已更新）'
      : pendFb ? '治疗流程已更新，但反馈未终版，执行依据未锁定'
        : !ac.steps['反馈'] ? '治疗流程已更新，但反馈未通过要素/方案校验，执行依据不完整'
          : '会诊未执行（治疗流程未按反馈更新）';
    var whyArch = a.status !== '已归档' ? '归档状态为「' + a.status + '」，未完成归档'
      : ac.missing.length ? '归档必要字段缺 ' + ac.missing.length + ' 项：' + missLabels(ac.missing).join('、')
        : a.review === '待审查' ? '高风险归档待紧急审查，审查完成后才算闭环'
          : '归档字段不完整';

    var tl = [
      { title: '申请', state: ac.steps['申请'] ? 'ok' : 'bad', desc: ac.steps['申请'] ? '申请资料齐全、机构资质有效、未超时' : whyApply },
      { title: '反馈', state: ac.steps['反馈'] ? 'ok' : 'bad', desc: ac.steps['反馈'] ? '专家反馈要素齐全、方案合规、已确认' : whyFeed },
      { title: '执行', state: ac.steps['执行'] ? 'ok' : 'bad', desc: ac.steps['执行'] ? '治疗流程已按反馈更新' : whyExec },
      { title: '归档', state: ac.steps['归档'] ? 'ok' : 'bad', desc: ac.steps['归档'] ? '归档字段完整且已审查，流程闭环' : whyArch }
    ];
    body += '<div class="rcq-tl-wrap"><div class="rcq-tl-t">流程闭环四节点' +
      '<span class="rcq-dim"> · 完整性评分只衡量归档 4 个必要字段，与闭环状态是两件事</span></div>' + U.timeline(tl) + '</div>';

    /* 结论必须由四节点实际状态推出：ac.problems 只收录了「归档字段缺失/流程中断/反馈未终版/
       申请未通过/紧急审查中」这几类归档口径的问题，反馈要素缺失或方案不合规不在其中。
       若只按 problems 是否为空下结论，就会出现「四节点未全通却写已闭环」的假结论
       （例如 C014：反馈缺随访计划，节点红着，问题分类却是空的）。 */
    var nodeDesc = { '申请': whyApply, '反馈': whyFeed, '执行': whyExec, '归档': whyArch };
    if (ac.problems.length) {
      body += U.note('问题分类：' + ac.problems.map(function (p) {
        return '<b>' + E(p.type) + '</b>（' + E(p.detail) + '）';
      }).join('；'), true);
    }
    if (!ac.closed) {
      body += U.note('未闭环：' + ac.broken.map(function (k) {
        return '<b>' + E(k) + '</b>（' + E(nodeDesc[k] || '未通过') + '）';
      }).join('；') + '——流程未走完，不能视为归档闭环。', true);
    } else if (!ac.problems.length) {
      body += U.note('归档字段完整，申请 → 反馈 → 执行 → 归档 四节点全通，流程已闭环。');
    }

    body += pendBlock(c, '归档');
    body += dispoList(c, '归档');

    var acts = '<button class="btn btn-sm" data-qc="rcq:op:归档:' + c.cid + '">提交归档质控意见</button>';
    if (c.pendAr) acts += '<button class="btn btn-ghost btn-sm" data-qc="rcq:resolve:归档:' + c.cid + '">责任人已处理完成</button>';
    if (a.risk !== '高风险') acts += '<button class="btn btn-ghost btn-sm" data-qc="rcq:risk:' + a.archiveId + '">标记高风险归档</button>';
    if (a.review === '待审查') acts += '<button class="btn btn-sm" data-qc="rcq:review:' + a.archiveId + '">完成紧急审查</button>';

    return U.card('阶段三 · 会诊归档与流程闭环', body,
      '校验归档完整性 / 验证流程闭环状态 / 输出未闭环预警 / 标记高风险归档', acts);
  }

  function pendBlock(c, stage) {
    var p = stage === '申请' ? c.pendReq : c.pendAr;
    if (!p) return '';
    var overdue = p.due && p.due < todayStr();
    return U.note('待处置：<b>' + E(p.kind) + '</b> 已指派 <b>' + E(p.owner) + '</b>，限期 <b>' + E(p.due || '未设') + '</b>' +
      (overdue ? ' ' + U.badge('已逾期', 'danger') : '') + '<br>' + E(p.text), true);
  }
  function todayStr() {
    var d = new Date(), m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (dd < 10 ? '0' + dd : dd);
  }

  function dispoList(c, stage) {
    var list = (c.dispo || []).filter(function (x) { return x.stage === stage; });
    if (!list.length) return '';
    var rows = list.map(function (x) {
      return [E(x.id), E(x.kind), E(x.text), E(x.owner), E(x.due || '—'),
        H(x.resolved ? U.badge('已销号', 'success') : U.badge('待处理', 'caution')), E(x.at)];
    });
    return '<div class="rcq-sub-t">本阶段质控处置记录</div>' +
      U.table(['处置ID', '类型', '意见', '责任人', '限期', '状态', '提交时间'], rows, { fit: true, compact: true });
  }

  function auditTrail(c) {
    var dis = (c.dispo || []).map(function (x) {
      return { title: x.kind + '（' + x.stage + '）', date: x.at, desc: E(x.text) + ' · 责任人 ' + E(x.owner) + (x.resolved ? ' · 已销号' : ''), state: x.resolved ? 'ok' : 'miss' };
    });
    var logs = (D.logs() || []).filter(function (l) { return l.target === c.cid || l.target === (c.a && c.a.archiveId) || (c.fbs || []).some(function (f) { return f.feedbackId === l.target; }); })
      .map(function (l) {
        return { title: l.action, date: l.at, desc: E(l.detail || ''), state: 'ok' };
      });
    /* 通知（指派责任人 / 请专家确认 / 通知专家改进 / 触发紧急审查）也要在流水中留痕，
       否则「已通知专家改进」只是数据里的一条记录，质控人员看不到发给了谁。 */
    var mine = [c.cid, (c.a && c.a.archiveId) || ''];
    (c.fbs || []).forEach(function (f) { mine.push(f.feedbackId); });
    var nts = (D.notices() || []).filter(function (n) { return n.target && mine.indexOf(n.target) >= 0; })
      .map(function (n) { return { title: '通知 · ' + n.type, date: n.at, desc: E(n.text), state: 'ok' }; });
    var items = dis.concat(logs).concat(nts);
    if (!items.length) return U.card('审计流水', U.note('该会诊还没有质控处置记录。'), '', '', true);
    items.sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); });
    return U.card('审计流水', U.timeline(items),
      '处置记录 ' + dis.length + ' 条 + 系统动作 ' + logs.length + ' 条 + 通知 ' + nts.length + ' 条', '', true);
  }

  /* ==================== 视图 ③ 统计与报表 ==================== */
  function statsView() {
    var ids = D.filtered(ST.filter).map(function (c) { return c.cid; });
    var out = U.head('远程会诊质控 · 统计与报表',
      filterLabel(ST.filter, ids.length) + ' · 下列所有比率与导出均以此范围为分母', '', false,
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:rules">判定口径</button>' +
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:fp">功能点覆盖对照</button>');
    out += tabs();
    out += filterBar();
    if (!ids.length) {
      out += U.card('', U.note('当前筛选下没有会诊，统计与导出均无数据。请调整机构 / 时间 / 关键字，或「重置筛选」。', true));
      return out;
    }
    out += requestStats(ids);
    out += feedbackStats(ids);
    out += archiveStats(ids);
    return out;
  }

  function typeBars(obj) {
    return U.barChart(Object.keys(obj).map(function (k) { return { l: k, v: obj[k] }; }));
  }

  function requestStats(ids) {
    var s = D.stats('request', ids);
    var body = U.kpis([
      { l: '会诊请求', v: String(s.total), unit: '条', m: '分母：请求条数' },
      { l: '请求通过率', v: String(s.passRate), unit: '%', tone: s.passRate >= 60 ? 'up' : 'warn', m: '通过 ' + s.passed + ' / ' + s.total },
      { l: '超时率', v: String(s.timeoutRate), unit: '%', tone: s.timeoutRate ? 'bad' : 'up', m: '超时 ' + s.timeout + ' / ' + s.total },
      { l: '整改中', v: String(s.rectifyPending), unit: '条', tone: s.rectifyPending ? 'warn' : 'up', m: '申请阶段待责任人处理' }
    ], 4);
    body += '<div class="rcq-sub-t">问题类型分布（同类可叠加，故合计可大于请求数）</div>' + typeBars(s.problemTypes);
    body += U.note('导出使用当前筛选范围（' + E(filterLabel(ST.filter, ids.length)) + '），表头写明统计范围与分母定义。');
    return U.card('远程会诊请求质控结果', body,
      '通过率 / 问题类型分布 / 超时率',
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:export:request">导出请求质控结果报表</button>');
  }

  function feedbackStats(ids) {
    var s = D.stats('feedback', ids);
    var body = U.kpis([
      { l: '专家反馈', v: String(s.total), unit: '条', m: '分母：反馈条数' },
      { l: '方案合规率', v: String(s.complianceRate), unit: '%', tone: s.complianceRate >= 70 ? 'up' : 'warn', m: '合规 ' + s.compliant + ' / ' + s.total + ' 条反馈' },
      { l: '专家参与度', v: String(s.participationRate), unit: '%', tone: 'up', m: '有反馈的会诊 ' + s.withFb + ' / ' + s.consultTotal + ' 次' },
      { l: '修改频率', v: String(s.revisionFreq), unit: '次/条', tone: s.revisionFreq ? 'warn' : 'up', m: '修改记录 ' + s.revisions + ' 次 / ' + s.total + ' 条反馈' },
      { l: '低质量 / 矛盾', v: s.lowQuality + ' / ' + s.conflicts, unit: '', tone: (s.lowQuality || s.conflicts) ? 'bad' : 'up', m: '低质量已通知专家改进；矛盾=同一病例多份反馈结论冲突' }
    ], 5);
    body += '<div class="rcq-sub-t">要素缺失条数（按反馈条计，一条反馈可缺多项）</div>' +
      typeBars({ '缺失要素的反馈': s.missingElem, '缺诊断意见': countMissing(ids, '诊断意见'), '缺治疗建议': countMissing(ids, '治疗建议'), '缺随访计划': countMissing(ids, '随访计划') });
    body += U.note('参与度分母是<b>会诊次数</b>，合规率与修改频率分母是<b>反馈条数</b>——口径不同，不相加、不合成综合得分。');
    return U.card('远程会诊专家反馈质控分析', body,
      '方案合规率 / 专家参与度 / 修改频率 / 一致性',
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:export:feedback">导出反馈质控分析报表</button>');
  }

  function countMissing(ids, label) {
    var n = 0, d = D.feedbacks();
    d.forEach(function (f) {
      if (ids.indexOf(f.consultId) < 0) return;
      if (missLabels(D.fbCheck(f).missing).indexOf(label) >= 0) n++;
    });
    return n;
  }

  function archiveStats(ids) {
    var s = D.stats('archive', ids);
    var body = U.kpis([
      { l: '归档记录', v: String(s.total), unit: '条', m: '分母：归档条数' },
      { l: '完整性评分', v: String(s.completenessScore), unit: '/100', tone: s.completenessScore >= 80 ? 'up' : 'warn', m: '(4−缺失字段数)/4×100 取平均' },
      { l: '闭环率', v: String(s.closeRate), unit: '%', tone: s.closeRate >= 70 ? 'up' : 'warn', m: '已闭环 ' + s.closed + ' / ' + s.total },
      { l: '高风险归档', v: String(s.highRisk), unit: '条', tone: s.highRisk ? 'bad' : 'up', m: '已触发紧急审查流程' }
    ], 4);
    body += '<div class="rcq-sub-t">问题分类统计（按归档条计）</div>' + typeBars(s.problemTypes);
    body += U.note('闭环率分母是<b>归档条数</b>，同一归档可命中多类问题，故各分类合计不等于归档数。' +
      '「申请未通过」= 申请阶段仍有未处置缺陷；「反馈未终版」= 反馈仍待专家确认/低质量；' +
      '「反馈要素/方案问题」= 反馈已终版但要素缺失或方案不符合规则表；「紧急审查中」= 高风险待紧急审查。');
    return U.card('会诊归档质控汇总', body,
      '完整性评分 / 闭环率 / 问题分类',
      '<button class="btn btn-ghost btn-sm" data-qc="rcq:export:archive">导出归档质控汇总表</button>');
  }

  /* ==================== 导出 ==================== */
  function exportReport(kind) {
    var ids = D.filtered(ST.filter).map(function (c) { return c.cid; });
    if (!ids.length) { U.toast('当前筛选结果为 0 条会诊，没有可导出的数据'); return; }
    var rep = D.buildReport(kind, { ids: ids, scopeLabel: filterLabel(ST.filter, ids.length) });
    var blob = new Blob(['\ufeff' + rep.lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = rep.filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 0);
    D.logAction('导出报表', kind, rep.filename + ' · ' + rep.count + ' 条 · ' + filterLabel(ST.filter, ids.length));
    U.toast('已导出 ' + rep.filename + '（' + rep.count + ' 条，' + filterLabel(ST.filter, ids.length) + '）');
  }

  /* ==================== 弹窗 ==================== */
  function rulesModal() {
    var R = D.RULES;
    var wl = R.ORG_WHITELIST.map(function (o) { return '<span class="rcq-chip">' + E(o) + '</span>'; }).join('');
    var body = '';
    body += '<div class="rcq-sub-t">申请资料必备项（缺任一项即资料不全）</div>' +
      U.kv([['必备资料', R.REQUIRED_MATERIALS.join('、')], ['响应时限', R.TIMEOUT_HOURS + ' 小时未响应即超时']], 2);
    body += '<div class="rcq-sub-t">可发起远程会诊的机构白名单（' + R.ORG_WHITELIST.length + ' 家）</div><div class="rcq-chips">' + wl + '</div>';
    body += '<div class="rcq-sub-t">专家反馈必要要素</div>' + U.kv([['必要要素', R.REQUIRED_FEEDBACK.map(function (x) { return x.label; }).join('、')],
      ['笼统判定阈值', '指导意见少于 ' + R.GUIDANCE_MIN_LEN + ' 字即视为过于笼统']], 2);
    var gr = Object.keys(R.GUIDELINE_RULES).map(function (k) {
      return [E(k), E(R.GUIDELINE_RULES[k].kw.join(' / ')), E(R.GUIDELINE_RULES[k].note)];
    });
    body += '<div class="rcq-sub-t">方案合理性判定表（按疾病类型 → 推荐方案关键词）</div>' +
      U.table(['疾病类型', '推荐方案关键词', '说明'], gr, { fit: true, compact: true });
    body += '<div class="rcq-sub-t">归档必要字段</div>' +
      U.kv([['必要字段', R.REQUIRED_ARCHIVE.map(function (x) { return x.label; }).join('、')],
        ['评分口径', '(4 − 缺失字段数) / 4 × 100']], 2);
    body += U.note('以上为演示用可替换规则表：真实系统应接入临床指南库与机构备案信息。当前实现不做真实指南推理，' +
      '只按上表关键词比对，判定结果用于演示质控流程。', true);
    U.modal('判定口径与规则表', body, '<button class="btn btn-ghost btn-sm" data-qc="rcq:op:申请:' + (ST.detailId || 'C001') + '">按此口径提交意见</button>');
  }

  function timeoutListModal() {
    var ids = D.filtered(ST.filter).map(function (c) { return c.cid; });
    var list = D.allConsults().filter(function (c) {
      return ids.indexOf(c.cid) >= 0 && c.rc && c.rc.timeout;
    }).sort(function (a, b) { return b.rc.hours - a.rc.hours; });
    var body = list.length
      ? U.table(['会诊ID', '申请机构', '请求时间', '已等待', '状态', ''],
        list.map(function (c) {
          return [H(U.link(c.cid, 'rcq:open:' + c.cid)), E(c.r.org), E(c.r.requestAt),
            H(U.badge(c.rc.hours + 'h', 'danger')), E(c.r.status), H(U.btn('去处置', 'rcq:open:' + c.cid))];
        }), { fit: true, align: { 3: 'center' } })
      : U.note('当前筛选范围内没有超过 ' + D.RULES.TIMEOUT_HOURS + ' 小时未响应的会诊请求。');
    U.modal('请求超时预警清单（超过 ' + D.RULES.TIMEOUT_HOURS + ' 小时未响应）', body,
      '<div class="rcq-dim">' + E(filterLabel(ST.filter, ids.length)) + '</div>');
  }

  function unclosedListModal() {
    var ids = D.filtered(ST.filter).map(function (c) { return c.cid; });
    var list = D.allConsults().filter(function (c) {
      return ids.indexOf(c.cid) >= 0 && c.bucket !== 'passed';
    });
    var body = list.length
      ? U.table(['会诊ID', '申请机构', '归档ID', '四节点（申请/反馈/执行/归档）', '当前分组', ''],
        list.map(function (c) {
          var st = c.ac ? c.ac.steps : { '申请': false, '反馈': false, '执行': false, '归档': false };
          var nodes = ['申请', '反馈', '执行', '归档'].map(function (k) {
            return U.badge(k, st[k] ? 'success' : 'danger');
          }).join(' ');
          return [H(U.link(c.cid, 'rcq:open:' + c.cid)), E(c.r.org), c.a ? E(c.a.archiveId) : '（无归档）',
            H(nodes), H(stateBadge(c)), H(U.btn('去处置', 'rcq:open:' + c.cid))];
        }), { fit: true, align: { 0: 'center' } })
      : U.note('当前筛选范围内所有会诊都已处置完成（无未闭环 / 无待处置项）。');
    U.modal('未闭环与待处置会诊清单', body,
      '<div class="rcq-dim">' + E(filterLabel(ST.filter, ids.length)) + ' · 共 ' + list.length + ' 次会诊需人工介入</div>');
  }

  function consistencyModal(cid) {
    var c = D.consult(cid);
    var cons = c.cons;
    var nConf = (cons.conflicts || []).length;
    var body = U.kv([['会诊ID', cid], ['反馈条数', String(cons.count)],
      ['一致性结论', U.badge(cons.level, nConf ? 'danger' : cons.revised ? 'caution' : 'success')],
      ['矛盾建议', nConf ? nConf + ' 处' : '无'],
      ['修改留痕', cons.revised ? cons.revised + ' 次' : '无']], 3);
    var rows = c.fbs.map(function (f) {
      var s = f.structured || {};
      var concl = [s.diagnosis, s.treatment, s.followup].filter(function (x) { return String(x || '').trim(); }).join(' / ');
      return [E(f.feedbackId), E(f.expertId), E(f.feedbackAt), 'v' + f.version, E(concl || '（空）'),
        H(D.fbCheck(f).guidelineOk ? U.badge('合规', 'success') : U.badge('不合规', 'danger'))];
    });
    body += '<div class="rcq-sub-t">同一病例的专家反馈逐条比对</div>' +
      U.table(['反馈ID', '专家ID', '反馈时间', '版本', '结构化结论', '方案'], rows, { fit: true, compact: true });
    if (nConf) {
      body += U.note('识别到矛盾建议：同一病例的不同专家给出了互相冲突的治疗方向，需要上级专家复核后统一方案。', true);
    } else if (cons.revised) {
      body += U.note('存在反复修改：该病例的反馈被多次改版，建议核对最终确认版本是否已回传。');
    } else {
      body += U.note('该病例的专家反馈未发现互相矛盾的结论。');
    }
    U.modal('反馈一致性评估报告 · ' + cid, body);
  }

  /* ---- 提交质控意见表单（三段共用，阶段决定字段与语义） ---- */
  var STAGE_META = {
    '申请': { title: '提交请求质控意见', hint: '意见会作为「待处置」下达给责任人，责任人处理完成后由质控侧销号。', needRef: false },
    '反馈': { title: '提交反馈质控修正意见', hint: '修正意见提交至责任专家确认；提交后该条反馈进入「待专家确认」，反馈版本 +1 并留修改记录。', needRef: true },
    '归档': { title: '提交归档质控意见', hint: '归档问题的整改意见，需标注责任人并限期处理。', needRef: false }
  };

  function openOpinionForm(cid, stage, refId) {
    var c = D.consult(cid);
    if (!c || !c.r) { U.toast('关联数据缺失：找不到会诊 ' + cid); return; }
    var meta = STAGE_META[stage];
    var body = '';
    body += U.kv([['会诊ID', cid], ['阶段', stage], ['患者ID', c.r.patientId], ['申请机构', c.r.org]], 2);
    body += '<div class="rcq-gap">' + E(meta.hint) + '</div>';

    if (meta.needRef) {
      if (!c.fbs.length) { U.toast('该会诊没有专家反馈，无法提交反馈质控意见'); return; }
      var opts = c.fbs.map(function (f) {
        return '<option value="' + E(f.feedbackId) + '"' + (f.feedbackId === refId ? ' selected' : '') + '>' +
          E(f.feedbackId) + ' · ' + E(f.expertId) + ' · ' + E(f.status) + '</option>';
      }).join('');
      body += formRow('选择反馈记录（修正意见作用于该条反馈）', '<select id="rcq-op-ref">' + opts + '</select>');
    }
    var preset = stage === '申请'
      ? (c.rc.problems.length ? c.rc.problems.map(function (p) { return p.type; }).join('、') + '，请补充后重新提交' : '')
      : stage === '反馈'
        ? (c.fcs.filter(function (x) { return x.f.feedbackId === refId; }).map(function (x) {
          return x.c.missing.length ? '反馈缺少' + missLabels(x.c.missing).join('、') + '，请补充' : (x.c.guidelineOk ? '' : '治疗方案缺少依据，请补充说明');
        })[0] || '')
        : (c.ac && c.ac.missing.length ? missLabels(c.ac.missing).join('、') + ' 缺失，请补充后重新归档' : '');
    body += formRow('质控意见', '<textarea id="rcq-op-text" placeholder="如：资料不全，建议补充影像资料">' + E(preset) + '</textarea>');
    body += formRow('责任人（整改由谁处理）', '<input type="text" id="rcq-op-owner" value="' +
      E(stage === '反馈' ? (refId || '') + '·责任专家' : (stage === '申请' ? c.r.org + ' 联络员' : '病案室·' + c.r.applicant)) + '">');
    if (stage !== '反馈') {
      body += formRow('整改期限', '<input type="date" id="rcq-op-due" value="' +
        dueDate(stage === '申请' ? D.RULES.RECTIFY_DUE_DAYS : D.RULES.ARCHIVE_DUE_DAYS) + '">');
    }
    body += '<div class="rcq-gap">' + submitHint(c, stage, refId) + '</div>';
    U.modal(meta.title, body,
      '<button class="btn btn-ghost btn-sm" data-qc="modal:close">取消</button>' +
      '<button class="btn btn-sm" data-qc="rcq:opdo:' + stage + ':' + cid + '">提交</button>');
  }
  /* 提交前如实说明会落到哪个分组：分组由处置优先级决定（超时 > 高风险 > 整改 > 待确认 > …），
     提交意见只新增一条待处置，若该会诊还有更高优先级的阻断，它会留在原分组。 */
  function submitHint(c, stage, refId) {
    var target = stage === '反馈' ? '待专家确认' : '整改处理中';
    var top = D.RULES.BUCKETS.filter(function (b) { return b.k === c.bucket; })[0];
    var higher = ['timeout', 'highrisk', 'rectify', 'confirm', 'lowq', 'fbprob'].slice(0, 4);
    if (stage !== '反馈' && c.bucket !== 'rectify' && higher.indexOf(c.bucket) >= 0) {
      return '提交后新增一条待处置记录（责任人限期处理，见处置单与审计流水）；该会诊当前处于「' +
        E(top ? top.t : c.bucket) + '」，优先级高于「' + target +
        '」，因此会留在本分组，待更高优先级的阻断项处置完成后才会归入「' + target + '」。';
    }
    if (stage === '反馈' && c.bucket !== 'confirm' && higher.slice(0, 3).indexOf(c.bucket) >= 0) {
      return '提交后反馈转为「待专家确认」（等待责任专家改回，卡在外部）；该会诊当前处于「' +
        E(top ? top.t : c.bucket) + '」，优先级更高，因此会留在本分组。';
    }
    return '提交后该会诊会从当前分组移入「' + target + '」，队列与统计同步刷新。';
  }

  function formRow(label, ctrl) {
    return '<div class="rcq-f"><label>' + E(label) + '</label>' + ctrl + '</div>';
  }
  function dueDate(days) {
    var t = new Date(Date.now() + days * 86400000), m = t.getMonth() + 1, d = t.getDate();
    return t.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (d < 10 ? '0' + d : d);
  }

  function submitOpinion(cid, stage) {
    var text = val('rcq-op-text');
    if (!text) { U.toast('请填写质控意见后再提交'); return; }
    var o = { text: text, owner: val('rcq-op-owner'), due: val('rcq-op-due') };
    if (stage === '反馈') {
      o.ref = val('rcq-op-ref') || (D.consult(cid).fbs[0] || {}).feedbackId;
      if (!o.ref) { U.toast('没有可提交的反馈记录'); return; }
    }
    var prev = snap(cid);
    var res = D.submitOpinion(cid, stage, o);
    if (!res || res.ok === false) { U.toast((res && res.message) || '提交失败，请重试'); return; }
    U.closeModal();
    afterAction(cid, '已提交' + (stage === '反馈' ? '反馈修正意见' : stage + '质控意见') + '，指派 ' + res.owner + (res.due ? '，限期 ' + res.due : ''), prev);
  }

  /* 动作前快照：必须在调用数据层动作之前取，动作之后桶已经变了 */
  function snap(cid) {
    var c = D.consult(cid);
    var b = c ? c.bucket : '';
    return { bucket: b, list: b ? bucketItems(b) : [] };
  }
  /* 动作后：用动作前的快照算出本单是否离开原分组，给一次性提示 + 下一件 */
  function afterAction(cid, okMsg, s) {
    s = s || {};
    var prevBucket = s.bucket, prevList = s.list || [];
    var after = D.consult(cid);
    ST.nextCid = '';
    if (after && prevBucket && after.bucket !== prevBucket) {
      var rest = prevList.filter(function (x) { return x !== cid; });
      ST.nextCid = rest.length ? rest[0] : '';
      ST.tip = okMsg + '；本单已从「' + bucketOf(prevBucket).t + '」移入「' + bucketOf(after.bucket).t + '」' +
        (rest.length ? '（该分组还剩 ' + rest.length + ' 件）' : '（该分组已清空）');
    } else {
      ST.tip = okMsg;
    }
    U.toast(okMsg);
    refresh();
  }
  function bucketItems(k) {
    var g = D.queue(ST.filter).groups.filter(function (x) { return x.k === k; })[0];
    return g ? g.items.map(function (x) { return x.cid; }) : [];
  }

  /* ==================== 功能点覆盖对照 ==================== */
  var FP_MAP = [
    ['请求', '加载远程会诊请求数据', '队列页「数据源与同步」→ 重新加载'],
    ['请求', '校验申请资料完整性', '处置单 阶段一 · 必备项核对'],
    ['请求', '验证申请机构资质', '处置单 阶段一 · 机构资质 + 判定口径白名单'],
    ['请求', '输出请求超时预警清单', '队列页「超时预警清单」/ 超时未响应分组'],
    ['请求', '查询某请求的质控状态', '处置单页头（按会诊ID 直达）'],
    ['请求', '提交请求质控意见', '处置单 阶段一 · 提交请求质控意见'],
    ['请求', '导出请求质控结果报表', '统计与报表 · 导出请求质控结果报表'],
    ['请求', '标记需整改的请求', '系统自动标记 + 阶段一 待处置块 / 销号'],
    ['反馈', '加载专家反馈数据', '队列页「数据源与同步」→ 重新加载'],
    ['反馈', '校验反馈完整性', '处置单 阶段二 · 必要要素'],
    ['反馈', '验证指导方案合理性', '处置单 阶段二 · 方案合理性 + 判定口径规则表'],
    ['反馈', '输出反馈一致性评估报告', '处置单 阶段二 · 查看一致性评估报告'],
    ['反馈', '查询某会诊的质控反馈', '处置单 阶段二（每条反馈含版本与修改记录）'],
    ['反馈', '提交反馈质控修正意见', '处置单 阶段二 · 提交反馈质控修正意见'],
    ['反馈', '导出反馈质控分析报表', '统计与报表 · 导出反馈质控分析报表'],
    ['反馈', '标记低质量反馈', '处置单 阶段二 · 标记低质量'],
    ['归档', '加载会诊归档记录', '队列页「数据源与同步」→ 重新加载'],
    ['归档', '校验归档完整性', '处置单 阶段三 · 必要字段核对 + 完整性评分'],
    ['归档', '验证流程闭环状态', '处置单 阶段三 · 流程闭环四节点'],
    ['归档', '输出未闭环会诊预警清单', '队列页「未闭环清单」/ 归档未闭环分组'],
    ['归档', '查询某会诊的归档质控状态', '处置单 阶段三（归档ID / 转诊ID / 闭环）'],
    ['归档', '提交归档质控意见', '处置单 阶段三 · 提交归档质控意见'],
    ['归档', '导出归档质控汇总表', '统计与报表 · 导出归档质控汇总表'],
    ['归档', '标记高风险归档', '系统自动标记 + 阶段三 标记高风险 / 完成紧急审查']
  ];
  function fpModal() {
    var rows = FP_MAP.map(function (x, i) {
      var tone = x[0] === '请求' ? 'info' : x[0] === '反馈' ? 'accent' : 'orange';
      return [(i + 1) + '', H(U.badge(x[0], tone)), E(x[1]), E(x[2])];
    });
    U.modal('功能点覆盖对照（24 项）',
      U.note('原需求 24 个功能点均落到「队列 / 处置单 / 统计报表」三个任务上下文里，未按表拆页面。') +
      U.table(['#', '信息表', '功能点', '在本方案中的位置'], rows, { fit: true, align: { 0: 'center' } }));
  }

  /* ==================== 渲染入口 ==================== */
  function workbench() {
    if (ST.tab === 'stats') return statsView();
    if (ST.tab === 'queue') return queueView();
    return ledgerView();
  }
  function renderPageId(id) {
    if (typeof id === 'string' && id.indexOf('rcq-case|') === 0) return caseViews();
    return workbench();
  }
  function refresh() {
    if (typeof window.renderPage === 'function') window.renderPage(ST.detailId ? 'rcq-case|' + ST.detailId : 'rcq-workbench');
  }

  function openCase(id, keepTip) {
    if (!id) return;
    var c = D.consult(id);
    if (!c || !c.r) {
      /* 关联数据缺失：不进入一个空壳详情页冒充成功 */
      ST.detailId = '';
      ST.tip = '';
      ST.nextCid = '';
      U.toast('找不到会诊 ' + id + ' 的申请记录，已返回列表');
      back();
      return;
    }
    /* 从哪个页签点进来，返回时就回哪个页签——不让用户在台账和待处置之间来回找 */
    if (!ST.detailId) {
      var mc0 = el('mainContent');
      if (mc0) ST.scroll = mc0.scrollTop || 0;
      ST.retTab = ST.tab;
    }
    ST.detailId = id;
    if (!keepTip) { ST.tip = ''; ST.nextCid = ''; }
    try { history.replaceState(null, '', '#rcq-case|' + id); } catch (e) {}
    refresh();
  }
  function back() {
    ST.detailId = '';
    ST.tip = '';
    ST.nextCid = '';
    ST.tab = ST.retTab || 'ledger';
    try { history.replaceState(null, '', '#rcq-workbench'); } catch (e) {}
    if (typeof window.navigateTo === 'function') window.navigateTo('rcq-workbench');
    else refresh();
    var mc1 = el('mainContent');
    if (mc1 && ST.scroll) mc1.scrollTop = ST.scroll;
  }

  /* ==================== 事件（只认 rcq: 前缀） ==================== */
  function onAction(a) {
    if (a === 'rcq:tab:ledger') { ST.tab = 'ledger'; ST.detailId = ''; ST.tip = ''; try { history.replaceState(null, '', '#rcq-workbench'); } catch (e) {} refresh(); return; }
    if (a === 'rcq:tab:queue') { ST.tab = 'queue'; ST.detailId = ''; ST.tip = ''; try { history.replaceState(null, '', '#rcq-workbench'); } catch (e) {} refresh(); return; }
    if (a === 'rcq:tab:stats') { ST.tab = 'stats'; ST.detailId = ''; refresh(); return; }
    if (a === 'rcq:new') { newConsultModal(); return; }
    if (a === 'rcq:submitnew') { submitNewConsult(); return; }
    if (a === 'rcq:search') { onFilterChange(true); return; }
    if (a === 'rcq:back') { back(); return; }
    if (a === 'rcq:rules') { rulesModal(); return; }
    if (a === 'rcq:fp') { fpModal(); return; }
    if (a === 'rcq:list:timeout') { timeoutListModal(); return; }
    if (a === 'rcq:list:unclosed') { unclosedListModal(); return; }

    var m;
    if ((m = /^rcq:reload:(request|feedback|archive)$/.exec(a))) {
      var nameOf = { request: '请求', feedback: '专家反馈', archive: '归档' }[m[1]];
      var okr = D.reload(m[1]);
      if (!okr) { U.toast('重新加载' + nameOf + '数据失败，请重试'); return; }
      var sm = D.sourceMeta(m[1]) || {};
      U.toast('已重新加载' + nameOf + '数据：' + (sm.count === undefined ? '—' : sm.count) + ' 条，规则已重算');
      refresh(); return;
    }
    if ((m = /^rcq:open:(.+)$/.exec(a))) { openCase(m[1]); return; }
    if ((m = /^rcq:cons:(.+)$/.exec(a))) { consistencyModal(m[1]); return; }
    if ((m = /^rcq:fold:(.+)$/.exec(a))) { ST.collapsed[m[1]] = !ST.collapsed[m[1]]; refresh(); return; }
    if (a === 'rcq:filter:reset') {
      var cur = readFilter();
      var had = Object.keys(cur).some(function (k) { return cur[k]; });
      ST.filter = { org: '', range: '', keyword: '', name: '', patient: '', from: '', to: '' };
      ST.page.ledger = 1;
      /* 筛选变化后当前选中对象若不在结果集，必须清空选择（不继续操作不可见对象） */
      if (ST.detailId && !stillVisible(ST.detailId)) {
        ST.detailId = ''; ST.tip = '筛选条件已变更，当前会诊不在结果集中，已清空选择'; ST.nextCid = '';
        try { history.replaceState(null, '', '#rcq-workbench'); } catch (e) {}
      }
      U.toast('已重置筛选' + (had ? '' : '（本来就没有筛选条件）'));
      refresh(); return;
    }
    if ((m = /^rcq:ledgerpage:page:(\d+)$/.exec(a))) {
      ST.page.ledger = Math.max(1, Number(m[1]));
      refresh(); return;
    }
    if ((m = /^rcq:rmfile:(.+)$/.exec(a))) {
      var n = m[1], k = ST.newFiles.indexOf(n);
      if (k >= 0) ST.newFiles.splice(k, 1);
      var box = el('rcqN-fileList');
      if (box) {
        box.innerHTML = ST.newFiles.map(function (x) {
          return '<span class="rcq-chip' + (D.classifyMaterials([x]).length ? ' ok' : '') + '">' + E(x) +
            ' <button class="rcq-chip-x" data-qc="rcq:rmfile:' + E(x) + '" title="移除">×</button></span>';
        }).join('');
      }
      return;
    }
    if ((m = /^rcq:op:(申请|反馈|归档):([^:]+)(?::(.+))?$/.exec(a))) { openOpinionForm(m[2], m[1], m[3]); return; }
    if ((m = /^rcq:opdo:(申请|反馈|归档):(.+)$/.exec(a))) { submitOpinion(m[2], m[1]); return; }
    if ((m = /^rcq:resolve:(申请|归档):(.+)$/.exec(a))) {
      var s1 = snap(m[2]);
      var rr = D.resolveRectify(m[2], m[1]);
      if (!rr || rr.ok === false) { U.toast((rr && rr.message) || '该阶段没有待处置项'); return; }
      afterAction(m[2], m[1] + '阶段整改已销号', s1);
      return;
    }
    if ((m = /^rcq:confirm:(.+)$/.exec(a))) {
      var owner = D.findFeedback(m[1]);
      if (!owner) { U.toast('找不到反馈记录：' + m[1]); return; }
      var s2 = snap(owner.consultId);
      var cf = D.confirmFb(m[1]);
      if (!cf || cf.ok === false) { U.toast((cf && cf.message) || '确认失败'); return; }
      afterAction(owner.consultId, '已登记专家确认：' + m[1], s2);
      return;
    }
    if ((m = /^rcq:lowq:(.+)$/.exec(a))) {
      var f2 = D.findFeedback(m[1]);
      if (!f2) { U.toast('找不到反馈记录：' + m[1]); return; }
      var s3 = snap(f2.consultId);
      var lq = D.markLowQuality(m[1]);
      if (!lq || lq.ok === false) { U.toast((lq && lq.message) || '标记失败'); return; }
      afterAction(f2.consultId, '已标记低质量并通知专家改进：' + m[1], s3);
      return;
    }
    if ((m = /^rcq:risk:(.+)$/.exec(a))) {
      var ar = D.findArchive(m[1]);
      if (!ar) { U.toast('找不到归档记录：' + m[1]); return; }
      var s4 = snap(ar.consultId);
      var hr = D.markHighRisk(m[1]);
      if (!hr || hr.ok === false) { U.toast((hr && hr.message) || '标记失败'); return; }
      afterAction(ar.consultId, '已标记高风险归档并触发紧急审查：' + m[1], s4);
      return;
    }
    if ((m = /^rcq:review:(.+)$/.exec(a))) {
      var ar2 = D.findArchive(m[1]);
      if (!ar2) { U.toast('找不到归档记录：' + m[1]); return; }
      var s5 = snap(ar2.consultId);
      var rv = D.reviewEmergency(m[1]);
      if (!rv || rv.ok === false) { U.toast((rv && rv.message) || '审查失败'); return; }
      afterAction(ar2.consultId, '紧急审查已完成：' + m[1], s5);
      return;
    }
    if ((m = /^rcq:export:(request|feedback|archive)$/.exec(a))) { exportReport(m[1]); return; }
  }

  function stillVisible(cid) {
    var ids = D.filtered(ST.filter).map(function (c) { return c.cid; });
    return ids.indexOf(cid) >= 0;
  }

  /* 筛选条变更即生效（select 的 change / 输入框回车 / 「搜索」按钮）。
     什么变了都要把台账翻回第 1 页——否则在第 3 页改了筛选可能落到一个空页，看着像没结果。 */
  function onFilterChange(force) {
    var f = readFilter();
    if (!force && sameFilter(f, ST.filter)) return;
    ST.filter = f;
    ST.page.ledger = 1;
    var dropped = '';
    if (ST.detailId && !stillVisible(ST.detailId)) {
      dropped = ST.detailId;
      ST.detailId = ''; ST.tip = ''; ST.nextCid = '';
      try { history.replaceState(null, '', '#rcq-workbench'); } catch (e) {}
    }
    refresh();
    if (dropped) U.toast('会诊 ' + dropped + ' 不在新的筛选结果中，已清空当前选择');
    else if (force) {
      var n = tabRows();
      U.toast('已按当前条件筛选：' + filterLabel(ST.filter, n) + (n ? '' : '（无匹配，请调整条件或「重置」）'));
    }
  }
  /* 当前视图的行数：台账看 filter，待处置看 queue，两者都用同一套筛选 */
  function tabRows() {
    if (ST.tab === 'stats') return D.filtered(ST.filter).length;
    return D.filtered(ST.filter).length;
  }

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.id === 'rcqN-files') {
      /* 附件只记文件名：不读内容、不转 base64（localStorage 存不下，也不是本轮要做的上传） */
      var names = [], i;
      for (i = 0; i < (t.files || []).length; i++) names.push(t.files[i].name);
      names.forEach(function (n) { if (ST.newFiles.indexOf(n) < 0) ST.newFiles.push(n); });
      var box = el('rcqN-fileList');
      if (box) {
        box.innerHTML = ST.newFiles.length
          ? ST.newFiles.map(function (n) {
            var cls = D.classifyMaterials([n]).length ? ' ok' : '';
            return '<span class="rcq-chip' + cls + '">' + E(n) +
              ' <button class="rcq-chip-x" data-qc="rcq:rmfile:' + E(n) + '" title="移除">×</button></span>';
          }).join('')
          : '';
      }
      t.value = '';
      return;
    }
    if (t.getAttribute('data-rcqf')) onFilterChange();
  });
  document.addEventListener('keydown', function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var k = t.getAttribute('data-rcqf');
    if (!k || (k !== 'keyword' && k !== 'name' && k !== 'patient')) return;
    if (ev.key === 'Enter') { ev.preventDefault(); onFilterChange(true); }
  });

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var node = t.closest('[data-qc]');
    if (!node) return;
    var a = node.getAttribute('data-qc');
    if (!a || a.indexOf('rcq:') !== 0) return;   /* 绝不处理别的模块的动作 */
    ev.preventDefault();
    onAction(a);
  });

  /* ==================== 路由接管 + 深链 ==================== */
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (id === 'rcq-workbench' || (typeof id === 'string' && id.indexOf('rcq-case|') === 0)) {
      if (id === 'rcq-workbench') { ST.detailId = ''; }
      else { if (!ST.retTab) ST.retTab = ST.tab; ST.detailId = id.slice(9); }
      var pc = document.getElementById('pageContainer');
      if (pc) pc.innerHTML = renderPageId(id);
      if (typeof window.setActiveMenu === 'function') window.setActiveMenu('rcq-workbench');
      if (typeof window.updateBreadcrumb === 'function') {
        var sub = ST.detailId ? '会诊 ' + ST.detailId : (ST.tab === 'stats' ? '统计与报表' : (ST.tab === 'queue' ? '质控待处置' : '会诊台账'));
        window.updateBreadcrumb('rcq-workbench', sub);
      }
      if (typeof window.autoSizeSelects === 'function') { try { window.autoSizeSelects(); } catch (e) {} }
      var mc = document.getElementById('mainContent');
      if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
      /* 深链一致性：并行模块的页签动作会改写地址栏（如 #tq-workbench），
         而宿主 navigateTo 的通用分支不写 hash；刷新时 initApp 以 hash 为准重新路由，
         会导致「明明在远程会诊质控，一刷新却跳到别的模块」。这里把 hash 钉回自己。 */
      try {
        var want = ST.detailId ? '#rcq-case|' + ST.detailId : '#rcq-workbench';
        if (decodeURIComponent((location.hash || '').replace(/^#/, '')) !== want.slice(1)) history.replaceState(null, '', want);
      } catch (e) {}
      return;
    }
    return baseRender.apply(this, arguments);
  };

  document.addEventListener('DOMContentLoaded', function () {
    var h = decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();
    if (h.indexOf('rcq-case|') === 0) {
      var id = h.slice(9);
      if (ST.detailId === id) {
        /* initApp 先按 hash 走过一遍路由：宿主的 navigateTo 通用分支在 renderPage 之后还会
           用详情 id 调一次 updateBreadcrumb('rcq-case|xxx')，findPath 找不到就只剩「首页」。
           这里补正面包屑与菜单高亮（不重复渲染）。 */
        if (typeof window.setActiveMenu === 'function') window.setActiveMenu('rcq-workbench');
        if (typeof window.updateBreadcrumb === 'function') window.updateBreadcrumb('rcq-workbench', '会诊 ' + id);
        return;
      }
      openCase(id, true);
    }
  });

  /* ==================== 本模块补充样式（只补 qc-ui 未覆盖的表单与分组头） ==================== */
  (function injectCss() {
    if (document.getElementById('rcqStyle')) return;
    var s = document.createElement('style');
    s.id = 'rcqStyle';
    s.textContent = [
      '#pageContainer .rcq-grp{display:flex;flex-direction:column}',
      '#pageContainer .rcq-grp.off .rcq-grp-bd{display:none}',
      '#pageContainer .rcq-grp-hd{display:flex;align-items:center;gap:9px;width:100%;padding:11px 14px;border:0;border-bottom:1px solid var(--border);background:#f8fafc;cursor:pointer;font-family:inherit;text-align:left;flex-wrap:wrap}',
      '#pageContainer .rcq-grp-t{font-size:13px;font-weight:700;color:#1f2937}',
      '#pageContainer .rcq-grp-h{font-size:12px;color:#94a3b8}',
      '#pageContainer .rcq-caret{font-size:11px;color:#94a3b8}',
      '#pageContainer .rcq-grp-bd{padding:0}',
      '#pageContainer .rcq-gap{margin-top:9px;font-size:12px;color:#94a3b8;line-height:1.65}',
      '#pageContainer .rcq-dim{color:#94a3b8;font-size:12px}',
      /* 台账：筛选条里的日期区间、按钮行、内容列截断 */
      '#pageContainer .rcq-ledger-filter{align-items:flex-end}',
      '#pageContainer .rcq-dates{display:flex;align-items:center;gap:6px}',
      '#pageContainer .rcq-dates input{height:32px;padding:0 8px;border:1px solid #d1d8e0;border-radius:4px;font-size:13px;font-family:inherit;color:#1f2937;background:#fff}',
      '#pageContainer .rcq-dash{color:#94a3b8}',
      '#pageContainer .rcq-ledger-acts{display:flex;align-items:center;gap:12px;margin:12px 0}',
      /* 内容列宽度跟着格子走（不再固定 230px）：表格是 fixed 列宽，超长由 td 自身 ellipsis 截断 */
      '#pageContainer .rcq-clamp{display:block;width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      /* 发起会诊弹窗的上传区 */
      '.qc-modal .rcq-upload{display:flex;align-items:center;gap:12px;margin-bottom:9px}',
      '.qc-modal .rcq-drop{display:flex;align-items:center;justify-content:center;width:86px;height:86px;border:1px dashed #c6d2e0;border-radius:6px;background:#fbfcfe;cursor:pointer}',
      '.qc-modal .rcq-drop:hover{border-color:#5b8def;background:#f4f8ff}',
      '.qc-modal .rcq-plus{font-size:28px;color:#8fa3ba;line-height:1}',
      '.qc-modal .rcq-chip .rcq-chip-x{border:0;background:transparent;color:#94a3b8;cursor:pointer;font-size:12px;padding:0 0 0 2px}',
      '.qc-modal .rcq-chip .rcq-chip-x:hover{color:#d9534f}',
      '.qc-modal .rcq-chip.ok{border-color:#b7dfc2;background:#f2fbf5;color:#2f7d4f}',
      '#pageContainer .rcq-sub-t{margin:15px 0 7px;font-size:12.5px;font-weight:700;color:#334155}',
      '#pageContainer .rcq-sub-t:first-child{margin-top:0}',
      '#pageContainer .rcq-chips{display:flex;flex-wrap:wrap;gap:6px}',
      '#pageContainer .rcq-chip{padding:3px 9px;border:1px solid #e6edf5;border-radius:12px;background:#f8fafc;font-size:12px;color:#475569}',
      '#pageContainer .rcq-fb{border:1px solid #e6edf5;border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#fff}',
      '#pageContainer .rcq-fb-hd{font-size:12.5px;font-weight:700;color:#1f2937;margin-bottom:9px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '#pageContainer .rcq-advice{margin-top:9px;padding:9px 12px;background:#fbfcfe;border:1px dashed #dbe4ef;border-radius:6px;font-size:12.5px;color:#475569;line-height:1.7;white-space:pre-wrap}',
      '#pageContainer .rcq-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:11px}',
      /* 台账末列：徽标与按钮同一行、不换行（单元格窄，换行会把行高撑到 4 行） */
      '#pageContainer .rcq-acts-inline{display:flex;align-items:center;gap:6px;white-space:nowrap}',
      '#pageContainer .rcq-tl-wrap{margin-top:15px}',
      '#pageContainer .rcq-tl-t{font-size:12.5px;font-weight:700;color:#334155;margin-bottom:8px}',
      '#qcToast .tt{font-size:13px}',
      '.qc-modal .rcq-f{display:flex;flex-direction:column;gap:5px;margin-bottom:12px}',
      '.qc-modal .rcq-f label{font-size:12px;font-weight:600;color:#475569}',
      '.qc-modal .rcq-f input,.qc-modal .rcq-f select,.qc-modal .rcq-f textarea{width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid #d1d8e0;border-radius:5px;font-size:13px;font-family:inherit;color:#1f2937;background:#fff}',
      '.qc-modal .rcq-f textarea{min-height:82px;resize:vertical;line-height:1.65}',
      '.qc-modal .rcq-gap{margin:4px 0 12px;font-size:12px;color:#94a3b8;line-height:1.7}',
      '.qc-modal .rcq-sub-t{margin:15px 0 7px;font-size:12.5px;font-weight:700;color:#334155}',
      '.qc-modal .rcq-chips{display:flex;flex-wrap:wrap;gap:6px}',
      '.qc-modal .rcq-chip{padding:3px 9px;border:1px solid #e6edf5;border-radius:12px;background:#f8fafc;font-size:12px;color:#475569}',
      '.qc-modal .rcq-dim{color:#94a3b8;font-size:12px}'
    ].join('\n');
    document.head.appendChild(s);
  })();

  /* ==================== 出口 ==================== */
  window.RCQ = {
    state: ST, renderPageId: renderPageId, refresh: refresh,
    openCase: openCase, back: back, FP_MAP: FP_MAP
  };
})();
