'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Link2 } from 'lucide-react';
import { filterHelp, matchLine, type HelpContent, type HelpSegment } from '@/lib/helpContent';
import { TEXT_LINK } from '@/lib/textLink';

/** One paragraph's words, its links as links. */
function Paragraph({ segments }: { segments: HelpSegment[] }) {
  return (
    <p>
      {segments.map((s, i) =>
        s.href ? (
          <a key={i} href={s.href} className={TEXT_LINK}>
            {s.text}
          </a>
        ) : (
          <span key={i}>{s.text}</span>
        )
      )}
    </p>
  );
}

/**
 * The help page's answers (DESIGN design/tickets/help-page.md, approved HQ
 * 2026-12-29-150): a filter, chips to the groups, and each answer a native
 * <details>, all in the page's HTML at load. An address with an answer's
 * link opens that answer and brings it into view; "Copy link" copies it.
 */
export default function HelpAnswers({ content }: { content: HelpContent }) {
  const [query, setQuery] = useState('');
  const [said, setSaid] = useState('');
  const filterId = useId();
  const kept = useMemo(() => filterHelp(content, query), [content, query]);
  const filtering = query.trim() !== '';
  const line = matchLine(query, kept.size);

  // The answer the address names: open it and bring it into view, on arrival
  // and whenever the link changes.
  useEffect(() => {
    const openNamed = () => {
      // Links are a-z, 0-9 and "-", so nothing is decoded: a bad escape
      // such as /help#% cannot throw here (REV-HP-L1).
      const id = window.location.hash.slice(1);
      if (!/^[a-z0-9-]+$/.test(id)) return;
      const el = document.getElementById(id);
      if (!el) return;
      if (el instanceof HTMLDetailsElement) el.open = true;
      el.scrollIntoView({ block: 'start' });
    };
    openNamed();
    window.addEventListener('hashchange', openNamed);
    return () => window.removeEventListener('hashchange', openNamed);
  }, []);

  // Cleared first, so a second Copy link is said again.
  const say = (text: string) => {
    setSaid('');
    window.setTimeout(() => setSaid(text), 50);
  };

  const copyLink = async (id: string) => {
    const url = `${window.location.origin}/help#${id}`;
    try {
      await navigator.clipboard.writeText(url);
      say('Link copied');
    } catch {
      say(`Could not copy the link. It is ${url}`);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <label htmlFor={filterId} className="block text-xs font-mono text-text-secondary">
          Filter answers
        </label>
        <input
          id={filterId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder='e.g. "tokens" or "white edge"'
          className="w-full rounded bg-bg-elevated border border-border-default px-3 py-2 min-h-11 text-sm font-mono text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-amber"
        />
        <p role="status" className="text-xs font-mono text-text-secondary min-h-4">{line ?? ''}</p>
        <nav aria-label="Help topics" className="flex flex-wrap gap-2">
          {content.groups.map((g) => (
            <a
              key={g.id}
              href={`#${g.id}`}
              className="inline-flex items-center min-h-11 px-3 rounded-full border border-border-default bg-bg-surface text-xs font-mono text-text-secondary hover:text-text-primary hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
            >
              {g.title}
            </a>
          ))}
        </nav>
      </div>

      {content.groups.map((g) => {
        const shown = g.answers.filter((a) => !filtering || kept.has(a.id));
        return (
          <section key={g.id} id={g.id} hidden={filtering && shown.length === 0} className="scroll-mt-4">
            <h2 className="text-sm font-display text-text-primary mb-3">{g.title}</h2>
            <div className="space-y-2">
              {g.answers.map((a) => (
                <details
                  key={a.id}
                  id={a.id}
                  hidden={filtering && !kept.has(a.id)}
                  className="group rounded-lg border border-border-subtle bg-bg-surface scroll-mt-4"
                >
                  <summary className="flex items-center min-h-11 px-4 py-2 cursor-pointer text-sm font-mono text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber">
                    {a.question}
                  </summary>
                  <div className="px-4 pb-4 space-y-3 text-sm font-mono text-text-secondary leading-relaxed">
                    {a.paragraphs.map((p, i) => (
                      <Paragraph key={i} segments={p} />
                    ))}
                    <button
                      type="button"
                      onClick={() => void copyLink(a.id)}
                      className="inline-flex items-center gap-1.5 min-h-11 text-xs font-mono text-text-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
                    >
                      <Link2 size={14} aria-hidden="true" /> Copy link
                    </button>
                  </div>
                </details>
              ))}
            </div>
          </section>
        );
      })}

      {content.foot && (
        <section id={content.foot.id} className="scroll-mt-4 border-t border-border-subtle pt-6 space-y-2">
          <h2 className="text-sm font-display text-text-primary">{content.foot.title}</h2>
          <div className="text-sm font-mono text-text-secondary leading-relaxed space-y-2">
            {content.foot.paragraphs.map((p, i) => (
              <Paragraph key={i} segments={p} />
            ))}
          </div>
        </section>
      )}
      <p role="status" className="sr-only">{said}</p>
    </div>
  );
}
