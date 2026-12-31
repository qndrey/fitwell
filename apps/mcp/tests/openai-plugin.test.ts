// The OpenAI plugin package (directory/openai/plugin) must meet the portal's limits, and must point at what the Worker serves.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import { createTestEnv, ctx } from './support/env';
import { assetInPackage, PLUGIN_DIR, validatePlugin } from '../scripts/openai-plugin';

interface Manifest { extensions: { 'com.openai': { interface: Record<string, string> } } }
interface McpConfig { mcpServers: { fitwell: { url: string; extensions: { 'com.openai': { auth: Record<string, unknown> } } } } }
const read = <T>(f: string) => JSON.parse(readFileSync(join(PLUGIN_DIR, f), 'utf8')) as T;

describe('OpenAI plugin package', () => {
  it('meets the submission limits', () => {
    expect(validatePlugin(read('plugin.json'), read('mcp.json'), assetInPackage)).toEqual([]);
  });

  it('points at the production server and its legal pages', () => {
    const ui = read<Manifest>('plugin.json').extensions['com.openai'].interface;
    expect(ui.privacyPolicyURL).toBe('https://mcp.fitwell.fyi/privacy');
    expect(ui.termsOfServiceURL).toBe('https://mcp.fitwell.fyi/terms');
    expect(ui.supportURL).toBe('https://mcp.fitwell.fyi/support');
    expect(read<McpConfig>('mcp.json').mcpServers.fitwell.url).toBe('https://mcp.fitwell.fyi/mcp');
  });

  it('declares the sign-in the Worker publishes and the live plugin uses: what is left out is cleared by an update', async () => {
    const res = await worker.fetch(new Request('https://mcp.fitwell.test/.well-known/oauth-authorization-server'), createTestEnv().env, ctx);
    const published = (await res.json()) as Record<string, unknown>;
    const auth = read<McpConfig>('mcp.json').mcpServers.fitwell.extensions['com.openai'].auth;
    const path = (u: unknown) => new URL(String(u)).pathname;
    expect(path(auth.authorizationUrl)).toBe(path(published.authorization_endpoint));
    expect(path(auth.tokenUrl)).toBe(path(published.token_endpoint));
    // CIMD, as the live plugin: another mode would change how everyone's ChatGPT signs in. (The server offers it only on Cloudflare, so not in this test.)
    expect(auth.client).toEqual({ mode: 'cimd' });
    // Left out, the portal clears them on the live plugin.
    expect(path(auth.registrationUrl)).toBe(path(published.registration_endpoint));
    expect(path(auth.revocationUrl)).toBe(path(published.revocation_endpoint));
    expect(auth.scopesSupported).toEqual(published.scopes_supported);
    expect(auth.tokenEndpointAuthMethodsSupported).toEqual([...(published.token_endpoint_auth_methods_supported as string[]), 'private_key_jwt']); // the last one only with CIMD, on Cloudflare
    expect(auth.authorizationResponseIssParameterSupported).toBe(published.authorization_response_iss_parameter_supported);
    expect(auth.defaultScopes).toEqual(published.scopes_supported);
    expect(auth).toMatchObject({ authorizationServerBase: 'https://mcp.fitwell.fyi', resource: read<McpConfig>('mcp.json').mcpServers.fitwell.url, baseScopes: [], oidcEnabled: false });
  });

  it('catches OAuth without its addresses or client mode', () => {
    const server = (auth: unknown) => ({ mcpServers: { fitwell: { type: 'streamable-http', url: 'https://mcp.fitwell.fyi/mcp', extensions: { 'com.openai': { auth } } } } });
    const errors = validatePlugin(read('plugin.json'), server({ type: 'oauth' }), assetInPackage).join('\n');
    expect(errors).toMatch(/authorizationUrl must be/);
    expect(errors).toMatch(/tokenUrl must be/);
    expect(errors).toMatch(/client\.mode must be/);
    expect(validatePlugin(read('plugin.json'), server({ type: 'oauth', authorizationUrl: 'https://a.b/c', tokenUrl: 'https://a.b/d', client: { mode: 'dcr' } }), assetInPackage)).toEqual(['mcp.json fitwell: auth.registrationUrl must be an https:// URL']);
  });

  it('catches what the portal would refuse', () => {
    const bad = { name: 'Fit Well', version: '1', description: 'x', author: {}, extensions: { 'com.openai': { interface: { displayName: 'x'.repeat(31), supportURL: 'mailto:a@b.c', defaultPrompt: ['a', 'b', 'c', 'd'] } } } };
    const errors = validatePlugin(bad, { mcpServers: {} }, () => false);
    expect(errors.join('\n')).toMatch(/name: lowercase/);
    expect(errors.join('\n')).toMatch(/displayName is 31/);
    expect(errors.join('\n')).toMatch(/supportURL must be an https/);
    expect(errors.join('\n')).toMatch(/defaultPrompt/);
    expect(errors.join('\n')).toMatch(/exactly one MCP server/);
    expect(errors.join('\n')).toMatch(/positive: exactly 5 cases, found 0/);
    expect(errors.join('\n')).toMatch(/release_notes is required/);
  });
});
