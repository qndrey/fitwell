import { join } from 'node:path';
import { defineConfig } from 'vitest/config';
import { DurationSequencer } from './tests/support/durationSequencer.ts';

export default defineConfig({
  // Markdown imports are text, as the Wrangler rule makes them in the Worker (src/instructions).
  plugins: [{ name: 'markdown-as-text', transform: (code, id) => (id.endsWith('.md') ? { code: `export default ${JSON.stringify(code)};`, map: null } : undefined) }],
  resolve: {
    // Workers-only module used by the OAuth library; a tiny stand-in lets the whole Worker run in Node.
    alias: { 'cloudflare:workers': join(import.meta.dirname, 'tests/support/cloudflare-workers.ts') },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // The workout view tests drive a real browser, several files at once; the 5 s default is too tight for them.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // A test that waits on a swipe, an animation or a WebGL frame can miss its window when the machine is busy (several runs at once, a shared CI runner)
    // and pass on its own. One retry covers that; a real fault fails both times, and the report says which tests needed it.
    retry: 1,
    // Each of those files starts its own Chromium; running all of them side by side starves the timing-sensitive ones.
    maxWorkers: 3,
    // CI splits the files over runners by duration (--shard=i/n); see tests/support/durationSequencer.ts.
    sequence: { sequencer: DurationSequencer },
    // Processed by Vite (not Node's loader) so the alias above applies inside the package.
    server: { deps: { inline: ['@cloudflare/workers-oauth-provider'] } },
  },
});
