(function (root) {
  'use strict';

  var STORAGE_KEY = 'jx.tumor-incidence-monitor.v1';

  var TABLES = {
    intake:  { title: '接入任务',   key: '接入ID', fields: ['接入ID','病例ID','上报机构编码','上报时间','数据版本号','同步状态','错误日志','最后处理时间'], numeric: [] },
    cubes:   { title: '指标立方体', key: '指标ID', fields: ['指标ID','统计维度组合','新发病例数','辖区人口数','发病率'], numeric: ['新发病例数','辖区人口数','发病率'] },
    views:   { title: '可视化视图', key: '视图ID', fields: ['视图ID','图表类型','维度组合','时间范围','是否公开'], numeric: [] },
    rules:   { title: '预警规则',   key: '规则ID', fields: ['规则ID','规则名称','监测对象','基准周期','波动阈值','预警等级','启用状态'], numeric: ['波动阈值'] },
    events:  { title: '预警事件',   key: '事件ID', fields: ['事件ID','规则ID','触发时间','状态','实际值','基准值','偏差百分比','关联维度'], numeric: ['实际值','基准值','偏差百分比'] },
    tickets: { title: '核查工单',   key: '工单ID', fields: ['工单ID','eventId','核查人','处理结果摘要','备注','关闭时间','关闭状态'], numeric: [] }
  };

  var ENUMS = {
    '同步状态': ['待同步','成功','失败'],
    '启用状态': ['启用','停用'],
    '状态':     ['待核查','已核查'],
    '关闭状态': ['未关闭','已关闭'],
    '是否公开': ['公开','不公开'],
    '图表类型': ['折线图','柱状图'],
    '预警等级': ['高','中','低']
  };

  var REQUIRED = {
    intake:  ['接入ID','病例ID','上报机构编码','上报时间','数据版本号'],
    cubes:   ['指标ID','统计维度组合','新发病例数','辖区人口数','发病率'],
    views:   ['视图ID','图表类型','维度组合','时间范围','是否公开'],
    rules:   ['规则ID','规则名称','监测对象','基准周期','波动阈值','预警等级'],
    tickets: ['核查人','处理结果摘要'],
    events:  []
  };

  var PAGES = [
    { id: 'P1', title: '接入任务',   rs: 'R-01,R-02,R-03,R-04,R-05' },
    { id: 'P2', title: '指标立方体', rs: 'R-06,R-07,R-08' },
    { id: 'P3', title: '发病趋势',   rs: 'R-09,R-10,R-11,R-12,R-13,R-14' },
    { id: 'P4', title: '预警规则',   rs: 'R-15,R-16,R-17,R-18' },
    { id: 'P5', title: '预警事件',   rs: 'R-19,R-20,R-21,R-22,R-23,R-24,R-25' }
  ];

  var SEED = {
    intake: [
      { '接入ID': 'IN-001', '病例ID': 'C-001', '上报机构编码': 'ORG-001', '上报时间': '2026-01-10', '数据版本号': 'v1', '同步状态': '成功', '错误日志': '', '最后处理时间': '2026-01-10 09:00' },
      { '接入ID': 'IN-002', '病例ID': 'C-002', '上报机构编码': 'ORG-002', '上报时间': '2026-01-11', '数据版本号': 'v1', '同步状态': '失败', '错误日志': '字段缺失', '最后处理时间': '2026-01-11 10:30' }
    ],
    cubes: [
      { '指标ID': 'M-001', '统计维度组合': '时间=2025Q4|地区=南昌市|癌种=肺', '新发病例数': 100, '辖区人口数': 100000, '发病率': 0.001 },
      { '指标ID': 'M-002', '统计维度组合': '时间=2026Q1|地区=南昌市|癌种=肺', '新发病例数': 160, '辖区人口数': 100000, '发病率': 0.0016 },
      { '指标ID': 'M-003', '统计维度组合': '时间=2025Q4|地区=九江市|癌种=胃', '新发病例数': 80,  '辖区人口数': 100000, '发病率': 0.0008 },
      { '指标ID': 'M-004', '统计维度组合': '时间=2026Q1|地区=九江市|癌种=胃', '新发病例数': 88,  '辖区人口数': 100000, '发病率': 0.00088 }
    ],
    views: [
      { '视图ID': 'V-001', '图表类型': '折线图', '维度组合': '时间|地区', '时间范围': '2025Q4-2026Q1', '是否公开': '公开' },
      { '视图ID': 'V-002', '图表类型': '柱状图', '维度组合': '时间|癌种', '时间范围': '2025Q4-2026Q1', '是否公开': '不公开' }
    ],
    rules: [
      { '规则ID': 'RU-001', '规则名称': '南昌市肺癌发病波动', '监测对象': '南昌市', '基准周期': '2025Q4', '波动阈值': 50, '预警等级': '高', '启用状态': '启用' },
      { '规则ID': 'RU-002', '规则名称': '九江市胃癌发病波动', '监测对象': '九江市', '基准周期': '2025Q4', '波动阈值': 50, '预警等级': '中', '启用状态': '启用' }
    ],
    events: [],
    tickets: []
  };

  var DATA_KEYS = ['intake', 'cubes', 'views', 'rules', 'events', 'tickets'];

  function isBlank(v) { return v === '' || v === null || v === undefined; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function ok(msg) { return { ok: true, errors: [], msg: msg }; }
  function fail(msg, errors) { return { ok: false, errors: errors, msg: msg }; }

  function now() { return new Date().toISOString().slice(0, 16).replace('T', ' '); }

  function nextId(prefix, arr) {
    var max = 0;
    var exact = new RegExp('^' + prefix + '-(\\d+)$');
    var loose = /^[A-Za-z]+-(\d+)$/;
    var found = false;
    (arr || []).forEach(function (row) {
      Object.keys(row || {}).forEach(function (k) {
        var m = String(row[k] == null ? '' : row[k]).match(exact);
        if (m) { found = true; if (Number(m[1]) > max) max = Number(m[1]); }
      });
    });
    if (!found) {
      (arr || []).forEach(function (row) {
        Object.keys(row || {}).forEach(function (k) {
          var m = String(row[k] == null ? '' : row[k]).match(loose);
          if (m && Number(m[1]) > max) max = Number(m[1]);
        });
      });
    }
    return prefix + '-' + String(max + 1).padStart(3, '0');
  }

  function parseDims(s) {
    var map = {}, values = [];
    String(s == null ? '' : s).split('|').forEach(function (part) {
      var i = part.indexOf('=');
      if (i < 0) { values.push(part); return; }
      var k = part.slice(0, i).trim();
      var v = part.slice(i + 1).trim();
      map[k] = v;
      values.push(v);
    });
    return { map: map, values: values };
  }

  function coerce(table, payload) {
    var out = {}, p = payload || {};
    Object.keys(p).forEach(function (k) { out[k] = p[k]; });
    var def = TABLES[table];
    (def ? def.numeric : []).forEach(function (k) {
      if (!has(out, k) || isBlank(out[k])) return;
      out[k] = Number(out[k]);
    });
    return out;
  }

  function validate(state, table, payload, mode) {
    var errors = [];
    var def = TABLES[table];
    var p = payload || {};
    (REQUIRED[table] || []).forEach(function (k) {
      if (isBlank(p[k])) errors.push(k + '不能为空');
    });
    if (mode === 'create' && def) {
      var key = def.key;
      var rows = (state.data && state.data[table]) || [];
      if (!isBlank(p[key]) && rows.some(function (r) { return String(r[key]) === String(p[key]); })) {
        errors.push(key + '已存在');
      }
    }
    (def ? def.numeric : []).forEach(function (k) {
      if (isBlank(p[k])) return;
      if (typeof p[k] !== 'number' || !isFinite(p[k])) errors.push(k + '必须为数值');
    });
    if (mode === 'close') {
      if (isBlank(p['处理结果摘要'])) errors.push('处理结果摘要不能为空');
      if (isBlank(p['关闭时间'])) errors.push('关闭时间不能为空');
    }
    if (table === 'tickets' && has(p, 'eventId') && (mode === 'create' || mode === 'createTicket')) {
      var eid = p['eventId'];
      var evs = (state.data && state.data.events) || [];
      if (!evs.some(function (e) { return String(e['事件ID']) === String(eid); })) {
        errors.push('关联事件不存在');
      }
    }
    return errors;
  }

  function createInitialState() {
    return {
      data: { intake: [], cubes: [], views: [], rules: [], events: [], tickets: [] },
      ui: {
        page: 'P1',
        filters: {
          intake: { '接入ID': '', '病例ID': '', '上报机构编码': '' },
          cubes:  { '指标ID': '', '统计维度组合': '' },
          views:  { '视图ID': '', '图表类型': '' },
          rules:  { '规则名称': '', '监测对象': '' },
          events: { '触发时间': '', '规则ID': '', '状态': '' }
        },
        selectedViewId: '',
        selectedEventId: '',
        chartFilter: '',
        drawer: null,
        errors: [],
        msg: '',
        download: null
      }
    };
  }

  function isValidData(d) {
    if (!d || typeof d !== 'object') return false;
    return DATA_KEYS.every(function (k) { return Array.isArray(d[k]); });
  }

  function allEmpty(d) {
    return DATA_KEYS.every(function (k) { return !Array.isArray(d[k]) || d[k].length === 0; });
  }

  function load(storage) {
    var state = createInitialState();
    try {
      var parsed = JSON.parse(storage.getItem(STORAGE_KEY));
      if (isValidData(parsed)) state.data = parsed;
    } catch (e) {}
    if (allEmpty(state.data)) state.data = clone(SEED);
    scan(state);
    return state;
  }

  function persist(state, storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state.data));
      return ok('已保存');
    } catch (e) {
      return fail('保存失败', ['本机存储不可用']);
    }
  }

  function query(state, table, filters) {
    var arr = (state.data && state.data[table]) || [];
    var f = filters || {};
    return arr.filter(function (row) {
      return Object.keys(f).every(function (k) {
        var v = f[k];
        if (isBlank(v)) return true;
        var cell = row[k] == null ? '' : String(row[k]);
        return cell.indexOf(String(v)) >= 0;
      });
    });
  }

  function get(state, table, id) {
    var def = TABLES[table];
    if (!def) return null;
    var arr = (state.data && state.data[table]) || [];
    var hit = arr.find(function (r) { return String(r[def.key]) === String(id); });
    return hit || null;
  }

  function scan(state) {
    var events = state.data.events;
    var created = [];
    var skipped = 0;
    state.data.rules.filter(function (r) { return r['启用状态'] === '启用'; }).forEach(function (rule) {
      var matched = state.data.cubes.filter(function (c) {
        return parseDims(c['统计维度组合']).values.indexOf(String(rule['监测对象'])) >= 0;
      });
      var base = matched.filter(function (c) {
        return parseDims(c['统计维度组合']).map['时间'] === rule['基准周期'];
      })[0];
      if (!base) { skipped++; return; }
      var current = matched.filter(function (c) {
        return parseDims(c['统计维度组合']).map['时间'] !== rule['基准周期'];
      }).sort(function (a, b) {
        var ta = String(parseDims(a['统计维度组合']).map['时间'] || '');
        var tb = String(parseDims(b['统计维度组合']).map['时间'] || '');
        return tb.localeCompare(ta);
      })[0];
      if (!current) { skipped++; return; }
      var 基准值 = Number(base['发病率']);
      var 实际值 = Number(current['发病率']);
      if (!基准值) { skipped++; return; }
      var 偏差百分比 = Math.round((实际值 - 基准值) / 基准值 * 10000) / 100;
      if (Math.abs(偏差百分比) < Number(rule['波动阈值'])) { skipped++; return; }
      var candidate = {
        '事件ID': '',
        '规则ID': rule['规则ID'],
        '触发时间': now(),
        '状态': '待核查',
        '实际值': 实际值,
        '基准值': 基准值,
        '偏差百分比': 偏差百分比,
        '关联维度': current['统计维度组合']
      };
      var dup = events.some(function (e) {
        return e['规则ID'] === candidate['规则ID'] &&
               e['关联维度'] === candidate['关联维度'] &&
               e['实际值'] === candidate['实际值'] &&
               e['基准值'] === candidate['基准值'];
      });
      if (dup) { skipped++; return; }
      candidate['事件ID'] = nextId('EV', events);
      events.push(candidate);
      created.push(candidate);
    });
    return { created: created, skipped: skipped };
  }

  function createIntake(state, payload) {
    var p = coerce('intake', payload || {});
    var errors = validate(state, 'intake', p, 'create');
    if (errors.length) return fail('创建失败', errors);
    var rec = {};
    TABLES.intake.fields.forEach(function (k) { rec[k] = p[k]; });
    if (isBlank(rec['同步状态'])) rec['同步状态'] = '待同步';
    if (isBlank(rec['错误日志'])) rec['错误日志'] = '';
    if (isBlank(rec['最后处理时间'])) rec['最后处理时间'] = now();
    state.data.intake.push(rec);
    return ok('已创建');
  }

  function editIntake(state, id, payload) {
    var rec = get(state, 'intake', id);
    if (!rec) return fail('编辑失败', ['接入任务不存在']);
    var merged = Object.assign({}, rec, coerce('intake', payload || {}));
    var errors = validate(state, 'intake', merged, 'edit');
    if (errors.length) return fail('编辑失败', errors);
    TABLES.intake.fields.forEach(function (k) { rec[k] = merged[k]; });
    return ok('已保存');
  }

  function deleteIntake(state, id) {
    var arr = state.data.intake;
    var i = arr.findIndex(function (r) { return String(r['接入ID']) === String(id); });
    if (i < 0) return fail('删除失败', ['接入任务不存在']);
    arr.splice(i, 1);
    return ok('已删除');
  }

  function intakeLog(state, id) {
    var rec = get(state, 'intake', id);
    if (!rec) return null;
    return {
      '错误日志': rec['错误日志'],
      '同步状态': rec['同步状态'],
      '最后处理时间': rec['最后处理时间']
    };
  }

  function configureCube(state, payload) {
    var p = coerce('cubes', payload || {});
    var errors = validate(state, 'cubes', p, 'create');
    if (errors.length) return fail('保存失败', errors);
    var rec = {};
    TABLES.cubes.fields.forEach(function (k) { rec[k] = p[k]; });
    state.data.cubes.push(rec);
    return ok('已保存');
  }

  function editCube(state, id, payload) {
    var rec = get(state, 'cubes', id);
    if (!rec) return fail('编辑失败', ['指标立方体不存在']);
    var merged = Object.assign({}, rec, coerce('cubes', payload || {}));
    var errors = validate(state, 'cubes', merged, 'edit');
    if (errors.length) return fail('编辑失败', errors);
    TABLES.cubes.fields.forEach(function (k) { rec[k] = merged[k]; });
    return ok('已保存');
  }

  function configureView(state, payload) {
    var p = coerce('views', payload || {});
    var errors = validate(state, 'views', p, 'create');
    if (errors.length) return fail('创建失败', errors);
    var rec = {};
    TABLES.views.fields.forEach(function (k) { rec[k] = p[k]; });
    state.data.views.push(rec);
    return ok('已创建');
  }

  function editView(state, id, payload) {
    var rec = get(state, 'views', id);
    if (!rec) return fail('编辑失败', ['可视化视图不存在']);
    var merged = Object.assign({}, rec, coerce('views', payload || {}));
    var errors = validate(state, 'views', merged, 'edit');
    if (errors.length) return fail('编辑失败', errors);
    TABLES.views.fields.forEach(function (k) { rec[k] = merged[k]; });
    return ok('已保存');
  }

  function deleteView(state, id) {
    var arr = state.data.views;
    var i = arr.findIndex(function (r) { return String(r['视图ID']) === String(id); });
    if (i < 0) return fail('删除失败', ['可视化视图不存在']);
    arr.splice(i, 1);
    return ok('已删除');
  }

  function chartData(state, viewId, chartFilter) {
    var view = get(state, 'views', viewId);
    if (!view) return [];
    var cf = chartFilter == null ? '' : String(chartFilter);
    var cubes = state.data.cubes.slice();
    if (cf) {
      cubes = cubes.filter(function (c) {
        return String(c['统计维度组合'] == null ? '' : c['统计维度组合']).indexOf(cf) >= 0;
      });
    }
    var range = String(view['时间范围'] == null ? '' : view['时间范围']);
    var sep = range.indexOf('-');
    var start = sep >= 0 ? range.slice(0, sep) : '';
    var end = sep >= 0 ? range.slice(sep + 1) : '';
    cubes = cubes.filter(function (c) {
      var t = parseDims(c['统计维度组合']).map['时间'] || '';
      if (start && t < start) return false;
      if (end && t > end) return false;
      return true;
    });
    var groups = {};
    cubes.forEach(function (c) {
      var t = parseDims(c['统计维度组合']).map['时间'] || '';
      if (!has(groups, t)) groups[t] = 0;
      groups[t] += Number(c['发病率']) || 0;
    });
    return Object.keys(groups).sort().map(function (label) {
      return { label: label, value: groups[label] };
    });
  }

  function refreshView(state, viewId) {
    var cf = (state.ui && state.ui.chartFilter) ? state.ui.chartFilter : '';
    return { ok: true, errors: [], msg: '已刷新', data: chartData(state, viewId, cf) };
  }

  function csvCell(v) {
    return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  }
  function csvText(rows) {
    return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n');
  }

  function exportCubeSnapshot(state, filters) {
    var rows = [TABLES.cubes.fields.slice()];
    query(state, 'cubes', filters || {}).forEach(function (c) {
      rows.push(TABLES.cubes.fields.map(function (k) { return c[k]; }));
    });
    return {
      filename: '肿瘤发病统计指标立方体数据快照.csv',
      mime: 'text/csv;charset=utf-8',
      content: '\uFEFF' + csvText(rows)
    };
  }

  function exportEventsTickets(state, filters) {
    var headers = TABLES.events.fields.concat(['核查人','处理结果摘要','备注','关闭时间','关闭状态']);
    var rows = [headers];
    query(state, 'events', filters || {}).forEach(function (e) {
      var tickets = state.data.tickets.filter(function (t) {
        return String(t['eventId']) === String(e['事件ID']);
      });
      if (tickets.length === 0) {
        rows.push(TABLES.events.fields.map(function (k) { return e[k]; }).concat(['', '', '', '', '']));
      } else {
        tickets.forEach(function (t) {
          rows.push(TABLES.events.fields.map(function (k) { return e[k]; }).concat([
            t['核查人'], t['处理结果摘要'], t['备注'], t['关闭时间'], t['关闭状态']
          ]));
        });
      }
    });
    return {
      filename: '异常预警事件核查工单.csv',
      mime: 'text/csv;charset=utf-8',
      content: '\uFEFF' + csvText(rows)
    };
  }

  function escHtml(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildReport(state, filters) {
    var events = query(state, 'events', filters || {});
    var ids = events.map(function (e) { return String(e['事件ID']); });
    var closed = state.data.tickets.filter(function (t) {
      return t['关闭状态'] === '已关闭' && ids.indexOf(String(t['eventId'])) >= 0;
    }).length;
    var 预警数量 = events.length;
    var 处理率 = 预警数量 === 0 ? 0 : closed / 预警数量;
    var tmap = {};
    events.forEach(function (e) {
      var label = String(e['触发时间'] == null ? '' : e['触发时间']).slice(0, 10);
      if (!has(tmap, label)) tmap[label] = 0;
      tmap[label] += 1;
    });
    var 趋势 = Object.keys(tmap).sort().map(function (label) {
      return { label: label, count: tmap[label] };
    });
    var metrics = { '预警数量': 预警数量, '趋势': 趋势, '处理率': 处理率 };
    var p = [];
    p.push('<html><head><meta charset="utf-8"><title>异常预警事件综合报告</title></head><body>');
    p.push('<h1>异常预警事件综合报告</h1>');
    p.push('<p><strong>预警数量</strong></p><p>' + escHtml(预警数量) + '</p>');
    p.push('<p><strong>趋势</strong></p>');
    p.push('<table border="1"><tr><th>日期</th><th>事件数量</th></tr>');
    趋势.forEach(function (it) {
      p.push('<tr><td>' + escHtml(it.label) + '</td><td>' + escHtml(it.count) + '</td></tr>');
    });
    p.push('</table>');
    p.push('<p><strong>处理率</strong></p><p>' + escHtml(处理率) + '</p>');
    p.push('<p><strong>事件明细</strong></p>');
    p.push('<table border="1"><tr>');
    TABLES.events.fields.forEach(function (k) { p.push('<th>' + escHtml(k) + '</th>'); });
    p.push('</tr>');
    events.forEach(function (e) {
      p.push('<tr>');
      TABLES.events.fields.forEach(function (k) { p.push('<td>' + escHtml(e[k]) + '</td>'); });
      p.push('</tr>');
    });
    p.push('</table></body></html>');
    return {
      filename: '异常预警事件综合报告.doc',
      mime: 'application/msword',
      content: p.join(''),
      metrics: metrics
    };
  }

  function configureRule(state, payload) {
    var p = coerce('rules', payload || {});
    var errors = validate(state, 'rules', p, 'create');
    if (errors.length) return fail('创建失败', errors);
    var rec = {};
    TABLES.rules.fields.forEach(function (k) { rec[k] = p[k]; });
    if (isBlank(rec['启用状态'])) rec['启用状态'] = '启用';
    state.data.rules.push(rec);
    scan(state);
    return ok('已创建');
  }

  function editRule(state, id, payload) {
    var rec = get(state, 'rules', id);
    if (!rec) return fail('编辑失败', ['预警规则不存在']);
    var merged = Object.assign({}, rec, coerce('rules', payload || {}));
    var errors = validate(state, 'rules', merged, 'edit');
    if (errors.length) return fail('编辑失败', errors);
    TABLES.rules.fields.forEach(function (k) { rec[k] = merged[k]; });
    scan(state);
    return ok('已保存');
  }

  function toggleRule(state, id) {
    var rec = get(state, 'rules', id);
    if (!rec) return fail('操作失败', ['预警规则不存在']);
    var next = rec['启用状态'] === '启用' ? '停用' : '启用';
    rec['启用状态'] = next;
    if (next === '启用') scan(state);
    return ok('已' + next);
  }

  function eventDetail(state, id) {
    return get(state, 'events', id);
  }

  function createTicket(state, eventId, payload) {
    var p = coerce('tickets', payload || {});
    var check = Object.assign({}, p, { 'eventId': eventId });
    var errors = validate(state, 'tickets', check, 'createTicket');
    if (errors.length) return fail('创建失败', errors);
    var rec = {
      '工单ID': nextId('TK', state.data.tickets),
      'eventId': eventId,
      '核查人': p['核查人'],
      '处理结果摘要': p['处理结果摘要'],
      '备注': isBlank(p['备注']) ? '' : p['备注'],
      '关闭时间': isBlank(p['关闭时间']) ? '' : p['关闭时间'],
      '关闭状态': isBlank(p['关闭状态']) ? '未关闭' : p['关闭状态']
    };
    state.data.tickets.push(rec);
    return ok('已创建');
  }

  function editTicket(state, id, payload) {
    var rec = get(state, 'tickets', id);
    if (!rec) return fail('编辑失败', ['核查工单不存在']);
    if (rec['关闭状态'] === '已关闭') return fail('编辑失败', ['工单已关闭']);
    var merged = Object.assign({}, rec, coerce('tickets', payload || {}));
    var errors = validate(state, 'tickets', merged, 'edit');
    if (errors.length) return fail('编辑失败', errors);
    TABLES.tickets.fields.forEach(function (k) {
      if (k === '工单ID' || k === 'eventId') return;
      rec[k] = merged[k];
    });
    return ok('已保存');
  }

  function closeTicket(state, id, payload) {
    var rec = get(state, 'tickets', id);
    if (!rec) return fail('关闭失败', ['核查工单不存在']);
    if (rec['关闭状态'] === '已关闭') return fail('关闭失败', ['工单已关闭']);
    var merged = Object.assign({}, rec, coerce('tickets', payload || {}));
    var errors = validate(state, 'tickets', merged, 'close');
    if (errors.length) return fail('关闭失败', errors);
    rec['关闭时间'] = merged['关闭时间'];
    rec['关闭状态'] = '已关闭';
    if (has(payload || {}, '处理结果摘要')) rec['处理结果摘要'] = merged['处理结果摘要'];
    if (has(payload || {}, '备注')) rec['备注'] = merged['备注'];
    return ok('已关闭');
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    TABLES: TABLES,
    ENUMS: ENUMS,
    REQUIRED: REQUIRED,
    PAGES: PAGES,
    SEED: SEED,
    createInitialState: createInitialState,
    load: load,
    persist: persist,
    query: query,
    get: get,
    now: now,
    nextId: nextId,
    coerce: coerce,
    validate: validate,
    createIntake: createIntake,
    editIntake: editIntake,
    deleteIntake: deleteIntake,
    intakeLog: intakeLog,
    configureCube: configureCube,
    editCube: editCube,
    exportCubeSnapshot: exportCubeSnapshot,
    configureView: configureView,
    editView: editView,
    deleteView: deleteView,
    refreshView: refreshView,
    chartData: chartData,
    configureRule: configureRule,
    editRule: editRule,
    toggleRule: toggleRule,
    scan: scan,
    eventDetail: eventDetail,
    createTicket: createTicket,
    editTicket: editTicket,
    closeTicket: closeTicket,
    exportEventsTickets: exportEventsTickets,
    buildReport: buildReport
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis.TumorModel = api;

  // REQUIREMENTS-BEGIN
  var REQUIREMENTS = [
    { id: 'R-01', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入任务创建', acceptance: '管理员创建新的数据接入任务，填写接入ID、病例ID、上报机构编码、上报时间、数据版本号等信息，并提交' },
    { id: 'R-02', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入任务编辑', acceptance: '修改肿瘤发病已有数据接入任务的信息，如上报时间、数据版本号、同步状态等' },
    { id: 'R-03', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入任务删除', acceptance: '删除不再使用的肿瘤发病数据接入任务' },
    { id: 'R-04', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入记录查询', acceptance: '根据接入ID、病例ID、上报机构等条件查询数据接入记录' },
    { id: 'R-05', group: '肿瘤发病数据接入管理', name: '肿瘤发病原始数据接入日志查看', acceptance: '查看肿瘤发病某条数据接入任务的错误日志、同步状态、最后处理时间等详细信息' },
    { id: 'R-06', group: '肿瘤发病数据接入管理', name: '多维发病统计指标立方体配置', acceptance: '配置多维发病统计指标立方体，包括指标ID、统计维度组合、新发病例数、辖区人口数、发病率等' },
    { id: 'R-07', group: '肿瘤发病数据接入管理', name: '多维发病统计指标立方体查询', acceptance: '查询肿瘤发病已配置的统计指标立方体信息，按指标ID、维度组合筛选' },
    { id: 'R-08', group: '肿瘤发病数据接入管理', name: '多维发病统计指标立方体数据快照导出', acceptance: '将当前肿瘤发病统计指标立方体的数据快照导出为 表格 或 CSV 文件，用于备份或分析' },
    { id: 'R-09', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置创建', acceptance: '创建新的肿瘤发病可视化视图，设置图表类型、维度组合、时间范围、是否公开等参数' },
    { id: 'R-10', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置编辑', acceptance: '修改已有肿瘤发病可视化的配置信息，如时间范围、维度组合等' },
    { id: 'R-11', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置删除', acceptance: '删除不再使用的肿瘤发病可视化配置' },
    { id: 'R-12', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置查询', acceptance: '查询所有肿瘤发病可视化配置，按视图ID、图表类型筛选' },
    { id: 'R-13', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化配置缓存刷新', acceptance: '手动触发缓存刷新，更新肿瘤发病可视化数据' },
    { id: 'R-14', group: '肿瘤发病可视化配置管理', name: '发病趋势可视化图表展示', acceptance: '展示发病趋势的图表（折线图、柱状图等），交互式筛选' },
    { id: 'R-15', group: '肿瘤发病预警规则管理', name: '异常监测规则与阈值配置创建', acceptance: '创建新的异常监测规则，设置规则名称、监测对象、基准周期、波动阈值、预警等级等' },
    { id: 'R-16', group: '肿瘤发病预警规则管理', name: '异常监测规则与阈值配置编辑', acceptance: '修改已有预警规则的参数，如阈值、基准周期等' },
    { id: 'R-17', group: '肿瘤发病预警规则管理', name: '异常监测规则与阈值配置启用/停用', acceptance: '启用或停用某个预警规则' },
    { id: 'R-18', group: '肿瘤发病预警规则管理', name: '异常监测规则与阈值配置查询', acceptance: '查询所有预警规则，按规则名称、监测对象筛选' },
    { id: 'R-19', group: '肿瘤发病预警规则管理', name: '异常预警事件列表查询', acceptance: '查询所有异常预警事件，按触发时间、规则ID、状态筛选' },
    { id: 'R-20', group: '肿瘤发病预警规则管理', name: '异常预警事件详情查看', acceptance: '查看某条预警事件的详细信息，包括实际值、基准值、偏差百分比、关联维度、预警状态等' },
    { id: 'R-21', group: '肿瘤发病预警规则管理', name: '异常预警事件核查工单创建', acceptance: '针对预警事件创建核查工单，填写核查人、处理结果摘要等' },
    { id: 'R-22', group: '肿瘤发病预警规则管理', name: '异常预警事件核查工单编辑', acceptance: '修改核查工单的处理结果、备注等信息' },
    { id: 'R-23', group: '肿瘤发病预警规则管理', name: '异常预警事件核查工单关闭', acceptance: '关闭已完成的核查工单，填写关闭时间' },
    { id: 'R-24', group: '肿瘤发病预警规则管理', name: '异常预警事件核查工单导出', acceptance: '将预警事件及核查工单导出为 表格 或 PDF 文件，用于上报或归档' },
    { id: 'R-25', group: '肿瘤发病预警规则管理', name: '异常预警事件综合报告生成', acceptance: '生成包含预警数量、趋势、处理率等指标的综合报告（PDF/Word）' }
  ];
  // REQUIREMENTS-END
  api.REQUIREMENTS = REQUIREMENTS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
