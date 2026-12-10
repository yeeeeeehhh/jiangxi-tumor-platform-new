const fs=require('fs')
const t=fs.readFileSync('qc-mdt.js','utf8')  // 当前(误码后被反转过)
const g=new TextDecoder('gbk').decode(fs.readFileSync('qc-mdt.js'))
for(const [n,x] of [['utf8',t],['gbk',g]]){
  console.log('== '+n+' len='+x.length)
  console.log('  sample: '+JSON.stringify(x.slice(x.indexOf('AXIS_LABEL'), x.indexOf('AXIS_LABEL')+70)))
}
