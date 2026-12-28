import { SkillsClient, SKILLS_EXTENSION_ID } from '@modelcontextprotocol/client/ext/skills';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { MINI_APP_TOOLS } from '../src/app/views';
import { SKILL_FILES } from '../src/skills';
import { createTestEnv } from './support/env';
import { connectAs, offlineOff, signedInUser } from './support/mcp';

let env: Env;
let user: Awaited<ReturnType<typeof signedInUser>>;
beforeAll(async () => {
  env = createTestEnv().env;
  user = await signedInUser(env, 'ana@example.com');
});

const names = ['coaching', 'friends-and-household', 'getting-started', 'log-food', 'plan-week', 'train', 'weekly-review'];

describe('skills over MCP', () => {
  it('lists every skill folder, and each file verifies against its digest', async () => {
    const folders = readdirSync(join(import.meta.dirname, '../src/skills'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    expect(folders.sort()).toEqual(names);
    expect(Object.keys(SKILL_FILES).sort()).toEqual(names.map((n) => `${n}/SKILL.md`));

    const skills = new SkillsClient(await connectAs(env, user));
    expect(skills.supported).toBe(true);
    const { skills: listed } = await skills.list();
    expect(listed.map((s) => s.uri).sort()).toEqual(names.map((n) => `skill://${n}/SKILL.md`));
    for (const s of listed) {
      expect(s.frontmatter.description).toMatch(/^Use when /);
      expect((await skills.read(s)).verified).toBe(true);
    }
    await expect(skills.get('skill://nope/SKILL.md')).rejects.toThrow();
  });

  it('names only tools that exist, and holds no scripts or tool grants', async () => {
    const tools = new Set((await (await connectAs(env, user)).listTools()).tools.map((t) => t.name));
    for (const [file, text] of Object.entries(SKILL_FILES)) {
      expect(text, file).not.toMatch(/allowed-tools|```|scripts\//);
      const used = [...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]!);
      expect(used.filter((t) => !tools.has(t)), file).toEqual([]);
      // Loaded into the chat whole, so a skill stays short.
      expect(text.length, file).toBeLessThanOrEqual(3500);
    }
  });

  it('is not offered to the Mini App', async () => {
    const client = await connectAs(env, user, offlineOff, { onlyTools: MINI_APP_TOOLS });
    expect(client.getServerCapabilities()?.extensions?.[SKILLS_EXTENSION_ID]).toBeUndefined();
  });
});
