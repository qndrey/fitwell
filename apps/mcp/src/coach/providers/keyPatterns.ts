// What an API key looks like, for the guard in every chat connector: a key pasted into a chat must be stopped before it reaches the model, the stored
// history or the logs. The patterns cover providers we do not support yet as well, since a key pasted anywhere is a leak either way.

const PATTERNS: { provider: string; re: RegExp }[] = [
  { provider: 'Anthropic', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  // Before the general OpenAI shape, which would also match it.
  { provider: 'OpenRouter', re: /\bsk-or-v1-[A-Za-z0-9]{20,}/ },
  { provider: 'OpenAI', re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/ },
  { provider: 'Google', re: /\bAIza[0-9A-Za-z_-]{30,}/ },
];

/** The provider whose key `text` contains, or null when it holds none. */
export function keyIn(text: string | undefined | null): string | null {
  if (!text) return null;
  for (const p of PATTERNS) if (p.re.test(text)) return p.provider;
  return null;
}
