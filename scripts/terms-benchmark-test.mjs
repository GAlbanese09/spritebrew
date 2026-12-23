// scripts/terms-benchmark-test.mjs
//
// The Terms after Retro Diffusion's December 14 terms (HQ 2026-12-20-008,
// DESIGN -012; SUP -006): "No AI training" also bars benchmarking a model
// to build a competing model or service, and Acceptable Use bars working
// out the AI models behind SpriteBrew. The page is rendered to HTML and the
// two paragraphs compared word for word; "Last updated" moves; nothing else
// in those paragraphs changes. Run from the repo root:
// `node scripts/terms-benchmark-test.mjs`. Writes only its esbuild bundle,
// to local/.terms-benchmark-test (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.terms-benchmark-test');
const outfile = path.join(OUT, 'terms.mjs');
await build({
  entryPoints: [path.join(ROOT, 'src/app/terms/page.tsx')], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent',
  jsx: 'automatic', alias: { '@': path.join(ROOT, 'src') }, external: ['react', 'react-dom', 'next'],
});
const terms = await import(pathToFileURL(outfile).href + '?' + Date.now());
const { renderToStaticMarkup } = await import('react-dom/server');
const React = await import('react');

let failed = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : ' ' + JSON.stringify(detail).slice(0, 400)}`);
  if (!ok) failed++;
};
const decode = (s) => s.replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const text = (s) => decode(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const T = renderToStaticMarkup(React.createElement(terms.default));
const sectionOf = (heading) => {
  const at = T.indexOf(`>${heading}</h2>`);
  return at < 0 ? '' : T.slice(at, T.indexOf('</section>', at));
};
const paras = (section) => [...section.matchAll(/<(p|h3)[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ tag: m[1], text: text(m[2]) }));

// DESIGN 2026-12-20-012, item 1: one clause added; and DESIGN -028 (AUDIT
// terms-benchmark-1 r1 L1): "for that" becomes "for any of these", so the
// dataset words cover every use before them.
const NO_TRAINING = "SpriteBrew's AI art is made with Retro Diffusion's models, and their terms require this rule. Unless Retro Diffusion has given you written permission, you may not use art generated with SpriteBrew to train, fine-tune, distill, evaluate or otherwise improve any AI or machine-learning model, benchmark one to build a competing model or service, build a dataset for any of these, or let anyone else do any of this. This covers the art in any format, and edited copies of it. It applies even though you own the art. It does not cover pictures you drew yourself and upload (not ones made with SpriteBrew or another AI tool), or your own edits of them.";
// Item 2: one sentence, right after the API sentence.
const MODELS = "Don't try to work out the AI models behind SpriteBrew, such as their weights, design or training data, by reverse engineering, probing or any other means.";

{
  const parts = paras(sectionOf('Your Generated Content'));
  const i = parts.findIndex((p) => p.tag === 'h3' && p.text === 'No AI training');
  check('b1 "No AI training": the paragraph with "benchmark one to build a competing model or service" and "build a dataset for any of these", word for word', i >= 0 && parts[i + 1]?.text === NO_TRAINING, parts[i + 1]?.text);
}
{
  const first = paras(sectionOf('Acceptable Use'))[0]?.text ?? '';
  check('b2 Acceptable Use: the models sentence right after the API sentence, before the accounts sentence',
    first.includes(`Don't attempt to reverse-engineer, scrape, or abuse the API. ${MODELS} Don't create multiple accounts to circumvent free tier limits.`), first.slice(-420));
  check('b3 the models sentence appears once on the page', text(T).split(MODELS).length === 2);
}
{
  const open = text(sectionOf('Open Source'));
  check('b4 the page bars no work on its own source code: no "source code" in Acceptable Use, and the Open Source section still offers it under the AGPL',
    !/source code/i.test(text(sectionOf('Acceptable Use'))) && /AGPL-3\.0/.test(open), open.slice(0, 160));
}
{
  const d = (text(T).match(/Last updated: ([A-Z][a-z]+ \d{1,2}, \d{4})/) ?? [])[1];
  check('b5 "Last updated" is the day the change ships, December 23, 2026 (reset before READY if the day moves)', d === 'December 23, 2026', d);
  const src = fs.readFileSync('src/app/terms/page.tsx', 'utf8');
  check('b6 no em dash on the page, and Retro Diffusion named only where it was (five times)', !src.includes('\u2014') && (text(T).match(/Retro Diffusion/g) ?? []).length === 5, (text(T).match(/Retro Diffusion/g) ?? []).length);
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
