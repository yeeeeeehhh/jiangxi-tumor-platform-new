// 权限扩展：权限变更记录 + 权限扩展配置两个独立页面。
// 与 integration-management.js 同构：配置驱动 CRUD 引擎 + localStorage 持久化 + 包装 renderPage。
// 差异点（业务约束）：
//   1) 权限变更记录是审计留痕 —— 只记录「当前状态 / 变更人 / 变更时间」，修改时仅「备注」可写；
//   2) 权限扩展配置是在「原有权限配置」之上做扩展：权限项直接取 app.html 里 roleMenuTree
//      （与「角色与权限管理 → 权限配置」同一套字典），名称 / 所属分组 / 权限地址由字典派生，
//      扩展表只存扩展属性（使用状态 / 数据范围 / 字段级控制 / 更新留痕），不再自带一份权限清单。
// 变更记录只留「权限项」维度，权限项取值直接复用 app.html 里的 roleMenuTree（顶层 const 绑定，按标识符访问）；
// 角色维度已随权限配置与角色脱钩一并移除。
(function () {
  'use strict';

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function nowStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function todayStr() { return nowStr().slice(0, 10); }
  function stamp() { return todayStr().replace(/-/g, ''); }

  function currentUser() {
    var t = '';
    try {
      var el = document.getElementById('currentUserName');
      t = el && el.textContent ? String(el.textContent) : '';
    } catch (e) {}
    return t.replace(/（[^）]*）|\([^)]*\)/g, '').trim() || '系统管理员';
  }

  function lsGet(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function toastMsg(m, t) { if (typeof toast === 'function') toast(m, t); }
  function confirmThen(title, msg, fn) { if (typeof showConfirm === 'function') showConfirm(title, msg, fn); else if (fn) fn(); }

  /* ==================== 权限项字典 ==================== */
  /* 唯一数据源：app.html 的 roleMenuTree —— 与「角色与权限管理 → 权限配置」用的是同一套权限项。
     注意 roleMenuTree 的分组字段名是 group（不是 label）。 */
  function permList() {
    var out = [];
    try {
      if (typeof roleMenuTree !== 'undefined' && roleMenuTree) {
        roleMenuTree.forEach(function (g) {
          (g.children || []).forEach(function (c) {
            out.push({ code: c.id, name: c.label, group: g.group || '', url: '#' + c.id });
          });
        });
      }
    } catch (e) {}
    return out;
  }
  function permInfo(code) {
    return permList().filter(function (p) { return p.code === code; })[0] || null;
  }
  function permLabel(code) {
    var hit = permInfo(code);
    return hit ? hit.name + '（' + hit.code + '）' : String(code == null ? '' : code);
  }
  function permGroup(code) {
    var hit = permInfo(code);
    return hit ? hit.group : '';
  }
  function permUrl(code) {
    return code ? '#' + code : '';
  }
  function permOptions() {
    var out = permList().map(function (p) { return { value: p.code, label: p.name + '（' + p.code + '）' }; });
    return out.length ? out : [{ value: 'datamgmt-card', label: '报告卡查询（datamgmt-card）' }];
  }
  function groupOptions() {
    var seen = {}, out = [];
    permList().forEach(function (p) {
      if (p.group && !seen[p.group]) { seen[p.group] = 1; out.push(p.group); }
    });
    return out;
  }

  /* ==================== 通用小件 ==================== */
  function statusBadge(v) {
    var s = String(v == null ? '' : v), tone = 'badge-muted';
    if (s === '启用') tone = 'badge-success';
    else if (s === '禁用' || s === '停用') tone = 'badge-danger';
    else if (s === '部分启用') tone = 'badge-warning';
    else if (s === '已归档') tone = 'badge-info';
    return '<span class="badge ' + tone + '">' + esc(s || '-') + '</span>';
  }
  function truncate(v, w) {
    var s = String(v == null ? '' : v);
    return '<span style="display:inline-block;max-width:' + (w || 220) + 'px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle" title="' + esc(s) + '">' + esc(s) + '</span>';
  }
  /* ==================== 配置 ==================== */
  var SCHEMAS = {
    'system-role-change-log': {
      title: '权限变更记录',
      /* v5：去掉「角色」维度（权限配置已与角色脱钩），筛选只留检索 + 时间区间，换 key 让旧结构自动重新播种 */
      key: 'jx.perm.changeLog.v5',
      csv: '权限变更记录',
      addLabel: '+ 新增变更记录',
      sort: function (a, b) { return String(b.time).localeCompare(String(a.time)); },
      filters: [
        { k: 'keyword', label: '检索内容', kind: 'text', ph: '记录ID / 权限项 / 变更前值 / 变更人 / 备注' },
        { k: 'from', label: '变更时间起', kind: 'date', match: 'time', op: '>=' },
        { k: 'to', label: '变更时间止', kind: 'date', match: 'time', op: '<=' }
      ],
      keywordFields: ['id', 'permCode', 'beforeValue', 'operator', 'remark'],
      fields: [
        { k: 'id', label: '记录ID', required: true, unique: true, ph: 'PCL-YYYYMMDD-001' },
        { k: 'permCode', label: '权限项', kind: 'select', required: true, options: permOptions, display: permLabel },
        { k: 'beforeValue', label: '变更前值', kind: 'select', required: true, options: ['启用', '禁用'], display: statusBadge },
        { k: 'status', label: '变更后值', kind: 'select', required: true, options: ['启用', '禁用'], display: statusBadge },
        { k: 'operator', label: '变更人', required: true },
        { k: 'time', label: '变更时间', required: true, ph: 'YYYY-MM-DD HH:mm:ss' },
        { k: 'remark', label: '备注', kind: 'textarea', full: true }
      ],
      columns: [
        'id',
        'permCode',
        'beforeValue',
        'status',
        'operator',
        'time'
      ],
      editNote: '权限变更记录创建后仅允许修改「备注」，其余字段为只读留痕。',
      writableOnEdit: ['remark'],
      /* 变更记录只读留痕：不提供新增入口（记录由权限变更行为自动写入） */
      noAdd: true,
      /* 审计留痕本不宜删除：不做硬拦截，但二次确认显式提示不可恢复 */
      confirmNote: '变更记录属审计留痕、删除后不可恢复，确定要删除',
      validate: function (r) {
        if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(r.time || ''))) return '变更时间格式应为 YYYY-MM-DD HH:mm:ss';
        return '';
      },
      defaults: function (list) {
        return { id: nextId('PCL', list), beforeValue: '禁用', status: '启用', operator: currentUser(), time: nowStr() };
      }
    },

    /* v3：在原有权限配置之上做扩展 —— 权限项取 app.html roleMenuTree（与「角色与权限管理 → 权限配置」同一字典），
       名称 / 所属分组 / 权限地址由字典派生（只读、不入库），扩展表只存扩展属性。
       换 key 让 v2 那份自带权限清单的旧结构自动重新播种。 */
    'system-role-ext-config': {
      title: '权限扩展配置',
      key: 'jx.perm.extConfig.v3',
      csv: '权限扩展属性配置',
      addLabel: '+ 新增扩展配置',
      /* 主键字段：切换它要联动刷新派生字段 */
      primary: 'permCode',
      filters: [
        { k: 'keyword', label: '检索内容', kind: 'text', ph: '权限项 / 数据范围 / 描述' },
        { k: 'group', label: '权限分组', kind: 'select', options: groupOptions, value: function (r) { return permGroup(r.permCode); } },
        { k: 'scopeType', label: '数据范围', kind: 'select', options: ['全院', '本院', '本区县', '全省', '自定义'], match: 'scopeType' },
        { k: 'status', label: '使用状态', kind: 'select', options: ['启用', '停用'], match: 'status' }
      ],
      keywordFields: ['permCode', 'scopeType', 'scopeValue', 'remark'],
      fields: [
        { k: 'permCode', label: '权限项', kind: 'select', required: true, unique: true, readonlyOnEdit: true, options: permOptions, display: permLabel },
        { k: 'group', label: '所属分组', readonlyOnEdit: true, value: function (r) { return permGroup(r.permCode); } },
        { k: 'url', label: '权限地址', readonlyOnEdit: true, value: function (r) { return permUrl(r.permCode); } },
        { k: 'status', label: '使用状态', kind: 'select', required: true, options: ['启用', '停用'], display: statusBadge },
        { k: 'scopeType', label: '数据范围类型', kind: 'select', required: true, options: ['全院', '本院', '本区县', '全省', '自定义'] },
        { k: 'scopeValue', label: '数据范围值', required: true, ph: '机构编码 / 区划编码 / 自定义表达式' },
        { k: 'fieldPolicy', label: '字段级控制 JSON', kind: 'textarea', required: true, full: true, rows: 4, ph: '{"idNo":"mask","name":"read"}' },
        { k: 'updatedBy', label: '更新人', required: true },
        { k: 'updatedAt', label: '更新时间', required: true, ph: 'YYYY-MM-DD HH:mm:ss' },
        { k: 'remark', label: '描述', kind: 'textarea', full: true }
      ],
      columns: [
        { label: '权限项', render: function (r) { return esc(permInfo(r.permCode) ? permInfo(r.permCode).name : r.permCode); } },
        { label: '所属分组', render: function (r) { return esc(permGroup(r.permCode) || '-'); } },
        { label: '权限地址', render: function (r) { return esc(permUrl(r.permCode) || '-'); } },
        'status',
        { label: '数据范围', render: function (r) { return esc(r.scopeType) + ' · ' + truncate(r.scopeValue, 120); } },
        { label: '字段级控制', render: function (r) { return truncate(r.fieldPolicy, 200); } },
        'updatedAt',
        { label: '描述', render: function (r) { return truncate(r.remark, 160); } }
      ],
      editNote: '权限项、所属分组、权限地址来自「角色与权限管理」的权限字典，不可修改；此处只维护该权限项的扩展属性。',
      validate: function (r) {
        if (!permInfo(r.permCode)) return '权限项「' + r.permCode + '」不在权限字典中';
        if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(r.updatedAt || ''))) return '更新时间格式应为 YYYY-MM-DD HH:mm:ss';
        var o;
        try { o = JSON.parse(String(r.fieldPolicy || '')); } catch (e) { return '字段级控制 JSON 格式错误：' + e.message; }
        if (o === null || typeof o !== 'object' || Object.prototype.toString.call(o) === '[object Array]') return '字段级控制 JSON 必须为对象，例如 {"idNo":"mask"}';
        var keys = Object.keys(o);
        for (var i = 0; i < keys.length; i++) {
          if (typeof o[keys[i]] !== 'string') return '字段级控制「' + keys[i] + '」的值必须为字符串（read / write / mask / hide）';
        }
        return '';
      },
      defaults: function () {
        return {
          permCode: '',
          status: '启用',
          scopeType: '本院',
          scopeValue: '',
          fieldPolicy: '{}',
          updatedBy: currentUser(),
          updatedAt: nowStr()
        };
      }
    }
  };

  function seedOf(id) {
    var d = todayStr();
    if (id === 'system-role-change-log') {
      return [
        { id: 'PCL-20261112-001', permCode: 'datamgmt-card', beforeValue: '启用', status: '禁用', operator: '陈晓峰', time: '2026-11-12 09:24:10', remark: '报告卡查询权限统一收口，需在季度权限复核中确认无遗留申请。' },
        { id: 'PCL-20261112-002', permCode: 'collection-entry', beforeValue: '禁用', status: '启用', operator: '王磊', time: '2026-11-12 10:02:35', remark: '南城县人民医院接入后开放报告卡登记入口。' },
        { id: 'PCL-20261113-001', permCode: 'datamgmt-card', beforeValue: '禁用', status: '启用', operator: '王磊', time: '2026-11-13 08:41:52', remark: '允许本院范围内查询报告卡，跨院仍受限；数据范围由权限扩展配置「报告卡查询」项控制。' },
        { id: 'PCL-20261113-002', permCode: 'system-config', beforeValue: '禁用', status: '启用', operator: '系统管理员', time: '2026-11-13 15:18:07', remark: '系统配置页拆分出敏感项，默认不展示密钥类配置。' },
        { id: 'PCL-20261114-001', permCode: 'quality-dup-card', beforeValue: '启用', status: '禁用', operator: '陈晓峰', time: '2026-11-14 09:05:44', remark: '查重规则调整期间暂停入口，参数调整完成后重新开放。' },
        { id: 'PCL-20261114-002', permCode: 'analysis-site', beforeValue: '禁用', status: '启用', operator: '陈晓峰', time: '2026-11-14 16:33:20', remark: '部位数据分析需求，暂只对登记处开放。' },
        { id: 'PCL-20261115-001', permCode: 'quality-dup-card', beforeValue: '启用', status: '禁用', operator: '王磊', time: '2026-11-15 11:12:03', remark: '' }
      ];
    }
    if (id === 'system-role-ext-config') {
      /* 只存扩展属性；权限项（permCode）全部取自 app.html roleMenuTree 里真实存在的菜单 id，
         名称 / 所属分组 / 权限地址由字典派生，不入库。 */
      return [
        { permCode: 'collection-entry', status: '启用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '{"idNo":"mask","name":"read","phone":"hide"}', updatedBy: '王磊', updatedAt: '2026-11-10 09:20:11', remark: '' },
        { permCode: 'datamgmt-card', status: '启用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '{"idNo":"mask","name":"read"}', updatedBy: '王磊', updatedAt: '2026-11-10 09:24:40', remark: '' },
        { permCode: 'datamgmt-card-migrate', status: '停用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '{"idNo":"mask"}', updatedBy: '陈晓峰', updatedAt: '2026-11-10 10:02:15', remark: '迁移入口暂不开放' },
        { permCode: 'quality-dup-card', status: '启用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '{"idNo":"mask","phone":"hide"}', updatedBy: '陈晓峰', updatedAt: '2026-11-11 08:31:20', remark: '' },
        { permCode: 'followup', status: '启用', scopeType: '本院', scopeValue: '3601001001', fieldPolicy: '{"phone":"hide"}', updatedBy: '王磊', updatedAt: '2026-11-11 09:02:44', remark: '' },
        { permCode: 'death-info', status: '启用', scopeType: '本区县', scopeValue: '360102', fieldPolicy: '{"idNo":"mask"}', updatedBy: '王磊', updatedAt: '2026-11-11 09:15:02', remark: '' },
        { permCode: 'analysis-stats', status: '启用', scopeType: '全省', scopeValue: '360000', fieldPolicy: '{"idNo":"mask"}', updatedBy: '陈晓峰', updatedAt: '2026-11-12 10:15:07', remark: '' },
        { permCode: 'analysis-progress', status: '启用', scopeType: '本区县', scopeValue: '360102', fieldPolicy: '{}', updatedBy: '陈晓峰', updatedAt: '2026-11-12 10:22:31', remark: '' },
        { permCode: 'analysis-site', status: '停用', scopeType: '全省', scopeValue: '360000', fieldPolicy: '{"idNo":"mask"}', updatedBy: '陈晓峰', updatedAt: '2026-11-12 10:40:18', remark: '综合部位数据分析暂只对省级开放' },
        { permCode: 'master-hospital', status: '启用', scopeType: '全省', scopeValue: '360000', fieldPolicy: '{}', updatedBy: '系统管理员', updatedAt: '2026-11-13 09:05:52', remark: '' },
        { permCode: 'master-address', status: '启用', scopeType: '全省', scopeValue: '360000', fieldPolicy: '{}', updatedBy: '系统管理员', updatedAt: '2026-11-13 09:30:18', remark: '' },
        { permCode: 'publish-news', status: '启用', scopeType: '全省', scopeValue: '360000', fieldPolicy: '{}', updatedBy: '系统管理员', updatedAt: '2026-11-13 11:02:44', remark: '' },
        { permCode: 'system-users', status: '启用', scopeType: '自定义', scopeValue: '机构编码 in (3601001001,3601001002)', fieldPolicy: '{"password":"hide","idNo":"mask"}', updatedBy: '系统管理员', updatedAt: '2026-11-14 15:22:03', remark: '' },
        { permCode: 'system-roles', status: '启用', scopeType: '自定义', scopeValue: '仅省级管理员', fieldPolicy: '{"password":"hide"}', updatedBy: '系统管理员', updatedAt: '2026-11-14 15:24:26', remark: '' }
      ];
    }
    return [];
  }

  function nextId(prefix, list) {
    var base = prefix + '-' + stamp() + '-', used = {}, seq = 1;
    (list || []).forEach(function (r) { if (r && r.id) used[String(r.id)] = 1; });
    while (used[base + ('00' + seq).slice(-3)]) seq++;
    return base + ('00' + seq).slice(-3);
  }

  /* ==================== 存取 ==================== */
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  /* 内存缓存：同一张表在页面生命周期内返回同一个数组实例，
     这样外部拿到的记录引用（PEX.data(id)）与内部增删改是同一份数据，
     不会因为每次 JSON.parse 产生新数组导致 indexOf / 引用比较失效。 */
  var CACHE = {};
  function load(id) {
    var s = SCHEMAS[id], v = CACHE[s.key];
    if (!Array.isArray(v)) {
      v = lsGet(s.key);
      if (!Array.isArray(v)) { v = clone(seedOf(id)); lsSet(s.key, v); }
      CACHE[s.key] = v;
    }
    return v;
  }
  function save(id, list) {
    var key = SCHEMAS[id].key;
    CACHE[key] = list;
    lsSet(key, list);
  }

  var ST = {};
  Object.keys(SCHEMAS).forEach(function (id) {
    var f = {};
    SCHEMAS[id].filters.forEach(function (x) { f[x.k] = ''; });
    ST[id] = { f: f };
  });
  ST.form = null;

  /* ==================== 过滤 ==================== */
  function matches(id, r) {
    var s = SCHEMAS[id], q = ST[id].f, i;
    for (i = 0; i < s.filters.length; i++) {
      var f = s.filters[i], v = q[f.k];
      if (v == null || v === '') continue;
      if (f.kind === 'text') {
        var kw = String(v).toLowerCase(), hit = false;
        (s.keywordFields || []).forEach(function (k) {
          if (String(r[k] == null ? '' : r[k]).toLowerCase().indexOf(kw) >= 0) hit = true;
        });
        if (!hit) return false;
      } else if (f.kind === 'date') {
        var day = String(r[f.match] == null ? '' : r[f.match]).slice(0, 10);
        if (f.op === '>=' ? day < v : day > v) return false;
      } else {
        var cellv = typeof f.value === 'function' ? f.value(r) : r[f.match || f.k];
        if (String(cellv == null ? '' : cellv) !== String(v)) return false;
      }
    }
    return true;
  }
  function filterList(id, raw) {
    var out = raw.filter(function (r) { return matches(id, r); });
    var cmp = SCHEMAS[id].sort;
    if (cmp) out.sort(cmp);
    return out;
  }

  /* ==================== 渲染小件 ==================== */
  function optValue(o) { return typeof o === 'object' && o !== null ? String(o.value) : String(o); }
  function optLabel(o) { return typeof o === 'object' && o !== null ? String(o.label) : String(o); }
  function optionsOf(f) {
    var raw = typeof f.options === 'function' ? f.options() : (f.options || []);
    return raw.map(function (o) { return { value: optValue(o), label: optLabel(o) }; });
  }
  function fieldOf(id, k) {
    var fs = SCHEMAS[id].fields, i;
    for (i = 0; i < fs.length; i++) if (fs[i].k === k) return fs[i];
    return null;
  }
  function displayOf(f, v) {
    if (f && typeof f.display === 'function') return f.display(v);
    return v == null ? '' : String(v);
  }
  /* 字段取值：f.value(r) 为「派生字段」——值由权限字典算出，不入库、表单里只读 */
  function rawOf(f, r) {
    if (f && typeof f.value === 'function') return f.value(r || {});
    return r ? r[f.k] : '';
  }

  function fieldHtml(id, f, v, ro) {
    var fid = 'pex_' + f.k, mark = f.required ? ' <span class="required">*</span>' : '';
    var roStyle = ' style="background:#f8fafc;color:#475569"';
    if (ro) {
      if (f.kind === 'textarea') {
        return '<div class="form-group full"><label>' + esc(f.label) + mark + '</label><textarea id="' + fid + '" readonly' + roStyle + '>' + esc(v) + '</textarea></div>';
      }
      var shown = f.kind === 'select' ? (optionsOf(f).filter(function (o) { return o.value === String(v); })[0] || { label: v }).label : v;
      return '<div class="form-group' + (f.full ? ' full' : '') + '"><label>' + esc(f.label) + mark + '</label><input id="' + fid + '" value="' + esc(shown) + '" readonly' + roStyle + '></div>';
    }
    if (f.kind === 'select') {
      var trig = (SCHEMAS[id].primary === f.k) ? ' onchange="PEX.syncDerived(\'' + id + '\')"' : '';
      return '<div class="form-group' + (f.full ? ' full' : '') + '"><label>' + esc(f.label) + mark + '</label><select id="' + fid + '"' + trig + '>' +
        optionsOf(f).map(function (o) {
          return '<option value="' + esc(o.value) + '"' + (o.value === String(v) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
        }).join('') + '</select></div>';
    }
    if (f.kind === 'textarea') {
      return '<div class="form-group full"><label>' + esc(f.label) + mark + '</label><textarea id="' + fid + '" style="min-height:' +
        ((f.rows || 3) * 20) + 'px" placeholder="' + esc(f.ph || '') + '">' + esc(v) + '</textarea></div>';
    }
    return '<div class="form-group' + (f.full ? ' full' : '') + '"><label>' + esc(f.label) + mark + '</label><input id="' + fid + '" type="' +
      (f.kind === 'number' ? 'number' : 'text') + '" value="' + esc(v) + '" placeholder="' + esc(f.ph || '') + '"></div>';
  }

  function filterHtml(id) {
    var s = SCHEMAS[id], q = ST[id].f;
    var h = '<div class="filter-toolbar">';
    s.filters.forEach(function (f) {
      var fid = 'pexf_' + f.k, v = q[f.k] || '';
      if (f.kind === 'select') {
        h += '<div class="form-group"><label>' + esc(f.label) + '</label><select id="' + fid + '" onchange="PEX.filter(\'' + id + '\',\'' + f.k + '\',this.value)">' +
          '<option value="">全部</option>' +
          optionsOf(f).map(function (o) {
            return '<option value="' + esc(o.value) + '"' + (o.value === String(v) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
          }).join('') + '</select></div>';
      } else if (f.kind === 'date') {
        h += '<div class="form-group date-group"><label>' + esc(f.label) + '</label><input type="date" id="' + fid + '" style="width:150px" value="' + esc(v) + '" onchange="PEX.filter(\'' + id + '\',\'' + f.k + '\',this.value)"></div>';
      } else {
        h += '<div class="form-group search-group"><label>' + esc(f.label) + '</label><input type="text" id="' + fid + '" value="' + esc(v) + '" placeholder="' + esc(f.ph || '') + '" oninput="PEX.filter(\'' + id + '\',\'' + f.k + '\',this.value,0)"></div>';
      }
    });
    h += '<div class="filter-actions">' +
      '<button class="btn btn-primary btn-sm" onclick="PEX.query(\'' + id + '\')">查询</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="PEX.reset(\'' + id + '\')">重置</button>' +
      '<button class="btn btn-outline btn-sm" onclick="PEX.exportCsv(\'' + id + '\')">导出</button>' +
      (s.noAdd ? '' : '<button class="btn btn-primary btn-sm" onclick="PEX.add(\'' + id + '\')">' + esc(s.addLabel || '+ 新增') + '</button>') +
      '</div></div>';
    return h;
  }

  function cellHtml(id, r, col) {
    if (typeof col === 'object' && col !== null) return col.render(r);
    var f = fieldOf(id, col);
    var raw = rawOf(f, r);
    if (f && f.kind === 'textarea') return truncate(String(raw == null ? '' : raw), 220);
    return displayOf(f, raw);
  }
  function renderPageId(id) {
    var s = SCHEMAS[id], raw = load(id), list = filterList(id, raw);
    var cols = s.columns;
    var heads = ['序号'].concat(cols.map(function (c) { return esc(colLabelOf(id, c)); })).concat(['操作']);
    var body = list.length ? list.map(function (r, n) {
      var i = raw.indexOf(r);
      return '<tr><td>' + (n + 1) + '</td>' +
        cols.map(function (c) { return '<td>' + cellHtml(id, r, c) + '</td>'; }).join('') +
        '<td class="ops">' +
        '<button class="btn btn-primary btn-xs" onclick="PEX.detail(\'' + id + '\',' + i + ')">详情</button> ' +
        '<button class="btn btn-outline btn-xs" onclick="PEX.edit(\'' + id + '\',' + i + ')">修改</button> ' +
        '<button class="btn btn-danger btn-xs" onclick="PEX.del(\'' + id + '\',' + i + ')">删除</button>' +
        '</td></tr>';
    }).join('') : '<tr><td colspan="' + (cols.length + 2) + '" style="text-align:center;padding:40px;color:#94a3b8">暂无匹配记录</td></tr>';

    return '<div class="panel"><div class="panel-header"><span>' + esc(s.title) + '</span>' +
      '<span style="font-weight:400;font-size:12px;color:#64748b">共 ' + list.length + ' 条</span></div>' +
      '<div class="panel-body">' +
      filterHtml(id) +
      '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      heads.map(function (x) { return '<th>' + x + '</th>'; }).join('') +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' +
      '</div></div>';
  }
  function colLabelOf(id, col) {
    if (typeof col === 'object' && col !== null) return col.label;
    var f = fieldOf(id, col);
    return f ? f.label : col;
  }

  /* ==================== 弹窗 ==================== */
  function closeModal() {
    document.querySelectorAll('.pex-modal').forEach(function (x) { x.remove(); });
  }
  function modal(title, content, showSave) {
    closeModal();
    var o = document.createElement('div');
    o.className = 'cd-overlay pex-modal';
    o.style.zIndex = '10000';
    o.innerHTML = '<div class="cd-dialog" style="max-width:820px">' +
      '<div class="cd-header"><span>' + esc(title) + '</span><span class="cd-close" onclick="PEX.close()">×</span></div>' +
      '<div class="cd-body" style="max-height:72vh;overflow:auto">' + content + '</div>' +
      '<div class="cd-header" style="border-top:1px solid #e2e8f0;border-bottom:0;justify-content:flex-end;gap:8px">' +
      (showSave
        ? '<button class="btn btn-ghost btn-sm" onclick="PEX.close()">取消</button><button class="btn btn-primary btn-sm" onclick="PEX.submit()">保存</button>'
        : '<button class="btn btn-primary btn-sm" onclick="PEX.close()">关闭</button>') +
      '</div></div>';
    o.onclick = function (e) { if (e.target === o) closeModal(); };
    document.body.appendChild(o);
    return o;
  }

  function openForm(id, i) {
    var s = SCHEMAS[id], list = load(id);
    if (i != null && !list[i]) return;
    var editing = i != null;
    var r = editing ? list[i] : (s.defaults ? s.defaults(list) : {});
    ST.form = { id: id, index: editing ? i : null };
    var writable = editing ? (s.writableOnEdit || null) : null;
    var body = (editing && s.editNote
      ? '<div style="padding:8px 10px;margin-bottom:12px;background:#fffbeb;border-left:3px solid #f59e0b;color:#7c5700;font-size:12px">' + esc(s.editNote) + '</div>'
      : '') +
      '<div class="form-grid">' + s.fields.map(function (f) {
        /* 派生字段（有 f.value）恒只读：值由权限字典算出，表单里只做展示 */
        var ro = (typeof f.value === 'function') ? true : (editing && ((writable && writable.indexOf(f.k) < 0) || f.readonlyOnEdit));
        return fieldHtml(id, f, rawOf(f, r), ro);
      }).join('') + '</div>';
    modal((editing ? '修改 · ' : '新增 · ') + s.title, body, true);
  }

  /* 权限项切换后刷新派生字段（所属分组 / 权限地址）的展示值 */
  function syncDerived(id) {
    var s = SCHEMAS[id], st = ST.form;
    if (!s || !st || st.id !== id) return;
    var sel = document.getElementById('pex_' + (s.primary || 'permCode'));
    var code = sel ? String(sel.value == null ? '' : sel.value) : '';
    s.fields.forEach(function (f) {
      if (typeof f.value !== 'function') return;
      var el = document.getElementById('pex_' + f.k);
      if (el && el.value !== undefined) el.value = String(f.value({ permCode: code }) == null ? '' : f.value({ permCode: code }));
    });
  }

  function submit() {
    var st = ST.form;
    if (!st) return false;
    var s = SCHEMAS[st.id], list = load(st.id);
    var editing = st.index != null;
    var cur = editing ? list[st.index] : null;
    if (editing && !cur) return false;
    var writable = editing ? (s.writableOnEdit || null) : null;
    var rec = {}, n, f;

    for (n = 0; n < s.fields.length; n++) {
      f = s.fields[n];
      /* 派生字段不入库：值由权限字典算出，存了反而会跟字典不一致 */
      if (typeof f.value === 'function') continue;
      if (editing && ((writable && writable.indexOf(f.k) < 0) || f.readonlyOnEdit)) { rec[f.k] = cur[f.k]; continue; }
      var el = document.getElementById('pex_' + f.k);
      var v = el ? String(el.value == null ? '' : el.value).trim() : '';
      if (f.required && !v) { toastMsg('请填写' + f.label, 'error'); return false; }
      rec[f.k] = v;
    }

    for (n = 0; n < s.fields.length; n++) {
      f = s.fields[n];
      if (!f.unique) continue;
      var dup = false;
      list.forEach(function (x, j) { if (j !== st.index && String(x[f.k]) === String(rec[f.k])) dup = true; });
      if (dup) { toastMsg(f.label + '「' + rec[f.k] + '」已存在', 'error'); return false; }
    }

    if (s.validate) {
      var err = s.validate(rec, cur);
      if (err) { toastMsg(err, 'error'); return false; }
    }

    if (editing) {
      /* 原地更新，保持记录对象引用稳定（外部持有的引用不会变成孤儿） */
      Object.keys(rec).forEach(function (k) { cur[k] = rec[k]; });
    } else list.push(rec);
    save(st.id, list);
    closeModal();
    toastMsg(editing ? '保存成功' : '新增成功');
    refresh(st.id);
    return true;
  }

  function detail(id, i) {
    var s = SCHEMAS[id], r = load(id)[i];
    if (!r) return;
    var body = '<div>' + s.fields.map(function (f) {
      var raw = rawOf(f, r);
      var shown = f.kind === 'select' ? displayOf(f, raw) : (raw == null ? '' : String(raw));
      var isHtml = f.kind === 'select' && typeof f.display === 'function';
      return '<div style="display:grid;grid-template-columns:130px 1fr;gap:10px;padding:9px 10px;border-bottom:1px dashed #e2e8f0;font-size:13px">' +
        '<div style="color:#64748b">' + esc(f.label) + '</div>' +
        '<div style="color:#1e293b;white-space:pre-wrap;word-break:break-all">' + (isHtml ? shown : esc(shown === '' ? '-' : shown)) + '</div></div>';
    }).join('') + '</div>';
    closeModal();
    var o = document.createElement('div');
    o.className = 'cd-overlay pex-modal';
    o.style.zIndex = '10000';
    o.innerHTML = '<div class="cd-dialog" style="max-width:720px">' +
      '<div class="cd-header"><span>详情 · ' + esc(s.title) + '</span><span class="cd-close" onclick="PEX.close()">×</span></div>' +
      '<div class="cd-body" style="max-height:72vh;overflow:auto">' + body + '</div>' +
      '<div class="cd-header" style="border-top:1px solid #e2e8f0;border-bottom:0;justify-content:flex-end;gap:8px">' +
      '<button class="btn btn-primary btn-sm" onclick="PEX.close()">关闭</button></div></div>';
    o.onclick = function (e) { if (e.target === o) closeModal(); };
    document.body.appendChild(o);
    return o;
  }

  function del(id, i) {
    var s = SCHEMAS[id], r = load(id)[i];
    if (!r) return false;
    var key = s.fields[0].k, name = displayOf(s.fields[0], r[key]);
    confirmThen('确认删除', (s.confirmNote || '确定要删除') + '「' + name + '」吗？', function () {
      var list = load(id);
      list.splice(i, 1);
      save(id, list);
      toastMsg('删除成功');
      refresh(id);
    });
    return true;
  }

  function query(id) {
    var s = SCHEMAS[id], q = ST[id].f;
    s.filters.forEach(function (f) {
      var el = document.getElementById('pexf_' + f.k);
      if (el) q[f.k] = String(el.value == null ? '' : el.value).trim();
    });
    refresh(id);
    return q;
  }
  function setFilter(id, k, v, apply) {
    if (!ST[id]) return;
    ST[id].f[k] = v == null ? '' : String(v);
    if (apply !== 0) refresh(id);
  }
  function reset(id) {
    var q = ST[id].f;
    Object.keys(q).forEach(function (k) { q[k] = ''; });
    refresh(id);
  }

  /* ==================== 导出 ==================== */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function exportCsv(id) {
    var s = SCHEMAS[id], list = filterList(id, load(id));
    var lines = [s.fields.map(function (f) { return csvCell(f.label); }).join(',')];
    list.forEach(function (r) {
      lines.push(s.fields.map(function (f) { return csvCell(rawOf(f, r)); }).join(','));
    });
    try {
      var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = s.csv + '_' + todayStr() + '.csv';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 200);
      toastMsg('导出成功，共 ' + list.length + ' 条');
      return true;
    } catch (e) {
      toastMsg('导出失败', 'error');
      return false;
    }
  }

  function refresh(id) {
    if (typeof window.renderPage === 'function') window.renderPage(id);
  }

  window.PEX = {
    schemas: SCHEMAS,
    pages: Object.keys(SCHEMAS),
    state: ST,
    data: load,
    renderPageId: renderPageId,
    add: function (id) { openForm(id, null); },
    edit: openForm,
    detail: detail,
    del: del,
    query: query,
    reset: reset,
    filter: setFilter,
    submit: submit,
    close: closeModal,
    exportCsv: exportCsv,
    refresh: refresh,
    syncDerived: syncDerived,
    permLabel: permLabel
  };

  /* ==================== 路由接入（最外层包装，置于其他模块之后） ==================== */
  var has = function (id) { return Object.prototype.hasOwnProperty.call(SCHEMAS, id); };
  var baseRender = (typeof window.renderPage === 'function') ? window.renderPage : function () {};
  window.renderPage = function (id) {
    if (!has(id)) return baseRender.apply(this, arguments);
    var pc = document.getElementById('pageContainer');
    if (pc) pc.innerHTML = renderPageId(id);
    if (typeof setActiveMenu === 'function') setActiveMenu(id);
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb(id);
    if (typeof autoSizeSelects === 'function') { try { autoSizeSelects(); } catch (e) {} }
    var mc = document.getElementById('mainContent');
    if (mc && mc.scrollTop !== undefined) mc.scrollTop = 0;
  };
})();
