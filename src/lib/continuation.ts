/**
 * A money route's whole pipeline, registered with the request's `waitUntil`
 * and still awaited (wait-until 001; Second 011, 014). An admission completes
 * in a `finally` after the request's last money write; when the client goes
 * away, Cloudflare may stop the invocation before that `finally` runs. A
 * registered promise gives the same pipeline up to 30 seconds after a
 * disconnect to finish, money and completion together. It is a bounded
 * mitigation, not a guarantee: grace expiry, resource limits and runtime
 * termination can still leave a record open, and it repairs no old record.
 *
 * One promise per request: `run` is called once, its promise is registered
 * before anything awaits it, and the HTTP answer is that same promise. No
 * second execution, no early answer, no separate completion, no timeout race,
 * no retry. A nested call in the same request never registers again.
 *
 * next-on-pages (1.13.16) runs each request inside an AsyncLocalStorage store
 * `{ env, ctx, cf }` and exposes it on this symbol through a Proxy whose `get`
 * throws when there is no store, so the read is guarded. With no context the
 * route behaves exactly as before, plus one warn line.
 */

const REQUEST_CONTEXT = Symbol.for('__cloudflare-request-context__');

interface WaitUntilContext {
  waitUntil(promise: Promise<unknown>): void;
}

/** The `ctx` of each request that registered, so a request registers once. */
const registered = new WeakSet<WaitUntilContext>();

const noop = () => {};

function requestContext(): WaitUntilContext | undefined {
  try {
    const store = (globalThis as Record<symbol, { ctx?: Partial<WaitUntilContext> } | undefined>)[REQUEST_CONTEXT];
    const ctx = store?.ctx;
    return ctx && typeof ctx.waitUntil === 'function' ? (ctx as WaitUntilContext) : undefined;
  } catch {
    // Outside a request: the Proxy's get throws with no store.
    return undefined;
  }
}

export function registerPipeline<T>(route: string, run: () => Promise<T>): Promise<T> {
  const ctx = requestContext();
  if (ctx && registered.has(ctx)) return run();
  // Marked before `run` starts, so a nested call during its first
  // synchronous steps sees the mark too.
  if (ctx) registered.add(ctx);
  const pipeline = run();
  if (ctx) {
    try {
      // The same promise, registered synchronously; it settles, never rejects.
      ctx.waitUntil(pipeline.then(noop, noop));
      return pipeline;
    } catch {
      // A context that refuses the registration counts as none.
      registered.delete(ctx);
    }
  }
  console.warn(JSON.stringify({ source: 'continuation', event: 'unavailable', route }));
  return pipeline;
}

/** Whether this request's pipeline is registered, for the admission line. */
export function pipelineRegistered(): boolean {
  const ctx = requestContext();
  return ctx !== undefined && registered.has(ctx);
}
