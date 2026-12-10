const fs=require('fs')
const t=fs.readFileSync('qc-mdt.js','utf8')
const lines=t.split(/\r?\n/)
const out=[]
lines.forEach((ln,i)=>{
  if(/[\u4e00-\u9fff]\?|\?[\u4e00-\u9fff]|\uFFFD/.test(ln)) out.push({n:i+1,t:ln})
})
fs.writeFileSync('_dmg_lines.json',JSON.stringify(out,null,1),'utf8')
console.log('damaged lines: '+out.length+'  total lines: '+lines.length)
let c=0; out.forEach(x=>{ c+=(x.t.match(/\?/g)||[]).length })
console.log('question marks: '+c)
