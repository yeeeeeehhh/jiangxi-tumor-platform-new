/* ============================================================================
 * xc2-dict.js — 筛查中心 · 对接数据字典
 *
 * 仅维护「分类取值字典」，按类型分为 4 类 8 项：
 *   参与评估癌种（肺癌、结直肠癌）/ 评估结果（高危、非高危）/
 *   评估方式（问卷筛查）/ 检查类型（肺癌筛查、结肠镜结果、结直肠癌病理）
 * 提供按类型分组查看、检索、新增/编辑/删除字典项、导出「对接数据字典.csv」。
 * ========================================================================== */
(function () {
  'use strict';
  var XR2 = window.XR2, XC2 = window.XC2;
  if (!XR2 || !XC2) return;
  var E = XC2.E, TYPES = XC2.DICT_TYPES, TCODE = XC2.TYPE_CODE;

  var LS_KEY = 'xc2-db-v4-dict';
  var ST = { keyword: '' };
  var EXAM_FIELD = { '肺癌筛查': '肺癌筛查结果', '结肠镜结果': '结肠镜结果', '结直肠癌病理': '结直肠癌病理结果' };
  function typeTotal() { return TYPES.reduce(function (n, t) { return n + t.values.length; }, 0); }
  var ORDER = TYPES.map(function (t) { return t.label; });

  /* ---------- 字典数据（首次按类型定义生成，之后保存在 localStorage） ---------- */
  function buildDict() {
    var items = [], no = 0;
    TYPES.forEach(function (t) {
      t.values.forEach(function (v) {
        no++;
        items.push({
          id: 'D-T' + String(no).padStart(2, '0'),
          type: t.label,
          code: TCODE[t.key + '|' + v], name: v, field: t.label,
          note: '字典类型：' + t.label + (EXAM_FIELD[v] ? '；对应检查结果字段：' + EXAM_FIELD[v] : '')
        });
      });
    });
    return items;
  }
  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (Array.isArray(d) && d.length) return d;
      }
    } catch (e) { /* 损坏则重建 */ }
    return buildDict();
  }
  var DICT = load();
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(DICT)); return true; }
    catch (e) { return false; }
  }
  function reset() { DICT = buildDict(); save(); }
  function byId(id) { return DICT.filter(function (d) { return d.id === id; })[0]; }
  XC2.dict = { items: DICT, save: save, reset: reset, byId: byId, build: buildDict };

  function filtered() {
    var q = ST.keyword.trim().toLowerCase();
    if (!q) return DICT.slice();
    return DICT.filter(function (d) {
      return [d.code, d.name, d.type, d.note].some(function (v) {
        return String(v || '').toLowerCase().indexOf(q) >= 0;
      });
    });
  }
  function groupRows(rows) {
    var map = {}, keys = [];
    rows.forEach(function (d) {
      var k = d.type || '未分类';
      if (!map[k]) { map[k] = []; keys.push(k); }
      map[k].push(d);
    });
    keys.sort(function (a, b) {
      var ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    });
    return keys.map(function (k) { return { label: k, rows: map[k] }; });
  }

  function valueTableHtml(rows) {
    var body = rows.map(function (d, i) {
      var ops = '<div class="xc2-actions-cell">' +
        '<button type="button" class="btn btn-outline btn-xs" data-xc2="dictEdit" data-id="' + E(d.id) + '">编辑</button>' +
        '<button type="button" class="btn btn-danger btn-xs" data-xc2="dictDelete" data-id="' + E(d.id) + '">删除</button>' +
        '</div>';
      return '<tr><td>' + (i + 1) + '</td><td>' + E(d.code) + '</td><td>' + E(d.name) + '</td>' +
        '<td>' + E(d.type || '—') + '</td><td>' + E(d.note || '—') + '</td><td>' + ops + '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      '<th>序号</th><th>字典编码</th><th>字典值</th><th>所属类型</th><th>说明</th><th>操作</th>' +
      '</tr></thead><tbody>' + (body || '<tr><td colspan="6" style="text-align:center;color:#94a3b8;padding:24px">无匹配字典项</td></tr>') + '</tbody></table></div>';
  }

  function render() {
    var actions = '<button type="button" class="btn btn-primary btn-sm" data-xc2="dictCreate">+ 新增字典项</button>' +
      '<button type="button" class="btn btn-outline btn-sm" data-xc2="dictExport">导出字典</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-xc2="dictReset" title="按类型定义重建全部字典项">恢复默认</button>';
    var rows = filtered();
    var content = rows.length
      ? groupRows(rows).map(function (g) {
          return XR2.panel(g.label + '（' + g.rows.length + ' 项）', valueTableHtml(g.rows));
        }).join('')
      : XR2.panel('分类取值字典', valueTableHtml([]));
    var callout = '<div class="xc2-callout">字典按类型分为 ' + TYPES.length + ' 类 ' + typeTotal() + ' 项：' +
      TYPES.map(function (t) { return '「' + E(t.label) + '」' + t.values.map(E).join('、'); }).join('；') +
      '。支持按类型查看、检索、维护与导出。</div>';
    var body = callout +
      XR2.filterBar([{ id: 'keyword', label: '检索内容', ph: '编码 / 字典值 / 类型 / 说明' }],
        { keyword: ST.keyword }, 'xc2DictFilter', actions) + content;
    return XR2.page({
      id: 'xc2-dict', title: '对接数据字典',
      sub: '分类取值字典：参与评估癌种、评估结果、评估方式、检查类型共 ' + TYPES.length + ' 类 ' + typeTotal() + ' 项。CT/AM/EX 与 P 开头编码为字典参考码，接口编码由双方另行确认。',
      body: body
    });
  }
  XR2.register('xc2-dict', render);

  window.xc2DictFilter = function (k, v) { ST[k] = v; XR2.rerender(); };
  window.xc2DictFilterClear = function () { ST.keyword = ''; XR2.rerender(); };

  function openDictForm(d, isNew) {
    if (typeof QCC === 'undefined' || !QCC.modal) return;
    var typeOpts = TYPES.map(function (t) { return t.label; });
    if (d.type && typeOpts.indexOf(d.type) < 0) typeOpts.push(d.type);
    var body = '<div class="xc2-form-grid">' +
      '<div><label class="req">所属字典类型</label><select id="xd-type">' + typeOpts.map(function (t) {
        return '<option value="' + E(t) + '"' + (d.type === t ? ' selected' : '') + '>' + E(t) + '</option>';
      }).join('') + '</select></div>' +
      '<div><label class="req">字典编码</label><input id="xd-code" value="' + E(d.code) + '" placeholder="如 CT-01、P01"></div>' +
      '<div><label class="req">字典值</label><input id="xd-name" value="' + E(d.name) + '" placeholder="如 肺癌、高危、问卷筛查"></div>' +
      '<div class="full"><label>说明</label><textarea id="xd-note">' + E(d.note || '') + '</textarea></div>' +
      '</div>';
    var m = QCC.modal({
      title: isNew ? '新增字典项' : '编辑字典项', wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xd-ok">保存</button>'
    });
    m.el.querySelector('#xd-ok').addEventListener('click', function () {
      var type = m.el.querySelector('#xd-type').value;
      var code = m.el.querySelector('#xd-code').value.trim();
      var name = m.el.querySelector('#xd-name').value.trim();
      if (!code || !name) { toast('请填写字典编码和字典值'); return; }
      var obj = {
        id: d.id, type: type, code: code, name: name, field: type,
        note: m.el.querySelector('#xd-note').value.trim()
      };
      var idx = DICT.findIndex(function (x) { return x.id === d.id; });
      if (isNew) DICT.push(obj);
      else if (idx >= 0) DICT[idx] = obj;
      save(); m.close(); toast(isNew ? '已新增字典项' : '已保存'); XR2.rerender();
    });
  }

  function showConfirm(title, msg, cb) {
    if (typeof QCC === 'undefined' || !QCC.modal) { if (confirm(msg)) cb(); return; }
    var m = QCC.modal({
      title: title, body: '<div style="font-size:13px;color:#334155;line-height:1.7">' + E(msg) + '</div>',
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-danger" id="xd-confirm">确认</button>'
    });
    m.el.querySelector('#xd-confirm').addEventListener('click', function () { m.close(); cb(); });
  }

  var A = XR2.actions;
  A.dictCreate = function () {
    openDictForm({ id: XC2.newId('DICT'), type: TYPES[0].label, code: '', name: '', note: '' }, true);
  };
  A.dictEdit = function (id) { var d = byId(id); if (d) openDictForm(d, false); };
  A.dictDelete = function (id) {
    var d = byId(id); if (!d) return;
    showConfirm('删除字典项', '确定删除「' + d.code + ' ' + d.name + '」吗？', function () {
      var i = DICT.findIndex(function (x) { return x.id === id; });
      if (i >= 0) DICT.splice(i, 1);
      save(); toast('已删除'); XR2.rerender();
    });
  };
  A.dictExport = function () {
    XC2.toCsv('对接数据字典.csv', ['字典类型', '字典编码', '字典值', '说明'],
      filtered().map(function (d) { return [d.type || '', d.code, d.name, d.note || '']; }));
  };
  A.dictReset = function () {
    showConfirm('恢复默认',
      '将按类型定义重建 ' + TYPES.length + ' 类 ' + typeTotal() + ' 项分类取值字典，当前手动修改会丢失，确定继续吗？', function () {
        reset(); toast('已恢复默认字典'); XR2.rerender();
      });
  };
})();
