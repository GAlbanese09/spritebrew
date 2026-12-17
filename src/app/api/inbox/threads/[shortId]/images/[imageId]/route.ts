// The person's own screenshot (specs/support-inbox.md draft 9, 4.11): GET
// serves it, only with the owner, the removed flag and the holds checked in
// one statement, as a download that never renders as a page; POST is their
// Remove. "No such image", "not yours", removed and held all answer 404.

import { registerPipeline } from '@/lib/continuation';
import { CONTENT_TYPE, personImage, personRemoveImage } from '@/lib/support/attachments';
import { json, supportFiles } from '@/lib/support/env';
import { fileResponse, gate, logCode, notFound, readJson, staleAfterBody } from '@/lib/support/routes';
import { isShortId } from '@/lib/support/text';

export const runtime = 'edge';

type Ctx = { params: Promise<{ shortId: string; imageId: string }> | { shortId: string; imageId: string } };

const isImageId = (v: string) => /^[0-9a-f]{32}$/.test(v);

async function idsOf(context: Ctx): Promise<{ shortId: string; imageId: string } | null> {
  const { shortId, imageId } = await Promise.resolve(context.params);
  return isShortId(shortId) && isImageId(imageId) ? { shortId, imageId } : null;
}

export async function GET(request: Request, context: Ctx): Promise<Response> {
  const g = await gate(request, false);
  if (!g.ok) return g.response;
  const ids = await idsOf(context);
  if (!ids) return notFound();
  const bucket = supportFiles();
  if (!bucket) return json({ error: 'unavailable' }, 503);
  try {
    const img = await personImage(g.db, g.userId, ids.shortId, ids.imageId);
    if (!img) return notFound();
    const object = await bucket.get(img.objectKey);
    if (!object) return notFound();
    return fileResponse(await object.arrayBuffer(), CONTENT_TYPE[img.kind]);
  } catch {
    logCode('image_get', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}

export function POST(request: Request, context: Ctx): Promise<Response> {
  return registerPipeline('inbox_image_remove', () => handleRemove(request, context));
}

async function handleRemove(request: Request, context: Ctx): Promise<Response> {
  const g = await gate(request, true);
  if (!g.ok) return g.response;
  await readJson(request);
  const stale = staleAfterBody(g);
  if (stale) return stale;
  const ids = await idsOf(context);
  if (!ids) return notFound();
  const bucket = supportFiles();
  if (!bucket) return json({ error: 'unavailable' }, 503);
  try {
    const r = await personRemoveImage(g.db, bucket, g.userId, ids.shortId, ids.imageId);
    if (r === 'not_found') return notFound();
    if (r === 'failed') {
      logCode('image_remove', 'delete_failed');
      return json({ error: 'unavailable' }, 503);
    }
    return json({ ok: true });
  } catch {
    logCode('image_remove', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
