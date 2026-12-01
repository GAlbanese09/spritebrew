'use client';

import { Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { SAMPLE_WORDS } from '@/lib/sampleSheet';

/** "Try with a sample" (SB-12): a secondary button, with its 12 px line where
 *  `hint` is set. The caller loads the sample (useTrySample) and asks first
 *  where a sheet is loaded. */
export default function TrySample({ onTry, loading, hint = false }: { onTry: () => void; loading: boolean; hint?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        type="button"
        variant="ghost"
        size="md"
        onClick={onTry}
        disabled={loading}
        aria-busy={loading || undefined}
        className="pointer-coarse:min-h-11 pointer-coarse:min-w-11 border border-border-default"
      >
        {loading && <Loader2 size={14} className="animate-spin" aria-hidden />}
        {SAMPLE_WORDS.button}
      </Button>
      {hint && <p className="text-xs font-mono text-text-muted">{SAMPLE_WORDS.hint}</p>}
    </div>
  );
}
