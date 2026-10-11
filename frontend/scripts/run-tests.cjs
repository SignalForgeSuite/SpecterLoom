const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const frontendDirectory = path.resolve(__dirname, '..');
const testBuildDirectory = path.join(frontendDirectory, '.test-build');
const tscEntryPoint = path.join(frontendDirectory, 'node_modules', 'typescript', 'bin', 'tsc');

fs.rmSync(testBuildDirectory, { recursive: true, force: true });

const compileResult = spawnSync(
  process.execPath,
  [tscEntryPoint, '-p', 'tsconfig.test.json'],
  { cwd: frontendDirectory, stdio: 'inherit' },
);

if (compileResult.error) {
  throw compileResult.error;
}

if (compileResult.status !== 0) {
  process.exit(compileResult.status ?? 1);
}

fs.writeFileSync(
  path.join(testBuildDirectory, 'package.json'),
  JSON.stringify({ type: 'commonjs' }),
  'utf8',
);

const testResult = spawnSync(
  process.execPath,
  ['--test', 'tests/*.test.cjs'],
  { cwd: frontendDirectory, stdio: 'inherit' },
);

if (testResult.error) {
  throw testResult.error;
}

process.exit(testResult.status ?? 1);
