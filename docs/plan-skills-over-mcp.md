# Plan: serve Fitwell's skills over MCP

**Status:** the server part is built (`apps/mcp/src/skills`, SDK 2.6.0), with seven skills: `getting-started`, `log-food`, `weekly-review`, `train`, `plan-week`, `coaching` and `friends-and-household`. Claude Code lists them from the live connector (seen 2026-12-28, with the first five). Still open: the rest of step 5 (whether they are used for a real request, in Claude's apps and ChatGPT) and the ChatGPT plugin route.

**Instructions and skills (2026-12-28):** Claude Code cut the 16,285 characters of server instructions at 2,048, so most of them, the line naming the skills included, never arrived. `src/instructions/server.md` is now under 2,000 characters: the safety rules, then the skills, then the most used tools. The steps moved to the skills, and each rule that must hold without them is also in the description of its tool. The long text stays as `src/instructions/guide.md`, for the coach in chat only. `tests/instructions.test.ts` guards the length, the rules and the opening words of the everyday tools, which tool search matches.

Status: proposal, nothing built. Written 2026-12-19 for an implementing agent. Branch off `main`; do not mix it with other work.

## Goal

Let hosts that support the MCP **Skills extension** (`io.modelcontextprotocol/skills`) load short, task-shaped instructions from the Fitwell server itself, so the assistant follows the same safe workflow (allergies first, ask before changing data, never invent macros) in every chat. One folder of skill files is the single source; nothing is maintained twice.

Non-goals: no scripts or executable content in skills; no per-user content (a skill is the same for everyone and never contains health data); no change to any tool's behaviour; no removal of the role instructions that travel with tool results (ChatGPT does not read skills from servers yet, see "Hosts").

## What the spec says (read 2026-12-19)

Sources, all on GitHub because modelcontextprotocol.io is not reachable from the cloud sandbox:
- SEP-2640 (Final, merged 2026-09-13): https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/2640-skills-extension.md (web: https://modelcontextprotocol.io/seps/2640-skills-extension)
- Working group repo, spec at `specification/beta/skills.mdx` (the extension is at the Beta stage, written against protocol revision `2026-07-28`): https://github.com/modelcontextprotocol/ext-skills
- Implementations list and client matrix: `docs/implementations.md` in that repo; https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/extensions/client-matrix.mdx

The parts that matter here:
- A skill is a directory with `SKILL.md`; YAML frontmatter must have `name` and `description` (Agent Skills format, https://agentskills.io/specification). Other files (references, examples) are allowed.
- Every file is an MCP resource, by convention `skill://<name>/SKILL.md`, `skill://<name>/references/x.md`. The last path segment before the file must equal the frontmatter `name`.
- The server declares `capabilities.extensions["io.modelcontextprotocol/skills"]` (an empty object is valid; `directoryRead: true` is optional) and the `resources` capability. Declaring it commits the server to `skills/list` (paginated, may be empty) and `skills/get` (one entry by `SKILL.md` URI; unknown URI is error `-32602`).
- An entry is `{ uri, frontmatter, resources }`, where `resources` is a complete array of `{ uri, digest: "sha256:<64 hex>", size }` (the entry for `SKILL.md` included) or the string `"dynamic"`. Use the array, never `"dynamic"`. Limits: 512 files and 16 MiB per skill.
- From protocol `2026-07-28`, `skills/list` results also carry `ttlMs` and `cacheScope`.
- Hosts must verify digests, treat skill text as untrusted, show which server it came from, ignore `allowed-tools` from servers, and ask before anything runs locally. So: instruction text only.
- Optional: mention skill URIs in the server `instructions` so hosts without discovery can still read them.

Not verified: how each host presents server skills in its UI. That is step 5 below.

## Hosts

From the client matrix and implementations list: Claude (connectors, public beta, on by default for Pro, Max and Ultra) and Claude Code (since v2.1.331, runs as `/<server>:<skill>`) support it; opencode, Kiro, Cherry Studio and others too.

ChatGPT: the matrix marks Skills "Partial", linking to a section "import skills from the MCP server" of OpenAI's plugin docs. That section is no longer on https://developers.openai.com/plugins/build/mcp-server, and the community list says skill import at plugin submission was rolled back in November 2026. OpenAI's documented route today is skills packaged inside the plugin (`"skills": "./skills/"` in the plugin manifest, https://developers.openai.com/plugins/build/skills). Whether ChatGPT reads `skills/list` from a connected server is unknown: test it (step 5) before building the plugin route.

## Design

### Where things live
```
apps/mcp/src/skills/
  index.ts                      # builds the catalog once, exports it
  getting-started/SKILL.md
  log-food/SKILL.md
  weekly-review/SKILL.md
  <skill>/references/*.md       # optional
```
- `.md` files are already imported as text by Wrangler (`apps/mcp/wrangler.jsonc` rules) and by the Vitest plugin (`apps/mcp/vitest.config.ts`). A Worker has no filesystem, so `index.ts` imports each file explicitly and builds an in-memory file set. Keep the import list next to a test that fails when a skill folder exists that is not imported.
- SDK: `@modelcontextprotocol/server` has `ext/skills` since v2.4.0 (latest 2.6.0 on 2026-12-19). `apps/mcp/package.json` says `^2.3.1`: raise it to `^2.4.0` and refresh the lockfile. API as read from the 2.6.0 type files (confirm against the installed package; do not trust this snippet blindly):
```ts
import { SkillsExtension, memorySkillFiles } from '@modelcontextprotocol/server/ext/skills';
export const skills = await SkillsExtension.load(memorySkillFiles({ 'log-food/SKILL.md': logFood, /* ... */ }), { strict: true, /* ttlMs, cacheScope */ });
// server.ts: new McpServer(info, { instructions, extensions: [skills] })
```
  The type file notes that `attach(mcp)` will be removed in a later minor release, so use the `extensions` option.
- `createServer` in `apps/mcp/src/server.ts` builds a fresh `McpServer` per request (stateless serving). Build the catalog once at module level (hashing is async) and reuse it; set a real `ttlMs` (default is 0) so hosts do not refetch every session. Top-level `await` in a Worker module is fine, or build lazily with a memoised promise.
- Attach it only when `deps.onlyTools` is not set. The Mini App endpoint (`apps/mcp/src/app/routes.ts`) must not advertise skills.
- Keep the existing role instructions (`src/instructions/*.md`, appended to tool results by `withRoles`) and `SETUP_GUIDE`. Revisit once ChatGPT supports skills.
- Add one line to `SERVER_INSTRUCTIONS` (`src/instructions/server.md`) pointing at the three skill URIs.

### Skills for the first release
Frontmatter: `name` (equals folder), `description` written as "Use when ..." so a host can match it, `license: MIT`, `metadata: { version }`. No `allowed-tools`. Names are short (`log-food`, not `fitwell-log-food`): hosts namespace per server, and Claude Code shows `/fitwell:log-food`.

| name | content (the existing text to start from) |
|---|---|
| `getting-started` | The guided first session now in `src/instructions/setup.md` (added to `get_profile` for a new account): profile, `suggest_targets` then `set_goals` only after the person agrees, a first workout and a first meal. |
| `log-food` | Words to grams, `search_foods` or `lookup_barcode` before `log_food`, `estimate_range` for meals out and what to tell the person, never invent macros, allergy warnings stated plainly and no plan presented with an ALLERGY warning. Source: the Food and Allergies paragraphs of `src/instructions/server.md`. |
| `weekly-review` | `show_weekly_review`, then goal check against measured burn (`get_progress`, `suggest_targets` with `expenditure_kcal`) when there is enough data, ask before `set_goals`. Source: Goals paragraph of `server.md` and `progress-coach.md`. |

Later: `train` (from `trainer.md`), `meal-plan` (`get_planning_context`, `save_meal_plan`, `show_grocery_list`), `coach-trainee` (consent rules).

Rules for the text: it says which tool to call, in what order, and the safety rules. It never restates calculation logic (progression, energy, targets): those stay in the server. Every tool it names must exist (test below). Plain text and Markdown only.

### ChatGPT plugin route (only if step 5 shows ChatGPT ignores server skills)
`apps/mcp/directory/openai/plugin/plugin.json` has no `skills` entry. `apps/mcp/scripts/package-openai.ts` stages `plugin.json`, `mcp.json` and assets into a ZIP; `scripts/openai-plugin.ts` validates it. Add a step that copies `src/skills/` into the stage as `skills/` and sets `"skills": "./skills/"` in the manifest, with the validator checking the folder exists. Same source files, no second copy in git. Any OpenAI resubmission also needs the "invite-only" wording gone: already changed in `plugin.json` on `main`, but the live listing still has the old text until resubmitted.

## Tests (add to `apps/mcp/tests/`, pattern: `landing-tools.test.ts`, `tests/support/mcp.ts` `connectAs`)
1. `initialize` on the main endpoint reports the extension id under `capabilities.extensions`, and `resources`.
2. `skills/list` returns exactly the expected names; each entry's frontmatter equals the file's; every `resources[].digest` and `size` matches the bytes returned by `resources/read`; total size and file count are under the limits. (The SDK client side, `SkillsClient`, verifies the same things; use it if it is exported from `@modelcontextprotocol/client`, otherwise raw requests.)
3. `skills/get` for a listed URI matches the list entry; for an unknown URI returns `-32602`.
4. Catalog loads with `strict: true` and no warnings.
5. Every backticked tool name in any skill file is a registered tool (collect names from a `connectAs` client's `listTools`), and no skill file contains `allowed-tools`, a code fence with a shell command, or a `scripts/` folder.
6. The Mini App endpoint does not advertise the extension.
7. A skill folder that is not imported in `src/skills/index.ts` fails the build.

Run `npm run check` from the repo root and the apps/mcp tests (they take minutes: the browser tests; CI shards them four ways).

## Checks before and after merging
- `apps/mcp/tests/annotations.test.ts` and the OpenAI/Anthropic directory material (`apps/mcp/directory`, `REVIEW.md`): adding resources and a capability should not change tool hints, but run them and say so in the PR.
- Deploy is automatic from `main` (`.github/workflows/ci.yml`: deploys the server, then the landing site).
- The Tools page test (`landing-tools.test.ts`) is unaffected (no tools change).

## Step 5: try it in the real apps (needs the owner; an agent in the cloud cannot)
The server must be reachable: a deployed preview or a tunnel to `wrangler dev`.
- Claude: add as a custom connector; check whether Fitwell's skills show in the skills list and get used for "log my breakfast".
- Claude Code: `claude mcp add` the server; check `/fitwell:log-food` exists.
- ChatGPT: developer mode, add as a custom connector; ask for something a skill covers; see whether the skill is used. If not, do the plugin route above.
- MCP Inspector (https://github.com/modelcontextprotocol/inspector) has skill verification (partial): run it against `wrangler dev` as a second opinion.

## Risks
- Beta spec: pin the SDK version, keep all skill wire handling inside the SDK wrapper.
- Drift between skills and role files: the tool-name test catches renames, not wording; keep skills short.
- Context cost: hosts only list names and descriptions; keep descriptions short and specific.

## Open questions for the owner
1. Add skills to the ChatGPT plugin package regardless (it is the documented route), or only if step 5 shows it is needed?
2. Is the `getting-started` skill allowed to replace `SETUP_GUIDE` once hosts are reliable, or do we keep both for good?
