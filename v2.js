const fs=require('fs')
const t=fs.readFileSync('course-qc-data.js','utf8')
const i=t.indexOf('/* ==================== 关联索引操作')
console.log(t.slice(i-700, i+60))
