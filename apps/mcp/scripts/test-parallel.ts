// Runs the tests in shards side by side on this machine: npm run test:parallel [-w @fitwell/mcp] -- [shards] [vitest options]
// The same split CI uses (vitest --shard=i/n over the files by how long they take, tests/support/durationSequencer.ts), but all the shards on one
// computer. Each shard is a vitest process with its own workers (maxWorkers in vitest.config.ts), and every browser test file starts its own Chromium,
// so the shards are not meant to be more than the computer has cores for: the default is 2 shards of 2 workers (4 Chromiums on 8 cores). Measured on 8 cores:
// one process of 3 workers 835 s; 2 shards of 3 workers 471 s with 4 timing tests failing; 2 shards of 2 workers 470 s. Too many starves the timing-sensitive tests.
//
// Prints each shard's own summary (and its failures) when it is done, then one line; the exit code is non-zero if any shard failed.
import { execFileSync, spawn } from 'node:child_process';

const args = process.argv.slice(2);
const first = Number(args[0]);
const shards = Number.isInteger(first) && first >= 1 ? first : 2;
const given = Number.isInteger(first) && first >= 1 ? args.slice(1) : args;
// 2 workers a shard unless told otherwise: measured as fast as 3 (the shards, not the workers, are what shortens the run) and it flakes less.
const passThrough = given.some((a) => a.startsWith('--maxWorkers')) ? given : [...given, '--maxWorkers=2'];
if (shards > 4) {
  console.error('At most 4 shards: each runs its own browsers, and more than that starves the tests that depend on timing. (CI uses 4 runners.)');
  process.exit(2);
}

// The browser tests drive the built views: built once, before the shards start.
execFileSync('npm', ['run', 'build:ui'], { stdio: 'inherit' });

const started = Date.now();
const run = (index: number) =>
  new Promise<{ index: number; code: number; output: string }>((resolve) => {
    const child = spawn('npx', ['vitest', 'run', `--shard=${index}/${shards}`, ...passThrough], { env: { ...process.env, FORCE_COLOR: '0' } });
    let output = '';
    child.stdout.on('data', (b: Buffer) => (output += b.toString()));
    child.stderr.on('data', (b: Buffer) => (output += b.toString()));
    child.on('close', (code) => resolve({ index, code: code ?? 1, output }));
  });

const results = await Promise.all(Array.from({ length: shards }, (_, i) => run(i + 1)));
for (const r of results) {
  const lines = r.output.split('\n');
  const interesting = lines.filter((l) => /×|FAIL|AssertionError|Error:|Test Files|Tests |Duration/.test(l));
  console.log(`\n--- shard ${r.index}/${shards}: ${r.code === 0 ? 'passed' : 'FAILED'} ---`);
  console.log((interesting.length ? interesting : lines.slice(-15)).join('\n'));
}
const seconds = Math.round((Date.now() - started) / 1000);
const failed = results.filter((r) => r.code !== 0).map((r) => r.index);
console.log(`\n${failed.length ? `Shards ${failed.join(', ')} failed` : `All ${shards} shards passed`} in ${seconds} s.`);
process.exit(failed.length ? 1 : 0);
