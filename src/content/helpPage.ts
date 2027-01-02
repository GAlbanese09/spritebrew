/**
 * The help page's text (/help), kept as data so SUP and COM can change an
 * answer without touching code: support/help-page-text.md, SUP draft 3
 * (sha256 7c9b05b4), with COM's editing answers folded in, and its foot from
 * SUP room/2026-12-29-167. DESIGN's ticket
 * (design/tickets/help-page.md, 1324186a; approved HQ 2026-12-29-150) is the
 * page; src/lib/helpContent.ts reads this.
 *
 * The form:
 *   "## Group title" starts a group; "### Question" starts an answer, and the
 *   paragraphs under it are the answer. "{#anchor}" after a title names its
 *   link; without it, the link is made from the title. "[words](/path)" is a
 *   link. "## Still stuck? {#still-stuck}" is the page's foot.
 *
 * DRAFT COPY until George reads the page (HQ -150). It says "Edit" and the
 * Download menu are live (HQ -205's ships 2 and 3), and, with the editor's
 * new panel, that "Check this sheet" sits under Fix and check (SUP
 * 2026-12-29-208). SUP keeps the other versions in
 * support/help-page-draft.md. The AI mark answer is DESIGN's
 * (specs/ai-mark.md draft 2, section 3), under "Fixing and editing" (HQ
 * 2026-12-29-356 item 4).
 */

export const HELP_MARKDOWN = `## Making a sprite

### Can I try SpriteBrew before paying?

Yes. A new account starts with 15 tokens, enough for 3 Retro Arcade sprites. You get 3 free tokens each day you visit, 6 on every 7th day in a row, and 5 more for joining the newsletter. The sprite slicer, the pixel editor and background removal are free and use no tokens.

### How do I make my first sprite?

Open Generate, choose Create Sprite, describe your character, item or icon, and press Generate. Each style shows what it costs before you press. Sprites usually take about 30 seconds, sometimes up to a minute and a half.

### My reference image won't upload. {#upload-formats}

Use a PNG, JPG, WEBP or GIF file. "Could not read image file." means the browser could not open it as a picture: save it again as a PNG in your art app and add it once more. You can add up to 9 reference images.

### It's taking a long time.

Animations usually take about 2 minutes, sometimes up to 4; if it runs past that, the page says "Taking longer than usual. Still brewing, hang on." If the page reloads or you close it, the job keeps running and the result lands in your Gallery. Pressing Generate again starts a second job and charges again.

### Where is my work kept? {#where-is-my-work}

Everything you generate is saved to your account, in the Gallery. If the Gallery says "Could not load your gallery. Please try again.", your sprites are still saved: check your connection and reload the page. What you do in the editor (drafts, layers, palettes) is kept in this browser only: another browser or device won't have it, and clearing this site's data removes it. In Safari, on a Mac, iPhone or iPad, it is also removed after 7 days of using Safari without opening SpriteBrew. Download what you want to keep.

## Animating

### What's the difference between Animate from Text and Animate My Character?

Animate from Text makes a moving sprite sheet from a description, with no picture needed. Animate My Character moves your own pixel character: upload it and pick an action such as Walk, Idle or Jump, or describe your own with Custom Action.

### My animation came back as the wrong action.

Say who the character is and what it does, like "the armored knight runs, keeping his armor, cape and sword". One or two words often give an animation that barely moves. If a result is clearly not what you asked for, write to us with the time you made it; we read every message.

### Why does Custom Action cost more?

Custom Action is 50 tokens, because each one costs us more to make than the other actions.

### The card under my animation says some frames have leftover background. {#leftover-background}

After Animate My Character, the result is checked for bits of the old background, such as a pink fringe or specks near your character. "Clean leftover background" removes it, "Take out" drops the flagged frames, and "Not a problem" hides the flag. Download saves what you see; "Download as delivered" keeps the frames as they came.

## Fixing and editing

### How do I open an Aseprite file and keep its layers? {#aseprite}

Go to Edit, then drop the file on "Upload image to edit" or press "Browse files" (.aseprite files up to 50 MB). A line says what opened, for example "Opened two-layers.aseprite with 4 layers. Your file is unchanged." Hidden and reference layers come in as they were. To save it back with its layers, tags and frame timing, press Download and choose "Aseprite file"; if the save would drop something the file had, a box lists it first under "Saving does not keep:". Upload & Slice also opens Aseprite files, but flattens them to one image and leaves hidden and reference layers out.

### How do I download every frame? {#download-frames}

Press Download in the editor and choose "Sheet (PNG)" for every frame in one picture (the line under it says how they're laid out, for example "12 frames, 4 across"), "This frame (PNG)" for the frame you're on, or "Aseprite file" to keep your layers. A sprite with one frame shows "Image (PNG)" instead.

### How do I check and clean up my sheet? {#check-sheet}

In Edit, press "Check this sheet" under Fix and check. It flags things such as a different character, frames that barely move and leftover background, and offers a fix where it has one; it does not look for white patches or stray marks. "Clean leftover background" in the same group removes old background, pink or white, and marks with a dashed outline what may be part of your art; "Clean the marked pixels too" takes those as well. To erase the same patch on every frame, pick Erase area and choose "Every frame": it matches the same color at the same spot, so on a moving sprite it may touch only a few frames, and Undo puts every frame back. On Upload & Slice, if Align frames says "Could not read these frames. Try slicing again.", slice the sheet again, then press Align frames.

### How do I open a Gallery sprite in the editor? {#open-from-gallery}

Press Edit on the sprite in your Gallery. When SpriteBrew can tell its frame size, it opens in the editor with its frames in order. When it can't, it opens in Upload & Slice first: check the frame size, then press "Open in the editor".

### How do I export for Godot, or as a GIF? {#export}

On export, choose the Godot 4 preset. You get the sheet, a SpriteFrames file with every animation, and a starter scene that plays the first one with crisp pixels; put all three in your project's top folder. For a GIF, choose Animated GIF. If it says "Could not make the GIF. Try a smaller scale.", pick a smaller GIF scale, such as 2x or 1x.

### Do the files I download say they were made with AI? {#ai-mark}

Yes. Every PNG and GIF with AI-made pixels carries a short hidden mark saying it was made with AI in SpriteBrew, when, and a random file id. It never holds your name, your account or your words. Sprites you start blank or bring in from a file get no mark, unless the file already carries ours: then it keeps it. Game engines and some editors drop the mark when they re-pack a file. You can check any file on [Check a file's AI mark](/ai-mark).

## Tokens, payments and your account

### My tokens were used but nothing came out. {#generation-failed}

If a generation fails, its tokens come back on their own and the page says "Your tokens have been refunded." If the page reloaded or closed while it ran, look in your Gallery after a minute: the result is likely there. If neither, write to support@spritebrew.com from your account's email with the time, and we'll check your account.

### How do I buy tokens, and what if my payment fails?

Buy Tokens lists the packs; each is a one-time purchase, not a subscription. You pay on Stripe's checkout page, and we never see or store your card number. If a card is refused there, try another card or payment method; if you were charged and the tokens didn't arrive, write to support@spritebrew.com from your account's email. ([Privacy Policy](/privacy), section 3)

### Can I get a refund?

You can ask for a full refund of a token pack within 14 calendar days of buying it, as long as none of its tokens have been used. Email support@spritebrew.com with the subject "Refund Request", your account email and the rough date of purchase. ([Refund Policy](/refund-policy))

### Who owns what I make, and can I sell it?

You own the sprites and images you make with SpriteBrew and can use them for any lawful purpose, including commercial use in games and other projects. You may not use them to train AI. ([Terms](/terms))

### Does SpriteBrew train AI on my uploads?

No. SpriteBrew does not use your prompts or images to train AI models. The service that makes the art may use prompts and uploaded images to train its own models, if they are anonymized and cannot identify a person; yours may be among them. ([Privacy Policy](/privacy), section 2)

### How do I delete my account?

Email support@spritebrew.com from your account's email address. We delete your account, balance and history, images, newsletter subscription and generation records, and email you when it's done. If you write from another address, we first confirm with your account email. ([Privacy Policy](/privacy), section 7)

## Still stuck? {#still-stuck}

Write to support@spritebrew.com from your account's email. Say what you tried and roughly when it happened. We read every message.
`;
