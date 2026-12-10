const fs=require('fs')
const t=fs.readFileSync('course-qc-data.js','utf8')
const i=t.indexOf('function reconcile(c, opt)')
console.log(t.slice(i-1200, i+1600))
