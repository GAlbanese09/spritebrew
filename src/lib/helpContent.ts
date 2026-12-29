/**
 * The help page's text, read from its data (src/content/helpPage.ts) into
 * groups and answers, with each answer's link, the filter, and the
 * structured data for search engines (DESIGN design/tickets/help-page.md,
 * approved HQ 2026-12-29-150). Pure: no React, no DOM.
 */

/** A run of an answer's text: plain words, or a link. */
export type HelpSegment = { text: string; href?: string };

export interface HelpAnswer {
  /** The answer's link, without the "#". */
  id: string;
  question: string;
  /** Paragraphs, each a list of segments. */
  paragraphs: HelpSegment[][];
}

export interface HelpGroup {
  id: string;
  title: string;
  answers: HelpAnswer[];
}

export interface HelpContent {
  groups: HelpGroup[];
  /** "Still stuck?": its title and paragraphs. */
  foot: { id: string; title: string; paragraphs: HelpSegment[][] } | null;
}

const FOOT_ID = 'still-stuck';

/** A link from a title: lower case, letters and digits, words joined by "-". */
export function anchorOf(title: string): string {
  return title
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** A title and its "{#anchor}", if it has one. */
function titleAndId(raw: string): { title: string; id: string } {
  const m = raw.match(/^(.*?)\s*\{#([a-z0-9-]+)\}\s*$/);
  return m ? { title: m[1].trim(), id: m[2] } : { title: raw.trim(), id: anchorOf(raw) };
}

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)|([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

/** A paragraph's segments: "[words](/path)" and e-mail addresses become links. */
export function segmentsOf(text: string): HelpSegment[] {
  const out: HelpSegment[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ text: text.slice(at, i) });
    if (m[3]) out.push({ text: m[3], href: `mailto:${m[3]}` });
    else out.push({ text: m[1], href: m[2] });
    at = i + m[0].length;
  }
  if (at < text.length || out.length === 0) out.push({ text: text.slice(at) });
  return out;
}

/** The data read into groups, answers and the foot. Paragraphs are runs of
 *  lines with no blank line between them. */
export function parseHelp(markdown: string): HelpContent {
  const groups: HelpGroup[] = [];
  let foot: HelpContent['foot'] = null;
  let paragraphs: HelpSegment[][] | null = null;
  let lines: string[] = [];
  const flush = () => {
    if (paragraphs && lines.length > 0) paragraphs.push(segmentsOf(lines.join(' ')));
    lines = [];
  };
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('## ')) {
      flush();
      const { title, id } = titleAndId(line.slice(3));
      if (id === FOOT_ID) {
        foot = { id, title, paragraphs: [] };
        paragraphs = foot.paragraphs;
      } else {
        groups.push({ id, title, answers: [] });
        paragraphs = null;
      }
    } else if (line.startsWith('### ')) {
      flush();
      const group = groups[groups.length - 1];
      if (!group || foot) { paragraphs = null; continue; }
      const { title, id } = titleAndId(line.slice(4));
      const answer: HelpAnswer = { id, question: title, paragraphs: [] };
      group.answers.push(answer);
      paragraphs = answer.paragraphs;
    } else if (line === '') {
      flush();
    } else {
      lines.push(line);
    }
  }
  flush();
  return { groups, foot };
}

/** An answer's words as plain text, paragraphs joined by a space. */
export function answerText(answer: HelpAnswer): string {
  return answer.paragraphs.map((p) => p.map((s) => s.text).join('')).join(' ');
}

/** Every link on the page: the groups', the answers' and the foot's. */
export function helpAnchors(content: HelpContent): string[] {
  return [
    ...content.groups.flatMap((g) => [g.id, ...g.answers.map((a) => a.id)]),
    ...(content.foot ? [content.foot.id] : []),
  ];
}

/** The answers the filter keeps: those whose question or answer holds every
 *  word typed, in any case. An empty filter keeps all. */
export function filterHelp(content: HelpContent, query: string): Set<string> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const kept = new Set<string>();
  for (const g of content.groups) {
    for (const a of g.answers) {
      const hay = `${a.question} ${answerText(a)}`.toLowerCase();
      if (words.every((w) => hay.includes(w))) kept.add(a.id);
    }
  }
  return kept;
}

/** The line under the filter: "2 answers match.", "1 answer matches.", or
 *  DESIGN's line when none does. Null with no filter. */
export function matchLine(query: string, count: number): string | null {
  if (!query.trim()) return null;
  if (count === 0) return 'No answer matches. Try another word, or write to us (below).';
  return count === 1 ? '1 answer matches.' : `${count} answers match.`;
}

/** FAQPage structured data, word for word the page's text. */
export function faqStructuredData(content: HelpContent): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: content.groups.flatMap((g) =>
      g.answers.map((a) => ({
        '@type': 'Question',
        name: a.question,
        acceptedAnswer: { '@type': 'Answer', text: answerText(a) },
      }))
    ),
  };
}
