/* 菜单覆盖审计：提取 app.html menuData 全部叶子 id，核对是否存在渲染注册
 * 运行：node audit-menu-coverage.cjs */
'use strict';
const fs = require('fs'), path = require('path');
const DIR = __dirname;
const html = fs.readFileSync(path.join(DIR, 'app.html'), 'utf8');

/* 1) 抽 menuData 段（从 const menuData 到 ]; 结束） */
const start = html.indexOf('const menuData');
const endMark = '\n];';
const end = html.indexOf(endMark, start);
if (start < 0 || end < 0) { console.error('menuData 段未找到'); process.exit(2); }
let src = html.slice(start, end + endMark.length);
src = src.replace(/calendly/g, '');
/* 去注释（块注释 + 行注释在数组里的 // 行） */
src = src.replace(/\/\*[\s\S]*?\*\//g, '');
src = src.replace(/^\s*\/\/.*$/gm, '');
/* 求值拿到树 */
let menuData;
try {
  menuData = new Function(src.replace('const menuData', 'var menuData') + '; return menuData;')();
} catch (e) { console.error('menuData 求值失败：' + e.message); process.exit(2); }

const leaves = [];
function walk(items) {
  items.forEach(it => {
    if (it.children && it.children.length) walk(it.children);
    else if (it.id) leaves.push({ id: it.id, label: it.label });
  });
}
walk(menuData);

/* 2) 收集所有 js 文件的渲染注册线索 */
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.js'));
const blob = files.map(f => fs.readFileSync(path.join(DIR, f), 'utf8')).join('\n');

/* 3) 逐个 id 判定覆盖 */
function covered(id) {
  const q = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pats = [
    new RegExp("'" + q + "'"),
    new RegExp('"' + q + '"'),
    new RegExp('\\|' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\|'), // 数组登记 |x|
    new RegExp(q + '\\s*:'),                                               // 对象键
  ];
  return pats.some(p => p.test(blob));
}

const missing = leaves.filter(l => !covered(l.id));
console.log('叶子菜单总数：' + leaves.length);
console.log('有渲染注册：' + (leaves.length - missing.length));
console.log('无任何注册：' + missing.length);
if (missing.length) {
  console.log('\n—— 无注册的菜单 ——');
  missing.forEach(m => console.log('  ' + m.id + '  ' + m.label));
}
