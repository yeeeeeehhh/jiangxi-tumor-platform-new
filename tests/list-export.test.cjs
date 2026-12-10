/* 病案首页导入列表「导出」悬浮下拉：菜单四项 + 源文件 / 脱敏文件 / JSON / 配置清单内容。
   不依赖浏览器：linkedom 提供 DOM，Blob/URL/toast 用桩捕获导出内容。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const SRC = path.join(__dirname, '..');
const { document } = parseHTML('<html><head></head><body></body></html>');

const toastLog = [];
const downloads = [];
const blobByUrl = new Map();
let blobSeq = 0;

const hisRecords = [
  {
    id: 1, checked: false, validation: '错误', duplicate: '无重卡', uploadType: 'HIS', name: '赵伟',
    idNo: '360102196509051234', sex: '男', birth: '1965-09-05', age: 58, site: '肺', pathology: '腺癌',
    icd10: '', diagnosisDate: '2024-05-16', reportDate: '2024-05-19', reportUnit: '测试机构', doctor: '王医生',
    outpatientNo: 'MZ240501', inpatientNo: 'ZY240088', uploadTime: '2024-06-12 09:18',
    fileName: 'HIS_20240612.xlsx', rowNo: 8, error: 'ICD10 编号为空；发病部位与亚部位未能匹配'
  },
  {
    id: 2, checked: false, validation: '通过', duplicate: '无重卡', uploadType: 'HIS', name: '王建国',
    idNo: '360121196811301234', sex: '男', birth: '1968-11-30', age: 56, site: '肺', pathology: '鳞状细胞癌',
    icd10: 'C34.9', diagnosisDate: '2024-05-20', reportDate: '2024-05-21', reportUnit: '测试机构', doctor: '李医生',
    outpatientNo: 'MZ240622', inpatientNo: 'ZY240103', uploadTime: '2024-06-12 09:18',
    fileName: 'HIS_20240612.xlsx', rowNo: 9, error: ''
  },
  {
    id: 3, checked: false, validation: '警告', duplicate: '疑似重卡', uploadType: 'HIS', name: '李娜',
    idNo: '360104198207221234', sex: '女', birth: '1982-07-22', age: 42, site: '乳腺', pathology: '导管癌',
    icd10: 'C50.9', diagnosisDate: '2024-04-18', reportDate: '2024-05-30', reportUnit: '测试机构', doctor: '张医生',
    outpatientNo: 'MZ240734', inpatientNo: 'ZY240219', uploadTime: '2024-06-12 09:18',
    fileName: 'HIS_20240612.xlsx', rowNo: 10, error: '诊断依据与病理结果不一致，建议复核'
  }
];

let hisFilters = {
  validation: '全部', duplicate: '全部', errorReason: '全部', submitState: '全部',
  dateType: '确诊日期', dateStart: '', keyword: ''
};

const sandbox = {
  document,
  console,
  setTimeout,
  hisRecords,
  get hisFilters() { return hisFilters; },
  getVisibleHisRecords: () => hisRecords.slice(),
  hisSubmitState: r => (r && r.submitState === '已提交' ? '已提交' : '未提交'),
  scoreHis: r => ({ score: r.validation === '错误' ? 56 : r.validation === '通过' ? 100 : 79 }),
  toast: (msg, type) => toastLog.push([msg, type]),
  Blob: class { constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; } },
  URL: {
    createObjectURL: blob => { const url = 'blob:stub-' + ++blobSeq; blobByUrl.set(url, blob); return url; },
    revokeObjectURL() {}
  }
};
const context = vm.createContext(sandbox);
sandbox.window = sandbox;

const realCreate = document.createElement.bind(document);
document.createElement = tag => {
  const el = realCreate(tag);
  if (tag === 'a') {
    el.click = () => {
      const blob = blobByUrl.get(el.href);
      downloads.push({ name: decodeURIComponent(el.download || ''), text: blob ? String(blob.parts.join('')) : '', mime: blob && blob.type });
    };
  }
  return el;
};

vm.runInContext(fs.readFileSync(path.join(SRC, 'list-export.js'), 'utf8'), context);

/* ---------- 1. 下拉结构 ---------- */
const html = sandbox.lexExportButtonHtml();
assert.match(html, /class="lex-export"/, '应渲染 .lex-export 容器');
assert.match(html, /class="lex-export-menu" role="menu"/, '应有下拉菜单');
const items = html.match(/class="lex-export-item"/g) || [];
assert.equal(items.length, 4, '下拉应恰好四项');
for (const label of ['导出源文件', '导出脱敏文件', '导出JSON', '导出配置清单']) {
  assert.ok(html.includes(label), '缺少「' + label + '」');
}
assert.match(html, /hisExportSource\(\)/, '点按钮默认导出源文件');

/* 悬浮展开依赖 CSS */
const styleText = Array.from(document.head.querySelectorAll('style')).map(s => s.textContent).join('\n');
assert.match(styleText, /\.lex-export-menu\{[^}]*display:none/, '菜单默认隐藏');
assert.match(styleText, /\.lex-export:hover \.lex-export-menu,\.lex-export:focus-within \.lex-export-menu\{display:block\}/, '悬浮/focus-within 应展开');
assert.match(styleText, /\.lex-export-menu:before\{[^}]*top:-9px/, '应有 9px 透明搭桥');

/* ---------- 2. 源文件 ---------- */
sandbox.hisExportSource();
assert.equal(downloads.length, 1);
const src = downloads[0];
assert.match(src.name, /^病案首页导入源文件_\d{8}\.csv$/);
assert.ok(src.text.startsWith('\uFEFF'), 'CSV 应带 BOM');
assert.match(src.mime, /text\/csv/);
const srcLines = src.text.replace(/^\uFEFF/, '').split('\r\n');
assert.equal(srcLines.length, hisRecords.length + 1, '行数应与筛选结果一致');
assert.equal(srcLines[0].split(',').length, 24, '表头 24 列');
assert.ok(src.text.includes('360102196509051234'), '源文件应含完整身份证');
assert.ok(src.text.includes('赵伟'), '源文件应含完整姓名');
assert.ok(src.text.includes('ICD10 编号为空；发病部位与亚部位未能匹配'), '含中文分号的原因原样输出，不加引号');
assert.equal(toastLog.pop()[0], '已导出源文件，共 3 条（含完整身份证号码，请妥善保管）');

/* ---------- 3. 脱敏文件 ---------- */
sandbox.hisExportMasked();
const masked = downloads[1];
assert.match(masked.name, /^病案首页导入脱敏文件_\d{8}\.csv$/);
assert.ok(!masked.text.includes('360102196509051234'), '脱敏文件不得含完整身份证');
assert.ok(masked.text.includes('360102********1234'), '身份证保留前 6 后 4');
assert.ok(masked.text.includes('赵**'), '姓名保留姓氏 + **');
assert.ok(!masked.text.includes('赵伟'), '脱敏文件不得含完整姓名');
assert.match(toastLog.pop()[0], /^已导出脱敏文件，共 3 条（姓名、身份证号码已脱敏）$/);

/* ---------- 4. JSON ---------- */
sandbox.hisExportJson();
const json = downloads[2];
assert.match(json.name, /^病案首页导入_\d{8}\.json$/);
assert.match(json.mime, /application\/json/);
const payload = JSON.parse(json.text);
assert.equal(payload.条数, 3);
assert.equal(payload.records.length, 3);
assert.equal(payload.字段.length, 24);
assert.equal(payload.字段[0], '行号');
assert.match(payload.数据范围, /病案首页导入/);
assert.equal(payload.records[0].质量分, 56, '错误记录应为 56 分');
assert.equal(payload.records[1].质量分, 100);
assert.equal(payload.records[0].身份证号码, '360102196509051234', 'JSON 为原值');
assert.equal(payload.records[0].提交状态, '未提交');
assert.match(toastLog.pop()[0], /^已导出 JSON，共 3 条（含完整身份证号码，请妥善保管）$/);

/* ---------- 5. 配置清单 ---------- */
hisFilters = { ...hisFilters, validation: '全部', dateType: '确诊日期', keyword: '' };
sandbox.hisExportConfig();
const cfg = downloads[3];
assert.match(cfg.name, /^病案首页导入配置清单_\d{8}\.csv$/);
const cfgText = cfg.text.replace(/^\uFEFF/, '');
for (const section of ['【病案首页导入导出配置清单】', '【字段口径】', '【来源文件明细】']) {
  assert.ok(cfgText.includes(section), '缺少分区：' + section);
}
assert.ok(cfgText.includes('命中条数,3'), '命中条数应与筛选一致');
assert.ok(cfgText.includes('校验状态分布,错误 1 条；通过 1 条；警告 1 条'), '应统计校验状态分布');
assert.ok(cfgText.includes('疑似重卡条数,1'), '应统计疑似重卡');
assert.ok(cfgText.includes('ICD10 已填条数,2 / 3'), '应统计 ICD10 填写率');
assert.ok(cfgText.includes('HIS_20240612.xlsx'), '来源文件明细应列出文件名');
assert.match(toastLog.pop()[0], /^已导出配置清单（含筛选条件、字段口径与 \d+ 个来源文件）$/);

/* ---------- 6. 筛选条件写进清单 ---------- */
hisFilters = { ...hisFilters, validation: '警告', keyword: '李娜', dateStart: '2024-04-18' };
sandbox.hisExportConfig();
const cfg2 = downloads[4].text.replace(/^\uFEFF/, '');
assert.ok(cfg2.includes('校验状态,警告'), '应写入校验状态筛选');
assert.ok(cfg2.includes('检索内容,李娜'), '应写入检索关键字');
assert.ok(cfg2.includes('日期区间,2024-04-18（单日筛选）'), '应写入日期区间');
hisFilters = { ...hisFilters, validation: '全部', keyword: '', dateStart: '' };

/* ---------- 7. 空结果不导出 ---------- */
const before = downloads.length;
sandbox.getVisibleHisRecords = () => [];
sandbox.hisExportSource();
assert.equal(downloads.length, before, '空结果不应触发下载');
assert.equal(toastLog.pop()[1], 'error');

/* ---------- 8. 含逗号字段按 CSV 规则加引号 ---------- */
sandbox.getVisibleHisRecords = () => [{
  id: 99, validation: '警告', duplicate: '无重卡', uploadType: 'HIS', name: '测试,逗号', idNo: '360102196509059999',
  sex: '男', age: 58, site: '肺', pathology: '腺癌', icd10: 'C34.9', diagnosisDate: '2024-05-16',
  reportDate: '2024-05-19', reportUnit: '测试机构', doctor: '王医生', outpatientNo: 'MZ1', inpatientNo: 'ZY1',
  uploadTime: '2024-06-12 09:18', fileName: 'HIS_20240612.xlsx', rowNo: 8, error: '含"引号"与,逗号'
}];
sandbox.hisExportSource();
const quoting = downloads[downloads.length - 1].text;
assert.ok(quoting.includes('"测试,逗号"'), '含逗号字段应加引号');
assert.ok(quoting.includes('"含""引号""与,逗号"'), '引号应双写转义');

console.log('ALL PASS');
