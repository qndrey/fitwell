// Checks directory/openai/plugin against the limits in OpenAI's plugin submission guide
// (https://developers.openai.com/apps-sdk/deploy/submission), so a bad package is caught here and not in the portal.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Problems with the manifest and MCP config; empty when the package is ready. `assetExists` says whether a ./path in the package is there. */
export function validatePlugin(manifest: unknown, mcp: unknown, assetExists: (path: string) => boolean): string[] {
  const errors: string[] = [];
  const m = isObj(manifest) ? manifest : {};
  const ui = (isObj(m.extensions) && isObj(m.extensions['com.openai']) && isObj((m.extensions['com.openai'] as Json).interface) ? (m.extensions['com.openai'] as Json).interface : {}) as Json;
  const str = (o: Json, k: string, max: number, label = k) => {
    const v = o[k];
    if (typeof v !== 'string' || !v.trim()) errors.push(`${label} is required`);
    else if (v.length > max) errors.push(`${label} is ${v.length} characters, at most ${max}`);
  };

  str(m, 'name', 64);
  if (typeof m.name === 'string' && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.name)) errors.push('name: lowercase letters, numbers and single hyphens only');
  str(m, 'version', 64);
  str(m, 'description', 1000);
  if (!isObj(m.author) || typeof m.author.name !== 'string' || !m.author.name) errors.push('author.name is required');

  str(ui, 'displayName', 30, 'interface.displayName');
  str(ui, 'shortDescription', 30, 'interface.shortDescription');
  str(ui, 'longDescription', 4000, 'interface.longDescription');
  str(ui, 'developerName', 80, 'interface.developerName');
  str(ui, 'category', 100, 'interface.category');
  if (!Array.isArray(ui.capabilities) || ui.capabilities.length > 20 || ui.capabilities.some((c) => typeof c !== 'string' || c.length > 120)) errors.push('interface.capabilities: at most 20 labels of at most 120 characters');
  for (const k of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
    if (typeof ui[k] !== 'string' || !ui[k].startsWith('https://')) errors.push(`interface.${k} must be an https:// URL`);
  }
  const prompts = ui.defaultPrompt;
  if (!Array.isArray(prompts) || prompts.length > 3 || prompts.some((p) => typeof p !== 'string' || p.length > 128)) errors.push('interface.defaultPrompt: at most 3 prompts of at most 128 characters');

  // The portal refuses a package whose manifest has interface.screenshots ("Remove `interface.screenshots` from the plugin manifest").
  if (ui.screenshots !== undefined) errors.push('interface.screenshots: remove it, the portal refuses packages that have it');
  const assets = [ui.logo, ui.composerIcon];
  if (typeof ui.logo !== 'string') errors.push('interface.logo is required');
  if (typeof ui.composerIcon !== 'string') errors.push('interface.composerIcon is required');
  for (const a of assets) {
    if (typeof a !== 'string') continue;
    if (!a.startsWith('./')) errors.push(`${a}: asset paths start with ./`);
    else if (!assetExists(a.slice(2))) errors.push(`${a}: file not found in the package`);
  }

  const oa = (isObj(m.extensions) && isObj(m.extensions['com.openai']) ? m.extensions['com.openai'] : {}) as Json;
  const cases = (isObj(oa.review) && isObj(oa.review.test_cases) ? oa.review.test_cases : {}) as Json;
  const positive = Array.isArray(cases.positive) ? cases.positive : [];
  const negative = Array.isArray(cases.negative) ? cases.negative : [];
  if (positive.length !== 5) errors.push(`review.test_cases.positive: exactly 5 cases, found ${positive.length}`);
  if (negative.length !== 3) errors.push(`review.test_cases.negative: exactly 3 cases, found ${negative.length}`);
  const need = (c: unknown, keys: string[], label: string) => {
    for (const k of keys) {
      const v = isObj(c) ? c[k] : undefined;
      if (typeof v !== 'string' || !v.trim()) errors.push(`${label}: ${k} is required`);
      else if (k === 'description' && v.length > 4000) errors.push(`${label}: description is over 4000 characters`);
    }
  };
  positive.forEach((c, i) => need(c, ['description', 'prompt', 'tools_triggered', 'expected_behavior'], `positive case ${i + 1}`));
  negative.forEach((c, i) => need(c, ['description', 'prompt'], `negative case ${i + 1}`));
  if (!isObj(oa.publication) || typeof oa.publication.release_notes !== 'string' || !oa.publication.release_notes.trim()) errors.push('publication.release_notes is required');

  const servers = isObj(mcp) && isObj(mcp.mcpServers) ? Object.entries(mcp.mcpServers) : [];
  if (servers.length !== 1) errors.push('mcp.json: exactly one MCP server');
  for (const [name, s] of servers) {
    const server = isObj(s) ? s : {};
    if (server.type !== 'streamable-http') errors.push(`mcp.json ${name}: type must be streamable-http`);
    if (typeof server.url !== 'string' || !server.url.startsWith('https://')) errors.push(`mcp.json ${name}: url must be https://`);
    // The portal wants the OAuth endpoints and the client mode here even though the server publishes them (https://developers.openai.com/plugins/build/plugins).
    const oa = isObj(server.extensions) && isObj(server.extensions['com.openai']) ? server.extensions['com.openai'] : {};
    const auth = isObj(oa.auth) ? oa.auth : {};
    if (auth.type === 'oauth' || auth.type === 'mixed') {
      const mode = isObj(auth.client) ? auth.client.mode : undefined;
      if (mode !== 'dcr' && mode !== 'cimd' && mode !== 'provided') errors.push(`mcp.json ${name}: auth.client.mode must be dcr, cimd or provided`);
      for (const k of ['authorizationUrl', 'tokenUrl', ...(mode === 'dcr' ? ['registrationUrl'] : [])]) {
        if (typeof auth[k] !== 'string' || !auth[k].startsWith('https://')) errors.push(`mcp.json ${name}: auth.${k} must be an https:// URL`);
      }
      if (isObj(auth.client) && 'clientSecret' in auth.client) errors.push(`mcp.json ${name}: no client secret in the package`);
    }
    if (server.headers !== undefined) errors.push(`mcp.json ${name}: no headers (tokens must not be in the package)`);
  }
  return errors;
}

export const PLUGIN_DIR = join(import.meta.dirname, '..', 'directory', 'openai', 'plugin');
/** The package's ./assets files are the directory listing's own images, copied in when the ZIP is built (not kept twice). */
export const ASSET_SOURCES: Record<string, string> = {
  'assets/logo.png': join(import.meta.dirname, '..', 'directory', 'icon-512.png'),
};
export const assetInPackage = (path: string) => existsSync(ASSET_SOURCES[path] ?? join(PLUGIN_DIR, path));

/** Not an error (the video does not exist until it is recorded), but the portal requires it before the review can be submitted. */
export function demoRecordingMissing(manifest: unknown): boolean {
  const oa = isObj(manifest) && isObj(manifest.extensions) ? manifest.extensions['com.openai'] : undefined;
  const url = isObj(oa) && isObj(oa.review) ? oa.review.demo_recording_url : undefined;
  return typeof url !== 'string' || !url.startsWith('https://');
}
