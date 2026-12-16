/**
 * The support inbox's bindings and settings, read on every call
 * (specs/support-inbox.md draft 8, 4.1, 4.4, 4.5). Nothing here is ever
 * sent to the browser.
 */

import type { R2Like } from './attachments';
import type { D1Db } from './store';

export type SupportEnv = 'production' | 'dev';

/** The environment from APP_ENV, as edgeAuth.ts reads it; anything else is
 *  neither, and every write is refused. */
export function supportEnv(): SupportEnv | null {
  const v = (process.env as Record<string, unknown>).APP_ENV;
  return v === 'production' || v === 'dev' ? v : null;
}

/** `spritebrew-support` (dev: `spritebrew-support-dev`); null when unbound,
 *  and the routes answer 503. */
export function supportDb(): D1Db | null {
  const db = (process.env as Record<string, unknown>).SUPPORT_DB;
  if (db && typeof (db as D1Db).prepare === 'function' && typeof (db as D1Db).batch === 'function') return db as D1Db;
  return null;
}

/** `spritebrew-support-files` (dev: `spritebrew-support-files-dev`), the
 *  private bucket for screenshots (4.11); null when unbound, and a send
 *  with a screenshot answers 503. */
export function supportFiles(): R2Like | null {
  const b = (process.env as Record<string, unknown>).SUPPORT_FILES as Partial<R2Like> | undefined;
  if (b && typeof b.put === 'function' && typeof b.get === 'function' && typeof b.head === 'function' && typeof b.delete === 'function') return b as R2Like;
  return null;
}

/**
 * The site's own origins, copied from edgeAuth.ts's pins (spec 9: copied,
 * not exported). A request that changes something must carry one; a read is
 * refused only when it carries a foreign one (4.5).
 */
const ORIGINS: Record<SupportEnv, readonly string[]> = {
  production: ['https://spritebrew.com', 'https://www.spritebrew.com'],
  dev: ['https://dev.spritebrew.pages.dev'],
};

export function siteOrigin(env: SupportEnv): string {
  return ORIGINS[env][0];
}

export function originAllowed(request: Request, write: boolean): boolean {
  const env = supportEnv();
  const origin = request.headers.get('Origin');
  if (origin === null) return !write;
  return env !== null && ORIGINS[env].includes(origin);
}

/** A string setting, or null when unset or empty. */
export function setting(name: string): string | null {
  const v = (process.env as Record<string, unknown>)[name];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** Every inbox answer: never kept by a browser or a cache (4.2). */
export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
