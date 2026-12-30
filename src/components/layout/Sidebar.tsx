'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Home,
  UploadCloud,
  PlayCircle,
  Download,
  Sparkles,
  Images,
  Coins,
  MessageCircle,
  Pencil,
  Scaling,
  X,
  LogIn,
  CircleHelp,
} from 'lucide-react';
import { Show, SignInButton, useClerk, useUser, useAuth } from '@clerk/react';
import Badge from '@/components/ui/Badge';
import { useSpriteStore } from '@/stores/spriteStore';
import { FEEDBACK_URL, BETA_TOOLTIP } from '@/lib/externalLinks';
import EmailListPanel from '@/components/account/EmailListPanel';
import FlameIcon from '@/components/rewards/FlameIcon';
import { CURRENT_VERSION } from '@/lib/changelog';
import { claimDailyRewardOnce, resetDailyRewardClaim } from '@/lib/dailyRewardClient';
import { avatarLetter, HIDE_EMAIL_LABEL, identityName, SHOW_EMAIL_LABEL } from '@/lib/accountIdentity';

const NAV_ITEMS = [
  { href: '/', label: 'Home', icon: Home, soon: false },
  { href: '/upload', label: 'Upload', icon: UploadCloud, soon: false },
  { href: '/preview', label: 'Preview', icon: PlayCircle, soon: false },
  { href: '/export', label: 'Export', icon: Download, soon: false },
  { href: '/gallery', label: 'Gallery', icon: Images, soon: false },
  { href: '/editor', label: 'Edit', icon: Pencil, soon: false },
  { href: '/resize', label: 'Resize', icon: Scaling, soon: false },
  { href: '/generate', label: 'Generate', icon: Sparkles, soon: false },
  { href: '/buy-tokens', label: 'Buy Tokens', icon: Coins, soon: false },
  // DESIGN design/tickets/help-page.md section 3 (approved HQ 2026-12-29-150).
  { href: '/help', label: 'Help', icon: CircleHelp, soon: false },
];

interface SidebarProps {
  open: boolean;
  /** Closes the drawer; `restoreFocus` puts focus back on the menu button
   *  (not after a link, which leaves the page). */
  onClose: (restoreFocus: boolean) => void;
}

export default function Sidebar({ open, onClose }: SidebarProps) {
  const pathname = usePathname();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const close = () => onClose(false);

  // Opening the drawer moves focus into it (external audit SB-18).
  useEffect(() => {
    if (open) closeButtonRef.current?.focus();
  }, [open]);

  return (
    <>
      {/* Mobile overlay */}
      {open && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => onClose(true)}
        />
      )}

      {/* Below 1024 px a closed drawer is hidden, so it is out of the tab
          order and the accessibility tree (external audit SB-18). Opening
          shows it at once, so focus can move in; closing hides it when the
          slide ends. From 1024 px it is the sidebar. */}
      <aside
        id="app-sidebar"
        aria-label="Main navigation"
        className={`
          fixed top-0 left-0 z-50 flex h-full w-[var(--sidebar-width)] flex-col
          overflow-y-auto overscroll-contain
          border-r border-border-default bg-bg-secondary
          duration-200 ease-in-out
          lg:visible lg:translate-x-0
          ${open ? 'visible translate-x-0 transition-transform' : 'max-lg:invisible -translate-x-full transition-[transform,visibility]'}
        `}
      >
        {/* Logo */}
        <div className="flex items-center justify-between px-5 py-5 border-b border-border-subtle">
          <Link href="/" className="flex items-center gap-3" onClick={close}>
            <BrewIcon />
            {/* One word on one line, so it reads as SpriteBrew (DESIGN 2026-12-14-026). */}
            <span className="font-display text-[11px] text-accent-amber leading-tight tracking-wide whitespace-nowrap">
              SpriteBrew
            </span>
          </Link>
          <a
            href={FEEDBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
            title={BETA_TOOLTIP}
            className="text-[9px] font-mono font-bold tracking-wider px-1.5 py-0.5 rounded
              bg-accent-amber text-bg-primary hover:bg-accent-amber/80 transition-colors
              cursor-pointer select-none"
          >
            BETA
          </a>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => onClose(true)}
            aria-label="Close menu"
            className="lg:hidden p-1 text-text-muted hover:text-text-primary cursor-pointer pointer-coarse:min-h-11 pointer-coarse:min-w-11 inline-flex items-center justify-center"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Nav links */}
        <nav aria-label="Main navigation" className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon, soon }) => {
            const active = pathname === href;
            const className = `
                  flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-mono
                  transition-all duration-150 group
                  ${active
                    ? 'bg-accent-amber-glow text-accent-amber text-glow-amber'
                    : soon
                      ? 'text-text-disabled cursor-default'
                      : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
                  }
                `;
            const children = (
              <>
                <Icon
                  size={18}
                  className={active ? 'text-accent-amber' : soon ? 'text-text-disabled' : 'text-text-muted group-hover:text-text-primary'}
                />
                <span className="flex-1">{label}</span>
                {soon && <Badge variant="muted">Soon</Badge>}
              </>
            );

            // /buy-tokens uses <a> to avoid Next.js RSC prefetch 404s on Cloudflare
            if (href === '/buy-tokens') {
              return (
                <a key={href} href={href} onClick={close} className={className}>
                  {children}
                </a>
              );
            }

            return (
              <Link
                key={href}
                href={soon ? '#' : href}
                onClick={soon ? (e) => e.preventDefault() : close}
                className={className}
              >
                {children}
              </Link>
            );
          })}
        </nav>

        {/* Feedback link */}
        <div className="px-3 pb-2">
          <a
            href={FEEDBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-mono
              text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-all duration-150 group"
          >
            <MessageCircle
              size={18}
              className="text-text-muted group-hover:text-text-primary"
            />
            <span>Feedback</span>
          </a>
        </div>

        {/* Auth section */}
        <div className="px-3 py-3 border-t border-border-subtle">
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="flex items-center justify-center gap-2 w-full px-3 py-2 rounded-md
                bg-accent-amber text-bg-primary text-xs font-mono font-semibold
                hover:bg-accent-amber-strong cursor-pointer transition-colors">
                <LogIn size={14} />
                Sign In to Generate
              </button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <UserIdentity />
            <TokenBalanceDisplay />
            <StreakIndicator />
            <div className="px-2">
              <EmailListPanel variant="compact" />
            </div>
          </Show>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border-subtle space-y-1.5">
          <a
            href="/updates"
            onClick={close}
            title="See all updates"
            aria-label={`SpriteBrew v${CURRENT_VERSION}, see all updates`}
            className="block text-[10px] text-text-muted font-mono uppercase tracking-widest hover:text-text-primary transition-colors"
          >
            SpriteBrew v{CURRENT_VERSION}
          </a>
          <div className="flex gap-2 text-[9px] font-mono">
            <a href="/privacy" onClick={close} className="text-text-muted hover:text-text-primary transition-colors">
              Privacy
            </a>
            <span className="text-text-muted/40">&middot;</span>
            <a href="/terms" onClick={close} className="text-text-muted hover:text-text-primary transition-colors">
              Terms
            </a>
            <span className="text-text-muted/40">&middot;</span>
            <a href="/refund-policy" onClick={close} className="text-text-muted hover:text-text-primary transition-colors">
              Refunds
            </a>
            {/* "Help" ends the row (DESIGN design/tickets/help-page.md, section 3). */}
            <span className="text-text-muted/40">&middot;</span>
            <a href="/help" onClick={close} className="text-text-muted hover:text-text-primary transition-colors">
              Help
            </a>
            {/* "Feedback" once, in the menu's list with its icon (DESIGN
                design/editor-panel.md section 4, item 5). */}
          </div>
        </div>
      </aside>
    </>
  );
}

/** Avatar + email row + custom sign-out button for the signed-in user.
 *
 * Clerk's built-in <UserButton> POSTs to the current page URL during sign-out,
 * which returns 405 on Cloudflare Pages static routes. Using useClerk().signOut()
 * directly avoids the POST entirely and gives us a manual router.push('/') after.
 */
function UserIdentity() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const router = useRouter();

  const email = user?.primaryEmailAddress?.emailAddress ?? '';
  // Never a part of the email (design/tickets/sidebar-email.md).
  const name = identityName(user);
  const imageUrl = user?.imageUrl;
  // Hidden on every page load and never stored, so a stream or a screenshot
  // after a reload shows no address.
  const [emailShown, setEmailShown] = useState(false);
  const emailId = useId();

  const handleSignOut = async () => {
    resetDailyRewardClaim();
    await signOut();
    router.push('/');
  };

  return (
    <div className="px-2 py-1 space-y-2">
      <div className="flex items-center gap-2.5">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt="Profile"
            className="w-8 h-8 rounded-full border border-border-default flex-shrink-0"
          />
        ) : (
          <div className="w-8 h-8 rounded-full bg-accent-amber-glow border border-border-default flex items-center justify-center flex-shrink-0">
            <span className="text-[11px] font-mono text-accent-amber">
              {avatarLetter(name)}
            </span>
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-mono text-text-primary truncate">{name}</p>
          {email && (
            <>
              <button
                type="button"
                onClick={() => setEmailShown((v) => !v)}
                aria-expanded={emailShown}
                aria-controls={emailId}
                className="relative text-[9px] leading-[12px] font-mono text-text-muted hover:text-accent-amber cursor-pointer transition-colors after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] pointer-coarse:after:-inset-y-[16px]"
              >
                {emailShown ? HIDE_EMAIL_LABEL : SHOW_EMAIL_LABEL}
              </button>
              <p id={emailId} hidden={!emailShown} className="text-[9px] font-mono text-text-muted truncate">
                {emailShown ? email : ''}
              </p>
            </>
          )}
        </div>
      </div>
      <button
        onClick={handleSignOut}
        className="text-[10px] font-mono text-text-muted hover:text-accent-amber cursor-pointer transition-colors"
      >
        Sign out
      </button>
    </div>
  );
}

/** Token balance indicator: fetches on mount and shows in the sidebar. */
function TokenBalanceDisplay() {
  const { userId, getToken } = useAuth();
  const tokenBalance = useSpriteStore((s) => s.tokenBalance);
  const setTokenBalance = useSpriteStore((s) => s.setTokenBalance);
  const restoreTokenBalance = useSpriteStore((s) => s.restoreTokenBalance);

  const fetchBalance = useCallback(async () => {
    if (!userId) return;
    try {
      const token = await getToken();
      const res = await fetch('/api/token-balance', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success) {
        setTokenBalance(data.balance);
        try { localStorage.setItem(`spritebrew_tokens_${userId}`, String(data.balance)); } catch { /* */ }
      }
    } catch { /* */ }
  }, [userId, getToken, setTokenBalance]);

  useEffect(() => {
    if (userId) {
      try {
        const cached = localStorage.getItem(`spritebrew_tokens_${userId}`);
        if (cached) restoreTokenBalance(parseInt(cached, 10));
      } catch { /* */ }
      fetchBalance();
    }
  }, [userId, restoreTokenBalance, fetchBalance]);

  if (!userId) return null;

  return (
    <div className="px-2 pt-2">
      <a href="/buy-tokens" className="text-[10px] font-mono text-accent-amber hover:underline transition-colors">
        🪙 {tokenBalance} tokens
      </a>
    </div>
  );
}

/**
 * Streak indicator under the token balance. Shows the current streak count
 * with a pixel-art flame, plus a tooltip explaining the every-7-days bonus.
 *
 * Claims the daily reward on mount through the shared claimer, which sends
 * one request per page load however often this remounts and whoever asks
 * first (EmailListPanel asks too), and applies the answer to the store. This
 * means the sidebar populates the streak even when the user lands on a page
 * other than Generate first.
 */
function StreakIndicator() {
  const { userId, getToken } = useAuth();
  const streakCount = useSpriteStore((s) => s.streakCount);

  useEffect(() => {
    if (!userId) return;
    void claimDailyRewardOnce(userId, getToken);
  }, [userId, getToken]);

  if (!userId) return null;

  const tooltip = 'Visit Generate daily to keep your streak alive. Every 7th day = double tokens!';
  const hasStreak = streakCount > 0;

  return (
    <div className="px-2 pt-1.5">
      <span
        title={tooltip}
        className={`inline-flex items-center gap-1.5 text-[10px] font-mono cursor-help select-none ${
          hasStreak ? 'text-accent-amber' : 'text-text-muted'
        }`}
      >
        <FlameIcon size={11} muted={!hasStreak} />
        {hasStreak ? `${streakCount} day${streakCount === 1 ? '' : 's'}` : 'Build a streak!'}
      </span>
    </div>
  );
}

/** Tiny pixel potion bottle icon */
function BrewIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      {/* Bottle neck */}
      <rect x="6" y="1" width="4" height="2" fill="#d4871c" />
      {/* Cork */}
      <rect x="6" y="0" width="4" height="1" fill="#8B7355" />
      {/* Bottle body */}
      <rect x="4" y="3" width="8" height="2" fill="#d4871c" opacity="0.6" />
      <rect x="3" y="5" width="10" height="8" rx="1" fill="#d4871c" opacity="0.8" />
      {/* Liquid */}
      <rect x="4" y="7" width="8" height="5" fill="#e8991f" />
      {/* Bubbles */}
      <rect x="6" y="8" width="1" height="1" fill="#fff" opacity="0.6" />
      <rect x="9" y="9" width="1" height="1" fill="#fff" opacity="0.4" />
      <rect x="7" y="10" width="1" height="1" fill="#fff" opacity="0.3" />
      {/* Highlight */}
      <rect x="4" y="5" width="1" height="6" fill="#fff" opacity="0.1" />
      {/* Base */}
      <rect x="3" y="13" width="10" height="1" fill="#d4871c" />
    </svg>
  );
}
