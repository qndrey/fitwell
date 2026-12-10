// Node stand-in for the `cloudflare:workers` module (the OAuth library only checks `instanceof WorkerEntrypoint`; the Conversation class extends DurableObject).
export class WorkerEntrypoint {}
export class DurableObject {
  constructor(
    readonly ctx: unknown,
    readonly env: unknown,
  ) {}
}
