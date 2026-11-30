/**
 * Runs the suite twice more on main. A test that passes in one run and fails in another is flaky:
 * it is written to the job summary and fails this step, so someone quarantines it in the tracking issue.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const results = new Map();
for (let run = 1; run <= 2; run += 1) {
  const file = `flaky-${run}.json`;
  spawnSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${file}`], {
    stdio: 'ignore',
  });
  if (!existsSync(file)) throw new Error('The test run produced no report');
  for (const suite of JSON.parse(readFileSync(file, 'utf8')).testResults) {
    for (const test of suite.assertionResults) {
      const key = `${suite.name.split('/vetos/').pop()} > ${test.fullName}`;
      results.set(key, new Set([...(results.get(key) ?? []), test.status]));
    }
  }
}
const flaky = [...results].filter(([, s]) => s.has('passed') && s.has('failed')).map(([k]) => k);
const lines = flaky.length
  ? ['### Flaky tests', ...flaky.map((f) => `- ${f}`)]
  : ['No flaky tests found.'];
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
process.exit(flaky.length ? 1 : 0);
