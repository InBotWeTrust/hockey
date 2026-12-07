import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, relative, resolve } from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, '..');
const dailyScreenTest = 'src/screens/DailyScreen.test.tsx';
const isolatedSuiteTests = [
  // The real constructor scans goal situations in timer-driven CPU batches.
  // Run it without competing with the parallel component test workers.
  'src/screens/MarksmanshipConstructorScreen.test.tsx',
  'src/chat/test/ChatRoomScreen.test.tsx',
  'src/screens/ProfileSettingsScreen.test.tsx',
  'src/tournament/TournamentAdmin.test.tsx',
];

// Node's test runner and Vitest must each collect only their own suites.
const nodeTests = readdirSync(here, { recursive: true })
  .filter(name => /\.(?:test|node-test)\.mjs$/.test(name))
  .filter(name => /from ['"]node:test['"]/.test(readFileSync(resolve(here, name), 'utf8')))
  .map(name => relative(packageRoot, resolve(here, name)));
console.log('\n[web test] Node script contracts');
const nodeResult = spawnSync(process.execPath, ['--test', ...nodeTests], {
  cwd: packageRoot, stdio: 'inherit', env: process.env,
});
if (nodeResult.status !== 0) process.exit(nodeResult.status ?? 1);

function runVitest(label, args) {
  console.log(`\n[web test] ${label}`);
  const result = spawnSync('pnpm', ['exec', 'vitest', ...args], {
    cwd: packageRoot,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

runVitest('all files except isolated suites', [
  'run',
  '--exclude',
  `{${dailyScreenTest},${isolatedSuiteTests.join(',')},${nodeTests.join(',')}}`,
]);

for (const testFile of isolatedSuiteTests) {
  runVitest(testFile, ['run', testFile]);
}

// Keep the suite isolated while letting Vitest collect every parameterized case.
runVitest(dailyScreenTest, ['run', dailyScreenTest]);
