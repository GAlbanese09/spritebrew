# Showcase: one walk cycle, measured

`wizard-side-walk.png` is a sprite sheet made with SpriteBrew. It is AI generated: one text prompt (a wizard in a blue robe, side view), then animated and cleaned up in the app.

I measured it with `check_sheet.py` instead of judging it by eye.

| What | Result |
| --- | --- |
| Grid | 256 by 256 px, 4 by 4 frames of 64 px (16 frames) |
| Native pixels | The pixels are native, not a small picture enlarged by a whole number |
| Edges | Every pixel is fully opaque or fully transparent. No half-transparent edge |
| Palette | 39 colors in the whole sheet. Each frame uses 37 to 39 of them |
| Frames | 16 different frames, each in its own 64 px cell |

## Check it yourself

```
pip install pillow
python3 check_sheet.py wizard-side-walk.png
```

The script only reads the file and prints these facts. Its last argument is the frame size in pixels (64 by default).

File check: `shasum -a 256 wizard-side-walk.png` should print `02f662739fe381673e26a31c09e03c3bbe967ec6adbda5850253323585fced2c`.

## What this does not show

- It is one sheet. It does not say every sheet SpriteBrew makes looks like this.
- It does not show how a sheet plays in an engine. It only shows that the frames are separate cells.
- It counts colors and checks edges. It does not judge the art.
