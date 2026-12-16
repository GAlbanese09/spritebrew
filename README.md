# 🧪 SpriteBrew

**Pixel art sprite sheets for game developers.** Make a character from a description, animate it, slice the sheet, fix it in the pixel editor, preview it and export it for your engine.

🌐 **[spritebrew.com](https://spritebrew.com)** is the only official SpriteBrew site.

---

## What it does

SpriteBrew is a web app for indie game developers. It puts AI generation and the everyday sprite sheet tools in one place.

**Free tools, no account needed:**
- Upload & Slice
- Preview
- Export
- the Pixel Editor
- the pixel-perfect Resizer

**AI generation, with a free account:**
- Create Sprite
- Animate from Text
- Animate My Character

Generation uses tokens. A new account starts with 15. Token packs start at $4.99, with no subscription.

---

## Features

### Generate
Three ways to make a sprite:
- **Create Sprite:** a still character, item, tile or icon from a description, in the style you pick.
- **Animate from Text:** describe a character and pick an animation, and you get a moving sprite sheet, with no picture needed.
- **Animate My Character:** bring your own pixel character and pick an action, such as walk, idle, attack or jump. The animation keeps your character's look.

**Styles,** each with its own price in tokens:

| Kind | Styles |
| --- | --- |
| Characters | Character (Pro), Fantasy, Platformer, Sprite Collection, Classic Pixel Art, Low Resolution, Retro Arcade, No Style (Fast) |
| Items | Inventory Items, FPS Weapon, Top-Down Item, Minecraft Item |
| Tiles | Hexagonal Tiles |
| UI | Typography, Skill / Spell Icon |
| Animations | 4-Angle Walking, Walking & Idle, Small Sprites, VFX Effects, Custom Animation |

Each still style's card opens an example of what it makes. Generation runs on [Retro Diffusion](https://retrodiffusion.ai)'s pixel art models.

### Upload & Slice
- Drop a sprite sheet and slice it into frames, by a grid or by detecting each sprite.
- Group frames into animations.
- Clean leftover background in one click, with a preview of what will change and one Undo.

### Preview
Play your animations, walk a character around with the arrow keys, and check each one against a few backgrounds.

### Export
Seven formats:
- TexturePacker JSON
- Aseprite (`.aseprite` + JSON)
- GameMaker Strip
- RPG Maker MV/MZ
- Godot SpriteFrames
- Individual Frames (PNG)
- Animated GIF

The Export page has a quick setup for Unity, Godot and GameMaker.

### Pixel Editor
- **Drawing:** Pencil (with a pixel-perfect option), Eraser, Erase area, Eyedropper, Fill, Line and Rectangle, and Mirror drawing.
- **Selection:** Select by rectangle, free shape or color. Move, flip and turn what you select.
- **Color:** Replace color, and palettes you can save, import and export as HEX.
- **Animation:** a frame timeline, with play, loop, reorder, onion skin and per-frame timing.
- **Clean-up:** tools for leftover background and white outlines.
- **History:** Undo and Redo.
- **Keyboard:** shortcuts, with a list you can open with ?.

### Gallery
Every sprite you generate, with filters for Created and Animated. Download it, send it to the slicer, or delete it.

### Resizer
Shrink or grow pixel art without blurring it, at [spritebrew.com/resize](https://spritebrew.com/resize).

### Tokens
| | Tokens |
| --- | --- |
| New account | 15 |
| Each day you visit, signed in | 3, and 6 on every 7th day in a row |
| Joining the newsletter | 5 |
| Retro Arcade, No Style (Fast) | 5 a sprite |
| Plus styles | 16 |
| Pro styles | 40 |
| Animations | 25; Subtle Motion, custom actions and Custom Animation 50 |

- A generation that fails gives its tokens back.
- Accounts that have never bought tokens can make up to 10 Plus, Pro or animation jobs and 30 Fast jobs in all.

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16, React 19 |
| Styling | Tailwind CSS 4 |
| State | Zustand |
| Animation preview | PixiJS 8 |
| Sign-in | Clerk |
| Generation | Retro Diffusion API, through a private queue consumer |
| Queue | Cloudflare Queues |
| Data | Cloudflare KV, D1 and R2 |
| Payments | Stripe |
| Email | Resend |
| Export | JSZip, gifenc |
| Hosting | Cloudflare Pages (next-on-pages) |
| License | AGPL-3.0 |

### How a generation runs
1. The site puts each generation on a queue.
2. A separate private service sends it to Retro Diffusion.
3. The page checks for the result every few seconds.
4. Tokens and their refunds are recorded on the server.

---

## Getting started (development)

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

---

## The story

SpriteBrew started because a friend was making a pixel art game and needed sprite sheets, and drawing every frame of every animation by hand is slow.

It is built by [George Albanese](https://github.com/GAlbanese09), an endpoint automation engineer by day and solo indie developer by night, with Claude as a working partner.

What has changed lately is on the [What's New](https://spritebrew.com/updates) page.

---

## Acknowledgments

- **[Retro Diffusion](https://retrodiffusion.ai):** the pixel art models behind generation.
- **[Clerk](https://clerk.com):** sign-in.
- **[Stripe](https://stripe.com):** payments.
- **[Cloudflare](https://cloudflare.com):** hosting, queues and storage.
- **[PixiJS](https://pixijs.com):** the animation preview.
- **[Resend](https://resend.com):** email.
- **Claude (Anthropic):** a working partner throughout.
- **[@mohammadsalim](https://github.com/mohammadsalim):** the friend this was made for.

---

## License

[AGPL-3.0](LICENSE): open source with SaaS protection. You can use, modify, and distribute this web app, but if you deploy a modified version as a service, you must release your changes under the same license. The generation service it calls is private and is not covered here.

Name and logo. The SpriteBrew name and logo are not covered by the AGPL-3.0 license. A copy or changed version of this code must use its own name and logo, and must not suggest it is SpriteBrew or comes from us (AGPL-3.0 section 7(e)).

---

## Contributing

- **Before you start:** open an issue to discuss what you would like to work on. A Contributor License Agreement (CLA) is needed before a pull request is merged.
- **Bug reports and ideas:** welcome through [GitHub Issues](https://github.com/GAlbanese09/spritebrew/issues), or from [Help & messages](https://spritebrew.com/messages) in the app.

---

[spritebrew.com](https://spritebrew.com)
