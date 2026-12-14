import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { NOINDEX, pageMetadata } from '@/lib/seo';

// /sign-up's title (HQ 2026-11-17-101); kept out of search (HQ 2026-12-14-016 ruling 3).
export const metadata: Metadata = { ...pageMetadata('Sign Up | SpriteBrew'), robots: NOINDEX };

export default function SignUpLayout({ children }: { children: ReactNode }) {
  return children;
}
