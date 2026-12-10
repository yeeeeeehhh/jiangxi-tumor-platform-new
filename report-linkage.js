/* 报告卡录入/编辑页「关联报告」侧拉抽屉：
   把当前病案的病理 / 检验 / 影像报告编号绑到一张卡上，形成多源数据关联索引，
   并提供格式校验、缺失预警、按住院号查询、与 LIS/PACS 一致性核对、清除误绑。
   数据只在前端演示态（window.RLX_LINKS），不落库、不改报告卡本体字段。 */
(function () {
  'use strict';

  var RULES = {
    病理: { prefix: 'BL', label: '病理报告', desc: 'BL + 8 位日期 + 4 位流水，共 14 位' },
    检验: { prefix: 'JY', label: '检验报告', desc: 'JY + 8 位日期 + 4 位流水，共 14 位' },
    影像: { prefix: 'YX', label: '影像报告', desc: 'YX + 8 位日期 + 4 位流水，共 14 位' }
  };
  var TYPES = ['病理', '检验', '影像'];
  var REQUIRED = ['病理', '检验'];   /* 影像缺失只提示补录，不拦截提交 */
  var SOURCES = ['HIS', 'LIS', 'PACS', '手工补录'];

  var state = {
    open: false,
    view: 'list',        /* list | check */
    formOpen: false,     /* 补录区默认收起，由「+ 补录」按钮展开 */
    type: '病理',
    no: '',
    source: 'HIS',
    inpatient: '',
    notice: null,        /* {tone:'ok'|'warn'|'error', text:''} */
    lastCheck: null
  };

  /* ---------------- 数据 ---------------- */

  function pad(n, len) {
    var s = String(n);
    while (s.length < len) s = '0' + s;
    return s;
  }

  function caseList() {
    var cards = window.reportCardListData || [];
    return cards.map(function (card) {
      return {
        key: card.id,
        id: card.id,
        name: card.name || '-',
        inpatientNo: card.inpatientNo || '',
        unit: card.reportUnit || '-'
      };
    });
  }

  /* 演示种子：按卡片序号确定性地造几条关联记录，覆盖
     格式异常（流水号不足 4 位）、与 LIS/PACS 不一致、影像缺失三种情况。 */
  function seedLinks(card, idx) {
    var day = pad(10 + (idx % 9), 2);
    var mon = pad(5 + (idx % 3), 2);
    var date = '2024' + mon + day;
    var list = [];
    var serial = idx + 1;
    list.push({
      id: 'RL-' + pad(serial, 3) + '-BL',
      type: '病理',
      no: 'BL' + date + pad(serial, 4),
      source: 'HIS',
      sysNo: 'BL' + date + pad(serial, 4),
      boundAt: '2024-' + mon + '-' + day + ' 09:' + pad(10 + serial, 2),
      operator: '当前用户'
    });
    list.push({
      id: 'RL-' + pad(serial, 3) + '-JY',
      type: '检验',
      /* 每 3 张卡留一条缺流水号的编号，用来演示格式异常 */
      no: idx % 3 === 0 ? 'JY' + date : 'JY' + date + pad(serial * 2, 4),
      source: 'LIS',
      /* 偶数卡让 LIS 记录的编号与病案首页不一致，用来演示一致性核对 */
      sysNo: idx % 2 === 0 ? 'JY' + date + pad(serial * 2 + 1, 4) : 'JY' + date + pad(serial * 2, 4),
      boundAt: '2024-' + mon + '-' + day + ' 10:' + pad(20 + serial, 2),
      operator: '当前用户'
    });
    /* 奇数卡故意没有影像报告，用来演示缺失预警；偶数卡有一条误绑记录 */
    if (idx % 2 === 0) {
      list.push({
        id: 'RL-' + pad(serial, 3) + '-YX',
        type: '影像',
        no: 'YX' + date + pad(serial, 4),
        source: 'PACS',
        sysNo: 'YX' + date + pad(serial, 4),
        boundAt: '2024-' + mon + '-' + day + ' 11:' + pad(5 + serial, 2),
        operator: '当前用户'
      });
      list.push({
        id: 'RL-' + pad(serial, 3) + '-X',
        type: '检验',
        no: 'JY2024',
        source: '手工补录',
        sysNo: '',
        boundAt: '2024-' + mon + '-' + day + ' 11:' + pad(40 + serial, 2),
        operator: '质控员',
        voided: false
      });
    }
    return list;
  }

  function store() {
    if (!window.RLX_LINKS) window.RLX_LINKS = {};
    return window.RLX_LINKS;
  }

  function linksOf(key) {
    var all = store();
    if (!all[key]) {
      var cards = caseList();
      var idx = 0;
      for (var i = 0; i < cards.length; i++) if (cards[i].key === key) idx = i;
      all[key] = seedLinks(cards[idx] || { id: key }, idx);
    }
    return all[key];
  }

  /* 当前病案：编辑态取卡片；新建态给一个草稿键，允许先挂报告再提交 */
  function currentCase() {
    var id = window.editCardId;
    var cards = caseList();
    if (id) {
      var hit = null;
      for (var i = 0; i < cards.length; i++) if (cards[i].key === id) hit = cards[i];
      if (hit) return hit;
      var data = window.editCardData || {};
      return { key: id, id: id, name: data.name || '-', inpatientNo: data.inpatientNo || '', unit: data.reportUnit || '-' };
    }
    return { key: 'DRAFT', id: '未保存草稿', name: (window.editCardData || {}).name || '-', inpatientNo: '', unit: '-' };
  }

  function currentInpatientNo() {
    var el = typeof entryControlOf === 'function' ? entryControlOf('住院号') : null;
    var typed = el && el.value ? String(el.value).trim() : '';
    return typed || currentCase().inpatientNo || '';
  }

  /* ---------------- 规则 ---------------- */

  function checkFormat(type, no) {
    var rule = RULES[type];
    if (!rule) return { ok: false, msg: '未知报告类型' };
    var text = String(no == null ? '' : no).trim();
    if (!text) return { ok: false, msg: '编号为空' };
    if (new RegExp('^' + rule.prefix + '\\d{12}$').test(text)) return { ok: true, msg: '符合院内命名规范' };
    return { ok: false, msg: '应为 ' + rule.prefix + '+12 位数字，当前 ' + text.length + ' 位' };
  }

  function checkConsistency(link) {
    if (!link.sysNo) return { tone: 'unknown', text: '无系统记录可比对' };
    if (link.sysNo === link.no) return { tone: 'ok', text: '与 ' + (link.type === '影像' ? 'PACS' : 'LIS') + ' 一致' };
    return { tone: 'bad', text: '系统记录 ' + link.sysNo };
  }

  function missingOf(key) {
    var list = linksOf(key).filter(function (l) { return !l.voided; });
    return REQUIRED.concat(['影像']).filter(function (type) {
      return !list.some(function (l) { return l.type === type; });
    });
  }

  /* ---------------- 样式 ---------------- */

  var css = document.createElement('style');
  css.textContent = [
    '.rlx-mask{position:fixed;inset:0;background:rgba(15,23,42,.38);z-index:980;display:flex;justify-content:flex-end}',
    '.rlx-drawer{width:min(900px,96vw);height:100%;background:#fff;box-shadow:-16px 0 40px rgba(15,23,42,.22);display:flex;flex-direction:column}',
    '.rlx-head{padding:14px 18px;border-bottom:1px solid var(--border);display:flex;align-items:flex-start;gap:12px}',
    '.rlx-head-main{min-width:0;flex:1}',
    '.rlx-title{font-size:16px;font-weight:700;color:#16283c}',
    '.rlx-sub{margin-top:5px;font-size:12px;color:#7d8fa1;display:flex;flex-wrap:wrap;gap:6px}',
    '.rlx-chip{display:inline-flex;align-items:center;height:21px;padding:0 8px;border-radius:4px;background:#eef4f8;color:#476079;font-weight:600}',
    '.rlx-close{flex:0 0 auto;width:30px;height:30px;border:0;border-radius:6px;background:transparent;color:#64748b;font-size:18px;cursor:pointer}',
    '.rlx-close:hover{background:#f1f5f9;color:#b91c1c}',
    '.rlx-tools{padding:12px 18px;border-bottom:1px solid var(--border);background:#f8fafc;display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
    '.rlx-tools .rlx-sp{flex:1 1 auto}',
    '.rlx-search{height:32px;padding:0 10px;border:1px solid #d1d8e0;border-radius:4px;font-size:13px;min-width:170px}',
    '.rlx-body{flex:1;overflow:auto;padding:16px 18px}',
    '.rlx-notice{border-radius:6px;padding:9px 12px;font-size:13px;margin-bottom:12px;line-height:1.6}',
    '.rlx-notice.ok{background:#ecfdf3;border:1px solid #a6f4c5;color:#067647}',
    '.rlx-notice.warn{background:#fffaeb;border:1px solid #fedf89;color:#b54708}',
    '.rlx-notice.error{background:#fef3f2;border:1px solid #fecdca;color:#b42318}',
    '.rlx-sec-title{font-size:13px;font-weight:700;color:#344054;margin:0 0 10px}',
    '.rlx-sec-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px}',
    '.rlx-sec-head--actions{justify-content:flex-end;margin:0 0 8px}',
    '.rlx-sec-head .rlx-sec-title{margin:0}',
    '.rlx-tbl{width:100%;border-collapse:collapse;font-size:13px}',
    '.rlx-tbl-wrap{overflow-x:auto}',
    '.rlx-tbl th{background:#f8fafc;color:#475569;font-weight:600;text-align:left;padding:8px 10px;border-bottom:1px solid var(--border);white-space:nowrap}',
    '.rlx-tbl td{padding:8px 10px;border-bottom:1px solid #f1f5f9;vertical-align:top;line-height:1.5}',
    '.rlx-tbl tr:hover td{background:#fbfdff}',
    '.rlx-code{font-family:ui-monospace,Consolas,monospace;font-size:12.5px;color:#1f2937}',
    '.rlx-nowrap{white-space:nowrap}',
    '.rlx-tbl td .rlx-tag{margin-bottom:0}',
    '.rlx-sub-note{font-size:11.5px;color:#94a3b8;margin-top:3px;line-height:1.45}',
    '.rlx-tag{display:inline-block;font-size:11.5px;padding:1px 7px;border-radius:10px;background:#f1f5f9;color:#475569;white-space:nowrap}',
    '.rlx-tag.ok{background:#dcfce7;color:#166534}',
    '.rlx-tag.bad{background:#fee2e2;color:#b42318}',
    '.rlx-tag.warn{background:#fef3c7;color:#b45309}',
    '.rlx-tag.mute{background:#f1f5f9;color:#94a3b8}',
    '.rlx-tag.info{background:#e0f2fe;color:#075985}',
    '.rlx-form{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;align-items:end;margin-bottom:14px}',
    '.rlx-form label{display:block;font-size:12px;color:#667085;margin-bottom:4px}',
    '.rlx-form input,.rlx-form select{width:100%;height:32px;border:1px solid #d1d8e0;border-radius:4px;padding:0 9px;font-size:13px;box-sizing:border-box}',
    '.rlx-hint{font-size:12px;color:#94a3b8;margin-top:-6px;margin-bottom:12px;line-height:1.6}',
    '.rlx-empty{padding:34px;text-align:center;color:#98a2b3;font-size:13px}',
    '.rlx-foot{padding:12px 18px;border-top:1px solid var(--border);background:#f8fafc;display:flex;justify-content:flex-end;gap:8px}',
    '.rlx-open-btn{position:fixed;right:18px;top:calc(50% + 108px);z-index:40;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:64px;min-height:88px;padding:10px 8px;margin:0;border-radius:8px;background:#fff;box-shadow:0 4px 16px rgba(61,90,128,.16);font-size:12px;font-weight:600;line-height:1.6;white-space:normal}',
    '.rlx-open-btn.is-top{top:50%;transform:translateY(-50%)}',
    '.rlx-open-btn .rlx-open-icon{font-size:22px;line-height:1}',
    '.rlx-open-btn .rlx-open-label{width:4em;text-align:center}',
    '.rlx-open-btn:focus-visible{outline:2px solid var(--primary);outline-offset:3px}',
    '@media(max-width:900px){.rlx-open-btn{right:12px;width:56px;min-height:80px;padding:8px 4px}.rlx-form{grid-template-columns:1fr 1fr}}'
  ].join('');
  document.head.appendChild(css);

  /* ---------------- 导出给页面 ---------------- */

  window.rlxOpen = function (view) {
    state.open = true;
    state.view = view || 'list';
    state.notice = null;
    rlxRender();
  };

  window.rlxClose = function () {
    state.open = false;
    var mask = document.getElementById('rlxMask');
    if (mask) mask.remove();
  };

  function rlxRender() {
    /* 先摘掉旧抽屉再重画；不能走 rlxClose（那会把 state.open 置 false） */
    var old = document.getElementById('rlxMask');
    if (old) old.remove();
    if (!state.open) return;
    var mask = document.createElement('div');
    mask.className = 'rlx-mask';
    mask.id = 'rlxMask';
    mask.addEventListener('click', function (e) { if (e.target === mask) window.rlxClose(); });
    mask.innerHTML = drawerHtml();
    document.body.appendChild(mask);
  }
  window.rlxRender = rlxRender;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function drawerHtml() {
    var cs = currentCase();
    var ip = currentInpatientNo();
    return '<aside class="rlx-drawer" role="dialog" aria-label="关联报告">' +
      '<div class="rlx-head"><div class="rlx-head-main">' +
        '<div class="rlx-title">关联报告</div>' +
        '<div class="rlx-sub">' +
          '<span class="rlx-chip accent">' + esc(cs.id) + '</span>' +
          '<span class="rlx-chip">' + esc(cs.name) + '</span>' +
          '<span class="rlx-chip">住院号 ' + esc(ip || '未填写') + '</span>' +
          '<span class="rlx-chip">' + esc(cs.unit) + '</span>' +
        '</div>' +
      '</div>' +
      '<button type="button" class="rlx-close" onclick="rlxClose()" aria-label="关闭">×</button></div>' +
      toolsHtml() +
      '<div class="rlx-body">' + noticeHtml() + bodyHtml() + '</div>' +
      '<div class="rlx-foot">' +
        '<button type="button" class="btn btn-ghost btn-sm" onclick="rlxClose()">关闭</button>' +
        '<button type="button" class="btn btn-primary btn-sm" onclick="rlxConfirm()">完成关联</button>' +
      '</div>' +
    '</aside>';
  }

  function toolsHtml() {
    return '<div class="rlx-tools">' +
      '<button type="button" class="btn btn-primary btn-sm" onclick="rlxSetView(\'list\')">已关联报告</button>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="rlxCheckMissing()">缺失预警</button>' +
      '<input class="rlx-search" id="rlxInpatient" placeholder="按住院号查询该病案" value="' + esc(state.inpatient) + '" onkeydown="if(event.key===\'Enter\')rlxQueryByInpatient()">' +
      '<button type="button" class="btn btn-ghost btn-sm" onclick="rlxQueryByInpatient()">查询</button>' +
    '</div>';
  }

  function noticeHtml() {
    if (!state.notice) return '';
    return '<div class="rlx-notice ' + state.notice.tone + '">' + esc(state.notice.text) + '</div>';
  }

  function bodyHtml() {
    if (state.view === 'check') return checkHtml();
    return listHtml();
  }

  /* 本卡报告缺失预警条：只针对当前这张报告卡，缺什么写什么 */
  function missingBannerHtml(cs) {
    var miss = missingOf(cs.key);
    if (!miss.length) return '';
    var parts = miss.map(function (t) {
      var key = REQUIRED.indexOf(t) > -1;
      return '<b>' + esc(t) + '报告</b>' + (key ? '（关键，缺失将拦截提交）' : '（一般提示，不拦截提交）');
    });
    return '<div class="rlx-notice warn">本卡（' + esc(cs.id) + '）缺失 ' + miss.length + ' 类报告：' +
      parts.join('、') + '；请点「+ 补录」补充报告编号或佐证材料后再提交上报。</div>';
  }

  /* 视图一：当前病案已关联的报告 + 新增表单 */
  function listHtml() {
    var cs = currentCase();
    var list = linksOf(cs.key).filter(function (l) { return !l.voided; });
    var rows = list.map(function (l) {
      var fmt = checkFormat(l.type, l.no);
      var con = checkConsistency(l);
      return '<tr>' +
        '<td class="rlx-nowrap"><span class="rlx-tag info">' + esc(l.type) + '</span></td>' +
        '<td class="rlx-code">' + esc(l.no) + '</td>' +
        '<td class="rlx-nowrap">' + esc(l.source) + '</td>' +
        '<td class="rlx-nowrap"><span class="rlx-tag ' + (fmt.ok ? 'ok' : 'bad') + '">' + (fmt.ok ? '格式合规' : '格式异常') + '</span>' +
          (fmt.ok ? '' : '<div class="rlx-sub-note" style="color:#b42318">' + esc(fmt.msg) + '</div>') + '</td>' +
        '<td class="rlx-nowrap"><span class="rlx-tag ' + (con.tone === 'ok' ? 'ok' : con.tone === 'bad' ? 'bad' : 'mute') + '">' +
          (con.tone === 'ok' ? '一致' : con.tone === 'bad' ? '不一致' : '无记录') + '</span>' +
          '<div class="rlx-sub-note rlx-code">' + esc(con.text) + '</div></td>' +
        '<td class="rlx-code rlx-nowrap" style="color:#667085">' + esc(l.boundAt) + '</td>' +
        '<td class="rlx-nowrap">' + esc(l.operator) + '</td>' +
        '<td class="rlx-nowrap"><button type="button" class="btn btn-danger btn-xs" onclick="rlxRemove(\'' + esc(l.id) + '\')">清除</button></td>' +
      '</tr>';
    }).join('');

    var table = list.length
      ? '<table class="rlx-tbl"><thead><tr><th>类型</th><th>报告编号</th><th>来源系统</th><th>格式校验</th><th>系统一致性</th><th>关联时间</th><th>操作人</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>'
      : '<div class="rlx-empty">该病案尚未关联任何报告编号</div>';

    return missingBannerHtml(cs) +
      '<div class="rlx-sec-head rlx-sec-head--actions">' +
        '<button type="button" class="btn btn-primary btn-sm" onclick="rlxToggleForm()">' +
          (state.formOpen ? '收起补录' : '+ 补录') + '</button>' +
      '</div>' +
      (state.formOpen
        ? '<div class="rlx-form">' +
            '<div><label>报告类型</label><select id="rlxType">' + TYPES.map(function (t) {
              return '<option value="' + t + '"' + (state.type === t ? ' selected' : '') + '>' + t + '报告</option>';
            }).join('') + '</select></div>' +
            '<div><label>报告编号</label><input id="rlxNo" placeholder="' + esc(RULES[state.type].prefix) + '202406120001" value="' + esc(state.no) + '"></div>' +
            '<div><label>来源系统</label><select id="rlxSource">' + SOURCES.map(function (s) {
              return '<option value="' + s + '"' + (state.source === s ? ' selected' : '') + '>' + s + '</option>';
            }).join('') + '</select></div>' +
            '<div><button type="button" class="btn btn-primary btn-sm" style="width:100%" onclick="rlxAdd()">关联</button></div>' +
          '</div>' +
          '<div class="rlx-hint">命名规范：病理 ' + RULES.病理.desc + '；检验 ' + RULES.检验.desc + '；影像 ' + RULES.影像.desc + '。</div>'
        : '') +
      '<div class="rlx-tbl-wrap">' + table + '</div>';
  }

  /* 视图三：与 LIS / PACS 一致性核对结果 */
  function checkHtml() {
    var result = state.lastCheck || { bad: [], text: '尚未执行核对' };
    var rows = result.bad.map(function (item) {
      return '<tr>' +
        '<td class="rlx-code">' + esc(item.caseId) + '</td>' +
        '<td>' + esc(item.name) + '</td>' +
        '<td><span class="rlx-tag info">' + esc(item.type) + '</span></td>' +
        '<td class="rlx-code">' + esc(item.no) + '</td>' +
        '<td class="rlx-code">' + esc(item.sysNo || '—') + '</td>' +
        '<td><button type="button" class="btn btn-ghost btn-xs" onclick="rlxGotoCase(\'' + esc(item.caseId) + '\')">查看病案</button></td>' +
      '</tr>';
    }).join('');
    return '<div class="rlx-sec-title">报告编号一致性核对（病案首页 vs LIS / PACS）</div>' +
      '<div class="rlx-hint">' + esc(result.text) + '</div>' +
      (rows
        ? '<table class="rlx-tbl"><thead><tr><th>报告卡编号</th><th>姓名</th><th>类型</th><th>病案首页编号</th><th>系统记录编号</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<div class="rlx-empty">没有不匹配记录</div>');
  }

  /* ---------------- 交互 ---------------- */

  window.rlxSetView = function (view) {
    state.view = view;
    rlxRender();
  };

  /* 关联一条报告编号。可显式传参（脚本调用 / 自动化测试），不传则读表单。 */
  window.rlxAdd = function (argType, argNo, argSource) {
    var typeEl = document.getElementById('rlxType');
    var noEl = document.getElementById('rlxNo');
    var srcEl = document.getElementById('rlxSource');
    /* select 读不到值时退回上一次选择，避免类型为空导致后续取值报错 */
    var type = argType && RULES[argType] ? argType
      : (typeEl && TYPES.indexOf(typeEl.value) > -1 ? typeEl.value : state.type);
    var no = argNo != null ? String(argNo).trim() : (noEl ? String(noEl.value || '').trim() : '');
    var source = argSource || (srcEl && SOURCES.indexOf(srcEl.value) > -1 ? srcEl.value : state.source);
    state.type = type; state.no = no; state.source = source;

    if (!no) { state.notice = { tone: 'error', text: '请填写报告编号后再关联' }; state.view = 'list'; rlxRender(); return; }
    var cs = currentCase();
    var list = linksOf(cs.key);
    if (list.some(function (l) { return !l.voided && l.no === no; })) {
      state.notice = { tone: 'warn', text: '该编号 ' + no + ' 已关联到当前病案，无需重复绑定' };
      state.view = 'list'; rlxRender(); return;
    }
    var fmt = checkFormat(type, no);
    var stamp = new Date();
    var now = stamp.getFullYear() + '-' + pad(stamp.getMonth() + 1, 2) + '-' + pad(stamp.getDate(), 2) +
      ' ' + pad(stamp.getHours(), 2) + ':' + pad(stamp.getMinutes(), 2);
    list.push({
      id: 'RL-' + pad(list.length + 1, 3) + '-' + RULES[type].prefix + 'N',
      type: type,
      no: no,
      source: source,
      sysNo: '',
      boundAt: now,
      operator: '当前用户'
    });
    state.no = '';
    state.notice = fmt.ok
      ? { tone: 'ok', text: '已关联' + type + '报告 ' + no + '，编号符合院内命名规范' }
      : { tone: 'warn', text: '已关联' + type + '报告 ' + no + '，但格式异常：' + fmt.msg + '；可保留待补正，或先清除该条' };
    state.view = 'list';
    rlxRender();
  };

  window.rlxRemove = function (id) {
    var cs = currentCase();
    var list = linksOf(cs.key);
    var hit = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id && !list[i].voided) hit = list[i];
    if (!hit) return;
    if (typeof showConfirm === 'function') {
      showConfirm('清除关联确认',
        '确定要清除该病案关联的' + hit.type + '报告 <strong>' + esc(hit.no) + '</strong> 吗？' +
        '<br><br><span style="color:#b54708">仅解除本卡的关联索引，不会影响报告原件与其他病案。</span>',
        function () {
          hit.voided = true;
          hit.removedAt = new Date().toLocaleString('zh-CN', { hour12: false });
          state.notice = { tone: 'ok', text: '已清除' + hit.type + '报告 ' + hit.no + ' 的关联' };
          state.view = 'list';
          rlxRender();
        });
      return;
    }
    hit.voided = true;
    state.notice = { tone: 'ok', text: '已清除' + hit.type + '报告 ' + hit.no + ' 的关联' };
    rlxRender();
  };

  window.rlxValidateAll = function () {
    var cs = currentCase();
    var list = linksOf(cs.key).filter(function (l) { return !l.voided; });
    if (!list.length) { state.notice = { tone: 'warn', text: '当前病案尚未关联报告，无可校验项' }; state.view = 'list'; rlxRender(); return; }
    var bad = list.filter(function (l) { return !checkFormat(l.type, l.no).ok; });
    state.notice = bad.length
      ? { tone: 'error', text: '共校验 ' + list.length + ' 条，' + bad.length + ' 条格式异常：' + bad.map(function (l) { return l.type + ' ' + l.no; }).join('；') }
      : { tone: 'ok', text: '共校验 ' + list.length + ' 条，全部符合院内命名规范' };
    state.view = 'list';
    rlxRender();
  };

  window.rlxCrossCheck = function () {
    var cards = caseList();
    var bad = [], total = 0;
    cards.forEach(function (c) {
      linksOf(c.key).forEach(function (l) {
        if (l.voided || !l.sysNo) return;
        total++;
        if (l.sysNo !== l.no) bad.push({ caseId: c.id, name: c.name, type: l.type, no: l.no, sysNo: l.sysNo });
      });
    });
    state.lastCheck = {
      bad: bad,
      text: '比对 ' + total + ' 条带系统记录的编号，' + bad.length + ' 条与 LIS / PACS 不一致；不一致记录需回原系统核实后重新关联。'
    };
    state.notice = bad.length
      ? { tone: 'warn', text: '发现 ' + bad.length + ' 条编号与系统记录不一致，已在下方列出' }
      : { tone: 'ok', text: '全部编号与 LIS / PACS 记录一致' };
    state.view = 'check';
    rlxRender();
  };

  window.rlxCheckMissing = function () {
    var cs = currentCase();
    var miss = missingOf(cs.key);
    state.notice = miss.length
      ? { tone: 'warn', text: '本卡（' + cs.id + '）存在报告缺失：' + miss.join('、') + '；请补充佐证材料后再提交上报' }
      : { tone: 'ok', text: '本卡（' + cs.id + '）的病理 / 检验 / 影像报告均已关联' };
    state.view = 'list';
    rlxRender();
  };

  /* 「+ 补录」开关：展开 / 收起报告编号补录区 */
  window.rlxToggleForm = function (next) {
    state.formOpen = typeof next === 'boolean' ? next : !state.formOpen;
    state.view = 'list';
    rlxRender();
    var noEl = document.getElementById('rlxNo');
    if (state.formOpen && noEl && noEl.focus) { try { noEl.focus(); } catch (e) {} }
  };

  window.rlxQueryByInpatient = function () {
    var input = document.getElementById('rlxInpatient');
    var keyword = input ? String(input.value || '').trim() : '';
    state.inpatient = keyword;
    if (!keyword) { state.notice = { tone: 'error', text: '请输入住院号后再查询' }; state.view = 'list'; rlxRender(); return; }
    var cards = caseList();
    var hit = null;
    for (var i = 0; i < cards.length; i++) {
      if (String(cards[i].inpatientNo || '').toUpperCase().indexOf(keyword.toUpperCase()) > -1) { hit = cards[i]; break; }
    }
    if (!hit) {
      state.notice = { tone: 'warn', text: '未找到住院号「' + keyword + '」对应的病案，可换用报告卡编号或患者姓名重试' };
      state.view = 'list'; rlxRender(); return;
    }
    var list = linksOf(hit.key).filter(function (l) { return !l.voided; });
    state.notice = {
      tone: 'ok',
      text: '住院号 ' + hit.inpatientNo + ' 对应 ' + hit.id + '（' + hit.name + '），已关联 ' + list.length + ' 条报告：' +
        (list.length ? list.map(function (l) { return l.type + ' ' + l.no; }).join('；') : '无')
    };
    state.view = 'list';
    rlxRender();
  };

  window.rlxGotoCase = function (key) {
    if (typeof cardListEdit === 'function' && String(key).indexOf('JX-') === 0) {
      window.rlxClose();
      cardListEdit(key);
      setTimeout(function () { window.rlxOpen('list'); }, 260);
      return;
    }
    state.notice = { tone: 'warn', text: '请先在报告卡列表中打开该病案，再回到此处补录报告编号' };
    state.view = 'list';
    rlxRender();
  };

  window.rlxConfirm = function () {
    var cs = currentCase();
    var list = linksOf(cs.key).filter(function (l) { return !l.voided; });
    var types = list.map(function (l) { return l.type; });
    var miss = REQUIRED.filter(function (t) { return types.indexOf(t) < 0; });
    if (miss.length) {
      state.notice = { tone: 'error', text: '关键报告未关联：' + miss.map(function (t) { return t + '报告'; }).join('、') + '；请先补录对应编号后再完成关联' };
      state.view = 'list';
      rlxRender();
      return;
    }
    if (typeof toast === 'function') toast('已保存 ' + list.length + ' 条报告关联（' + cs.id + '）');
    window.rlxClose();
  };

  /* 抽屉按钮：编辑态与新建态都显示；编辑态下 OCR 悬浮按钮占了右上，这里错开位置 */
  window.rlxButtonHtml = function (isEdit) {
    return '<button type="button" class="btn btn-outline rlx-open-btn' + (isEdit ? '' : ' is-top') + '" onclick="rlxOpen(\'list\')" title="关联病理 / 检验 / 影像报告编号">' +
      '<span class="rlx-open-icon" aria-hidden="true">🔗</span><span class="rlx-open-label">关联报告</span></button>';
  };
})();
