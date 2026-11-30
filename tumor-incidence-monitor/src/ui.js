(function (root) {
  'use strict';

  var PAGES = [
    { id: 'P1', title: '接入任务', rs: 'R-01,R-02,R-03,R-04,R-05' },
    { id: 'P2', title: '指标立方体', rs: 'R-06,R-07,R-08' },
    { id: 'P3', title: '发病趋势', rs: 'R-09,R-10,R-11,R-12,R-13,R-14' },
    { id: 'P4', title: '预警规则', rs: 'R-15,R-16,R-17,R-18' },
    { id: 'P5', title: '预警事件', rs: 'R-19,R-20,R-21,R-22,R-23,R-24,R-25' }
  ];

  var FIELDS = {
    intake: ['接入ID', '病例ID', '上报机构编码', '上报时间', '数据版本号', '同步状态', '错误日志', '最后处理时间'],
    cubes: ['指标ID', '统计维度组合', '新发病例数', '辖区人口数', '发病率'],
    views: ['视图ID', '图表类型', '维度组合', '时间范围', '是否公开'],
    rules: ['规则ID', '规则名称', '监测对象', '基准周期', '波动阈值', '预警等级', '启用状态'],
    events: ['事件ID', '规则ID', '触发时间', '状态', '实际值', '基准值', '偏差百分比', '关联维度'],
    tickets: ['工单ID', 'eventId', '核查人', '处理结果摘要', '备注', '关闭时间', '关闭状态']
  };

  var ENUMS = {
    '同步状态': ['待同步', '成功', '失败'],
    '启用状态': ['启用', '停用'],
    '状态': ['待核查', '已核查'],
    '关闭状态': ['未关闭', '已关闭'],
    '是否公开': ['公开', '不公开'],
    '图表类型': ['折线图', '柱状图'],
    '预警等级': ['高', '中', '低']
  };

  var BADGE = {
    '同步状态': 1, '启用状态': 1, '状态': 1,
    '关闭状态': 1, '是否公开': 1, '预警状态': 1
  };

  var NUMERIC = {
    '新发病例数': 1, '辖区人口数': 1, '发病率': 1,
    '波动阈值': 1, '实际值': 1, '基准值': 1, '偏差百分比': 1
  };

  var KEYOF = {
    intake: '接入ID', cubes: '指标ID', views: '视图ID',
    rules: '规则ID', events: '事件ID', tickets: '工单ID'
  };

  var FILTERS = {
    intake: [
      { field: '接入ID', testid: 'f-intake-id', r: 'R-04' },
      { field: '病例ID', testid: 'f-intake-case', r: 'R-04' },
      { field: '上报机构编码', testid: 'f-intake-org', r: 'R-04' }
    ],
    cubes: [
      { field: '指标ID', testid: 'f-cube-id', r: 'R-07' },
      { field: '统计维度组合', testid: 'f-cube-dim', r: 'R-07' }
    ],
    views: [
      { field: '视图ID', testid: 'f-view-id', r: 'R-12' },
      { field: '图表类型', testid: 'f-view-type', r: 'R-12', select: 1 }
    ],
    rules: [
      { field: '规则名称', testid: 'f-rule-name', r: 'R-18' },
      { field: '监测对象', testid: 'f-rule-target', r: 'R-18' }
    ],
    events: [
      { field: '触发时间', testid: 'f-event-time', r: 'R-19' },
      { field: '规则ID', testid: 'f-event-rule', r: 'R-19' },
      { field: '状态', testid: 'f-event-status', r: 'R-19', select: 1 }
    ]
  };

  var EMPTY = {
    intake: { act: 'newIntake', text: '新建接入任务', r: 'R-01' },
    cubes: { act: 'newCube', text: '新建立方体', r: 'R-06' },
    views: { act: 'newView', text: '新建视图', r: 'R-09' },
    rules: { act: 'newRule', text: '新建规则', r: 'R-15' },
    events: { act: 'exportEventsTickets', text: '导出事件及工单', r: 'R-24' }
  };

  var ACTIONS = [
    'nav', 'filter', 'chartFilter', 'selectView', 'selectEvent',
    'newIntake', 'editIntake', 'logIntake', 'deleteIntake',
    'newCube', 'editCube', 'exportCube',
    'newView', 'editView', 'deleteView', 'refreshView',
    'newRule', 'editRule', 'toggleRule',
    'newTicket', 'editTicket', 'closeTicket',
    'exportEventsTickets', 'buildReport',
    'submit', 'confirmDelete', 'closeDrawer'
  ];

  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function M() {
    if (typeof globalThis !== 'undefined' && globalThis.TumorModel) return globalThis.TumorModel;
    return root && root.TumorModel ? root.TumorModel : null;
  }

  function emptyData() {
    return { intake: [], cubes: [], views: [], rules: [], events: [], tickets: [] };
  }

  function defaultUI() {
    return {
      page: 'P1',
      filters: {
        intake: { '接入ID': '', '病例ID': '', '上报机构编码': '' },
        cubes: { '指标ID': '', '统计维度组合': '' },
        views: { '视图ID': '', '图表类型': '' },
        rules: { '规则名称': '', '监测对象': '' },
        events: { '触发时间': '', '规则ID': '', '状态': '' }
      },
      selectedViewId: '',
      selectedEventId: '',
      chartFilter: '',
      drawer: null,
      errors: [],
      msg: '',
      download: null
    };
  }

  function findRecord(arr, key, val) {
    var list = arr || [];
    for (var i = 0; i < list.length; i++) {
      if (String(list[i][key]) === String(val)) return list[i];
    }
    return null;
  }

  function queryRows(state, table, filters) {
    var m = M();
    if (m && typeof m.query === 'function') {
      try { return m.query(state, table, filters || {}) || []; } catch (e) {}
    }
    var rows = (state.data && state.data[table]) || [];
    var f = filters || {};
    return rows.filter(function (r) {
      return Object.keys(f).every(function (k) {
        var v = f[k];
        if (v === '' || v === null || v === undefined) return true;
        return String(r[k] === null || r[k] === undefined ? '' : r[k]).indexOf(String(v)) !== -1;
      });
    });
  }

  function dimTime(s) {
    var parts = s.split('|');
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split('=');
      if (kv[0] === '时间') return kv.slice(1).join('=');
    }
    return s;
  }

  function localChartData(state, vid, chartFilter) {
    var views = (state.data && state.data.views) || [];
    var cubes = (state.data && state.data.cubes) || [];
    var view = findRecord(views, '视图ID', vid);
    if (!view) return [];
    var range = String(view['时间范围'] || '');
    var cut = range.indexOf('-');
    var start = cut < 0 ? range : range.slice(0, cut);
    var end = cut < 0 ? '' : range.slice(cut + 1);
    var groups = {};
    cubes.forEach(function (c) {
      var dims = String(c['统计维度组合'] || '');
      if (chartFilter && dims.indexOf(chartFilter) === -1) return;
      var t = dimTime(dims);
      if (start && t < start) return;
      if (end && t > end) return;
      groups[t] = (groups[t] || 0) + (Number(c['发病率']) || 0);
    });
    return Object.keys(groups).sort().map(function (k) {
      return { label: k, value: groups[k] };
    });
  }

  function chartRows(state, ui) {
    var views = (state.data && state.data.views) || [];
    var vid = ui.selectedViewId || (views[0] && views[0]['视图ID']) || '';
    var m = M();
    var rows = null;
    if (m && typeof m.chartData === 'function') {
      try { rows = m.chartData(state, vid, ui.chartFilter || ''); } catch (e) { rows = null; }
    }
    if (!rows) rows = localChartData(state, vid, ui.chartFilter || '');
    return { view: findRecord(views, '视图ID', vid), rows: rows || [] };
  }

  function btn(o) {
    var s = '<button type="button" class="tim-btn"';
    s += ' data-act="' + esc(o.act) + '"';
    if (o.p) s += ' data-p="' + esc(JSON.stringify(o.p)) + '"';
    if (o.testid) s += ' data-testid="' + esc(o.testid) + '"';
    if (o.r) s += ' data-r="' + esc(o.r) + '"';
    s += '>' + esc(o.text) + '</button>';
    return s;
  }

  function fieldRow(label, value) {
    var v = value === null || value === undefined ? '' : String(value);
    var val = BADGE[label] ? '<span class="tim-badge">' + esc(v) + '</span>' : esc(v);
    return '<div class="tim-field"><span class="tim-key">' + esc(label) +
      '</span><span class="tim-val">' + val + '</span></div>';
  }

  function renderFilters(table, ui) {
    var defs = FILTERS[table] || [];
    var f = (ui.filters && ui.filters[table]) || {};
    return defs.map(function (d) {
      var val = f[d.field] === null || f[d.field] === undefined ? '' : String(f[d.field]);
      var common = 'data-act="filter" data-table="' + esc(table) +
        '" data-field="' + esc(d.field) +
        '" data-testid="' + esc(d.testid) +
        '" data-r="' + esc(d.r) + '"';
      if (d.select) {
        var opts = '<option value=""></option>' + (ENUMS[d.field] || []).map(function (o) {
          return '<option value="' + esc(o) + '"' + (String(o) === val ? ' selected' : '') +
            '>' + esc(o) + '</option>';
        }).join('');
        return '<label class="tim-field">' + esc(d.field) +
          '<select ' + common + '>' + opts + '</select></label>';
      }
      return '<label class="tim-field">' + esc(d.field) +
        '<input type="text" ' + common + ' value="' + esc(val) + '"></label>';
    }).join('');
  }

  function rowActions(table, row, id) {
    if (table === 'intake') {
      return btn({ act: 'editIntake', p: { '接入ID': id }, text: '编辑', testid: 'btn-edit-intake-' + id, r: 'R-02' }) +
        btn({ act: 'logIntake', p: { '接入ID': id }, text: '日志', testid: 'btn-log-intake-' + id, r: 'R-05' }) +
        btn({ act: 'deleteIntake', p: { '接入ID': id }, text: '删除', testid: 'btn-delete-intake-' + id, r: 'R-03' });
    }
    if (table === 'cubes') {
      return btn({ act: 'editCube', p: { '指标ID': id }, text: '编辑', testid: 'btn-edit-cubes-' + id, r: 'R-06' });
    }
    if (table === 'views') {
      return btn({ act: 'editView', p: { '视图ID': id }, text: '编辑配置', testid: 'btn-edit-views-' + id, r: 'R-10' }) +
        btn({ act: 'deleteView', p: { '视图ID': id }, text: '删除视图', testid: 'btn-delete-views-' + id, r: 'R-11' });
    }
    if (table === 'rules') {
      return btn({ act: 'editRule', p: { '规则ID': id }, text: '编辑', testid: 'btn-edit-rules-' + id, r: 'R-16' }) +
        btn({ act: 'toggleRule', p: { '规则ID': id }, text: String(row['启用状态']) === '启用' ? '停用' : '启用', testid: 'btn-toggle-rule-' + id, r: 'R-17' });
    }
    if (table === 'events') {
      return btn({ act: 'selectEvent', p: { '事件ID': id }, text: '详情', testid: 'btn-detail-events-' + id, r: 'R-20' });
    }
    return '';
  }

  function renderRow(table, row) {
    var fields = FIELDS[table] || [];
    var id = row[KEYOF[table]];
    var tds = fields.map(function (f) {
      var v = row[f] === null || row[f] === undefined ? '' : String(row[f]);
      return '<td>' + (BADGE[f] ? '<span class="tim-badge">' + esc(v) + '</span>' : esc(v)) + '</td>';
    }).join('');
    return '<tr data-testid="row-' + esc(table) + '-' + esc(id) + '">' +
      tds + '<td class="tim-actions">' + rowActions(table, row, id) + '</td></tr>';
  }

  function renderTable(table, rows, rs) {
    var fields = FIELDS[table] || [];
    var head = '<thead><tr>' + fields.map(function (f) {
      return '<th>' + esc(f) + '</th>';
    }).join('') + '<th></th></tr></thead>';
    var body;
    if (!rows.length) {
      var e = EMPTY[table] || EMPTY.intake;
      body = '<tbody><tr><td colspan="' + esc(String(fields.length + 1)) + '">' +
        btn({ act: e.act, text: e.text, r: e.r }) + '</td></tr></tbody>';
    } else {
      body = '<tbody>' + rows.map(function (r) { return renderRow(table, r); }).join('') + '</tbody>';
    }
    return '<table class="tim-table" data-testid="list-' + esc(table) +
      '" data-r="' + esc(rs) + '">' + head + body + '</table>';
  }

  function toolbar(pageId, state, ui) {
    var views = (state.data && state.data.views) || [];
    var vid = ui.selectedViewId || (views[0] && views[0]['视图ID']) || '';
    if (pageId === 'P1') {
      return btn({ act: 'newIntake', text: '新建接入任务', testid: 'btn-new-intake', r: 'R-01' });
    }
    if (pageId === 'P2') {
      return btn({ act: 'newCube', text: '新建立方体', testid: 'btn-new-cube', r: 'R-06' }) +
        btn({ act: 'exportCube', text: '导出当前快照', testid: 'btn-export-cube', r: 'R-08' });
    }
    if (pageId === 'P3') {
      var out = btn({ act: 'newView', text: '新建视图', testid: 'btn-new-view', r: 'R-09' });
      if (views.length) {
        out += btn({ act: 'editView', p: { '视图ID': vid }, text: '编辑配置', testid: 'btn-edit-view', r: 'R-10' }) +
          btn({ act: 'deleteView', p: { '视图ID': vid }, text: '删除视图', testid: 'btn-delete-view', r: 'R-11' }) +
          btn({ act: 'refreshView', p: { '视图ID': vid }, text: '缓存刷新', testid: 'btn-refresh-view', r: 'R-13' });
      }
      return out;
    }
    if (pageId === 'P4') {
      return btn({ act: 'newRule', text: '新建规则', testid: 'btn-new-rule', r: 'R-15' });
    }
    if (pageId === 'P5') {
      return btn({ act: 'exportEventsTickets', text: '导出事件及工单', testid: 'btn-export-events', r: 'R-24' }) +
        btn({ act: 'buildReport', text: '生成综合报告', testid: 'btn-build-report', r: 'R-25' });
    }
    return '';
  }

  function renderChart(state, ui) {
    var info = chartRows(state, ui);
    var view = info.view;
    var rows = info.rows || [];
    var type = view ? String(view['图表类型'] || '') : '';
    var W = 320, H = 140, pad = 24, n = rows.length;
    var max = 0;
    rows.forEach(function (r) { var v = Number(r.value); if (v > max) max = v; });
    if (!max) max = 1;
    var shapes = '', labels = '';
    if (type === '柱状图') {
      var slot = n ? (W - pad * 2) / n : (W - pad * 2);
      var bw = Math.max(4, slot * 0.6);
      rows.forEach(function (r, i) {
        var cx = pad + slot * (i + 0.5);
        var h = (Number(r.value) || 0) / max * (H - pad * 2);
        shapes += '<rect class="tim-bar" x="' + esc((cx - bw / 2).toFixed(1)) +
          '" y="' + esc((H - pad - h).toFixed(1)) +
          '" width="' + esc(bw.toFixed(1)) +
          '" height="' + esc(h.toFixed(1)) + '"></rect>';
        labels += '<text x="' + esc(cx.toFixed(1)) + '" y="' + esc(String(H - 6)) +
          '" text-anchor="middle">' + esc(r.label) + '</text>';
      });
    } else {
      var pts = rows.map(function (r, i) {
        var x = pad + (W - pad * 2) * (n <= 1 ? 0.5 : i / (n - 1));
        var y = H - pad - (Number(r.value) || 0) / max * (H - pad * 2);
        return esc(x.toFixed(1)) + ',' + esc(y.toFixed(1));
      }).join(' ');
      shapes = '<polyline class="tim-line" points="' + esc(pts) + '"></polyline>';
      rows.forEach(function (r, i) {
        var x = pad + (W - pad * 2) * (n <= 1 ? 0.5 : i / (n - 1));
        labels += '<text x="' + esc(x.toFixed(1)) + '" y="' + esc(String(H - 6)) +
          '" text-anchor="middle">' + esc(r.label) + '</text>';
      });
    }
    return '<div class="tim-chart"><svg data-testid="chart-svg" data-r="R-14">' + shapes + labels + '</svg></div>';
  }

  function p3Lower(state, ui) {
    var views = (state.data && state.data.views) || [];
    var vid = ui.selectedViewId || (views[0] && views[0]['视图ID']) || '';
    var opts = views.map(function (v) {
      var id = String(v['视图ID'] === null || v['视图ID'] === undefined ? '' : v['视图ID']);
      return '<option value="' + esc(id) + '"' + (id === String(vid) ? ' selected' : '') +
        '>' + esc(id) + '</option>';
    }).join('');
    var sel = '<label class="tim-field">视图ID<select' +
      ' data-testid="view-select" data-act="selectView" data-r="R-12,R-14">' + opts + '</select></label>';
    var cf = '<label class="tim-field">统计维度组合<input type="text"' +
      ' data-act="chartFilter" data-testid="chart-filter" data-r="R-14" value="' +
      esc(ui.chartFilter || '') + '"></label>';
    return '<div class="tim-viewbar">' + sel + '</div>' + renderChart(state, ui) + cf;
  }

  function renderTicketArea(state, ev) {
    var html = '<div class="tim-ticket-area" data-testid="ticket-area" data-r="R-21,R-22,R-23">';
    if (ev) {
      var all = (state.data && state.data.tickets) || [];
      var tickets = all.filter(function (t) {
        return String(t.eventId) === String(ev['事件ID']);
      });
      if (!tickets.length) {
        html += btn({ act: 'newTicket', p: { '事件ID': ev['事件ID'] }, text: '创建核查工单', testid: 'btn-new-ticket', r: 'R-21' });
      } else {
        tickets.forEach(function (t) {
          html += '<div class="tim-ticket">';
          ['工单ID', '核查人', '处理结果摘要', '备注', '关闭时间', '关闭状态'].forEach(function (f) {
            html += fieldRow(f, t[f]);
          });
          if (String(t['关闭状态']) !== '已关闭') {
            html += btn({ act: 'editTicket', p: { '工单ID': t['工单ID'] }, text: '编辑', testid: 'btn-edit-ticket', r: 'R-22' });
            html += btn({ act: 'closeTicket', p: { '工单ID': t['工单ID'] }, text: '关闭', testid: 'btn-close-ticket', r: 'R-23' });
          }
          html += '</div>';
        });
      }
    }
    html += '</div>';
    return html;
  }

  function p5Lower(state, ui) {
    var events = (state.data && state.data.events) || [];
    var eid = ui.selectedEventId || (events[0] && events[0]['事件ID']) || '';
    var ev = findRecord(events, '事件ID', eid);
    var detail = '<div class="tim-detail" data-testid="event-detail" data-r="R-20">';
    var val = function (k) { return ev ? ev[k] : ''; };
    detail += fieldRow('实际值', val('实际值'));
    detail += fieldRow('基准值', val('基准值'));
    detail += fieldRow('偏差百分比', val('偏差百分比'));
    detail += fieldRow('关联维度', val('关联维度'));
    detail += fieldRow('预警状态', val('状态'));
    var rules = (state.data && state.data.rules) || [];
    var rule = ev ? findRecord(rules, '规则ID', ev['规则ID']) : null;
    detail += fieldRow('预警等级', rule ? rule['预警等级'] : '');
    detail += '</div>';
    return detail + renderTicketArea(state, ev);
  }

  function pageBody(state, ui, meta) {
    var table = { P1: 'intake', P2: 'cubes', P3: 'views', P4: 'rules', P5: 'events' }[meta.id];
    var f = ui.filters || {};
    var rows = queryRows(state, table, f[table] || {});
    var html = '<div class="tim-filters">' + renderFilters(table, ui) + '</div>';
    html += '<div class="tim-toolbar">' + toolbar(meta.id, state, ui) + '</div>';
    html += renderTable(table, rows, meta.rs);
    if (meta.id === 'P3') html += p3Lower(state, ui);
    if (meta.id === 'P5') html += p5Lower(state, ui);
    return html;
  }

  function formFields(d) {
    if (d.kind === 'intake') {
      return d.mode === 'edit'
        ? ['接入ID', '病例ID', '上报机构编码', '上报时间', '数据版本号', '同步状态']
        : ['接入ID', '病例ID', '上报机构编码', '上报时间', '数据版本号'];
    }
    if (d.kind === 'cube') return FIELDS.cubes;
    if (d.kind === 'view') return FIELDS.views;
    if (d.kind === 'rule') return ['规则ID', '规则名称', '监测对象', '基准周期', '波动阈值', '预警等级'];
    if (d.kind === 'ticket') return ['核查人', '处理结果摘要', '备注'];
    if (d.kind === 'closeTicket') return ['关闭时间'];
    return [];
  }

  function formRecord(state, d) {
    var data = state.data || {};
    if (d.mode === 'edit' || d.kind === 'closeTicket') {
      var map = {
        intake: ['intake', '接入ID'], cube: ['cubes', '指标ID'],
        view: ['views', '视图ID'], rule: ['rules', '规则ID'],
        ticket: ['tickets', '工单ID'], closeTicket: ['tickets', '工单ID']
      };
      var t = map[d.kind];
      if (t) return findRecord(data[t[0]], t[1], d.id) || {};
    }
    return {};
  }

  function renderForm(state, d) {
    var rec = formRecord(state, d);
    var out = '<form class="tim-form" data-r="' + esc(drawerR(d)) + '">';
    formFields(d).forEach(function (f) {
      var val = rec[f] === null || rec[f] === undefined ? '' : String(rec[f]);
      var common = 'name="' + esc(f) + '"';
      if (d.kind === 'intake' && d.mode === 'edit' && f === '接入ID') common += ' readonly';
      if (ENUMS[f]) {
        var opts = ENUMS[f].map(function (o) {
          return '<option value="' + esc(o) + '"' + (o === val ? ' selected' : '') +
            '>' + esc(o) + '</option>';
        }).join('');
        out += '<label class="tim-field">' + esc(f) + '<select ' + common + '>' + opts + '</select></label>';
      } else {
        var t = NUMERIC[f] ? ' type="number"' : ' type="text"';
        out += '<label class="tim-field">' + esc(f) + '<input' + t + ' ' + common +
          ' value="' + esc(val) + '"></label>';
      }
    });
    out += '</form>';
    return out;
  }

  function renderLog(state, d) {
    var info = null;
    var m = M();
    if (m && typeof m.intakeLog === 'function') {
      try { info = m.intakeLog(state, d.id); } catch (e) { info = null; }
    }
    if (!info) {
      var rec = findRecord((state.data && state.data.intake) || [], '接入ID', d.id) || {};
      info = { '错误日志': rec['错误日志'], '同步状态': rec['同步状态'], '最后处理时间': rec['最后处理时间'] };
    }
    return '<div class="tim-form" data-r="R-05">' +
      fieldRow('错误日志', info['错误日志']) +
      fieldRow('同步状态', info['同步状态']) +
      fieldRow('最后处理时间', info['最后处理时间']) + '</div>';
  }

  function titleOf(d) {
    if (d.kind === 'intake') return d.mode === 'edit' ? '编辑接入任务' : '创建接入任务';
    if (d.kind === 'log') return '日志';
    if (d.kind === 'delete') return d.target === 'view' ? '删除视图' : '删除接入任务';
    if (d.kind === 'cube') return d.mode === 'edit' ? '编辑立方体' : '新建立方体';
    if (d.kind === 'view') return d.mode === 'edit' ? '编辑配置' : '新建视图';
    if (d.kind === 'rule') return d.mode === 'edit' ? '编辑规则' : '新建规则';
    if (d.kind === 'ticket') return d.mode === 'edit' ? '编辑工单' : '创建核查工单';
    if (d.kind === 'closeTicket') return '关闭工单';
    return '';
  }

  function drawerR(d) {
    if (d.kind === 'intake') return d.mode === 'edit' ? 'R-02' : 'R-01';
    if (d.kind === 'log') return 'R-05';
    if (d.kind === 'delete') return d.target === 'view' ? 'R-11' : 'R-03';
    if (d.kind === 'cube') return 'R-06';
    if (d.kind === 'view') return d.mode === 'edit' ? 'R-10' : 'R-09';
    if (d.kind === 'rule') return d.mode === 'edit' ? 'R-16' : 'R-15';
    if (d.kind === 'ticket') return d.mode === 'edit' ? 'R-22' : 'R-21';
    if (d.kind === 'closeTicket') return 'R-23';
    return '';
  }

  function renderDrawer(state, ui) {
    var d = ui.drawer;
    if (!d) return '';
    var body;
    if (d.kind === 'log') body = renderLog(state, d);
    else if (d.kind === 'delete') body = '';
    else body = renderForm(state, d);
    var errs = (ui.errors && ui.errors.length)
      ? '<div class="tim-errors" data-testid="drawer-errors">' + ui.errors.map(function (e) {
        return '<div class="tim-error">' + esc(e) + '</div>';
      }).join('') + '</div>'
      : '';
    var acts;
    if (d.kind === 'log') {
      acts = btn({ act: 'closeDrawer', text: '关闭', testid: 'drawer-cancel' });
    } else if (d.kind === 'delete') {
      acts = btn({ act: 'confirmDelete', text: '删除', testid: 'drawer-confirm' }) +
        btn({ act: 'closeDrawer', text: '取消', testid: 'drawer-cancel' });
    } else {
      acts = btn({ act: 'submit', text: '提交', testid: 'drawer-submit' }) +
        btn({ act: 'closeDrawer', text: '取消', testid: 'drawer-cancel' });
    }
    return '<aside class="tim-drawer" data-testid="drawer" data-kind="' + esc(d.kind) +
      '" data-r="' + esc(drawerR(d)) + '"><h2>' + esc(titleOf(d)) + '</h2>' + errs + body +
      '<div class="tim-drawer-actions">' + acts + '</div></aside>';
  }

  function render(state) {
    state = state || {};
    var ui = state.ui || defaultUI();
    var page = ui.page || 'P1';
    var meta = null;
    PAGES.forEach(function (p) { if (p.id === page) meta = p; });
    if (!meta) meta = PAGES[0];
    var nav = PAGES.map(function (p) {
      return '<button type="button" class="tim-nav-btn' + (p.id === meta.id ? ' tim-active' : '') +
        '" data-act="nav" data-page="' + esc(p.id) +
        '" data-p="' + esc(JSON.stringify({ page: p.id })) +
        '" data-testid="nav-' + esc(p.id) +
        '" data-r="' + esc(p.rs) + '">' + esc(p.title) + '</button>';
    }).join('');
    var html = '<nav class="tim-nav">' + nav + '</nav>';
    html += '<section class="tim-page" data-page="' + esc(meta.id) +
      '" data-testid="page-' + esc(meta.id) +
      '" data-r="' + esc(meta.rs) + '">';
    html += '<h1 class="tim-title">' + esc(meta.title) + '</h1>';
    html += pageBody(state, ui, meta);
    html += '</section>';
    html += renderDrawer(state, ui);
    return html;
  }

  function normalize(r) {
    if (!r || typeof r !== 'object') return { ok: false, errors: ['操作失败'], msg: '操作失败' };
    return {
      ok: r.ok !== false,
      errors: Array.isArray(r.errors) ? r.errors.slice() : [],
      msg: typeof r.msg === 'string' ? r.msg : ''
    };
  }

  function callModel(name) {
    var m = M();
    if (!m || typeof m[name] !== 'function') {
      return { ok: false, errors: ['模型未加载'], msg: '模型未加载' };
    }
    var args = [];
    for (var i = 1; i < arguments.length; i++) args.push(arguments[i]);
    try {
      return normalize(m[name].apply(m, args));
    } catch (e) {
      return { ok: false, errors: [String(e && e.message ? e.message : e)], msg: '操作失败' };
    }
  }

  function dispatch(state, action, payload) {
    state = state || {};
    payload = payload || {};
    if (!state.ui) state.ui = defaultUI();
    var ui = state.ui;
    if (!ui.filters) ui.filters = {};
    ['intake', 'cubes', 'views', 'rules', 'events'].forEach(function (t) {
      if (!ui.filters[t]) ui.filters[t] = {};
    });
    ui.errors = [];
    ui.msg = '';
    var m = M();
    var result = { ok: true, errors: [], msg: '' };
    var download = null;
    var d, r;

    switch (action) {
      case 'nav':
        ui.page = payload.page || ui.page || 'P1';
        break;
      case 'filter':
        if (ui.filters[payload.table]) {
          ui.filters[payload.table][payload.field] =
            payload.value === null || payload.value === undefined ? '' : String(payload.value);
        }
        break;
      case 'chartFilter':
        ui.chartFilter = payload.value === null || payload.value === undefined ? '' : String(payload.value);
        break;
      case 'selectView':
        ui.selectedViewId = payload['视图ID'] || '';
        break;
      case 'selectEvent':
        ui.selectedEventId = payload['事件ID'] || '';
        break;
      case 'newIntake':
        ui.drawer = { kind: 'intake', mode: 'create' };
        break;
      case 'editIntake':
        ui.drawer = { kind: 'intake', mode: 'edit', id: payload['接入ID'] };
        break;
      case 'logIntake':
        ui.drawer = { kind: 'log', id: payload['接入ID'] };
        break;
      case 'deleteIntake':
        ui.drawer = { kind: 'delete', target: 'intake', id: payload['接入ID'] };
        break;
      case 'newCube':
        ui.drawer = { kind: 'cube', mode: 'create' };
        break;
      case 'editCube':
        ui.drawer = { kind: 'cube', mode: 'edit', id: payload['指标ID'] };
        break;
      case 'exportCube':
        if (m && typeof m.exportCubeSnapshot === 'function') {
          d = m.exportCubeSnapshot(state, ui.filters.cubes);
          if (d) { ui.download = d; download = d; }
        }
        break;
      case 'newView':
        ui.drawer = { kind: 'view', mode: 'create' };
        break;
      case 'editView':
        ui.drawer = { kind: 'view', mode: 'edit', id: payload['视图ID'] };
        break;
      case 'deleteView':
        ui.drawer = { kind: 'delete', target: 'view', id: payload['视图ID'] };
        break;
      case 'refreshView':
        result = callModel('refreshView', state, payload['视图ID']);
        break;
      case 'newRule':
        ui.drawer = { kind: 'rule', mode: 'create' };
        break;
      case 'editRule':
        ui.drawer = { kind: 'rule', mode: 'edit', id: payload['规则ID'] };
        break;
      case 'toggleRule':
        result = callModel('toggleRule', state, payload['规则ID']);
        break;
      case 'newTicket':
        ui.drawer = { kind: 'ticket', mode: 'create', id: payload['事件ID'] };
        break;
      case 'editTicket':
        ui.drawer = { kind: 'ticket', mode: 'edit', id: payload['工单ID'] };
        break;
      case 'closeTicket':
        ui.drawer = { kind: 'closeTicket', id: payload['工单ID'] };
        break;
      case 'exportEventsTickets':
        if (m && typeof m.exportEventsTickets === 'function') {
          d = m.exportEventsTickets(state, ui.filters.events);
          if (d) { ui.download = d; download = d; }
        }
        break;
      case 'buildReport':
        if (m && typeof m.buildReport === 'function') {
          d = m.buildReport(state, ui.filters.events);
          if (d) { ui.download = d; download = d; }
        }
        break;
      case 'submit':
        d = ui.drawer;
        if (!d) { result = { ok: false, errors: ['无抽屉'], msg: '操作失败' }; break; }
        if (d.kind === 'intake') {
          r = d.mode === 'edit'
            ? callModel('editIntake', state, d.id, payload)
            : callModel('createIntake', state, payload);
        } else if (d.kind === 'cube') {
          r = d.mode === 'edit'
            ? callModel('editCube', state, d.id, payload)
            : callModel('configureCube', state, payload);
        } else if (d.kind === 'view') {
          r = d.mode === 'edit'
            ? callModel('editView', state, d.id, payload)
            : callModel('configureView', state, payload);
        } else if (d.kind === 'rule') {
          r = d.mode === 'edit'
            ? callModel('editRule', state, d.id, payload)
            : callModel('configureRule', state, payload);
        } else if (d.kind === 'ticket') {
          r = d.mode === 'edit'
            ? callModel('editTicket', state, d.id, payload)
            : callModel('createTicket', state, d.id, payload);
        } else if (d.kind === 'closeTicket') {
          r = callModel('closeTicket', state, d.id, payload);
        } else {
          r = { ok: false, errors: ['无效抽屉'], msg: '操作失败' };
        }
        result = normalize(r);
        if (result.ok) ui.drawer = null;
        break;
      case 'confirmDelete':
        d = ui.drawer;
        if (d && d.target === 'intake') r = callModel('deleteIntake', state, d.id);
        else if (d && d.target === 'view') r = callModel('deleteView', state, d.id);
        else r = { ok: false, errors: ['无效删除目标'], msg: '操作失败' };
        result = normalize(r);
        if (result.ok) ui.drawer = null;
        break;
      case 'closeDrawer':
        ui.drawer = null;
        break;
      default:
        break;
    }

    ui.errors = result.errors || [];
    ui.msg = result.msg || '';
    var out = { ok: result.ok, errors: ui.errors, msg: ui.msg, state: state };
    if (download) out.download = download;
    return out;
  }

  function mount(rootEl, opts) {
    opts = opts || {};
    var storage = opts.storage;
    if (!storage) {
      try { storage = typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { storage = null; }
    }
    var m = M();
    var state = (m && typeof m.load === 'function')
      ? m.load(storage)
      : { data: emptyData(), ui: defaultUI() };

    function captureFocus() {
      try {
        var a = document.activeElement;
        if (!a || !rootEl.contains(a)) return null;
        var t = a.getAttribute('data-testid');
        if (!t) return null;
        var s = null, e = null;
        if (typeof a.selectionStart === 'number') { s = a.selectionStart; e = a.selectionEnd; }
        return { t: t, s: s, e: e };
      } catch (err) { return null; }
    }

    function restoreFocus(snap) {
      if (!snap) return;
      var nodes = rootEl.querySelectorAll('[data-testid]');
      var el = null;
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].getAttribute('data-testid') === snap.t) { el = nodes[i]; break; }
      }
      if (!el) return;
      try { el.focus(); } catch (err) {}
      if (snap.s !== null && typeof el.setSelectionRange === 'function') {
        try { el.setSelectionRange(snap.s, snap.e); } catch (err) {}
      }
    }

    function repaint(snap) {
      rootEl.innerHTML = render(state);
      if (snap) restoreFocus(snap);
    }

    function triggerDownload(dl) {
      try {
        var blob = new Blob([dl.content], { type: dl.mime || 'text/plain' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = dl.filename || 'download';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch (e) {}
    }

    function localDispatch(action, payload) {
      var snap = captureFocus();
      var res = dispatch(state, action, payload);
      state = res.state;
      if (m && typeof m.persist === 'function') {
        try { m.persist(state, storage); } catch (e) {}
      }
      repaint(snap);
      if (res.download) {
        if (typeof opts.onDownload === 'function') opts.onDownload(res.download);
        else triggerDownload(res.download);
      }
      return res;
    }

    function formPayload(el) {
      var scope = el.closest ? el.closest('.tim-drawer') : null;
      if (!scope) scope = rootEl;
      var p = {};
      var nodes = scope.querySelectorAll('[name]');
      for (var i = 0; i < nodes.length; i++) {
        p[nodes[i].getAttribute('name')] = nodes[i].value;
      }
      return p;
    }

    function onClick(ev) {
      var t = ev.target;
      var el = t && t.closest ? t.closest('[data-act]') : null;
      if (!el || !rootEl.contains(el)) return;
      var act = el.getAttribute('data-act');
      if (act === 'filter' || act === 'chartFilter' || act === 'selectView') return;
      var payload = {};
      var raw = el.getAttribute('data-p');
      if (raw) { try { payload = JSON.parse(raw); } catch (e) { payload = {}; } }
      if (act === 'submit') payload = formPayload(el);
      localDispatch(act, payload);
    }

    function onInput(ev) {
      var el = ev.target;
      if (!el || el.tagName === 'SELECT' || !el.getAttribute) return;
      var act = el.getAttribute('data-act');
      if (act === 'filter') {
        localDispatch('filter', {
          table: el.getAttribute('data-table'),
          field: el.getAttribute('data-field'),
          value: el.value
        });
      } else if (act === 'chartFilter') {
        localDispatch('chartFilter', { value: el.value });
      }
    }

    function onChange(ev) {
      var el = ev.target;
      if (!el || !el.getAttribute) return;
      var act = el.getAttribute('data-act');
      if (act === 'filter') {
        localDispatch('filter', {
          table: el.getAttribute('data-table'),
          field: el.getAttribute('data-field'),
          value: el.value
        });
      } else if (act === 'chartFilter') {
        localDispatch('chartFilter', { value: el.value });
      } else if (act === 'selectView') {
        localDispatch('selectView', { '视图ID': el.value });
      } else if (act === 'selectEvent') {
        localDispatch('selectEvent', { '事件ID': el.value });
      }
    }

    function destroy() {
      rootEl.removeEventListener('click', onClick);
      rootEl.removeEventListener('input', onInput);
      rootEl.removeEventListener('change', onChange);
    }

    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('input', onInput);
    rootEl.addEventListener('change', onChange);
    repaint(null);

    return {
      getState: function () { return state; },
      dispatch: localDispatch,
      destroy: destroy,
      root: rootEl
    };
  }

  var api = {
    render: render,
    dispatch: dispatch,
    mount: mount,
    esc: esc,
    ACTIONS: ACTIONS
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis.TumorUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
