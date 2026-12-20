// spritebrew-support-sweeper: runs the support inbox's daily sweep at 03:17
// UTC (specs/support-inbox.md draft 10, 4.14). No fetch handler: no route
// answers. The sweep's code lives with the inbox module in src/lib/support.

import type { R2Like } from '../../../src/lib/support/attachments';
import type { D1Db } from '../../../src/lib/support/store';
import { runSweep } from '../../../src/lib/support/sweeper';

interface Env {
  SUPPORT_DB: D1Db;
  SUPPORT_FILES: R2Like;
}

const sweeper = {
  async scheduled(event: { scheduledTime: number }, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void> {
    ctx.waitUntil(runSweep(env.SUPPORT_DB, env.SUPPORT_FILES, event.scheduledTime));
  },
};

export default sweeper;
