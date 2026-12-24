// The account in the sidebar (design/tickets/sidebar-email.md, approved by HQ
// 2026-12-23-018): the name shown never falls back to any part of the email,
// so a screenshot or a stream of the sidebar shows no address. The email sits
// behind "Show email" in Sidebar.tsx. Pure, so the offline test
// (scripts/sidebar-email-test.mjs) pins every word and rule.

export const SIGNED_IN_NAME = 'Signed in';
export const SHOW_EMAIL_LABEL = 'Show email';
export const HIDE_EMAIL_LABEL = 'Hide email';

/** The two name fields of a signed-in user, as Clerk gives them. */
export interface IdentityNames {
  firstName?: string | null;
  username?: string | null;
}

/** First name, then username, then "Signed in". A blank one counts as none,
 *  and one holding an @ is skipped, since it may be an address. */
export function identityName(user: IdentityNames | null | undefined): string {
  for (const v of [user?.firstName, user?.username]) {
    const t = (v ?? '').trim();
    if (t && !t.includes('@')) return t;
  }
  return SIGNED_IN_NAME;
}

/** The letter in the round avatar when there is no picture. */
export function avatarLetter(name: string): string {
  return name.charAt(0).toUpperCase();
}
