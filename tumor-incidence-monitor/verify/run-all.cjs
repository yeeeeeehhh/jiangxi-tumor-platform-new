const path = require('path');
const child_process = require('child_process');

const files = ['acceptance.test.cjs', 'e2e.test.cjs', 'ui-contract.test.cjs'];
for (const file of files) {
  const full = path.join(__dirname, '..', 'tests', file);
  const result = child_process.spawnSync(process.execPath, [full], { stdio: 'inherit' });
  if (!result || result.status !== 0) {
    process.exit(1);
  }
}
console.log('ALL_PASS');
