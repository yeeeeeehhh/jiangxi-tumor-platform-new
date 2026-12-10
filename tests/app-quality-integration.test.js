/* 渲染接入自测：从 app.html 抽取改动的三个函数，用桩函数验证渲染输出含质量分
   运行：node tests/app-quality-integration.test.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
const qsSrc = fs.readFileSync(path.join(__dirname, '..', 'quality-score.js'), 'utf8');

/* 从 app.html 抽取顶层函数源码：起点是该函数声明，终点是下一处行首 "function " */
function extract(name) {
  const start = html.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('未找到函数 ' + name);
  const rest = html.slice(start + 10);
  const next = rest.search(/\nfunction\s+[A-Za-z_$]/);
  if (next < 0) throw new Error('函数未闭合 ' + name);
  return html.slice(start, start + 10 + next);
}

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' → ' + extra : '')); }
}

/* --- 桩环境 --- */
const sandbox = {
  window: {},
  document: {
    createElement: () => ({ set textContent(v) {}, style: {}, classList: { add() {}, toggle() {} } }),
    head: { appendChild() {} },
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener() {}
  },
  console, Date, Math, String, Number, parseInt, RegExp, JSON, Array, Object, isNaN
};
sandbox.window.dictQualitySingle = { scoreLine: 80, lateDays: 30, deduct: 5 };
vm.createContext(sandbox);
vm.runInContext(qsSrc, sandbox);
/* quality-score.js 把 API 挂在 window 上，vm 里 window 是普通对象：并入全局以便 typeof 能取到 */
Object.assign(sandbox, sandbox.window);

/* 页面里的辅助函数桩 */
const helpers = `
function validationBadge(v){return '<span class="badge">'+v+'</span>'}
function duplicateBadge(v){return '<span class="badge">'+v+'</span>'}
function hisSubmitBadge(r){return '<span class="badge">'+((r&&r.submitState)||'未提交')+'</span>'}
function requiredMark(){return '<span class="required">*</span>'}
function renderEntryStepOne(){return '<section>step1</section>'}
function renderEntryStepTwo(){return '<section>step2</section>'}
function renderEntryStepThree(){return '<section>step3</section>'}
function openOcrDialog(){}
`;
vm.runInContext(helpers, sandbox);

const row = {
  id: 3, checked: false, validation: '警告', duplicate: '无重卡', uploadType: 'HIS', name: '李娜',
  idNo: '360104198207221234', sex: '女', birth: '1982-07-22', age: 42, household: '江西省/南昌市/青云谱区/三家店街道',
  site: '乳腺', pathology: '导管癌', icd10: 'C50.9', diagnosisDate: '2024-04-18', reportDate: '2024-05-30',
  reportUnit: '测试机构', uploadTime: '2024-06-12 09:18'
};

console.log('== 列表页质量分列 ==');
vm.runInContext(extract('renderHisTable'), sandbox);
const tableHtml = vm.runInContext('renderHisTable([row])', Object.assign(sandbox, { row }));
ok('表头含「质量分」', tableHtml.includes('<th>质量分</th>'));
ok('表头顺序：校验状态 → 质量分 → 重卡状态',
  tableHtml.indexOf('<th>校验状态</th>') < tableHtml.indexOf('<th>质量分</th>') &&
  tableHtml.indexOf('<th>质量分</th>') < tableHtml.indexOf('<th>重卡状态</th>'));
ok('单元格渲染出分数', /qs-cell[^>]*>\d{1,3}</.test(tableHtml), (tableHtml.match(/qs-cell[\s\S]{0,80}/)||[''])[0]);
ok('单元格只显示分数（无等级字样）', !/良|优|差|阻断/.test(tableHtml.match(/qs-cell[^<]*<[^>]*>([^<]*)</)?.[1] || tableHtml));
ok('致命行分数落在 0–59', (function(){
  const fatalRow = Object.assign({}, row, { id: 1, name: '赵伟', icd10: '', validation: '错误' });
  sandbox.fatalRow = fatalRow;
  const out = vm.runInContext('renderHisTable([fatalRow])', sandbox);
  const m = out.match(/qs-cell[^>]*>(\d+)</);
  return m && +m[1] <= 59;
})());

console.log('== 编辑表单质量分横幅 ==');
vm.runInContext(extract('renderEntrySharedNote'), sandbox);
vm.runInContext(extract('renderCardEntryForm'), sandbox);
const formHtml = vm.runInContext('renderCardEntryForm()', Object.assign(sandbox, {
  window: Object.assign(sandbox.window, { editCardId: 'HIS-3', editCardData: row, editCardErrors: [] }),
  entryFlowPicked: false
}));
ok('编辑态出现质量分横幅', formHtml.includes('qs-banner'));
ok('横幅显示分数', /qs-score-num[^>]*>\d{1,3}</.test(formHtml));
ok('横幅列出问题条目', formHtml.includes('qs-issue-list') && formHtml.includes('C13'));
ok('横幅不含等级字样', !/优|良|中|差|阻断/.test(formHtml.split('qs-banner')[1].split('</div>')[0] || ''));

const newForm = vm.runInContext('renderCardEntryForm()', Object.assign(sandbox, {
  window: Object.assign(sandbox.window, { editCardId: null, editCardData: null, editCardErrors: [] }),
  entryFlowPicked: false
}));
ok('新增态不出现横幅', !newForm.includes('qs-banner'));

console.log('== 备注或专家干预记录（三板块共享） ==');
ok('组件标题为「备注或专家干预记录」', newForm.includes('备注或专家干预记录'));
ok('只有一处 entry-remark（单实例共享）', (newForm.match(/id="entry-remark"/g) || []).length === 1);
ok('组件不在三个 entry-section 内部', /<section class="entry-shared-note" id="entry-shared-note">/.test(newForm));
ok('组件排在三个板块之后', newForm.lastIndexOf('entry-shared-note') > newForm.lastIndexOf('entry-followup'));

console.log('== 上传门禁 ==');
ok('app.html 含质量门禁代码', html.includes('质量门禁') && html.includes('qualityGate(r)'));
ok('biParseFile 落库前逐条评分', /parsed\.forEach\(function\(r\)\{scoreHis\(r\)\}\)/.test(html));
ok('上传成功提示按 allowed 计数', html.includes("'上传成功 '+allowed.length"));
ok('质量分不达标提示', html.includes('质量分不达标，无法上传'));

console.log('== 脚本挂载 ==');
ok('quality-score.js 在 app.html 中引入', html.includes('<script src="quality-score.js'));
ok('引入位置早于 modules.js', html.indexOf('quality-score.js') < html.indexOf('src="modules.js"'));

console.log(`\n${fail === 0 ? 'ALL_PASS' : 'HAS_FAIL'}  pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);






