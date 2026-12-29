// scripts/touch-targets-test.mjs
//
// Offline pins for the 44 px touch targets (PILOT 2026-11-25-103 item 14;
// DESIGN 2026-11-30-027): each control below carries its touch size in its
// class names, so a later edit that drops it fails here. Mouse layouts do not
// change (the sizes are behind `pointer-coarse:`). Run from the repo root:
// `node scripts/touch-targets-test.mjs`. Reads files only.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; };

// [file, the class string as it must read, how many times]
const PINS = [
 ["src/app/page.tsx", "className=\"inline-flex items-center gap-2 text-xs text-[#d4871c] hover:text-[#e8991f] transition-colors mt-2 pointer-coarse:min-h-11\"", 1],
 [
  "src/components/ui/Button.tsx",
  "sm: 'px-3 py-1.5 text-xs min-h-11 min-w-11 md:min-h-0 md:min-w-0 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11',",
  1
 ],
 [
  "src/components/ui/Button.tsx",
  "md: 'px-4 py-2 text-sm min-h-11 min-w-11 md:min-h-0 md:min-w-0 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11',",
  1
 ],
 [
  "src/app/gallery/page.tsx",
  "className={`px-3 py-1.5 rounded-md text-sm transition-colors pointer-coarse:min-h-11 ${\n              filter === mode",
  1
 ],
 [
  "src/app/gallery/page.tsx",
  "min-h-11 min-w-11 md:min-h-0 md:min-w-0 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11 opacity-100",
  1
 ],
 [
  "src/app/upload/page.tsx",
  "className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-mono cursor-pointer transition-colors pointer-coarse:min-h-11\n              ${sliceMode",
  2
 ],
 [
  "src/components/sprites/UploadZone.tsx",
  "className=\"ml-auto sm:ml-0 flex-shrink-0 p-1.5 rounded pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:justify-center text-text-muted",
  1
 ],
 [
  "src/components/sprites/SlicerConfig.tsx",
  "className={`px-2 py-1 rounded text-[10px] font-mono transition-colors cursor-pointer pointer-coarse:min-h-11\n",
  1
 ],
 [
  "src/components/sprites/SlicerConfig.tsx",
  "className=\"w-full rounded bg-bg-elevated border border-border-default px-3 py-2 pointer-coarse:min-h-11\n",
  5
 ],
 [
  "src/components/sprites/SlicerConfig.tsx",
  "className=\"w-full rounded bg-bg-elevated border border-border-subtle px-3 py-2 pointer-coarse:min-h-11\n",
  2
 ],
 [
  "src/components/sprites/ExportConfig.tsx",
  "flex items-center gap-2 px-3 py-2 rounded border text-xs font-mono cursor-pointer transition-colors pointer-coarse:min-h-11\n",
  1
 ],
 [
  "src/components/sprites/ExportConfig.tsx",
  "<label className=\"flex items-center gap-2 text-xs font-mono text-text-secondary cursor-pointer pointer-coarse:min-h-11\">",
  9 // 5, the project palette's two options (P2), the variants' palette swap (recolor variants slice 2), and the normal map box
 ],
 [
  "src/components/sprites/ExportConfig.tsx",
  "className=\"w-20 rounded bg-bg-elevated border border-border-default px-2 py-1 pointer-coarse:min-h-11\n",
  4
 ],
 [
  "src/components/sprites/ExportConfig.tsx",
  "className=\"w-16 rounded bg-bg-elevated border border-border-default px-2 py-1 pointer-coarse:min-h-11\n",
  1
 ],
 [
  "src/components/sprites/ExportConfig.tsx",
  "className=\"flex-1 min-w-0 max-w-xs rounded bg-bg-elevated border border-border-default px-2 py-1 pointer-coarse:min-h-11\n",
  1
 ],
 [
  "src/app/updates/page.tsx",
  "<summary className=\"flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 pointer-coarse:min-h-11 ",
  1
 ],
 [
  "src/app/page.tsx",
  "<Link href=\"/\" aria-label=\"SpriteBrew\" className=\"flex items-center gap-2 pointer-coarse:min-h-11\">",
  1
 ],
 [
  "src/app/page.tsx",
  "className=\"px-4 py-2 rounded text-xs font-mono font-semibold pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:min-h-11\n",
  2
 ],
 [
  "src/app/page.tsx",
  "<button className=\"px-4 py-2 rounded text-xs font-mono pointer-coarse:min-h-11\n",
  1
 ],
 [
  "src/app/page.tsx",
  "className=\"block text-center px-4 py-2.5 rounded-lg text-xs font-semibold pointer-coarse:min-h-11 pointer-coarse:flex pointer-coarse:items-center pointer-coarse:justify-center\n",
  2
 ],
 [
  "src/app/page.tsx",
  "className=\"flex-1 min-w-0 rounded-lg border px-3 py-2 text-xs font-mono pointer-coarse:min-h-11\n",
  1
 ],
 [
  "src/app/page.tsx",
  "className=\"px-3 py-2 rounded-lg text-xs font-mono font-semibold pointer-coarse:min-h-11\n            border border-[#d4871c]/30",
  1
 ],
 ["src/components/sprites/FrameGrid.tsx", "className=\"text-[10px] font-mono text-text-muted hover:text-text-primary cursor-pointer pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:justify-center\"", 2],
 ["src/components/sprites/FrameGrid.tsx", "className=\"group/pencil absolute top-1.5 right-1.5 w-5 h-5 pointer-coarse:-top-1.5 pointer-coarse:-right-1.5 pointer-coarse:w-11 pointer-coarse:h-11 flex", 1],
 ["src/components/sprites/AnimationPanel.tsx", "className={`px-2 py-1 rounded text-[9px] font-mono cursor-pointer transition-colors pointer-coarse:min-h-11 ${", 2],
 ["src/components/sprites/AlignFramesPanel.tsx", "className=\"w-full max-w-xs min-h-11 md:min-h-0 md:pointer-coarse:min-h-11 rounded", 1],
 ["src/app/page.tsx", "<a href=\"/terms\" className=\"hover:text-text-primary focus-visible:text-text-primary transition-colors inline-flex items-center justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11\">", 1],
 ["src/components/layout/WhatsNew.tsx", "className=\"w-full px-4 py-2.5 rounded-md bg-accent-amber text-bg-primary text-sm font-mono font-semibold pointer-coarse:min-h-11\n", 1]
];

for (const [file, cls, times] of PINS) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const found = text.split(cls).length - 1;
  check(`${path.basename(file)}: ${cls.trim().slice(0, 60).replace(/\n/g, ' ')} (x${times})`, found === times);
}

// The pencil's 44 px is its button; the box you see stays 20 px, as before.
{
  const fg = fs.readFileSync(path.join(ROOT, 'src/components/sprites/FrameGrid.tsx'), 'utf8');
  check('FrameGrid: the pencil\'s visible box is a 20 px span inside its button',
    /<span\s+aria-hidden\s+className="w-5 h-5 flex items-center justify-center rounded bg-bg-primary\/80 border border-border-default text-text-muted group-hover\/pencil:text-accent-amber group-hover\/pencil:bg-bg-primary"\s*>\s*<Pencil size=\{10\} \/>/.test(fg));
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
