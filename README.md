<h1 align="center">
  <a href="https://spritebrew.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/readme/title-dark.png">
      <img src="docs/readme/title-light.png" alt="SpriteBrew" width="528">
    </picture>
  </a>
</h1>

<p align="center"><b>Pixel art sprite sheets for game developers.</b></p>

<p align="center">
  Make a character from a description, animate it, slice the sheet,
  fix it in the pixel editor, preview it and export it for your engine.
</p>

<p align="center">
  <a href="https://spritebrew.com"><img src="docs/readme/badges/try-it-free.svg" alt="Try it free at spritebrew.com" height="40"></a>
</p>

<p align="center">
  <a href="https://spritebrew.com">Site</a> ·
  <a href="https://spritebrew.com/updates">What's new</a> ·
  <a href="https://spritebrew.com/help">Help</a> ·
  <a href="https://tally.so/r/Y5oGp6">Feedback</a>
</p>

<p align="center">
  <img src="docs/readme/hero.gif" alt="A wizard in a blue robe and pointed hat walks with his staff, while green hills, grass and clouds pass behind him: an animation made with SpriteBrew" width="540">
  <br>
  <sub>The wizard was made with SpriteBrew. The scenes behind him are drawn for this page.</sub>
</p>

<p align="center">
  <a href="LICENSE"><img src="docs/readme/badges/license.svg" alt="License: AGPL-3.0"></a>
  <a href="https://spritebrew.com/updates"><img src="docs/readme/badges/updates.svg" alt="What's new: spritebrew.com/updates"></a>
</p>

**[spritebrew.com](https://spritebrew.com)** is the only official SpriteBrew site.

## What you can do

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/readme/generate.png" alt="The wizard standing with his staff, on grass under a blue sky" width="180"><br>
      <b>Make a character</b><br>
      <sub>Describe it in plain words and pick a style: characters, items, tiles, UI and animations. Each style shows its price in tokens first.</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/readme/animate.gif" alt="The wizard standing on the left, and the same wizard walking on the right" width="180"><br>
      <b>Animate it</b><br>
      <sub>Pick an action, such as walk, idle, attack or jump, or describe your own. Bring your own pixel character and it keeps its look.</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/readme/slice.png" alt="The wizard's 16 walking frames as a sprite sheet, with a grid showing where it is cut" width="180"><br>
      <b>Slice any sheet</b><br>
      <sub>Drop in a sheet and cut it on a grid, or let SpriteBrew find each sprite. Clean leftover background in one click, with one Undo.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="docs/readme/edit.png" alt="The wizard's hat, face and beard, zoomed in on a pixel grid" width="180"><br>
      <b>Touch it up</b><br>
      <sub>A pixel editor with drawing tools, layers, palettes, a frame timeline and onion skin, on a computer or a phone.</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/readme/preview.gif" alt="The wizard walking in front of a stone wall, on a flagstone floor" width="180"><br>
      <b>Preview it in motion</b><br>
      <sub>Play every animation, walk your character around with the arrow keys and try it on a few backgrounds.</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/readme/export.png" alt="Three of the wizard's walking frames side by side in one strip" width="240"><br>
      <b>Export to your engine</b><br>
      <sub>Seven formats, with a quick setup for Unity, Godot and GameMaker.</sub>
    </td>
  </tr>
</table>

The slicer, pixel editor, preview, export and resizer are free and need no account. AI generation needs a free account.

<details>
<summary><b>Every style</b></summary>

### Generate: every style

| Kind | Styles |
| --- | --- |
| Characters | Character (Pro), Fantasy, Platformer, Sprite Collection, Classic Pixel Art, Low Resolution, Retro Arcade, No Style (Fast) |
| Items | Inventory Items, FPS Weapon, Top-Down Item, Minecraft Item |
| Tiles | Hexagonal Tiles |
| UI | Typography, Skill / Spell Icon |
| Animations | 4-Angle Walking, Walking & Idle, Small Sprites, VFX Effects, Custom Animation |

Each still style's card opens an example of what it makes.

</details>

## The editor

<p align="center">
  <img src="docs/readme/editor.png" alt="SpriteBrew's Pixel Editor page with a frame of the wizard's walk open: the site menu on the left, tools beside the canvas, the frame timeline below, Send to Animator and Download at the top, and sections on the right for drawing, layers, fixing and checking, colors, recolor and the image" width="860">
</p>

## How it works

1. **Describe or upload.** Type what you want, or bring your own pixel character.
2. **Animate and fix.** Pick an action, then touch up any pixel in the editor.
3. **Export and ship.** Download a sheet set up for your engine.

**Works with** Godot, Unity, GameMaker, RPG Maker and Aseprite, or plain PNG frames and an animated GIF.

## Pricing

A new account starts with 15 tokens, and every day you visit signed in adds more. Token packs start at $4.99, with no subscription. See [current packs and prices](https://spritebrew.com/buy-tokens).

## About the AI

SpriteBrew's AI generation runs through Retro Diffusion's API, and we have not verified what the models behind it were trained on.

<details>
<summary><b>For developers</b></summary>

### Tech stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16, React 19 |
| Styling | Tailwind CSS 4 |
| State | Zustand |
| Animation preview | PixiJS 8 |
| Sign-in | Clerk |
| Generation | A model API, through a private queue consumer |
| Queue | Cloudflare Queues |
| Data | Cloudflare KV, D1 and R2 |
| Payments | Stripe |
| Email | Resend |
| Export | JSZip, gifenc |
| Hosting | Cloudflare Pages (next-on-pages) |
| License | AGPL-3.0 |

### How a generation runs

1. The site puts each generation on a queue.
2. A separate private service sends it to the model API.
3. The page checks for the result every few seconds.
4. Tokens and their refunds are recorded on the server.

### Getting started

```bash
git clone https://github.com/GAlbanese09/spritebrew.git
cd spritebrew
npm install
```

Create `.env.local` with:

```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
CLERK_WEBHOOK_SECRET=whsec_...
CLERK_JWT_KEY=...
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
RETRO_DIFFUSION_API_KEY=rdp_...
RESEND_API_KEY=re_...
RESEND_AUDIENCE_ID=...
APP_ENV=dev
QUEUE_KICKOFF_ENABLED=true
ADMIN_USER_IDS=
```

Optional: `CLERK_JWT_KID`, `ADMIN_TOKEN` and `NEXT_PUBLIC_GENERATION_PAUSED`.

`ADMIN_USER_IDS` is a comma-separated list of Clerk user ids with admin rights. It is read on the server only; unset or empty means no admins.

```bash
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).

- `npm run dev` suits work on the pages.
- The queue, payments and storage need a Cloudflare preview deployment to run end to end.
- Generations run in a separate private service that is not part of this repository.

</details>

## The story

SpriteBrew started because a friend was making a pixel art game and needed sprite sheets, and drawing every frame of every animation by hand is slow.

It is built by [George Albanese](https://github.com/GAlbanese09), an endpoint automation engineer by day and solo indie developer by night, with Claude as a working partner.

## Thanks

- **[Clerk](https://clerk.com):** sign-in.
- **[Stripe](https://stripe.com):** payments.
- **[Cloudflare](https://cloudflare.com):** hosting, queues and storage.
- **[PixiJS](https://pixijs.com):** the animation preview.
- **[Resend](https://resend.com):** email.
- **Claude (Anthropic):** a working partner throughout.
- **[@mohammadsalim](https://github.com/mohammadsalim):** the friend this was made for.

## Contributing

- **Before you start:** open an issue to discuss what you would like to work on. A Contributor License Agreement (CLA) is needed before a pull request is merged. See [CONTRIBUTING.md](CONTRIBUTING.md).
- **Bug reports and ideas:** welcome through [GitHub Issues](https://github.com/GAlbanese09/spritebrew/issues) or [the feedback form](https://tally.so/r/Y5oGp6).
- **A security problem:** please do not open an issue. See [SECURITY.md](SECURITY.md).

## License

[AGPL-3.0](LICENSE): open source with SaaS protection. You can use, modify, and distribute this web app, but if you deploy a modified version as a service, you must release your changes under the same license. The generation service it calls is private and is not covered here.

Name and logo. The SpriteBrew name and logo are not covered by the AGPL-3.0 license. A copy or changed version of this code must use its own name and logo, and must not suggest it is SpriteBrew or comes from us (AGPL-3.0 section 7(e)).

<p align="center"><sub><a href="https://spritebrew.com">spritebrew.com</a> · <a href="https://spritebrew.com/updates">What's new</a> · <a href="https://spritebrew.com/privacy">Privacy</a> · <a href="https://spritebrew.com/terms">Terms</a></sub></p>
