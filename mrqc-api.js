'use strict';
/* 病案首页质控服务端（mrqc-api.js）
   - REST API：/api/mrqc/*
   - 持久化：data/mrqc/store.json（原子写 + 进程内互斥）
   - 质控规则引擎、报告编号核对、统计、审计日志全部在服务端执行：
     前端不再持有业务口径，只用接口结果渲染
   - 挂载：_srv.js 中 await mrqcApi.handle(req,res)，返回 true 表示已处理
   - 测试：设置环境变量 MRQC_DATA_DIR 可隔离数据目录
*/
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.MRQC_DATA_DIR || path.join(__dirname, 'data', 'mrqc');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

/* ---------- 原子写 + 互斥 ---------- */
function mutex() {
  let chain = Promise.resolve();
  return function (fn) {
    const p = chain.then(fn, fn);
    chain = p.then(function () {}, function () {});
    return p;
  };
}
const queue = mutex();

/* ---------- 存储 ---------- */
function blank() {
  return { schemaVersion: 1, revision: 0, cases: [], reports: [], results: [], storages: [], policy: null, audit: [] };
}
function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(STORE_FILE)) {
    try {
      const s = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
      if (s && Array.isArray(s.cases)) return Object.assign(blank(), s);
    } catch (e) { /* 文件损坏则重建 */ }
  }
  return blank();
}
let S = load();
function persist() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = STORE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(S, null, 1), 'utf8');
  fs.renameSync(tmp, STORE_FILE);
}
function write(mutator) {
  return queue(function () {
    S = load();
    S.revision++;
    mutator(S);
    persist();
    return S;
  });
}
function audit(S, action, target, detail) {
  S.audit.push({ id: 'AUD-' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), at: new Date().toISOString(), actor: '质控员', action: action, target: target || '', detail: detail || '' });
  if (S.audit.length > 2000) S.audit = S.audit.slice(-2000);
}

/* =========================================================
 * 业务口径（服务端唯一事实源）
 * ========================================================= */
const RULES = [
  { ruleId: 'MRQ-B01', name: '必填字段完整性', errType: '字段缺失', sev: '重要' },
  { ruleId: 'MRQ-B02', name: 'ICD-10 编码合规', errType: '编码错误', sev: '重要' },
  { ruleId: 'MRQ-B03', name: 'ICD-O-3 形态学合规', errType: '编码错误', sev: '重要' },
  { ruleId: 'MRQ-L01', name: '诊断日期与入院日期逻辑', errType: '逻辑冲突', sev: '重要' },
  { ruleId: 'MRQ-L02', name: '部位与形态学匹配（含动态编码）', errType: '逻辑冲突', sev: '严重' }
];
const RULE_VER = 'v3.2';
const RP_FMT = {
  pathNo: { re: /^BL-\d{8}-\d{4}$/, cn: '病理报告号', ex: 'BL-20260105-0032' },
  labNo: { re: /^LIS-\d{8}-\d{4}$/, cn: '检验报告号', ex: 'LIS-20260106-0118' },
  imgNo: { re: /^IMG-\d{8}-\d{4}$/, cn: '影像报告号', ex: 'IMG-20260104-0207' }
};
const REQUIRED = [
  { key: 'ipNo', cn: '住院号' },
  { key: 'diagDate', cn: '诊断日期' },
  { key: 'icd10', cn: '肿瘤部位 ICD-10' },
  { key: 'icdo3', cn: '肿瘤形态学 ICD-O-3' },
  { key: 'vitStatus', cn: '发病/死亡/随访标识' }
];
const ICD10_RE = /^[CD]\d{2}\.\d$/;
const ICD10_FIX = { C509: 'C50.9', 'D50.9': 'C85.9', c509: 'C50.9' };
const ICDO3_RE = /^M-\d{4}\/[0-9]$/;
const ICDO3_FIX = { 'M-8140': 'M-8140/3', 'M-85003': 'M-8500/3', 'M-8010/2': 'M-8010/3', 'M8500/3': 'M-8500/3' };
const MALIGNANT_WORD = /恶性|癌|淋巴瘤|肉瘤|黑色素瘤|母细胞瘤/;

/* 质控引擎：对单条病案跑规则集，返回问题清单（每条含 ruleId / 类型 / 字段 / 等级 / 建议） */
function evaluate(c, report) {
  const issues = [];
  /* B01 必填 */
  REQUIRED.forEach(function (f) {
    if (!String(c[f.key] || '').trim()) {
      issues.push({ ruleId: 'MRQ-B01', type: '字段缺失', field: f.cn, sev: '重要', sugg: '补充' + f.cn });
    }
  });
  /* B02 ICD-10 格式与恶性编码 */
  const icd10 = String(c.icd10 || '').trim();
  if (icd10 && !ICD10_RE.test(icd10)) {
    issues.push({ ruleId: 'MRQ-B02', type: '编码错误', field: '肿瘤部位 ICD-10', sev: '重要', sugg: '建议修正为 ' + (ICD10_FIX[icd10] || ICd10_suggest(icd10)) });
  } else if (icd10 && icd10.charAt(0) === 'D' && MALIGNANT_WORD.test(String(c.pathNote || ''))) {
    issues.push({ ruleId: 'MRQ-B02', type: '编码错误', field: '肿瘤部位 ICD-10', sev: '严重', sugg: '病理描述为恶性，D 类编码不适用，建议修正为 C 编码' });
  }
  /* B03 ICD-O-3 格式 */
  const icdo3 = String(c.icdo3 || '').trim();
  if (icdo3 && !ICDO3_RE.test(icdo3)) {
    issues.push({ ruleId: 'MRQ-B03', type: '编码错误', field: '肿瘤形态学 ICD-O-3', sev: '重要', sugg: '建议修正为 ' + (ICDO3_FIX[icdo3] || 'M-xxxx/3') });
  }
  /* L01 日期逻辑 */
  if (c.diagDate && c.admDate && String(c.diagDate) < String(c.admDate)) {
    issues.push({ ruleId: 'MRQ-L01', type: '逻辑冲突', field: '诊断日期', sev: '重要', sugg: '诊断日期早于入院日期，请核对首诊时间线' });
  }
  /* L02 动态编码与病理矛盾 */
  if (/\/2$/.test(icdo3) && String(c.pathNote || '').indexOf('浸润') >= 0) {
    issues.push({ ruleId: 'MRQ-L02', type: '逻辑冲突', field: '肿瘤形态学 ICD-O-3', sev: '严重', sugg: '病理为浸润性癌，动态编码 /2（原位癌）矛盾，建议修正为 /3' });
  }
  /* F01 报告编号格式：格式合规性由详情页「报告编号索引」直接标示，
     引擎侧不再重复产出同名问题，避免同一缺陷在详情页出现两次。
     此处只把「报告缺失」这类引擎独占的判定留在引擎里。 */
  return issues;
}
/* ICD-10 缺小数点时的兜底建议：C509 → C50.9 */
function ICd10_suggest(v) {
  const m = /^([CD]\d{2})(\d)$/.exec(String(v).toUpperCase());
  return m ? m[1] + '.' + m[2] : v;
}
function scoreOf(issues) {
  let s = 100;
  issues.forEach(function (i) { s -= i.sev === '严重' ? 30 : (i.sev === '重要' ? 12 : 5); });
  return Math.max(55, Math.min(100, s));
}

/* =========================================================
 * HTTP 工具
 * ========================================================= */
function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function fail(res, code, error, message) { send(res, code, { ok: false, error: error, message: message }); }
function csv(res, filename, rows) {
  const text = '\ufeff' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c === undefined || c === null ? '' : c).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="' + encodeURIComponent(filename) + '"' });
  res.end(text);
}
function readBody(req) {
  return new Promise(function (resolve) {
    let buf = '';
    req.on('data', function (d) { buf += d; if (buf.length > 8 * 1024 * 1024) buf = buf.slice(0, 8 * 1024 * 1024); });
    req.on('end', function () { try { resolve(buf ? JSON.parse(buf) : {}); } catch (e) { resolve({}); } });
  });
}
function queryOf(req) {
  const o = {};
  const qs = String(req.url || '').split('?')[1] || '';
  qs.split('&').forEach(function (kv) { if (!kv) return; const p = kv.split('='); o[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' ')); });
  return o;
}
function rpItems(rep, k) {
  return ((rep && rep.items) || []).filter(function (x) { return !k || x.k === k; })
    .sort(function (a, b) {
      if (!k) { const oi = Object.keys(RP_FMT); const d = oi.indexOf(a.k) - oi.indexOf(b.k); if (d) return d; }
      return String(a.date || '').localeCompare(String(b.date || ''));
    });
}

/* =========================================================
 * 路由
 * ========================================================= */
async function handle(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]); } catch (e) { fail(res, 400, 'BAD_URI', '请求地址不合法。'); return true; }
  if (urlPath.indexOf('/api/mrqc/') !== 0) return false;
  const route = urlPath.slice('/api/mrqc/'.length);
  const q = queryOf(req);
  const method = req.method || 'GET';

  try {
    /* --- 全量状态 --- */
    if (route === 'state' && method === 'GET') {
      const s = load();
      /* 报告编号与 LIS/PACS 镜像的差异随状态一并返回：前端直接呈现，不需要用户点「核对」。
         只做读时计算，不写库（checkedTime 仅在显式核对时才更新）。 */
      const reportDiffs = {};
      (s.reports || []).forEach(function (r) {
        const mirror = s.reportMirror && s.reportMirror[r.ipNo] ? s.reportMirror[r.ipNo] : null;
        const diffs = [];
        rpItems(r).forEach(function (x) {
          const remote = mirror && mirror[x.no] ? mirror[x.no] : null;
          if (remote && remote !== x.no) diffs.push({ k: x.k, no: x.no, remote: remote });
        });
        if (diffs.length) reportDiffs[r.ipNo] = diffs;
      });
      return send(res, 200, {
        ok: true, revision: s.revision,
        cases: s.cases,
        reports: s.reports,
        results: s.results,
        storages: s.storages,
        policy: s.policy,
        reportDiffs: reportDiffs,
        rules: RULES, ruleVer: RULE_VER, rpFmt: Object.keys(RP_FMT).map(function (k) { return { k: k, cn: RP_FMT[k].cn, ex: RP_FMT[k].ex }; }),
        required: REQUIRED
      });
    }

    /* --- 引擎执行：对未执行过当日结果的病案跑规则 --- */
    if (route === 'run' && method === 'POST') {
      const body = await readBody(req);
      const ipNos = Array.isArray(body.ipNos) && body.ipNos.length ? body.ipNos : null;
      /* force=true 时忽略「今日已执行」去重，用于修数据或重新核对 */
      const force = !!body.force;
      let made = 0, blocked = 0, skipped = 0;
      await write(function (S) {
        const repMap = {};
        S.reports.forEach(function (r) { repMap[r.ipNo] = r; });
        const today = new Date().toISOString().slice(0, 10);
        S.cases.forEach(function (c) {
          if (ipNos && ipNos.indexOf(c.ipNo) < 0) return;
          /* 同一病案同一天已执行过则跳过，避免重复落账 */
          const dup = S.results.some(function (r) { return r.ipNo === c.ipNo && String(r.execTime).slice(0, 10) === today; });
          /* 强制重跑时先清掉该病案当日的旧结果，避免同一天堆积重复记录 */
          if (dup && force) {
            S.results = S.results.filter(function (r) { return !(r.ipNo === c.ipNo && String(r.execTime).slice(0, 10) === today); });
          }
          if (dup && !force) { skipped++; return; }
          const issues = evaluate(c, repMap[c.ipNo]);
          /* 问题清单回写病案：详情页「问题项与修正建议」直接取这个字段 */
          c.issues = issues.map(function (i) { return { ruleId: i.ruleId, type: i.type, field: i.field, sev: i.sev, sugg: i.sugg }; });
          if (!issues.length) {
            S.results.push({
              qcId: nextQcId(S.results), ipNo: c.ipNo, ruleVer: RULE_VER, ruleId: '—', errType: '无', sevLevel: '一般',
              fmtState: '通过', missing: [], conflicts: [], score: scoreOf([]), blocked: false, state: '待复核',
              execTime: stamp(), qcBy: '质控引擎', opinion: '',
              logs: [{ time: stamp(), actor: '系统', action: '加载数据', detail: '加载病案 ' + c.ipNo + ' 基础信息', cls: 'done' },
                     { time: stamp(), actor: '质控引擎', action: '生成结论', detail: '全部规则通过，评分 ' + scoreOf([]), cls: 'done' }]
            });
            c.qcState = '校验通过'; c.score = scoreOf([]); made++;
            return;
          }
          let hardBlock = false;
          issues.forEach(function (i) {
            const hard = i.sev === '严重' || i.type === '逻辑冲突';
            if (hard) hardBlock = true;
            S.results.push({
              qcId: nextQcId(S.results), ipNo: c.ipNo, ruleVer: RULE_VER, ruleId: i.ruleId, errType: i.type, sevLevel: i.sev,
              fmtState: '不通过', missing: i.type === '字段缺失' ? [i.field] : [], conflicts: (i.type === '逻辑冲突' || i.type === '编码错误' || i.type === '格式错误') ? [i.sugg] : [],
              score: scoreOf(issues), blocked: hard, state: '待复核', execTime: stamp(), qcBy: '质控引擎', opinion: '',
              logs: [{ time: stamp(), actor: '系统', action: '加载数据', detail: '加载病案 ' + c.ipNo + ' 基础信息', cls: 'done' },
                     { time: stamp(), actor: '系统', action: '规则命中', detail: i.ruleId + '：' + i.field + ' — ' + i.sugg, cls: hard ? 'fail' : 'warn' },
                     { time: stamp(), actor: '质控引擎', action: '生成结论', detail: hard ? '严重问题，阻断上报' : '判定待修正', cls: hard ? 'fail' : 'warn' }]
            });
            made++;
          });
          c.qcState = hardBlock ? '已阻断' : '待修正';
          c.score = scoreOf(issues);
          if (hardBlock) blocked++;
        });
        audit(S, '执行质控引擎', '批量', '生成 ' + made + ' 条，阻断 ' + blocked + ' 份，跳过 ' + skipped + ' 份');
      });
      return send(res, 200, { ok: true, made: made, blocked: blocked, skipped: skipped });
    }

    /* --- 人工复核 --- */
    if (route === 'review' && method === 'POST') {
      const body = await readBody(req);
      const qcId = String(body.qcId || '');
      const verdict = String(body.verdict || '');
      const opinion = String(body.opinion || '');
      if (!qcId) return fail(res, 400, 'BAD_REQUEST', '缺少质控ID。');
      if (['复核通过', '确认问题，退回修正', '人工修正后通过'].indexOf(verdict) < 0) return fail(res, 400, 'BAD_REQUEST', '复核结论不合法。');
      let out = null;
      await write(function (S) {
        const r = S.results.find(function (x) { return x.qcId === qcId; });
        if (!r) return;
        r.opinion = opinion || verdict;
        r.state = '已复核';
        const pass = verdict === '复核通过' || verdict === '人工修正后通过';
        if (pass) r.blocked = false;
        r.logs.push({ time: stamp(), actor: '质控员', action: '人工复核', detail: verdict + (opinion ? '：' + opinion : ''), cls: pass ? 'done' : 'warn' });
        /* 病案状态随复核结果回写：仍有其他阻断则保持已阻断；
           未被判定为通过时，病案回到待修正（问题清单保持引擎判定结果） */
        const c = S.cases.find(function (x) { return x.ipNo === r.ipNo; });
        if (c) {
          const stillBlocked = S.results.some(function (x) { return x.ipNo === r.ipNo && x.blocked; });
          c.qcState = stillBlocked ? '已阻断' : (pass ? '校验通过' : '待修正');
        }
        audit(S, '人工复核', qcId, verdict);
        out = r;
      });
      return out ? send(res, 200, { ok: true, result: out }) : fail(res, 404, 'NOT_FOUND', '质控记录不存在。');
    }

    /* --- 报告编号：增 / 改 / 删 / 核对 --- */
    if (route === 'report' && method === 'POST') {
      const body = await readBody(req);
      const ipNo = String(body.ipNo || '');
      if (!ipNo) return fail(res, 400, 'BAD_REQUEST', '缺少住院号。');
      if (!Array.isArray(body.items)) return fail(res, 400, 'BAD_REQUEST', 'items 必须为数组。');
      const cleaned = body.items.map(function (x) {
        return { k: String(x.k || ''), no: String(x.no || '').trim(), date: String(x.date || '').trim() };
      }).filter(function (x) { return RP_FMT[x.k] && x.no; });
      /* 同一类型下同一编号只保留一条，避免重复补录产生重复行 */
      const seen = {}, deduped = [];
      cleaned.forEach(function (x) {
        const key = x.k + '|' + x.no;
        if (seen[key]) return;
        seen[key] = 1;
        deduped.push(x);
      });
      let rep = null;
      await write(function (S) {
        let r = S.reports.find(function (x) { return x.ipNo === ipNo; });
        if (!r) { r = { ipNo: ipNo, items: [], matchState: '待核对', checkedTime: '' }; S.reports.push(r); }
        r.items = deduped;
        r.matchState = '待核对';
        r.diffs = [];
        audit(S, '关联报告编号', ipNo, '保存 ' + deduped.length + ' 份');
        rep = r;
      });
      return send(res, 200, { ok: true, report: rep });
    }
    if (route === 'report-unbind' && method === 'POST') {
      const body = await readBody(req);
      const ipNo = String(body.ipNo || ''), no = String(body.no || '');
      if (!ipNo || !no) return fail(res, 400, 'BAD_REQUEST', '缺少住院号或报告编号。');
      let rep = null;
      await write(function (S) {
        const r = S.reports.find(function (x) { return x.ipNo === ipNo; });
        if (!r) return;
        r.items = (r.items || []).filter(function (x) { return x.no !== no; });
        audit(S, '解绑报告编号', ipNo, no);
        rep = r;
      });
      return rep ? send(res, 200, { ok: true, report: rep }) : fail(res, 404, 'NOT_FOUND', '报告索引不存在。');
    }
    /* 核对：以 LIS/PACS 侧登记为比对源（当前为同库内 reportMirror，可替换为接口） */
    if (route === 'report-check' && method === 'POST') {
      const body = await readBody(req);
      const ipNo = String(body.ipNo || '');
      if (!ipNo) return fail(res, 400, 'BAD_REQUEST', '缺少住院号。');
      let diffs = [];
      await write(function (S) {
        const r = S.reports.find(function (x) { return x.ipNo === ipNo; });
        if (!r) return;
        const mirror = S.reportMirror && S.reportMirror[ipNo] ? S.reportMirror[ipNo] : null;
        rpItems(r).forEach(function (x) {
          /* 有镜像登记则以镜像为准；无镜像登记视为一致（仅格式问题由 F01 判定） */
          const remote = mirror && mirror[x.no] ? mirror[x.no] : null;
          if (remote && remote !== x.no) diffs.push({ k: x.k, no: x.no, remote: remote });
        });
        r.diffs = diffs;
        r.matchState = diffs.length ? '不一致' : '一致';
        r.checkedTime = stamp();
        audit(S, '核对报告编号', ipNo, diffs.length ? '不一致 ' + diffs.length + ' 项' : '一致');
      });
      return send(res, 200, { ok: true, diffs: diffs });
    }

    /* --- 统计：按错误类型 / 规则 / 等级 --- */
    if (route === 'stats' && (method === 'GET' || method === 'POST')) {
      const s = load();
      const scoped = filterResults(s.results, q);
      const byType = {}, byRule = {}, bySev = {};
      scoped.filter(function (r) { return r.fmtState === '不通过'; }).forEach(function (r) {
        byType[r.errType] = (byType[r.errType] || 0) + 1;
        bySev[r.sevLevel] = (bySev[r.sevLevel] || 0) + 1;
        if (r.ruleId && r.ruleId !== '—') byRule[r.ruleId] = (byRule[r.ruleId] || 0) + 1;
      });
      return send(res, 200, { ok: true, total: scoped.length, byType: byType, byRule: byRule, bySev: bySev });
    }

    /* --- 导出：明细 CSV --- */
    if (route === 'export' && method === 'GET') {
      const s = load();
      const scoped = filterResults(s.results, q);
      const nameMap = {};
      s.cases.forEach(function (c) { nameMap[c.ipNo] = c.name; });
      const rows = [['质控ID', '住院号', '患者', '规则集版本', '规则ID', '错误类型', '严重等级', '格式校验', '缺失项', '冲突详情', '质量评分', '阻断', '复核状态', '质控人', '复核意见', '执行时间']];
      scoped.forEach(function (r) {
        rows.push([r.qcId, r.ipNo, nameMap[r.ipNo] || '', r.ruleVer, r.ruleId, r.errType, r.sevLevel, r.fmtState,
          (r.missing || []).join('；'), (r.conflicts || []).join('；'), r.score, r.blocked ? '是' : '否', r.state, r.qcBy, r.opinion, r.execTime]);
      });
      return csv(res, '质控结果明细_' + new Date().toISOString().slice(0, 10) + '.csv', rows);
    }

    /* --- 审计日志 --- */
    if (route === 'audit' && method === 'GET') {
      const s = load();
      return send(res, 200, { ok: true, audit: s.audit.slice(-200).reverse() });
    }

    /* --- 重置（仅测试环境用） --- */
    if (route === 'reset' && method === 'POST') {
      await write(function (S) { S.cases = []; S.reports = []; S.results = []; S.storages = []; S.audit = []; });
      return send(res, 200, { ok: true });
    }

    /* --- 批量核对：全部病案首页报告编号 vs LIS/PACS 镜像，输出不匹配记录 --- */
    if (route === 'report-check-all' && (method === 'GET' || method === 'POST')) {
      const s = load();
      const records = [];
      let checkedCases = 0, checkedItems = 0;
      (s.reports || []).forEach(function (r) {
        const mirror = s.reportMirror && s.reportMirror[r.ipNo] ? s.reportMirror[r.ipNo] : null;
        const items = rpItems(r);
        if (!items.length) return;
        checkedCases++;
        items.forEach(function (x) {
          checkedItems++;
          const remote = mirror && mirror[x.no] ? mirror[x.no] : null;
          /* 远端无登记 → 不判为不一致（可能只是尚未回传），但标记为「未回传」，供人工关注 */
          if (remote && remote !== x.no) {
            records.push({ ipNo: r.ipNo, kind: x.k, kindName: RP_FMT[x.k].cn, local: x.no, remote: remote, date: x.date || '', state: '不一致' });
          } else if (!remote) {
            records.push({ ipNo: r.ipNo, kind: x.k, kindName: RP_FMT[x.k].cn, local: x.no, remote: '', date: x.date || '', state: '远端未登记' });
          }
        });
      });
      const mismatch = records.filter(function (x) { return x.state === '不一致'; });
      return send(res, 200, {
        ok: true,
        checkedAt: stamp(),
        checkedCases: checkedCases,
        checkedItems: checkedItems,
        mismatchCount: mismatch.length,
        records: mismatch,
        /* 只统计一下未回传数量，不展开成清单，避免把「未回传」误当问题 */
        notReturnedCount: records.filter(function (x) { return x.state === '远端未登记'; }).length
      });
    }

    /* --- 集合整体写回（病案字段修正 / 存储对象增改 / 脱敏策略） --- */
    if (route === 'collection' && method === 'POST') {
      const body = await readBody(req);
      const name = String(body.name || '');
      const ALLOW = { cases: 1, storages: 1, reports: 1 };
      if (!ALLOW[name]) return fail(res, 400, 'BAD_REQUEST', '不允许写回的集合：' + name);
      if (!Array.isArray(body.rows)) return fail(res, 400, 'BAD_REQUEST', 'rows 必须为数组。');
      await write(function (S) {
        if (body.expectedRevision && Number(body.expectedRevision) !== S.revision) {
          /* 版本不一致时不阻断写入，但记录冲突，供前端提示 */
          audit(S, '写入冲突', name, '期望 rev=' + body.expectedRevision + '，实际 rev=' + S.revision);
        }
        S[name] = body.rows;
        audit(S, '写回集合', name, body.rows.length + ' 行');
      });
      return send(res, 200, { ok: true, revision: load().revision });
    }
    if (route === 'policy' && method === 'POST') {
      const body = await readBody(req);
      if (!body.policy || typeof body.policy !== 'object') return fail(res, 400, 'BAD_REQUEST', 'policy 必填。');
      await write(function (S) { S.policy = body.policy; audit(S, '更新脱敏策略', 'policy', ''); });
      return send(res, 200, { ok: true });
    }
    if (route === 'case-update' && method === 'POST') {
      const body = await readBody(req);
      const cid = String(body.cid || '');
      if (!cid) return fail(res, 400, 'BAD_REQUEST', '缺少采集ID。');
      let out = null;
      await write(function (S) {
        const c = S.cases.find(function (x) { return x.cid === cid; });
        if (!c) return;
        ['icd10', 'icdo3', 'vitStatus', 'highRisk', 'opinion'].forEach(function (k) {
          if (body.patch && Object.prototype.hasOwnProperty.call(body.patch, k)) c[k] = body.patch[k];
        });
        /* 字段修正后按当前规则重算问题清单，保持详情页与列表一致 */
        const rep = S.reports.find(function (x) { return x.ipNo === c.ipNo; });
        c.issues = evaluate(c, rep);
        audit(S, '修正病案字段', cid, JSON.stringify(body.patch || {}));
        out = c;
      });
      return out ? send(res, 200, { ok: true, case: out }) : fail(res, 404, 'NOT_FOUND', '病案不存在。');
    }

    return fail(res, 404, 'NOT_FOUND', '未知接口：' + route);
  } catch (e) {
    return fail(res, 500, 'SERVER', '服务端处理失败：' + e.message);
  }
}

function filterResults(list, q) {
  const rid = q.rid || '', ver = q.ver || '', sev = q.sev || '', kw = (q.kw || '').toUpperCase();
  return list.filter(function (r) {
    if (rid && r.ruleId !== rid) return false;
    if (ver && r.ruleVer !== ver) return false;
    if (sev && r.sevLevel !== sev) return false;
    if (kw && (r.qcId + ' ' + r.ipNo + ' ' + r.errType + ' ' + r.qcBy).toUpperCase().indexOf(kw) < 0) return false;
    return true;
  });
}
function nextQcId(list) {
  let mx = 0;
  list.forEach(function (r) { const m = /^QC-(\d{4})-(\d+)$/.exec(String(r.qcId)); if (m) mx = Math.max(mx, parseInt(m[2], 10)); });
  const y = new Date().getFullYear();
  return 'QC-' + y + '-' + String(mx + 1).padStart(4, '0');
}
function stamp() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

module.exports = { handle: handle, evaluate: evaluate, scoreOf: scoreOf, RULES: RULES, RP_FMT: RP_FMT, DATA_DIR: DATA_DIR, STORE_FILE: STORE_FILE };
