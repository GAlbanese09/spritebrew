# Showcase: three sprite sheets, measured, with where they fall short

These three sheets were made with SpriteBrew from a short text prompt. They are our own test art. I measured them with `check_sheet.py` instead of judging them by eye.

**Read this first.** These are chosen examples, not a success rate. I do not have a number for how often a run comes out like these. Each sheet has a problem, listed below, and the numbers do not cover everything an artist would notice.

## Where they fall short

- **`knight-4direction-walk.png`:** the knight's blue cape shows only in the back view (the first row). In the other 12 frames it is near black. Run the script with `--blue` to see it: the first four frames have 235 to 294 strongly blue pixels and the other twelve have none.
- **`knight-sword-swing.png`:** in frames 8, 9 and 10 (counting from 0) the swing reaches the edge of its cell, so the blade tip and sparks are cut off. The script prints this as "frames with a visible pixel on the cell edge: 3 of 16".
- **`wizard-side-walk.png`:** frames 13 to 16 (counting from 1) nearly repeat frames 1 to 4, so played whole the walk stutters. Frames 2 to 12 make a clean loop. The script does not look for this; it was seen by playing the sheet slowly, frame by frame.
- None of these shows how a sheet plays in an engine. They only show that the frames are separate cells.

## What the script measured

| What | `wizard-side-walk.png` | `knight-4direction-walk.png` | `knight-sword-swing.png` |
| --- | --- | --- | --- |
| Grid | 256 by 256 px, 4 by 4 frames of 64 px | 192 by 192 px, 4 by 4 frames of 48 px | 256 by 256 px, 4 by 4 frames of 64 px |
| Native pixels | yes | yes | yes |
| Half-transparent pixels | none | none | none |
| Colors in the whole sheet | 39 | 20 | 16 |
| Colors per frame | 37 to 39 | 16 to 20 | 14 to 16 |
| Different frames | 16 of 16 | 16 of 16 | 16 of 16 |
| Frames touching the cell edge | 0 of 16 | 0 of 16 | 3 of 16 |

"Native pixels" means the pixels are not a small picture enlarged by a whole number. "Half-transparent" means an edge pixel that is neither fully opaque nor fully transparent.

## Check it yourself

```
pip install pillow
python3 check_sheet.py wizard-side-walk.png 64
python3 check_sheet.py knight-4direction-walk.png 48 --blue
python3 check_sheet.py knight-sword-swing.png 64
```

The script only reads the file and prints facts. The number after the file name is the frame size in pixels.

File checks, with `shasum -a 256`:

- `wizard-side-walk.png`: `02f662739fe381673e26a31c09e03c3bbe967ec6adbda5850253323585fced2c`
- `knight-4direction-walk.png`: `0fc188f607a9ab132b6dd08ed92b810b5f4fab2ac714324b8498acd1e7d8400a`
- `knight-sword-swing.png`: `26e73a5514b959324caab0be204ab0de247dbb8de6e9985b7a4775ff0a07e46c`

## What this does not show

- It is three sheets. It does not say every sheet SpriteBrew makes looks like these.
- It counts colors, checks edges and counts blue pixels. It does not judge the art.
- A sheet with fewer colors is not a better sheet.
