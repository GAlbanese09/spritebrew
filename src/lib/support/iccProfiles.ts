/**
 * The colour profiles a screenshot may keep (specs/support-inbox.md draft 9,
 * 4.11): sRGB IEC61966-2.1 and the Display P3 profiles Apple's phones and
 * Macs write, matched by the sha256 of their exact bytes. Any other profile
 * is dropped, because a custom one can name a person's display.
 *
 * Collected by BUILD on Dec 11, 2026 from real image files on George's Mac
 * (photos from an iPhone and a Mac, and the HP sRGB profile as cameras and
 * editors embed it). A Mac screenshot carries its display's own profile,
 * which this list leaves out on purpose.
 */

export const PROFILE_NAMES = [
  'sRGB IEC61966-2.1 (HP, 3,144 bytes)',
  'sRGB IEC61966-2.1 (HP, 3,144 bytes, second header)',
  'Display P3 (Apple, 536 bytes, 2022)',
  'Display P3 (Apple, 548 bytes, 2017)',
] as const;

export const ALLOWED_PROFILES: ReadonlySet<string> = new Set([
  'a8e4d0dcd76a6ca2dff3aa8dbd251d465bc826836807ec0dbb3e790ff3d54fbf',
  '2b3aa1645779a9e634744faf9b01e9102b0c9b88fd6deced7934df86b949af7e',
  '0ff6958f98684c61f6bbdce1368ddeaf3873baf84545baba482e920d92a914c0',
  'e468e89239fc0493d5e8fb9b014e91b210c6caa73c81edf04c3d21a734f377cc',
]);
