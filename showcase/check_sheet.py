#!/usr/bin/env python3
"""Check a sprite sheet: grid, native pixels, edges and palette.

Usage: python3 check_sheet.py SHEET.png [FRAME_SIZE] [--blue]
Needs Pillow (pip install pillow). FRAME_SIZE defaults to 64.
--blue also counts strongly blue pixels in each frame (a rough test:
blue is at least 60 above red and 30 above green). Use it to see whether
a blue item, such as a cape, shows in every frame.
It only reads the file. It prints facts; it does not judge them.
"""
import math
import sys
from PIL import Image


def run_gcd(px, w, h, horizontal):
    """gcd of the lengths of every run of identical pixels along rows or columns."""
    g = 0
    outer, inner = (h, w) if horizontal else (w, h)
    for a in range(outer):
        run = 1
        for b in range(1, inner):
            cur = px[b, a] if horizontal else px[a, b]
            prev = px[b - 1, a] if horizontal else px[a, b - 1]
            if cur == prev:
                run += 1
            else:
                g = math.gcd(g, run)
                run = 1
        g = math.gcd(g, run)
    return g


def main():
    if len([a for a in sys.argv[1:] if a != "--blue"]) < 1:
        sys.exit(__doc__)
    args = [a for a in sys.argv[1:] if a != "--blue"]
    want_blue = "--blue" in sys.argv[1:]
    path = args[0]
    fs = int(args[1]) if len(args) > 1 else 64
    im = Image.open(path).convert("RGBA")
    w, h = im.size
    px = im.load()

    print(f"file: {path}")
    print(f"size: {w} x {h} px")
    if w % fs or h % fs:
        print(f"frames: the size is not a whole number of {fs} px cells")
        return
    cols, rows = w // fs, h // fs
    print(f"frames: {cols} x {rows} cells of {fs} px ({cols * rows})")

    gh, gv = run_gcd(px, w, h, True), run_gcd(px, w, h, False)
    print(f"native pixels: equal-pixel runs have gcd {gh} across and {gv} down "
          f"(a picture enlarged by a whole number n would show n or more)")

    alphas = sorted({px[x, y][3] for y in range(h) for x in range(w)})
    partial = [a for a in alphas if 0 < a < 255]
    print(f"alpha values: {alphas if len(alphas) <= 8 else str(len(alphas)) + ' distinct'}; "
          f"partly transparent pixels: {'yes' if partial else 'none'}")

    sheet = set()
    per_frame, frames, edge, blue = [], [], [], []
    for r in range(rows):
        for c in range(cols):
            cell = im.crop((c * fs, r * fs, (c + 1) * fs, (r + 1) * fs))
            cp = cell.load()
            used = {cp[x, y][:3] for y in range(fs) for x in range(fs) if cp[x, y][3] > 0}
            sheet |= used
            per_frame.append(len(used))
            frames.append(cell.tobytes())
            on_edge = any(
                cp[k, e][3] > 0 or cp[e, k][3] > 0
                for k in range(fs) for e in (0, fs - 1)
            )
            if on_edge:
                edge.append(r * cols + c)
            blue.append(sum(
                1 for y in range(fs) for x in range(fs)
                if cp[x, y][3] > 0 and cp[x, y][2] >= cp[x, y][0] + 60
                and cp[x, y][2] >= cp[x, y][1] + 30
            ))
    print(f"colors in the whole sheet: {len(sheet)}")
    print(f"colors used per frame: {min(per_frame)} to {max(per_frame)}")
    print(f"different frames: {len(set(frames))} of {len(frames)}")
    print(f"frames with a visible pixel on the cell edge: {len(edge)} of {len(frames)}"
          + (f" (frames {', '.join(map(str, edge))}, counting from 0)" if edge else ""))
    if want_blue:
        print(f"strongly blue pixels per frame: {blue}")


if __name__ == "__main__":
    main()
