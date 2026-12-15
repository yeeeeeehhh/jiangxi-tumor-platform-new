/* 「关联报告」侧拉抽屉：按钮注入、编号格式校验、缺失预警、一致性核对、住院号查询、清除与提交拦截。
   不依赖浏览器：linkedom 提供 DOM，toast / showConfirm 用桩。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const SRC = path.join(__dirname, '..');
const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div><div id="toastContainer"></div></body></html>');

const toastLog = [];
const confirmLog = [];
let confirmAuto = true;

const sandbox = {
  document,
  console,
  setTimeout,
  reportCardListData: [
    { id: 'JX-2026-000091', name: '张伟', inpatientNo: 'ZY240088', reportUnit: '江西省肿瘤医院' },
    { id: 'JX-2026-000092', name: '李娜', inpatientNo: 'ZY240103', reportUnit: '南昌大学第一附属医院' }
  ],
  editCardId: 'JX-2026-000091',
  editCardData: { name: '张伟', inpatientNo: 'ZY240088', reportUnit: '江西省肿瘤医院' },
  cardListEdit() {},
  entryControlOf: () => null,
  toast: (msg, type) => toastLog.push([msg, type]),
  showConfirm: (title, message, onConfirm) => {
    confirmLog.push({ title, message });
    if (confirmAuto) onConfirm();
  }
};
const context = vm.createContext(sandbox);
sandbox.window = sandbox;

vm.runInContext(fs.readFileSync(path.join(SRC, 'report-linkage.js'), 'utf8'), context);

const drawer = () => document.getElementById('rlxMask');
const notice = () => {
  const el = document.querySelector('.rlx-notice');
  return el ? el.textContent : '';
};
const rowCount = () => document.querySelectorAll('.rlx-body .rlx-tbl tbody tr').length;
const chipText = i => document.querySelectorAll('.rlx-chip')[i].textContent;
/* linkedom 里改 select.value 不联动 selected，这里显式选中，贴近真实浏览器行为 */
const pickType = value => {
  const sel = document.getElementById('rlxType');
  sel.value = value;
  Array.from(sel.options).forEach(o => { o.selected = o.value === value; });
};
/* 直接按参数关联（linkedom 的 select 不联动，走显式参数更贴近真实调用） */
const submitLink = (type, no, source) => sandbox.rlxAdd(type, no, source);

/* ---------- 1. 按钮注入 ---------- */
const btnEdit = sandbox.rlxButtonHtml(true);
assert.match(btnEdit, /rlx-open-btn/, '应输出悬浮按钮');
assert.match(btnEdit, /关联报告/, '按钮文案应为「关联报告」');
assert.match(btnEdit, /rlxOpen\('list'\)/, '点击应打开抽屉');
assert.ok(!/is-top/.test(btnEdit), '编辑态要避开 OCR 按钮，不应使用 is-top');
assert.match(sandbox.rlxButtonHtml(false), /rlx-open-btn is-top/, '新建态无 OCR 按钮，应居中');

/* ---------- 2. 打开抽屉：当前病案信息 + 种子关联 ---------- */
sandbox.rlxOpen('list');
assert.ok(drawer(), '抽屉应挂载到 body');
assert.equal(chipText(0), 'JX-2026-000091');
assert.equal(chipText(1), '张伟');
assert.match(chipText(2), /ZY240088/);
const seedRows = rowCount();
assert.ok(seedRows >= 3, '第一张卡种子应含病理 + 检验 + 影像，实际 ' + seedRows);
assert.match(document.body.innerHTML, /rlx-drawer/, '应渲染侧拉面板');

/* ---------- 3. 格式校验：种子里留了缺流水号的检验编号 ---------- */
sandbox.rlxValidateAll();
assert.match(notice(), /格式异常/, '应报出格式异常');
assert.match(notice(), /JY20240510/, '应点名异常编号');
assert.ok(document.body.innerHTML.includes('格式异常'), '单元格应有格式异常标记');
assert.ok(document.body.innerHTML.includes('应为 JY+12 位数字'), '应给出可读的规范说明');

/* ---------- 4. 关联合法编号 ---------- */
submitLink('影像', 'YX202406120007', 'PACS');
assert.match(notice(), /已关联影像报告 YX202406120007，编号符合院内命名规范/);
assert.equal(rowCount(), seedRows + 1);

/* ---------- 4b. 新增「检查报告」类型：JC 前缀，可关联、格式校验生效 ---------- */
sandbox.rlxToggleForm(true);
assert.match(document.getElementById('rlxType').textContent, /检查报告/, '类型下拉应含「检查报告」');
assert.equal(document.getElementById('rlxSource'), null, '来源系统下拉已按需求移除');
sandbox.rlxToggleForm(false);
/* 不传来源时按报告类型取默认系统：检查 → RIS */
submitLink('检查', 'JC202406120011');
assert.match(notice(), /已关联检查报告 JC202406120011，编号符合院内命名规范/);
assert.equal(rowCount(), seedRows + 2, '检查报告应新增一行');
assert.equal(sandbox.RLX_LINKS['JX-2026-000091'].slice(-1)[0].source, 'RIS', '检查报告默认来源应为 RIS');
submitLink('检查', 'JC20240612');
assert.match(notice(), /格式异常/, '检查报告也要走格式校验');
assert.match(notice(), /JC\+12 位数字/, '异常提示应点名 JC 前缀');

/* ---------- 5. 重复关联被拦 ---------- */
submitLink('影像', 'YX202406120007');
assert.match(notice(), /已关联到当前病案，无需重复绑定/);
assert.equal(rowCount(), seedRows + 3, '重复关联不应新增行');

/* ---------- 6. 空编号被拦 ---------- */
submitLink('检验', '   ');
assert.match(notice(), /请填写报告编号/);
assert.equal(rowCount(), seedRows + 3);

/* ---------- 7. 补录一条格式异常的编号：仍写入但给出提示 ---------- */
submitLink('检验', 'JY20240611');
assert.match(notice(), /格式异常/, '格式异常应提示但不阻断补录');
assert.equal(rowCount(), seedRows + 4);

/* ---------- 8. 清除关联：走确认弹窗，撤销后行数减少 ---------- */
const removeId = sandbox.RLX_LINKS['JX-2026-000091'][0].id;
sandbox.rlxRemove(removeId);
assert.equal(confirmLog.length, 1, '清除应弹确认框');
assert.match(confirmLog[0].message, /解除本卡的关联索引/, '确认文案应说明影响面');
assert.equal(rowCount(), seedRows + 3, '确认后应少一行');
assert.match(notice(), /已清除/);
assert.equal(sandbox.RLX_LINKS['JX-2026-000091'][0].voided, true, '应标记为作废而非物理删除');

/* ---------- 9. 取消清除则不生效 ---------- */
confirmAuto = false;
const keep = rowCount();
sandbox.rlxRemove(sandbox.RLX_LINKS['JX-2026-000091'][1].id);
confirmAuto = true;
assert.equal(rowCount(), keep, '取消确认不应改变行数');
assert.ok(!sandbox.RLX_LINKS['JX-2026-000091'][1].voided, '取消后不应标记作废');

/* ---------- 10. 缺失预警：只针对当前这张卡，且就地显示预警条 ---------- */
sandbox.rlxCheckMissing();
assert.match(notice(), /本卡（JX-2026-000091）存在报告缺失/, '预警只针对当前卡');
assert.doesNotMatch(notice(), /个病案存在报告缺失/, '不再统计整个列表的病案数');
assert.match(notice(), /病理/, '第七步清掉病理后应列入关键缺失');
assert.ok(!document.body.innerHTML.includes('缺病理报告（关键）'), '不再渲染跨病案的预警清单表');
assert.ok(document.body.innerHTML.includes('rlx-notice warn'), '预警条应就地渲染在本卡视图');

/* ---------- 10a. 预警条常显：四类齐全时给绿色「无缺失」条，不再整条消失 ---------- */
sandbox.RLX_LINKS['JX-2026-000092'] = [
  { id: 'T-BL', type: '病理', no: 'BL202406120001', source: 'HIS', sysNo: '', boundAt: '2024-06-12 09:00', operator: '当前用户' },
  { id: 'T-JY', type: '检验', no: 'JY202406120002', source: 'LIS', sysNo: '', boundAt: '2024-06-12 09:01', operator: '当前用户' },
  { id: 'T-YX', type: '影像', no: 'YX202406120003', source: 'PACS', sysNo: '', boundAt: '2024-06-12 09:02', operator: '当前用户' },
  { id: 'T-JC', type: '检查', no: 'JC202406120004', source: 'RIS', sysNo: '', boundAt: '2024-06-12 09:03', operator: '当前用户' }
];
sandbox.editCardId = 'JX-2026-000092';
sandbox.editCardData = { name: '李娜', inpatientNo: 'ZY240103', reportUnit: '南昌大学第一附属医院' };
sandbox.rlxOpen('list');
const okBanner = document.querySelector('.rlx-body .rlx-notice');
assert.ok(okBanner, '四类齐全时预警条仍要显示');
assert.match(okBanner.className, /rlx-notice ok/, '无缺失时应为绿色提示条');
assert.match(okBanner.textContent, /均已关联，无缺失/, '文案应说明已齐全');
sandbox.editCardId = 'JX-2026-000091';
sandbox.editCardData = { name: '张伟', inpatientNo: 'ZY240088', reportUnit: '江西省肿瘤医院' };
sandbox.rlxSetView('list');

/* ---------- 10b. 工具栏整排已按需求移除；右上「校验格式 / 核对一致性」也在其列 ---------- */
assert.equal(document.querySelector('.rlx-tools'), null, '工具栏不应再渲染');
assert.ok(!document.body.innerHTML.includes('已关联报告</button>'), '「已关联报告」按钮应移除');
assert.ok(!document.body.innerHTML.includes('缺失预警</button>'), '「缺失预警」按钮应移除');
assert.ok(!document.getElementById('rlxInpatient'), '住院号查询输入框应移除');
assert.ok(!document.body.innerHTML.includes('校验格式'), '不应有「校验格式」按钮');
assert.ok(!document.body.innerHTML.includes('核对一致性'), '不应有「核对一致性」按钮');
assert.ok(document.body.innerHTML.includes('rlx-notice warn'), '本卡缺失预警条仍应就地显示');

/* ---------- 10c. 表格「操作人」「来源系统」列已按需求移除 ---------- */
assert.ok(!document.body.innerHTML.includes('<th>操作人</th>'), '表头不应再有「操作人」列');
assert.ok(!document.body.innerHTML.includes('<th>来源系统</th>'), '表头不应再有「来源系统」列');
assert.ok(!document.body.innerHTML.includes('当前用户</td>'), '单元格不应再渲染操作人');
const headCells = Array.from(document.querySelectorAll('.rlx-tbl thead th')).map(th => th.textContent);
assert.deepEqual(headCells, ['类型', '报告编号', '格式校验', '系统一致性', '关联时间', '操作'], '列应为 6 列');

/* ---------- 10d. 补录按钮：默认收起，点开出现编号输入；标题行文案已移除 ---------- */
assert.equal(document.getElementById('rlxNo'), null, '补录区默认收起');
assert.ok(!document.body.innerHTML.includes('关联病理 / 检验 / 影像报告编号'), '常驻的标题行文字应移除');
assert.ok(document.body.innerHTML.includes('+ 补录'), '仍应保留「+ 补录」按钮');
sandbox.rlxToggleForm(true);
assert.ok(document.getElementById('rlxNo'), '点补录后应出现报告编号输入框');
assert.ok(document.body.innerHTML.includes('收起补录'), '展开后按钮文案应变');
sandbox.rlxToggleForm(false);
assert.equal(document.getElementById('rlxNo'), null, '收起后补录区消失');

/* ---------- 10d. 补上影像后预警只剩病理，预警条随缺失变化 ---------- */
submitLink('影像', 'YX202406120088', 'PACS');
sandbox.rlxCheckMissing();
assert.match(notice(), /存在报告缺失：病理/, '影像补齐后只应剩病理缺失');
assert.doesNotMatch(notice(), /影像/, '已补齐的影像不应再出现在预警里');
assert.ok(document.body.innerHTML.includes('缺失 1 类报告'), '预警条应按本卡缺失数量渲染');

/* ---------- 10e. 检查报告也纳入本卡缺失预警（非关键，不拦截提交） ---------- */
sandbox.RLX_LINKS['JX-2026-000092'] = sandbox.RLX_LINKS['JX-2026-000092'].filter(l => l.type !== '检查');
sandbox.editCardId = 'JX-2026-000092';
sandbox.editCardData = { name: '李娜', inpatientNo: 'ZY240103', reportUnit: '南昌大学第一附属医院' };
sandbox.rlxOpen('list');
sandbox.rlxCheckMissing();
assert.match(notice(), /检查/, '缺失预警应包含检查报告');
const warnBanners = document.querySelectorAll('.rlx-body .rlx-notice.warn');
const warn093 = warnBanners[warnBanners.length - 1].textContent;
assert.match(warn093, /检查报告（一般提示，不拦截提交）/, '检查报告属一般提示');
sandbox.editCardId = 'JX-2026-000091';
sandbox.editCardData = { name: '张伟', inpatientNo: 'ZY240088', reportUnit: '江西省肿瘤医院' };
sandbox.rlxSetView('list');
sandbox.rlxCrossCheck();
assert.match(notice(), /条编号与系统记录不一致/);
assert.ok(rowCount() >= 1, '应列出不匹配记录');
assert.ok(document.body.innerHTML.includes('病案首页编号'), '应给出两列编号对比');
assert.ok(document.body.innerHTML.includes('系统记录编号'));

/* ---------- 12. 按住院号查询（函数保留，入口已随工具栏移除） ---------- */
sandbox.rlxSetView('list');
sandbox.rlxQueryByInpatient('ZY240088');
assert.match(notice(), /住院号 ZY240088 对应 JX-2026-000091/);
sandbox.rlxQueryByInpatient('ZZZ999');
assert.match(notice(), /未找到住院号/);
sandbox.rlxQueryByInpatient('');
assert.match(notice(), /请输入住院号/);

/* ---------- 13. 完成关联：关键报告缺失时拦截 ---------- */
sandbox.rlxSetView('list');
toastLog.length = 0;
sandbox.rlxConfirm();
assert.match(notice(), /关键报告未关联：病理报告/, '病理缺失应拦截提交');
assert.match(notice(), /请先补录对应编号后再完成关联/, '应给出明确下一步');
assert.equal(toastLog.length, 0, '被拦截时不应提示保存成功');
assert.ok(drawer(), '被拦截时抽屉不应关闭');

/* 补齐病理后放行 */
submitLink('病理', 'BL202406120009');
sandbox.rlxConfirm();
assert.equal(toastLog.length, 1, '补齐后应允许保存');
assert.match(toastLog[0][0], /已保存 \d+ 条报告关联（JX-2026-000091）/);
assert.equal(drawer(), null, '保存成功后抽屉应关闭');

/* ---------- 14. 关闭 / 遮罩点击 ---------- */
sandbox.rlxOpen('list');
assert.ok(drawer());
sandbox.rlxClose();
assert.equal(drawer(), null);

/* ---------- 15. 未保存草稿态也能打开 ---------- */
sandbox.editCardId = null;
sandbox.rlxOpen('list');
assert.equal(chipText(0), '未保存草稿', '新建态应使用草稿标识');
assert.ok(drawer());
sandbox.rlxClose();

console.log('ALL PASS');
