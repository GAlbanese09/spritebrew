import { TEXT_LINK } from '@/lib/textLink';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';

export const runtime = 'edge';

export const metadata: Metadata = pageMetadata(
  'Privacy Policy | SpriteBrew',
  'What SpriteBrew collects, why, the services it uses, and how to delete your data.',
);

export default function PrivacyPage() {
  return (
    <div className="max-w-2xl mx-auto px-6 py-12">
      <h1 className="text-lg font-display text-accent-amber mb-1">Privacy Policy</h1>
      <p className="text-xs font-mono text-text-muted mb-8">Last updated: January 14, 2027</p>

      <div className="space-y-6 text-sm font-mono text-text-secondary leading-relaxed">
        <p>
          SpriteBrew (&ldquo;we&rdquo;, &ldquo;us&rdquo;, &ldquo;our&rdquo;) is a pixel art sprite
          sheet generator built by George Albanese. This policy explains what data we collect, why,
          where it is kept, and how to delete it.
        </p>

        <section>
          <h2 className="text-sm font-display text-text-primary mb-3">1. Your account</h2>
          <div className="space-y-3">
            <p>
              You sign in through Clerk, our authentication provider. Clerk holds your email address
              and, if you sign in with GitHub, the name, username and profile photo GitHub shares
              with us.
            </p>
            <p>
              When an account is created, we check whether its email address belongs to a known
              disposable email service, to limit abuse of the free signup bonus.
            </p>
            <p>
              We keep your token balance for as long as your account exists, and a log of your token
              credits and debits for 90 days.
            </p>
            <p>
              We also keep small records that run the free tier and bonuses, for as long as your
              account exists: your signup grant, your daily login streak, how many free generations
              you have used, which one-time bonuses you have claimed, and whether your signup email
              matched our list of disposable email services.
            </p>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-display text-text-primary mb-3">2. What you create</h2>
          <div className="space-y-3">
            <p>
              When you generate, your prompt, the style and size you chose, and any image you upload
              (a character to animate or a reference image) are sent to Retro Diffusion, which
              creates the art. We do not send them your name, email address or account id. Retro
              Diffusion&apos;s terms say it does not train AI on your prompts or uploaded images.
              They do let it use the art it creates to train and improve its own models. That is up
              to Retro Diffusion, not us.
            </p>
            <p>
              Each finished generation is saved to your account: the image in Cloudflare R2
              storage, and a gallery entry in Cloudflare KV with the first 300 characters of your
              prompt, the style and the date. Both stay until you delete them.
            </p>
            <p>
              While a generation runs and for up to an hour after it finishes (about a day if we owe
              you a refund for it), we keep a job record, including the result. A copy of the
              record is deleted after one day.
            </p>
            <p>
              An image you upload travels with its job through our processing queue and is removed
              from the queue when the job finishes. If a job runs into problems, its message, with
              your image, can move to a second queue that checks the result was delivered or your
              tokens were refunded. The message is removed from that queue once that check is done,
              which normally takes no more than a few hours.
            </p>
            <p>
              To find and fix failures, we record each generation&apos;s progress (when it started,
              whether it finished, any error message, the style and size, and any tokens refunded
              along with your token balance after the refund) with your account id. These records are deleted when your account is deleted. Logs
              from our processing service, which also carry your account id, are deleted after 7
              days.
            </p>
            <p>
              We also use these records to count, in totals only, how many accounts create
              something and what kinds of sprites people ask for: subjects (such as elves or
              dragons), styles and sizes. For subjects, a script counts keywords in the prompt text
              saved with your gallery entries. No one reads individual prompts for this, and any
              group smaller than 10 accounts is counted as &quot;other&quot;. Prompts you delete are
              not counted. We use these totals to decide what to improve and what to make next, and
              we share only the totals, never prompts or anything that identifies you.
            </p>
            <p>
              The sprite slicer, preview, export tools and pixel editor run in your browser. Files
              you open in them are not uploaded to us.
            </p>
            <p>
              Some things are kept only on your device, in your browser: a list of your recent
              generations (up to 50, each with its prompt and a small preview, and full images for
              up to the 10 most recent), your Animate settings and saved templates, editor drafts,
              a copy of your token balance, and your last sprite sheet in Sheet Tools, with its
              frames and groups. Deleting a generation from your gallery does not
              remove it from this list. Clearing your browser data removes these. It does not delete
              anything saved to your account. Nothing from your support messages is kept on your
              device.
            </p>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-display text-text-primary mb-3">3. Payments</h2>
          <div className="space-y-3">
            <p>
              Token packs are paid through Stripe. You enter your card details on Stripe&apos;s
              checkout page; we never see or store your card number.
            </p>
            <p>
              When you open a checkout, we record your account id, the time, your IP address, your
              browser&apos;s user agent, and your consent to receive the tokens right away. We keep
              this record for 400 days as evidence in case a payment is disputed, whether or not you
              complete the purchase. We also send your account id, IP address and the time of your
              consent to Stripe with the checkout.
            </p>
            <p>
              When a payment succeeds, we keep a record of it (your account id, the pack, the tokens,
              the amount and Stripe&apos;s payment ids) and mark your account as a paying account.
              These records have no set expiry.
            </p>
            <p>
              If a payment is refunded, we take back tokens from your balance and keep a record of
              the refund. If that leaves your balance below zero, your account cannot
              generate until we lift the block by hand, so contact us to resolve it. If a payment is
              disputed (a chargeback), we take back its tokens and permanently stop the account from
              generating. Neither step deletes your account or your data. For refunds and disputes
              we keep evidence about the purchase, including a copy of the checkout record above,
              for 400 days from the refund or dispute. We also keep, with no set expiry, how many
              refunds you have had, the date of the last one, a record of any dispute and any block
              on the account. We may add the email address and card fingerprint used for the
              payment (a code Stripe uses to recognize a card, not the card number) to
              fraud-prevention lists in our Stripe account.
            </p>
            <p>Stripe keeps its own records of your payments, as the law requires.</p>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-display text-text-primary mb-3">
            4. Newsletter, waitlist, survey and support messages
          </h2>
          <div className="space-y-3">
            <p>
              If you subscribe to the newsletter inside the app, we add your account email address
              to our mailing list at Resend and give you a one-time token bonus. Ask us at any time
              and we will remove you.
            </p>
            <p>
              If you join the Pixel Pass waitlist, we keep your email address until you ask us to
              remove it.
            </p>
            <p>If you answer our survey, your answers are collected by Tally.</p>
            <p>
              If you send us a message in the app, we keep it with its topic (such as a question or
              a refund), the page you sent it from, your browser family, whether you were on a phone
              or a computer, and the app version. We also keep our replies, which messages have been
              read, a log of each thing our staff do in the support inbox (such as opening or
              replying to your conversation, with your account id, the staff member&apos;s account and
              the sign-in session they used), and a log of each notice we send about it. Only our
              admins read your messages.
            </p>
            <p>
              You can attach a screenshot to a message. Before we store it, we remove details kept in
              the file besides the picture, such as location.
            </p>
            <p>
              We delete a conversation, with its screenshots, 365 days after its last message. Logs
              of what our staff do are deleted after 365 days, and logs of notices after 90 days.
            </p>
            <p>
              If we block an account for abuse, we keep a record of the block (the account and when)
              until we lift it or the account is deleted. We also keep a coded form of its email
              address, which is not readable, for one year, so the same address cannot write to us
              again from a new account.
            </p>
            <p>
              If we hold a screenshot for a report the law may require, we keep a record of the hold
              (the account, the conversation, the message&apos;s time and a fingerprint of the file)
              for as long as the hold lasts.
            </p>
            <p>If you email us, we keep the conversation.</p>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-display text-text-primary mb-3">5. Services we use</h2>
          <div className="space-y-3">
            <ul className="space-y-2 list-none">
              <li>
                <strong className="text-text-primary">Clerk</strong> (clerk.com): sign-in and
                account management.
              </li>
              <li>
                <strong className="text-text-primary">Retro Diffusion</strong> (retrodiffusion.ai):
                creates the art from your prompts and uploaded images.
              </li>
              <li>
                <strong className="text-text-primary">Stripe</strong> (stripe.com): payments.
              </li>
              <li>
                <strong className="text-text-primary">Cloudflare</strong> (cloudflare.com): hosts
                the site, runs our processing queue, and stores the data described above (KV, R2,
                D1 and logs).
              </li>
              <li>
                <strong className="text-text-primary">Resend</strong> (resend.com): sends the
                newsletter if you subscribe, a daily operations report to our own inbox that
                includes shortened generation-job identifiers and failure and refund details, and
                support notices to our inbox and to you, which carry no message text.
              </li>
              <li>
                <strong className="text-text-primary">Discord</strong> (discord.com): sends us a
                notice when a support message is waiting, with no message or account details.
              </li>
              <li>
                <strong className="text-text-primary">Purelymail</strong> (purelymail.com): holds our
                email, including conversations with support@spritebrew.com.
              </li>
              <li>
                <strong className="text-text-primary">Tally</strong> (tally.so): our survey form.
              </li>
            </ul>
            <p>Each service&apos;s own privacy policy applies to the data it handles.</p>
            <p>
              We use Cloudflare Web Analytics to count page visits. It does not use cookies. We add
              no advertising scripts and no tracking cookies. Clerk sets the cookies that keep you
              signed in.
            </p>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-display text-text-primary mb-3">6. What we don&apos;t do</h2>
          <div className="space-y-3">
            <p>
              We do not sell or rent your data, and we do not share it with anyone for their own
              marketing. We do not track you across other websites.
            </p>
            <p>We do not use your prompts or images to train AI models.</p>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-display text-text-primary mb-3">7. Deleting your data</h2>
          <div className="space-y-3">
            <p>
              You can delete generations from your gallery, one at a time or using Clear all. The
              gallery shows your 50 most recent generations, and Clear all includes older
              generations saved to your account. For very large histories, you may need to refresh
              and clear again, or contact us for help. Deleting removes the image and its gallery
              entry. A temporary record of the job, which also holds the image, expires on
              its own about an hour after the generation finishes.
            </p>
            <p>
              To delete your account and everything tied to it, email{' '}
              <a href="mailto:support@spritebrew.com" className={TEXT_LINK}>
                support@spritebrew.com
              </a>{' '}
              from your account&apos;s email address, or ask us in{' '}
              <a href="/messages" className={TEXT_LINK}>
                Help &amp; messages
              </a>{' '}
              in the app. If you ask in the app, we first confirm by email to your account&apos;s
              address before we delete anything. We delete your account, balance and history,
              images, newsletter subscription, generation records, and support messages with their
              screenshots and logs, and email you when it is done. When you delete your account, we
              delete your messages and screenshots at once. Our database keeps automatic backup
              copies for 30 days, and then they are gone too. If you write from another address, we
              first confirm with your account email.
            </p>
            <p>
              We keep a record that you asked and that we deleted your data. Payment, refund and
              dispute records, and the fraud-prevention entries described in section 3, may be kept
              where we need them to handle disputes or prevent fraud. Stripe keeps its own payment
              records. Operations reports already emailed to our own inbox, which name jobs only by
              shortened identifiers, are not deleted. Backups clear themselves within 30 days, and
              logs within 7 days. Resend keeps its own logs of the notices it sent for 30 days; they
              carry no message text. A screenshot is also deleted with its message or conversation.
              If the law requires us to keep something, we keep it only as long as the law requires,
              and then delete it. If we hold a screenshot for a report the law may require, we keep
              all of that account&apos;s support messages and screenshots, including any removed,
              until every such hold is lifted, and then delete them as this section says.
            </p>
            <p>You can also ask us for a copy of your data, including your messages and screenshots.</p>
            <p>Clearing your browser data removes only what is on your device (see section 2).</p>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-display text-text-primary mb-3">8. Contact</h2>
          <p>
            For privacy questions or data requests, email{' '}
            <a href="mailto:support@spritebrew.com" className={TEXT_LINK}>
              support@spritebrew.com
            </a>
            .
          </p>
        </section>

        <section>
          <h2 className="text-sm font-display text-text-primary mb-3">9. Changes to this policy</h2>
          <p>
            We update this policy when SpriteBrew changes how it handles data, and change the date at
            the top. Significant changes are noted on our{' '}
            <a href="/updates" className={TEXT_LINK}>
              Updates page
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
