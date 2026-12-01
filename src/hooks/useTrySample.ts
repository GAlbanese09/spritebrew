'use client';

import { useCallback, useState } from 'react';
import { useSpriteStore } from '@/stores/spriteStore';
import { flushSheetSessionNow } from '@/hooks/useSheetSession';
import { buildSampleSession } from '@/lib/sampleSheet';

/** Loads the sample sheet into the store. Pending saves of the person's own
 *  sheet are written first, and the saved copy is never deleted: the sample
 *  itself is never saved (useSheetSession). Asking first, where a sheet is
 *  loaded, is the caller's. */
export function useTrySample(): { loadSample: () => Promise<boolean>; loading: boolean } {
  const restoreSheetSession = useSpriteStore((s) => s.restoreSheetSession);
  const [loading, setLoading] = useState(false);
  const loadSample = useCallback(async () => {
    setLoading(true);
    try {
      await flushSheetSessionNow();
      const session = await buildSampleSession();
      restoreSheetSession(session);
      return true;
    } catch {
      return false;
    } finally {
      setLoading(false);
    }
  }, [restoreSheetSession]);
  return { loadSample, loading };
}
