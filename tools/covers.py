#!/usr/bin/env python3
"""Generate the pixel-art covers used as post and project thumbnails.

Every post in ``docs/writing/`` and every entry in ``data/writing.yml`` and
``data/projects.yml`` that carries a ``cover`` block gets a PNG. A link or
project entry names the file in its ``image`` field (relative to ``docs/``);
a post's cover defaults to ``assets/covers/<post file name>.png``. Anything
without a ``cover`` block is left alone, so ``image`` can point at a hand-made
file instead.

A paper in ``data/papers.yml`` has no cover on the Selected Papers page: its
thumbnail there is one of its own figures (``tools/figure.py``). A paper
that the homepage lists under Recent can have one for that list, from a
``cover`` block and an ``image`` inside its ``recent`` block.

    cover:
      scene: overworld  # one of SCENES
      seed: 7           # optional; defaults to a hash of the title


Each scene is drawn on a 192x120 pixel canvas from one shared palette, in the
manner of a console game from the late 1980s to the mid 1990s, then scaled up
so browsers can resize it smoothly. Run ``uv run python tools/covers.py``
after adding or changing a cover. Output is deterministic: the same scene and
seed always produce the same image. ``--list`` prints the available scenes.

The same run writes five fixed files: ``docs/assets/covers/not-found.png``
(the picture on the 404 page), ``docs/assets/ufo.svg`` (the flying saucer and
its alien in the header, which links home), ``docs/favicon.svg`` (the same
saucer drawn 16 squares wide, the browser-tab icon), ``docs/favicon.ico``
(that icon for browsers that do not take an SVG one), and
``docs/apple-touch-icon.png`` (that icon on a dark tile).
"""

from __future__ import annotations

import argparse
import hashlib
import math
import random
import struct
import sys
import zlib
from collections.abc import Callable
from pathlib import Path

import yaml

from feed import ContentError, load_posts

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
SOURCES = {"data/writing.yml": "writing", "data/projects.yml": "projects"}
PAPERS = "data/papers.yml"
DEFAULT_COVER = DOCS / "assets/covers/default.png"
NOT_FOUND = DOCS / "assets/covers/not-found.png"
HOME_MARK = DOCS / "assets/ufo.svg"
TAB_ICON = DOCS / "favicon.svg"
TAB_ICON_ICO = DOCS / "favicon.ico"
TOUCH_ICON = DOCS / "apple-touch-icon.png"

W, H = 192, 120  # canvas size in art pixels (16:10)
SCALE = 8  # each art pixel becomes a SCALE x SCALE block in the PNG

# One palette for every cover. Shadows lean toward indigo and highlights toward
# warm yellow, so any subset of these colours sits together.
PALETTE = {
    "void": "#17142c",
    "night": "#272451",
    "dusk": "#463f7d",
    "haze": "#716bad",
    "mist": "#aaa8d8",
    "white": "#f5efe3",
    "wine": "#5c1f4b",
    "crimson": "#a92f53",
    "red": "#e3524b",
    "orange": "#f58b3c",
    "gold": "#fbc44e",
    "cream": "#fdeb9c",
    "rose": "#f27da1",
    "deep": "#12403f",
    "pine": "#1d6b57",
    "green": "#40a45c",
    "lime": "#90d55d",
    "royal": "#20397b",
    "blue": "#2f70d1",
    "sky": "#50b4f0",
    "ice": "#a4e8f3",
    "umber": "#5a3341",
    "brick": "#97574b",
    "tan": "#d19b6b",
    "sand": "#f1d5a5",
}

BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]

Legend = dict[str, str]


def scale2x(rows: list[str]) -> list[str]:
    """Double a sprite, cutting its stair-steps finer (the Scale2x rule)."""
    h, w = len(rows), len(rows[0])

    def at(x: int, y: int) -> str:
        return rows[min(max(y, 0), h - 1)][min(max(x, 0), w - 1)]

    out = []
    for y in range(h):
        top, bottom = [], []
        for x in range(w):
            p, a, b, c, d = at(x, y), at(x, y - 1), at(x + 1, y), at(x - 1, y), at(x, y + 1)
            top.append(a if c == a and c != d and a != b else p)
            top.append(b if a == b and a != c and b != d else p)
            bottom.append(c if d == c and d != b and c != a else p)
            bottom.append(d if b == d and b != a and d != c else p)
        out += ["".join(top), "".join(bottom)]
    return out


class Canvas:
    """A small indexed-colour pixel canvas."""

    def __init__(self, fill: str = "void", w: int = W, h: int = H) -> None:
        self.w, self.h = w, h
        self.grid = [[fill] * w for _ in range(h)]

    def px(self, x: int, y: int, colour: str) -> None:
        if 0 <= x < self.w and 0 <= y < self.h:
            self.grid[y][x] = colour

    def rect(self, x: int, y: int, w: int, h: int, colour: str) -> None:
        for yy in range(max(y, 0), min(y + h, self.h)):
            for xx in range(max(x, 0), min(x + w, self.w)):
                self.grid[yy][xx] = colour

    def hline(self, x: int, y: int, w: int, colour: str) -> None:
        self.rect(x, y, w, 1, colour)

    def vline(self, x: int, y: int, h: int, colour: str) -> None:
        self.rect(x, y, 1, h, colour)

    def frame(self, x: int, y: int, w: int, h: int, colour: str) -> None:
        self.hline(x, y, w, colour)
        self.hline(x, y + h - 1, w, colour)
        self.vline(x, y, h, colour)
        self.vline(x + w - 1, y, h, colour)

    def ellipse(self, cx: float, cy: float, rx: float, ry: float, colour: str) -> None:
        for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
            for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0:
                    self.px(x, y, colour)

    def disc(self, cx: float, cy: float, r: float, colour: str) -> None:
        self.ellipse(cx, cy, r + 0.35, r + 0.35, colour)

    def line(self, x0: int, y0: int, x1: int, y1: int, colour: str) -> None:
        dx, dy = abs(x1 - x0), -abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        err = dx + dy
        while True:
            self.px(x0, y0, colour)
            if x0 == x1 and y0 == y1:
                return
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy

    def shade(self, x: int, y: int, level: float) -> bool:
        """Ordered dither test: true for `level` (0-1) of all pixels."""
        return BAYER[y % 4][x % 4] < level * 16

    def dither(self, x: int, y: int, w: int, h: int, colour: str, level: float) -> None:
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                if self.shade(xx, yy, level):
                    self.px(xx, yy, colour)

    def sky(self, y0: int, y1: int, colours: list[str], blend: float = 0.5) -> None:
        """Horizontal colour bands with dithered transitions between them."""
        steps = len(colours) - 1
        for y in range(y0, y1):
            t = (y - y0) / max(1, y1 - y0 - 1) * steps
            i = min(int(t), steps - 1)
            f = max(0.0, (t - i - (1 - blend)) / blend)
            for x in range(self.w):
                self.grid[y][x] = colours[i + 1] if self.shade(x, y, f) else colours[i]

    def stars(
        self, rng: random.Random, count: int, y_max: int, sparkles: int = 3,
        clear: tuple[int, int, int] | None = None,
    ) -> None:  # fmt: skip
        """Scatter stars above row `y_max`, a few of them bright. `clear` is a circle (x, y, r) to leave empty."""

        def free(x: int, y: int, margin: int = 0) -> bool:
            return clear is None or (x - clear[0]) ** 2 + (y - clear[1]) ** 2 > (clear[2] + margin) ** 2

        for _ in range(count):
            x, y, colour = rng.randrange(self.w), rng.randrange(y_max), rng.choice(["white", "mist", "mist", "ice", "haze"])
            if free(x, y, 1):
                self.px(x, y, colour)
        for _ in range(sparkles):
            x, y = rng.randrange(6, self.w - 6), rng.randrange(5, max(6, y_max - 5))
            if not free(x, y, 3):
                continue
            for d in (1, 2):
                for dx, dy in ((d, 0), (-d, 0), (0, d), (0, -d)):
                    self.px(x + dx, y + dy, "white" if d == 1 else "mist")
            self.px(x, y, "white")

    def peaks(
        self, rng: random.Random, base: int, colour: str, count: int, low: int, high: int, lit: str | None = None
    ) -> None:
        """A jagged mountain silhouette rising from `base`."""
        tops = [((i + rng.uniform(0.2, 0.8)) * self.w / count, rng.uniform(low, high)) for i in range(count)]
        for x in range(self.w):
            height = max(0.0, max(h - abs(x - px) * 0.85 for px, h in tops))
            top = base - int(height)
            self.vline(x, top, self.h - top, colour)
            if lit and height > 1:
                nearest = max(tops, key=lambda p: p[1] - abs(x - p[0]) * 0.85)
                if x < nearest[0]:
                    self.vline(x, top, 2, lit)

    def hills(self, base: int, amp: float, period: float, phase: float, colour: str, top: str | None = None) -> None:
        for x in range(self.w):
            y = base - round(amp * math.sin(x / period + phase))
            self.vline(x, y, self.h - y, colour)
            if top:
                self.px(x, y, top)

    def sprite(
        self, x: int, y: int, rows: list[str], legend: Legend, flip: bool = False, outline: str | None = None
    ) -> None:
        """Draw a sprite. `outline` first lays its silhouette one pixel out on every side."""
        cells = [row[::-1] if flip else row for row in rows]
        if outline:
            for j, row in enumerate(cells):
                for i, key in enumerate(row):
                    if key != ".":
                        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                            self.px(x + i + dx, y + j + dy, outline)
        for j, row in enumerate(cells):
            for i, key in enumerate(row):
                if key != ".":
                    self.px(x + i, y + j, legend[key])


# --------------------------------------------------------------------------
# Lettering and the pieces of a game's screen
# --------------------------------------------------------------------------

# Capitals, figures, and a few signs, five pixels wide and seven tall: the
# size of the lettering in a console game's status bar. Each glyph is seven
# rows, written top to bottom.
FONT = {
    "A": ".###./#...#/#...#/#####/#...#/#...#/#...#",
    "B": "####./#...#/#...#/####./#...#/#...#/####.",
    "C": ".###./#...#/#..../#..../#..../#...#/.###.",
    "D": "####./#...#/#...#/#...#/#...#/#...#/####.",
    "E": "#####/#..../#..../####./#..../#..../#####",
    "F": "#####/#..../#..../####./#..../#..../#....",
    "G": ".###./#...#/#..../#.###/#...#/#...#/.###.",
    "H": "#...#/#...#/#...#/#####/#...#/#...#/#...#",
    "I": ".###./..#../..#../..#../..#../..#../.###.",
    "J": "..###/...#./...#./...#./...#./#..#./.##..",
    "K": "#...#/#..#./#.#../##.../#.#../#..#./#...#",
    "L": "#..../#..../#..../#..../#..../#..../#####",
    "M": "#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#",
    "N": "#...#/##..#/#.#.#/#.#.#/#..##/#...#/#...#",
    "O": ".###./#...#/#...#/#...#/#...#/#...#/.###.",
    "P": "####./#...#/#...#/####./#..../#..../#....",
    "Q": ".###./#...#/#...#/#...#/#.#.#/#..#./.##.#",
    "R": "####./#...#/#...#/####./#.#../#..#./#...#",
    "S": ".####/#..../#..../.###./....#/....#/####.",
    "T": "#####/..#../..#../..#../..#../..#../..#..",
    "U": "#...#/#...#/#...#/#...#/#...#/#...#/.###.",
    "V": "#...#/#...#/#...#/#...#/#...#/.#.#./..#..",
    "W": "#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#",
    "X": "#...#/#...#/.#.#./..#../.#.#./#...#/#...#",
    "Y": "#...#/#...#/.#.#./..#../..#../..#../..#..",
    "Z": "#####/....#/...#./..#../.#.../#..../#####",
    "0": ".###./#...#/#..##/#.#.#/##..#/#...#/.###.",
    "1": "..#../.##../..#../..#../..#../..#../.###.",
    "2": ".###./#...#/....#/...#./..#../.#.../#####",
    "3": "####./....#/....#/.###./....#/....#/####.",
    "4": "...#./..##./.#.#./#..#./#####/...#./...#.",
    "5": "#####/#..../####./....#/....#/#...#/.###.",
    "6": ".###./#..../#..../####./#...#/#...#/.###.",
    "7": "#####/....#/...#./..#../..#../..#../..#..",
    "8": ".###./#...#/#...#/.###./#...#/#...#/.###.",
    "9": ".###./#...#/#...#/.####/....#/....#/.###.",
    "!": "..#../..#../..#../..#../..#../...../..#..",
    "?": ".###./#...#/....#/...#./..#../...../..#..",
    ".": "...../...../...../...../...../...../..#..",
    "-": "...../...../...../.###./...../...../.....",
    "+": "...../..#../..#../#####/..#../..#../.....",
    "x": "...../...../#...#/.#.#./..#../.#.#./#...#",
    "/": "....#/....#/...#./..#../.#.../#..../#....",
    ":": "...../..#../...../...../...../..#../.....",
    "'": "..#../..#../...../...../...../...../.....",
    ">": "#..../##.../###../####./###../##.../#....",
    "v": "...../...../#####/.###./..#../...../.....",
    "✓": "...../....#/...##/...#./#.##./###../.#...",
}


def glyph(ch: str, bold: bool = False, big: bool = False) -> list[str]:
    """The rows of one letter: `bold` thickens its strokes, `big` doubles it."""
    rows = FONT[ch].split("/")
    if bold:
        rows = ["".join("#" if "#" in row[max(i - 1, 0) : i + 1] else "." for i in range(len(row) + 1)) for row in rows]
    return scale2x(rows) if big else rows


def text_width(s: str, bold: bool = False, big: bool = False) -> int:
    advance = (7 if bold else 6) * (2 if big else 1)
    return len(s) * advance - (2 if big else 1)


def text(
    c: Canvas, x: int, y: int, s: str, colour: str = "white", shadow: str | None = "void",
    bold: bool = False, big: bool = False,
) -> int:  # fmt: skip
    """Write `s` with its top left at (x, y) and a drop shadow.

    Returns the x where the next letter would start.
    """
    drop = 2 if big else 1
    for ch in s:
        if ch != " ":
            rows = glyph(ch, bold, big)
            for offset, ink in ((drop, shadow), (0, colour)):
                if ink:
                    for j, row in enumerate(rows):
                        for i, cell in enumerate(row):
                            if cell == "#":
                                c.px(x + i + offset, y + j + offset, ink)
        x += (7 if bold else 6) * (2 if big else 1)
    return x


def centred(
    c: Canvas, cx: int, y: int, s: str, colour: str = "white", shadow: str | None = "void",
    bold: bool = False, big: bool = False,
) -> None:  # fmt: skip
    text(c, cx - text_width(s, bold, big) // 2, y, s, colour, shadow, bold, big)


def title(c: Canvas, cx: int, y: int, s: str, top: str = "cream", bottom: str = "gold", edge: str = "void") -> None:
    """A heading in doubled bold letters, centred on `cx`: two tones, a dark edge, and a drop below."""
    cells = []
    x = cx - text_width(s, bold=True, big=True) // 2
    for ch in s:
        if ch != " ":
            for j, row in enumerate(glyph(ch, bold=True, big=True)):
                cells += [(x + i, y + j, top if j < 7 else bottom) for i, cell in enumerate(row) if cell == "#"]
        x += 14
    for px, py, _ in cells:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1, 2):
                c.px(px + dx, py + dy, edge)
    for px, py, colour in cells:
        c.px(px, py, colour)


HEART = [
    ".rr.rr.",
    "rRrrrrr",
    "rRrrrrr",
    ".rrrrr.",
    "..rrr..",
    "...r...",
]


def hearts(c: Canvas, x: int, y: int, full: int, total: int = 3) -> int:
    """A row of life hearts, the first `full` of them filled."""
    for i in range(total):
        legend = {"r": "red", "R": "rose"} if i < full else {"r": "dusk", "R": "dusk"}
        c.sprite(x + i * 9, y, HEART, legend, outline="void")
    return x + total * 9


def window(c: Canvas, x: int, y: int, w: int, h: int, fill: str = "royal", edge: str = "white") -> None:
    """A menu or dialogue window: a pale rounded border around a dark panel."""
    c.rect(x + 2, y, w - 4, h, "void")
    c.rect(x, y + 2, w, h - 4, "void")
    c.rect(x + 1, y + 1, w - 2, h - 2, "void")
    c.rect(x + 3, y + 1, w - 6, h - 2, edge)
    c.rect(x + 1, y + 3, w - 2, h - 6, edge)
    c.rect(x + 2, y + 2, w - 4, h - 4, edge)
    c.rect(x + 3, y + 3, w - 6, h - 6, fill)
    c.px(x + 3, y + 3, edge)
    c.px(x + w - 4, y + 3, edge)
    c.px(x + 3, y + h - 4, edge)
    c.px(x + w - 4, y + h - 4, edge)


def bricks(
    c: Canvas, x: int, y: int, w: int, h: int, face: str = "brick", mortar: str = "umber", lit: str | None = None,
    bw: int = 8, bh: int = 4,
) -> None:  # fmt: skip
    """A wall of bricks `bw` by `bh`, every other course shifted by half a brick."""
    for yy in range(y, y + h):
        course, row = divmod(yy - y, bh)
        for xx in range(x, x + w):
            col = (xx - x + (bw // 2 if course % 2 else 0)) % bw
            if row == bh - 1 or col == bw - 1:
                c.px(xx, yy, mortar)
            else:
                c.px(xx, yy, lit if lit and row == 0 else face)


def turf(
    c: Canvas, y: int, grass: tuple[str, str, str] = ("lime", "green", "pine"), soil: tuple[str, str] = ("deep", "pine")
) -> None:
    """Ground seen from the side: a grass edge on soil, both repeating like tiles."""
    light, mid, dark = grass
    c.rect(0, y, c.w, c.h - y, soil[0])
    for x in range(c.w):
        depth = (3, 4, 4, 3, 3, 5, 4, 3, 3, 3, 4, 5, 4, 3, 4, 4)[x % 16]
        c.vline(x, y, depth, mid)
        c.px(x, y + depth, dark)
        if x % 16 in (5, 11):
            c.px(x, y + depth + 1, dark)
    c.hline(0, y, c.w, light)
    for x in range(c.w):
        if x % 8 in (1, 2, 6):
            c.px(x, y + 1, light)
    for ty in range(y + 8, c.h, 16):  # pebbles and roots in the soil, the same in every tile
        for tx in range(0, c.w, 16):
            for dx, dy, w in ((2, 1, 3), (9, 4, 2), (5, 9, 3), (12, 12, 2), (0, 13, 2)):
                c.hline(tx + dx, ty + dy, w, soil[1])


def cloud(c: Canvas, x: int, y: int, w: int, body: str = "white", under: str = "ice") -> None:
    """A flat-bottomed cloud `w` wide with its base on row `y`."""
    lumps = [(0.18, 0.16), (0.42, 0.26), (0.66, 0.20), (0.86, 0.12)]
    cells = set()
    for fx, fr in lumps:
        cx, r = x + fx * w, max(2.0, fr * w)
        for yy in range(int(y - r) - 1, y + 1):
            for xx in range(int(cx - r) - 1, int(cx + r) + 2):
                if (xx - cx) ** 2 + (yy - y) ** 2 <= r * r:
                    cells.add((xx, yy))
    for xx in range(x, x + w):
        cells.add((xx, y))
        cells.add((xx, y - 1))
    for xx, yy in cells:
        c.px(xx, yy, under if yy >= y - 1 else body)
    for xx, yy in cells:
        if (xx, yy - 1) not in cells and yy < y - 2:
            c.px(xx, yy, body)


def speech(c: Canvas, x: int, y: int, mark: str = "!", ink: str = "red", flip: bool = False) -> None:
    """A speech bubble 13 pixels square holding one character, its tail below a bottom corner."""
    c.rect(x + 2, y, 9, 13, "void")
    c.rect(x, y + 2, 13, 9, "void")
    c.rect(x + 1, y + 1, 11, 11, "void")
    c.rect(x + 2, y + 1, 9, 11, "white")
    c.rect(x + 1, y + 2, 11, 9, "white")
    tail = x + 7 if flip else x + 2
    c.rect(tail, y + 12, 4, 2, "void")
    c.rect(tail + (2 if flip else 0), y + 14, 2, 1, "void")
    c.rect(tail + 1, y + 11, 2, 2, "white")
    c.px(tail + (2 if flip else 1), y + 13, "white")
    rows = glyph(mark, bold=True)
    for j, row in enumerate(rows):
        for i, cell in enumerate(row):
            if cell == "#":
                c.px(x + 4 + i, y + 3 + j, ink)


def torch(c: Canvas, x: int, y: int, glow: str = "tan") -> None:
    """A wall torch with its flame's centre at (x, y)."""
    for r, level in ((9, 0.2), (6, 0.4)):
        for yy in range(y - r, y + r + 1):
            for xx in range(x - r, x + r + 1):
                if (xx - x) ** 2 + (yy - y) ** 2 <= r * r and c.shade(xx, yy, level):
                    c.px(xx, yy, glow)
    c.rect(x - 1, y + 3, 3, 6, "umber")
    c.hline(x - 2, y + 3, 5, "tan")
    flame = ((-4, 1, "gold"), (-3, 1, "orange"), (-2, 3, "orange"), (-1, 3, "orange"), (0, 5, "orange"), (1, 5, "orange"), (2, 3, "red"))
    for dy, w, colour in flame:
        c.hline(x - w // 2, y + dy, w, colour)
    c.vline(x, y - 1, 3, "gold")
    c.px(x, y + 1, "cream")
    c.px(x - 1, y + 1, "gold")


def sparkle(c: Canvas, x: int, y: int, light: str = "ice", arm: int = 2) -> None:
    """A bright star: a white centre with arms that fade."""
    for d in range(arm * 2, 0, -1):
        for dx, dy in ((d, 0), (-d, 0), (0, d), (0, -d)):
            c.px(x + dx, y + dy, light if d <= arm else "haze")
    c.px(x, y, "white")


def crescent(c: Canvas, cx: int, cy: int, r: int, colour: str = "cream") -> None:
    """A crescent moon, open to the upper left."""
    for y in range(cy - r, cy + r + 1):
        for x in range(cx - r, cx + r + 1):
            lit = (x - cx) ** 2 + (y - cy) ** 2 <= r * r + r
            shadowed = (x - cx + r * 0.42) ** 2 + (y - cy + r * 0.3) ** 2 <= (r * 0.86) ** 2
            if lit and not shadowed:
                c.px(x, y, colour)


# --------------------------------------------------------------------------
# Sprites
# --------------------------------------------------------------------------

# The agent: a robot inspector. A fedora with a band, a metal head whose face
# is a dark screen with two lit eyes, a grille for a mouth and a bolt at each
# ear, and a long trench coat: collar turned up, lapels over a shirt and tie,
# two rows of buttons, a belt with a buckle, cuffs, and metal hands and legs.
# H/h/d hat, a/A hat band, m/n/w metal, v screen, e/E eyes, q grille, g bolts,
# B/b/s coat from light to shade, k lapels and seams, o buttons, l belt,
# y buckle, x shirt, t tie, f boots.
AGENT_STAND = [
    ".......HHhh..hhhh.......",
    "......HHhhhhhhhhhd......",
    "......Hhhhhddhhhhd......",
    "......Hhhhhhdhhhhd......",
    "......hhhhhhhhhhhd......",
    "......aaaaaaaaaaaA......",
    "......aaaaaaaaaaAA......",
    ".HHhhhhhhhhhhhhhhhhhhdd.",
    "...dddddddddddddddddd...",
    ".....nnnnnnnnnnnnnn.....",
    ".....mmvvvvvvvvvvnn.....",
    "....gmmveeevveeevnng....",
    "....gmmveEevveEevnng....",
    "....gmmveeevveeevnng....",
    ".....mmvvvvvvvvvvnn.....",
    ".....mmmmmmmmmmmmnn.....",
    ".....mmmqmqmqmqmmnn.....",
    "....BbnnnnnnnnnnnnbS....",
    "....BBbbkkmmnnkkbbss....",
    "...BBBbbkxxttxxkbbbss...",
    "..BBbbbbbkxttxkbbbbbss..",
    "..BbbsbbbbkttkbbbbsbSs..",
    "..BbbsBbobbkkbbobbsbss..",
    "..BbbsBbbbbbkbbbbbsbss..",
    "..BbbsBbobbbkbbobbsbss..",
    "..BbbsBbbbbbkbbbbbsbss..",
    "..Bbbslllllyylllllsbss..",
    "..Bbbslllllyylllllsbss..",
    "..BbbsBbbbbbklbbbbsbss..",
    "..kkksBbbbbbklbbbbskkk..",
    "..wmnBbbbbbbkbbbbbsmnn..",
    "..mmnBbbbbbbkbbbbbsmnn..",
    "....BBbbbbbbkbbbbbss....",
    "....Bbbbbbbbkbbbbbss....",
    "....Bbbbbbbbkbbbbbss....",
    "....ssssssssksssssss....",
    "........mmn..mmn........",
    "........mmn..mmn........",
    "......fffff..fffff......",
    ".....ffffff..ffffff.....",
]

# The same agent with one arm held out to its left (the viewer's right), to
# work a lever or hold the magnifying glass. Flip it to reach the other way.
AGENT_REACH = [row + "...." for row in AGENT_STAND[:19]] + [
    "...BBBbbkxxttxxkbbbss.......",
    "..BBbbbbbkxttxkbbbbbBBBBkww.",
    "..Bbbsbbbbkttkbbbbbbbbbbkmmn",
    "..BbbsBbobbkkbbobbssssssknn.",
    "..BbbsBbbbbbkbbbbbs.........",
    "..BbbsBbobbbkbbobbs.........",
    "..BbbsBbbbbbkbbbbbs.........",
    "..Bbbslllllyylllllk.........",
    "..Bbbslllllyylllllk.........",
    "..BbbsBbbbbbklbbbbs.........",
    "..kkksBbbbbbklbbbbs.........",
    "..wmnBbbbbbbkbbbbbs.........",
    "..mmnBbbbbbbkbbbbbs.........",
] + [row + "...." for row in AGENT_STAND[32:]]  # fmt: skip

# Both arms up, for a win.
AGENT_UP = [
    ".........HHhh..hhhh.........",
    "........HHhhhhhhhhhd........",
    "........Hhhhhddhhhhd........",
    "........Hhhhhhdhhhhd........",
    ".ww.....hhhhhhhhhhhd.....ww.",
    "wmn.....aaaaaaaaaaaA.....wmn",
    "mmn.....aaaaaaaaaaAA.....mnn",
    "kkkHHhhhhhhhhhhhhhhhhhhddkkk",
    "Bbs..dddddddddddddddddd..bss",
    "Bbs....nnnnnnnnnnnnnn....bss",
    "Bbs....mmvvvvvvvvvvnn....bss",
    "Bbs...gmmveeevveeevnng...bss",
    "Bbs...gmmveEevveEevnng...bss",
    "Bbs...gmmveeevveeevnng...bss",
    ".Bbs...mmvvvvvvvvvvnn...bss.",
    ".Bbs...mmmmmmmmmmmmnn...bss.",
    ".Bbs...mmmqmqmqmqmmnn...bss.",
    "..Bbs.BbnnnnnnnnnnnnbS.bss..",
    "..BBbsBBbbkkmmnnkkbbssbss...",
    "...BBBBBbbkxxttxxkbbbbsss...",
    "....BBbbbbbkxttxkbbbbsss....",
    ".......Bbbbbkttkbbbbs.......",
    ".......BBbobbkkbbobbs.......",
    ".......BBbbbbbkbbbbbs.......",
    ".......BBbobbbkbbobbs.......",
    ".......BBbbbbbkbbbbbs.......",
    ".......llllllyyllllll.......",
    ".......llllllyyllllll.......",
    ".......BBbbbbbklbbbbs.......",
    ".......BBbbbbbklbbbbs.......",
    ".......Bbbbbbbkbbbbbs.......",
    ".......Bbbbbbbkbbbbbs.......",
    "......BBbbbbbbkbbbbbss......",
    "......Bbbbbbbbkbbbbbss......",
    "......Bbbbbbbbkbbbbbss......",
    "......ssssssssksssssss......",
    "..........mmn..mmn..........",
    "..........mmn..mmn..........",
    "........fffff..fffff........",
    ".......ffffff..ffffff.......",
]

# The agent at the size of a map tile, for scenes seen from far above.
AGENT_MINI = [
    "....hHhh....",
    "...hHhhhd...",
    "...aaaaaA...",
    ".hhhhhhhhhd.",
    "..mvvvvvvn..",
    ".gmeevveeng.",
    ".gmeevveeng.",
    "..mmqmqmnn..",
    ".BBkxttxkss.",
    "BbbbkttkbbsS",
    "Bbsbbkbbsbss",
    "mnslllyllsmn",
    "..Bbbkbbbs..",
    "..Bbbkbbbs..",
    "..ssskssss..",
    "...ff..ff...",
]

# Its hat and face alone, for a status bar's count of lives.
AGENT_FACE = [
    "..hHhhd..",
    "..aaaaA..",
    "hhhhhhhhd",
    ".mvvvvvn.",
    "gmevvevng",
    ".mvvvvvn.",
    "..nnnnn..",
]

# A coat from highlight to deepest shade, then the hat that goes with it and
# the hat's highlight.
COATS = {
    "tan": ("sand", "tan", "brick", "umber", "umber", "brick"),
    "sky": ("ice", "sky", "blue", "royal", "royal", "blue"),
    "rose": ("sand", "rose", "crimson", "wine", "wine", "crimson"),
    "gold": ("cream", "gold", "orange", "umber", "umber", "brick"),
    "lime": ("cream", "lime", "green", "pine", "deep", "pine"),
    "white": ("white", "mist", "haze", "dusk", "night", "dusk"),
}


def coat(colour: str = "tan", accent: str = "red", eye: str = "cream") -> Legend:
    """The agent's colours in a coat of `colour`; `accent` is its hat band and tie."""
    light, main, shade, dark, hat, hat_light = COATS[colour]
    return {
        "B": light, "b": main, "s": shade, "S": shade, "k": dark, "l": dark, "o": dark, "y": "gold",
        "h": hat, "H": hat_light, "d": "void", "a": accent, "A": "crimson" if accent == "red" else accent,
        "v": "void", "e": eye, "E": "white", "w": "white", "m": "mist", "n": "haze", "g": "gold",
        "q": "dusk", "x": "white", "t": accent, "f": "dusk",
    }  # fmt: skip

# The mascot: a Boston terrier in a space helmet.
# o helmet rim and ear covers, h/m helmet shell, g/G glass and its glint,
# k/w fur, e/W eyes and their glint, n nose, p ears and tongue, r radio,
# c collar, b/s suit, a suit trim.
ASTRO_TERRIER = [
    "......oo................oo......",
    ".....okko..............okko.....",
    ".....okkko............okkko.....",
    "....okkpkko..........okkpkko....",
    "....okkppkooooooooooookppkko....",
    "....okkppkkhhhhhhhhhhkkppkko....",
    "...ookkppkhhhhhhhhhhhhkppkkoo...",
    "..oohhhhhhhhhhhhhhhhhhhhmmmmoo..",
    ".oohhhhhhhhhhhhhhhhhhhhhmmmmmoo.",
    ".ohhhhggggggggggggggggggggmmmmo.",
    "oohhhggGgkkkkkkkkkkkkkkgggghmmoo",
    "ohhhggGgkkkkkkkkkkkkkkkkggggmmmo",
    "ohhhgGgkkkkkkkkwwkkkkkkkkgggmmmo",
    "ohhggggkkkkkkkwwwwkkkkkkkggggmmo",
    "rhhggggkkWeekkwwwwkkWeekkggggmmo",
    "rhhggggkkekekkwwwwkkekekkggggmmo",
    "rhhggggkkeeekwwwwwwkeeekkggggmmo",
    "rhhggggkkkkkkwwwwwwkkkkkkggggmmo",
    "ohhggggkkkkkwwwwwwwwkkkkkggggmmo",
    "ohhggggkkkkwwwnnnnwwwkkkkggggmmo",
    "ohhhgggkkkwwwwnnnnwwwwkkkgggmmmo",
    "oohhgggkkkwwwwwnnwwwwwkkkgggmmoo",
    ".ohhhgggkwwwwwwwwwwwwwwkggghmmo.",
    ".oohhggggwwwwwppppwwwwwggggmmoo.",
    "..ohhhggggwwwwppppwwwwggggmmmo..",
    "..oohhhhggggggggggggggggmmmmoo..",
    "...oohhhhhhhhhhhmmmmmmmmmmmoo...",
    ".....oooooooooooooooooooooo.....",
    "........cccccccccccccccc........",
    "........cccccccccccccccc........",
    "....bbbbbbbbbbbbbbbbbbbbssss....",
    "..bbbbbbbbbbbbbbbbbbbbbbssssss..",
    "..bbbbbbbbbbaaaaaaaabbbbssssss..",
    ".bbbbbbbbbbbaaaaaaaabbbbsssssss.",
    ".bbbb.bbbbbbbbbbbbbbbbbbss.ssss.",
    ".bbbb.bbbbbbbbbbbbbbbbbbss.ssss.",
    ".bbbb.bbbbbbbbbbbbbbbbbbss.ssss.",
    ".bbbb.bbbbbbbbbbbbbbbbbbss.ssss.",
    ".aaaa.bbbbbbbbbbbbbbbbbbss.aaaa.",
    "..aa..bbbbbbbbbbbbbbbbbbss..aa..",
    "......bbbbbbb......bbbbbss......",
    "......bbbbbbb......bbbbbss......",
    ".....aaaaaaaa......aaaaaaaa.....",
    "....aaaaaaaaa......aaaaaaaaa....",
]

# A smaller one for dark skies, where ears outside the helmet would not show.
SMALL_TERRIER = [
    "......hhhhhhhhhhhh......",
    "....hhhhhhhhhhhhhhhm....",
    "...hhhkkggggggggkkhmm...",
    "..hhhkkkkggggggkkkkmmm..",
    "..hhgkkpkkggggkkpkkgmm..",
    ".hhggkkpkkkkkkkkpkkggmm.",
    ".hhgGkkkkkkkkkkkkkkggmm.",
    "hhgGgkkkkkkwwkkkkkkgggmm",
    "hhgggkWeekwwwwkWeekgggmm",
    "hhgggkekekwwwwkekekgggmm",
    "hhgggkeeekwwwwkeeekgggmm",
    "hhgggkkkkwwwwwwkkkkgggmm",
    "hhgggkkkwwnnnnwwkkkgggmm",
    "hhgggkkkwwnnnnwwkkkgggmm",
    "hhhggkkwwwwnnwwwwkkggmmm",
    ".hhgggkwwwwwwwwwwkgggmm.",
    ".hhhgggwwwppppwwwggghmm.",
    "..hhhggggwppppwgggghhm..",
    "...hhhhhhhhhmmmmmmmmm...",
    "....hhhhhhhhmmmmmmmm....",
    "....cccccccccccccccc....",
    "....cccccccccccccccc....",
    "...bbbbbbbaaaabbbbsss...",
    "..bbbbbbbbbaabbbbbssss..",
    "..bb.bbbbbbbbbbbbbs.ss..",
    "..bb.bbbbbbbbbbbbbs.ss..",
    "..aa.bbbbbbbbbbbbbs.aa..",
    "..aa.bbbbbbbbbbbbbs.aa..",
    ".....bbbbb....bbbbs.....",
    ".....bbbbb....bbbbs.....",
    "....aaaaaa....aaaaaa....",
    "...aaaaaaa....aaaaaaa...",
]

TERRIER_LEGEND = {
    "o": "night", "h": "white", "m": "mist", "g": "ice", "G": "white", "k": "void", "w": "white", "n": "void",
    "e": "cream", "W": "white", "p": "rose", "r": "orange", "c": "haze", "b": "white", "s": "mist", "a": "orange",
}  # fmt: skip

# The flying saucer in the header, which links to the homepage, with a
# little green alien at the controls. It is drawn 22 by 12 so that the header
# can show it at exactly two or three screen pixels to each of these.
# o outline (a mid-tone, so that it reads on a light or a dark page),
# w/i/s glass dome, l/k the alien's head and eyes, h/m hull, d underside,
# g lights.
UFO = [
    ".........oooo.........",
    ".......oowiiioo.......",
    "......owilllliso......",
    "......oilkllklso......",
    "......oiillllsso......",
    "....oooooooooooooo....",
    "..oohhhhhhhhhhhhmmoo..",
    "oohhhhhhhhhhhhhhhmmmoo",
    "oddgddgddgddgddgddgddo",
    ".ooddddddddddddddddoo.",
    "...ooooddddddddoooo...",
    ".......oooooooo.......",
]

UFO_LEGEND = {
    "o": "haze", "w": "white", "i": "ice", "s": "sky", "l": "lime", "k": "void",
    "h": "white", "m": "mist", "d": "dusk", "g": "gold",
}  # fmt: skip

# The same saucer as the browser-tab icon. A tab shows an icon 16 pixels
# wide, where the 22-wide saucer above would blur and lose the alien's eyes,
# so this one is drawn 16 wide: the dome and the alien are the same squares,
# and the hull is narrower. The blank rows make it square, as an icon must be.
UFO_ICON = [
    "................",
    "................",
    "......oooo......",
    "....oowiiioo....",
    "...owilllliso...",
    "...oilkllklso...",
    "...oiillllsso...",
    "..oooooooooooo..",
    ".oohhhhhhhhmmoo.",
    "oohhhhhhhhhmmmoo",
    "oddgddgddgddgddo",
    ".ooddddddddddoo.",
    "..oooddddddooo..",
    ".....oooooo.....",
    "................",
    "................",
]

# The inspector's magnifying glass, held out to the left. o rim, w/i glass,
# t handle.
MAGNIFIER = [
    ".ooo...",
    "owiio..",
    "oiiio..",
    "oiiio..",
    ".ooo...",
    "....t..",
    ".....t.",
]

DOCUMENT = [
    "wwwwwwww....",
    "wwwwwwwws...",
    "wwwwwwwwss..",
    "wwwwwwwwsss.",
    "wwwwwwwwwwww",
    "wwhhhhhhhhww",
    "wwwwwwwwwwww",
    "wwwwwwwwwwww",
    "wwhhhhhhwwww",
    "wwwwwwwwwwww",
    "wwwwwwwwwwww",
    "wwhhhhhhhhww",
    "wwwwwwwwwwww",
    "wwwwwwwwwwww",
    "wwhhhhhwwwww",
    "wwwwwwwwwwww",
]

# A crab, for the Rust port of ArtPop: o shell and claws, r underside, k eyes.
# The scene adds its legs. It is a prop for that one cover, not a third member
# of the cast.
CRAB = [
    "o.o.........o.o",
    "ooo.........ooo",
    ".o...ooooo...o.",
    ".o.ooooooooo.o.",
    "..ookoooookoo..",
    "..ookoooookoo..",
    "..rooooooooor..",
    "...rrrrrrrrr...",
]

CRAB_LEGEND = {"o": "orange", "r": "red", "k": "void"}

# Rubin's open shutters frame the telescope ring. The bands on the right
# are the louvers on the side of the enclosure.
RUBIN_DOME = [
    ".....wwwwwwwhhhhhhhhhhhhwwwwwww..",
    "....wiiiiimvnnnnnnnnnnnwiiiiiimh.",
    "...wiiiiimvndddddddddnwiiiiiimhh.",
    "..wiiiiimvnnnnnnnnnnnwiiiiiimhhd.",
    ".wiiiiimvvvvvvvvvvvvwiiiiiimhhhd.",
    "wiwwwwmvvvvvvvvvvvvwiwwwwwmhhhhd.",
    "wimmmmhvvvvvvvvvvvvwimmmmmhddddhd",
    "wimmmmhvvvssiiissvvwimmmmmhhhhhhd",
    "wimmmmhvvibvvvvvbsbwimmmmmhddddhd",
    "wimmmmhvivvbvvvbvsvwimmmmmhhhhhhd",
    "wimmmmhvsbvvbhhvbbvwimmmmmhddddhd",
    "wimmmmhvbsbvbbbbbsbwimmmmmhhhhhhd",
    "wimmmmhvvbbssissbbvwimmmmmhddddhd",
    "wimmmmhvvvbbvvvbbvvwimmmmmhhhhhhd",
    "wimmmmhvvvvbsssbvvvwimmmmmhddddhd",
    "sbbbbbdvvvvvvvvvvvvbbbbbbbdhhhhd.",
    ".vnnnnnndddddddddddnnnnnnnddddhd.",
    "..hhhhddmmmmmmmmmmhhdhhhhhdhhhhd.",
    "..ddddddmmmmmmmmmmhhddddddddddhd.",
    "..hhhhddmmmmmmmmmmhhdhhhhhdhhhhd.",
    "..ddddddhhhhhhhhhhddddddddddddd..",
    "..nnnnnnnnnnnnnnnnnnnnnnnnnnnnn..",
]

RUBIN_LEGEND = {
    "w": "white", "i": "ice", "m": "mist", "h": "haze", "d": "dusk",
    "n": "night", "v": "void", "s": "sky", "b": "royal",
}  # fmt: skip

GEM = [
    "..w..",
    ".wii.",
    "wiiis",
    ".iss.",
    "..s..",
]

SMALL_GEM = [
    ".w.",
    "wis",
    ".s.",
]

# A treasure chest with its lid thrown back: t trim, u/b wood, y/Y gold, v dark.
OPEN_CHEST = [
    "..tttttttttttttttttt..",
    ".tuuuuuuuuuuuuuuuuuut.",
    ".tubbbbbbbbbbbbbbbbut.",
    ".tubbbbbbbbbbbbbbbbut.",
    ".tuuuuuuuuuuuuuuuuuut.",
    ".tttttttttttttttttttt.",
    "tvvvvvvvvvvvvvvvvvvvvt",
    "tvyvvYyvvvyvvvyYvvvyvt",
    "tyyyvyyyvyyyvyyyyvyyyt",
    "tttttttttttttttttttttt",
    "tbbbbbbbbyyyybbbbbbbbt",
    "tbbbbbbbbyvvybbbbbbbbt",
    "tbbbbbbbbyyyybbbbbbbbt",
    "tuuuuuuuuuuuuuuuuuuuut",
    "tbbbbbbbbbbbbbbbbbbbbt",
    "tbbbbbbbbbbbbbbbbbbbbt",
    "tttttttttttttttttttttt",
]

TREE = [
    "..pp..",
    ".plpp.",
    "pllppd",
    "pppppd",
    ".pddd.",
    "..uu..",
]

MOUNTAIN = [
    "......",
    "..ww..",
    ".wmhh.",
    ".mmhh.",
    "mmmhhh",
    "mmmhhh",
]

CASTLE = [
    "......yy....",
    "......sy....",
    ".cc...s..cc.",
    "cccc.ww.cccc",
    "wmmw.wm.wmmw",
    "wmmwwwmmwmmw",
    "wmvwwmmmwvmw",
    "wmmwmuummmmw",
    "wmmwmuummmmw",
    "hhhhhuuhhhhh",
]

STAR = [
    "....y....",
    "....y....",
    "...yYy...",
    "yyyYYYyyy",
    ".yYYYYYy.",
    "..yYYYy..",
    "..yYyYy..",
    ".yy...yy.",
    ".y.....y.",
]

CROSS = [
    "rr.....rr",
    "rrr...rrr",
    ".rrr.rrr.",
    "..rrrrr..",
    "...rrr...",
    "..rrrrr..",
    ".rrr.rrr.",
    "rrr...rrr",
    "rr.....rr",
]

SHIELD = [
    "bbbbbbbbbbbbbb",
    "bssssssssssssb",
    "bssssswwsssssb",
    "bssssswwsssssb",
    "bssswwwwwwsssb",
    "bssswwwwwwsssb",
    "bssssswwsssssb",
    "bssssswwsssssb",
    ".bsssswwssssb.",
    ".bssssssssssb.",
    "..bssssssssb..",
    "...bssssssb...",
    "....bbssbb....",
    "......bb......",
]

# A bug, walking to the right: r/R shell, w/k eye, k legs and feelers.
BUG = [
    "..k....k..",
    "...k..k...",
    "..rrrrrr..",
    ".rRRrrrrr.",
    "rrRrrrwkrr",
    "rrrrrrwwrr",
    ".rrrrrrrr.",
    ".k.k..k.k.",
]

# 8x8 inventory icons. Each entry is (rows, legend).
ICONS: list[tuple[list[str], Legend]] = [
    (  # 0 heart
        [".rr..rr.", "rRrrrrrr", "rRrrrrrw", "rrrrrrrw", ".rrrrrw.", "..rrrw..", "...rw...", "........"],
        {"r": "red", "R": "rose", "w": "crimson"},
    ),
    (  # 1 gem
        ["..wiii..", ".wiiiis.", "wiiiisss", "iiiissss", ".iissss.", "..isss..", "...ss...", "........"],
        {"w": "white", "i": "ice", "s": "sky"},
    ),
    (  # 2 key
        [".yyy....", "y...y...", "y...yyyy", "y...y.y.", ".yyy..y.", "........", "........", "........"],
        {"y": "gold"},
    ),
    (  # 3 potion, rose
        ["..tttt..", "...ii...", "...ii...", "..iiii..", ".irrrri.", "irRrrrri", "irrrrrri", ".iiiiii."],
        {"t": "tan", "i": "ice", "r": "rose", "R": "white"},
    ),
    (  # 4 potion, lime
        ["..tttt..", "...ii...", "...ii...", "..iiii..", ".irrrri.", "irRrrrri", "irrrrrri", ".iiiiii."],
        {"t": "tan", "i": "ice", "r": "lime", "R": "white"},
    ),
    (  # 5 star
        ["...yy...", "...yy...", "yyyYYyyy", ".yYYYYy.", "..yYYy..", ".yyYYyy.", ".yy..yy.", "........"],
        {"y": "gold", "Y": "cream"},
    ),
    (  # 6 coin
        ["..yyyy..", ".yYYyyo.", "yYyyoyyo", "yYyoyyyo", "yYyoyyyo", "yYyyoyyo", ".yyyyoo.", "..oooo.."],
        {"y": "gold", "Y": "cream", "o": "orange"},
    ),
    (  # 7 scroll (text)
        [".ssssss.", "tsssssst", ".suuuus.", ".ssssss.", ".suuus..", ".ssssss.", "tsssssst", ".ssssss."],
        {"s": "sand", "t": "tan", "u": "brick"},
    ),
    (  # 8 picture (image)
        ["wwwwwwww", "wbbbbyyw", "wbbbbyyw", "wbbgbbbw", "wbgggbbw", "wgggggbw", "wgggggGw", "wwwwwwww"],
        {"w": "white", "b": "sky", "y": "gold", "g": "green", "G": "lime"},
    ),
    (  # 9 note (audio)
        ["...rrrrr", "...rrrrr", "...r...r", "...r...r", "...r...r", ".rrr.rrr", "rrrr.rrr", ".rr...r."],
        {"r": "rose"},
    ),
    (  # 10 bolt
        ["....yyy.", "...yyy..", "..yyy...", ".yyyyyy.", "...yyy..", "..yyy...", ".yy.....", ".y......"],
        {"y": "gold"},
    ),
    (  # 11 leaf
        [".....ggl", "...gglll", "..gglllg", ".gglllgg", ".glllgg.", "ggllgg..", "ugggg...", "u......."],
        {"g": "green", "l": "lime", "u": "umber"},
    ),
    (  # 12 shield
        ["bbbbbbbb", "bssbbssb", "bsssssbb", "bswwssbb", "bsswssbb", ".bssssb.", "..bssb..", "...bb..."],
        {"b": "blue", "s": "sky", "w": "white"},
    ),
    (  # 13 sword
        ["......ww", ".....wmw", "....wmw.", "...wmw..", "t.wmw...", ".twm....", ".ttt....", "t..t...."],
        {"w": "white", "m": "mist", "t": "tan"},
    ),
    (  # 14 orb
        ["..hhhh..", ".hmmhhd.", "hmwmhhdd", "hmmhhhdd", "hhhhhddd", "hhhhdddd", ".hddddd.", "..dddd.."],
        {"h": "haze", "m": "mist", "w": "white", "d": "dusk"},
    ),
    (  # 15 chip
        [".g.g.g..", "pppppppy", "plllllp.", "plpppply", "plpllpp.", "plllllpy", "ppppppp.", ".g.g.g.."],
        {"p": "pine", "l": "lime", "g": "gold", "y": "gold"},
    ),
    (  # 16 disk
        ["bbbbbbb.", "bwwwwsbb", "bwwwwsbb", "bbbbbbbb", "bmmmmmmb", "bmwwwwmb", "bmwwwwmb", "bbbbbbbb"],
        {"b": "blue", "w": "white", "s": "royal", "m": "mist"},
    ),
    (  # 17 moon
        ["..cccc..", ".cccs...", "cccs....", "cccs....", "cccs....", "ccccs..c", ".cccccc.", "..cccc.."],
        {"c": "cream", "s": "gold"},
    ),
    (  # 18 cherries
        [".....gg.", "....g.g.", "...g..g.", "..g...g.", ".rr..rr.", "rRrrrRrr", "rrrrrrrr", ".rr..rr."],
        {"g": "green", "r": "red", "R": "rose"},
    ),
    (  # 19 flower
        ["..rr.rr.", ".rrrrrrr", ".rryyrr.", ".rryyrr.", "..rrrr..", "...gg...", ".gggg...", "...gg..."],
        {"r": "rose", "y": "gold", "g": "green"},
    ),
    (  # 20 die
        [".wwwwww.", "wwwwwwwm", "wvwwvwwm", "wwwwwwwm", "wwwvwwwm", "wwwwwwwm", "wvwwvwwm", ".mmmmmm."],
        {"w": "white", "m": "mist", "v": "void"},
    ),
    (  # 21 flame
        ["...o....", "..oo.o..", ".oooooo.", ".oyyooo.", "ooyyyoo.", "oyycyyo.", ".oyccyo.", "..oooo.."],
        {"o": "orange", "y": "gold", "c": "cream"},
    ),
    (  # 22 drop
        ["...ss...", "...ss...", "..siis..", ".siiiss.", ".swiisb.", ".siissb.", ".ssssbb.", "..bbbb.."],
        {"s": "sky", "i": "ice", "w": "white", "b": "blue"},
    ),
    (  # 23 crown
        ["........", "y..y..y.", "yy.y.yy.", "yyyyyyy.", "yryyyby.", "yyyyyyy.", "ooooooo.", "........"],
        {"y": "gold", "o": "orange", "r": "red", "b": "blue"},
    ),
]


# --------------------------------------------------------------------------
# Scenes. Each one paints a complete picture.
# --------------------------------------------------------------------------


def party(c: Canvas, rng: random.Random) -> None:
    """A team of agents outside their dome at dusk, and the line that announces them."""
    gy = 86
    c.sky(0, gy, ["void", "night", "dusk", "haze", "rose", "orange", "gold"])
    c.stars(rng, 90, 38)
    c.disc(38, 22, 10, "cream")
    for x, y, r in ((34, 18, 1.6), (42, 25, 2.2), (33, 27, 1.0), (43, 16, 0.8)):
        c.disc(x, y, r, "sand")
    c.peaks(rng, gy - 2, "wine", 5, 18, 40, lit="crimson")
    c.hills(gy - 6, 5, 21, rng.uniform(0, 6), "night", "dusk")
    turf(c, gy, grass=("green", "pine", "deep"), soil=("void", "night"))

    cx, r = 154, 30  # the dome
    for dy in range(-r - 1, 1):
        for dx in range(-r - 1, r + 2):
            d = math.hypot(dx, dy)
            if d <= r + 1.5:
                inside = "blue" if c.shade(cx + dx, gy + dy, 0.25) else "royal"
                c.px(cx + dx, gy + dy, "void" if d > r + 0.5 else "ice" if d > r - 2 else inside)
    for a in range(205, 250, 2):  # a glint on the glass
        for rr in (r - 6, r - 7):
            c.px(cx + round(rr * math.cos(math.radians(a))), gy + round(rr * math.sin(math.radians(a))), "white")
    c.rect(cx - 2, gy - r - 13, 4, 13, "void")
    c.rect(cx - 1, gy - r - 12, 2, 12, "mist")
    c.rect(cx - 3, gy - r - 17, 6, 6, "void")
    c.rect(cx - 2, gy - r - 16, 4, 4, "red")
    c.px(cx - 2, gy - r - 16, "rose")
    c.rect(cx - 10, gy - 22, 20, 22, "void")  # the open hatch
    c.rect(cx - 9, gy - 21, 18, 2, "ice")
    c.rect(cx - 9, gy - 19, 18, 19, "gold")
    c.rect(cx - 7, gy - 17, 14, 17, "cream")
    for i in range(6):
        c.dither(cx - 10 - 2 * i, gy + i, 20 + 4 * i, 1, "gold", 0.8 - i * 0.12)

    for i, colour in enumerate(["sky", "rose", "gold", "lime"]):
        c.sprite(6 + i * 28, gy - len(AGENT_STAND), AGENT_STAND, coat(colour), outline="void")

    window(c, 4, 92, W - 8, 26)
    text(c, 13, 97, "A NEW TEAM JOINS")
    text(c, 13, 107, "THE QUEST!")
    text(c, W - 19, 108, "v", "gold")


def dungeon(c: Canvas, rng: random.Random) -> None:
    """A walled room whose treasure is trailing out through the door."""
    for _ in range(150):
        c.px(rng.randrange(W), rng.randrange(13, H), "night")
    x0, y0, x1, y1 = 8, 16, 136, 114
    fy = y0 + 18  # the floor starts here, under the back wall
    door = 52  # centre row of the doorway in the right wall

    c.rect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2, "void")
    bricks(c, x0, y0, x1 - x0, y1 - y0, "brick", "umber")
    c.hline(x0, y0, x1 - x0, "sand")
    c.hline(x0, y0 + 1, x1 - x0, "tan")
    for ty in range(fy, y1 - 8, 16):  # floor slabs
        for tx in range(x0 + 8, x1 - 8, 16):
            h = min(16, y1 - 8 - ty)
            dark = ((tx - x0) // 16 + (ty - fy) // 16) % 2
            c.rect(tx, ty, 16, h, "night" if dark else "dusk")
            c.vline(tx + 15, ty, h, "void" if dark else "night")
            c.hline(tx, ty + h - 1, 16, "void" if dark else "night")
    c.rect(x0 + 8, fy, x1 - x0 - 16, 2, "void")  # shadow under the back wall
    c.dither(x0 + 8, fy + 2, x1 - x0 - 16, 2, "void", 0.5)
    c.rect(x1 - 8, door - 10, 9, 20, "dusk")  # the doorway
    c.hline(x1 - 8, door + 9, 9, "night")
    c.rect(x1 - 8, door - 12, 8, 2, "tan")
    for tx in (40, 104):
        torch(c, tx, y0 + 7)

    legend = {"t": "tan", "u": "umber", "b": "brick", "y": "gold", "Y": "cream", "v": "void"}
    c.sprite(22, door - 12, OPEN_CHEST, legend, outline="void")
    cool = {"w": "white", "i": "ice", "s": "sky"}
    warm = {"w": "cream", "i": "gold", "s": "orange"}
    x, n = 49, 0
    while x < W - 8:
        out = x - x1
        drift = 0 if out < 0 else rng.randint(-4, 4) + out // 16 * rng.choice([-2, 2])
        art = scale2x(GEM if n % 3 == 0 else SMALL_GEM)
        c.sprite(x, door - len(art) // 2 + drift, art, warm if n % 2 else cool, outline="void")
        x += len(art) + 5
        n += 1

    ax, feet = 80, y1 - 12
    c.dither(ax + 2, feet - 2, 20, 4, "void", 0.5)
    c.sprite(ax, feet - len(AGENT_STAND), AGENT_STAND, coat("tan"), outline="void")
    speech(c, ax + 26, feet - len(AGENT_STAND) - 4)

    c.rect(0, 0, W, 12, "void")  # the status bar
    hearts(c, 4, 3, 3)
    centred(c, W // 2, 2, "SANDBOX", "mist")
    c.sprite(W - 31, 3, scale2x(SMALL_GEM), cool)
    text(c, W - 22, 2, "x07")


def inventory(c: Canvas, rng: random.Random) -> None:
    """An item screen: one slot per kind of thing."""
    c.rect(0, 0, W, H, "night")
    c.dither(0, 0, W, H, "void", 0.5)
    window(c, 2, 2, W - 4, H - 4, fill="void", edge="haze")
    cols, rows, size, gap = 7, 4, 20, 4
    ox = (W - (cols * size + (cols - 1) * gap)) // 2
    oy = 21
    icons = rng.sample(ICONS, len(ICONS))
    empty = set(rng.sample(range(cols * rows), 4))
    chosen = rng.choice([i for i in range(cols * rows) if i not in empty])
    text(c, ox, 8, "ITEMS", "gold")
    held = f"{cols * rows - len(empty)}/{cols * rows}"
    text(c, ox + cols * (size + gap) - gap - text_width(held), 8, held, "mist")
    c.hline(ox, 17, cols * (size + gap) - gap, "dusk")
    k = 0
    for row in range(rows):
        for col in range(cols):
            index = row * cols + col
            x, y = ox + col * (size + gap), oy + row * (size + gap)
            c.rect(x, y, size, size, "dusk" if index == chosen else "night")
            c.hline(x, y, size, "haze" if index == chosen else "dusk")
            c.vline(x, y, size, "haze" if index == chosen else "dusk")
            c.hline(x, y + size - 1, size, "void")
            c.vline(x + size - 1, y, size, "void")
            if index == chosen:  # the cursor: a bracket at each corner
                for sx, sy in ((0, 0), (1, 0), (0, 1), (1, 1)):
                    bx, by = x - 2 + sx * (size + 2), y - 2 + sy * (size + 2)
                    c.rect(bx - 5 * sx, by, 7, 2, "gold")
                    c.rect(bx, by - 5 * sy, 2, 7, "gold")
            if index in empty:
                continue
            art, legend = icons[k % len(icons)]
            k += 1
            c.sprite(x + 2, y + 2, scale2x(art), legend)


def tower(c: Canvas, rng: random.Random) -> None:
    """A tower of bright floors resting on a guarded foundation."""
    gy, cx = 104, W // 2
    c.sky(0, gy, ["blue", "sky", "ice"], blend=0.6)
    for x, y, w in ((6, 36, 34), (150, 50, 32), (138, 24, 20), (28, 70, 22)):
        cloud(c, x, y, w)
    c.hills(gy - 5, 5, 19, rng.uniform(0, 6), "green", "lime")
    turf(c, gy, soil=("brick", "umber"))

    fw, fh, storey = 100, 16, 14
    base = gy - fh
    c.rect(cx - fw // 2 - 1, base - 1, fw + 2, fh + 1, "void")  # foundation: stone blocks and a shield
    bricks(c, cx - fw // 2, base, fw, fh, "mist", "haze", lit="white", bw=16, bh=8)
    c.sprite(cx - 7, base + 1, SHIELD, {"b": "royal", "s": "blue", "w": "cream"})

    options = [("gold", "orange", "cream"), ("rose", "crimson", "white"), ("lime", "green", "cream"), ("orange", "red", "cream")]
    for i, (body, shadow, light) in enumerate(rng.sample(options, 3)):
        w = 84 - 12 * i
        x, top = cx - w // 2, base - storey * (i + 1)
        c.rect(x - 1, top - 1, w + 2, storey + 1, "void")
        c.rect(x, top, w, storey, body)
        c.hline(x, top, w, light)
        c.rect(x, top + storey - 2, w, 2, shadow)
        c.rect(x + w - 3, top, 3, storey, shadow)
        for k in range(3):
            wx = x + 9 + k * ((w - 24) // 2)
            c.rect(wx - 1, top + 2, 8, 9, shadow)
            c.rect(wx, top + 3, 6, 7, "void")
            c.rect(wx + 1, top + 6, 4, 4, "gold")
            c.rect(wx + 2, top + 7, 2, 3, "cream")

    top = base - 3 * storey
    c.rect(cx + 19, top - 30, 4, 30, "void")  # the flag
    c.rect(cx + 20, top - 29, 2, 29, "tan")
    c.rect(cx + 22, top - 30, 17, 11, "void")
    c.rect(cx + 22, top - 29, 16, 9, "red")
    c.rect(cx + 22, top - 25, 16, 2, "crimson")
    c.sprite(cx - 12, top - len(AGENT_STAND), AGENT_STAND, coat("tan"), outline="void")
    for k in range(6):  # battlements, in front of its boots
        mx = cx - 30 + k * 11
        c.rect(mx - 1, top - 5, 7, 5, "void")
        c.rect(mx, top - 4, 5, 4, "mist")
        c.hline(mx, top - 4, 5, "white")

    bug = {"r": "red", "R": "rose", "w": "white", "k": "void"}
    for x, flip in ((10, False), (27, False), (166, True)):
        c.sprite(x, gy - len(BUG), BUG, bug, flip=flip)

    c.sprite(4, 3, AGENT_FACE, coat("tan"), outline="void")
    text(c, 16, 3, "x3")
    text(c, W - 40, 3, "004200")


def overworld(c: Canvas, rng: random.Random) -> None:
    """A map with a road to the castle and a small party walking it."""
    rows = [
        "^^^..TT......TT.",
        "^^..TTT..C...TTT",
        "^...TT........T.",
        "..T......p......",
        ".TT..ppppp..~~~~",
        ".....p.....~~~~~",
        "~~...p..TT.~~~~~",
        "~~~.pp.TTT..~~~~",
        "~~~~p...TT...~~~",
    ]
    flipped = rng.random() < 0.5
    if flipped:
        rows = [row[::-1] for row in rows]
    size, oy = 12, 12  # the map starts under the status bar

    def at(col: int, row: int) -> str:
        return rows[row][col] if 0 <= row < len(rows) and 0 <= col < len(rows[0]) else "."

    for row, line in enumerate(rows):
        for col, tile in enumerate(line):
            x, y = col * size, oy + row * size
            if tile == "~":
                c.rect(x, y, size, size, "blue")
                for yy in (3, 9):
                    wx = x + (1 if (col + yy) % 2 else 6)
                    c.hline(wx, y + yy, 4, "sky")
                    c.px(wx + 1, y + yy - 1, "sky")
            elif tile == "p":
                c.rect(x, y, size, size, "tan")
                for _ in range(5):
                    c.px(x + rng.randrange(size), y + rng.randrange(size), "sand")
                for _ in range(2):
                    c.hline(x + rng.randrange(size - 1), y + rng.randrange(size), 2, "brick")
            else:
                c.rect(x, y, size, size, "green")
                for _ in range(3):
                    tx, ty = x + rng.randrange(size - 2), y + 1 + rng.randrange(size - 1)
                    c.hline(tx, ty, 3, "lime")
                    c.px(tx + 1, ty - 1, "lime")
                c.px(x + rng.randrange(size), y + rng.randrange(size), "pine")
    for row, line in enumerate(rows):  # edges: foam where water meets land, a kerb along the road
        for col, tile in enumerate(line):
            x, y = col * size, oy + row * size
            if tile == "~":
                if at(col, row - 1) != "~":
                    c.hline(x, y, size, "ice")
                    for xx in range(x, x + size):
                        if xx % 4 < 2:
                            c.px(xx, y + 1, "ice")
                if at(col - 1, row) != "~":
                    c.vline(x, y, size, "ice")
                if at(col + 1, row) != "~":
                    c.vline(x + size - 1, y, size, "ice")
                if at(col, row + 1) != "~":
                    c.hline(x, y + size - 1, size, "royal")
            elif tile == "p":
                if at(col, row - 1) != "p":
                    c.hline(x, y, size, "sand")
                if at(col, row + 1) != "p" and row + 1 < len(rows):
                    c.hline(x, y + size - 1, size, "brick")
    for row, line in enumerate(rows):
        for col, tile in enumerate(line):
            x, y = col * size, oy + row * size
            if tile == "T":
                c.sprite(x, y, scale2x(TREE), {"p": "pine", "l": "lime", "d": "deep", "u": "umber"})
            elif tile == "^":
                c.sprite(x, y, scale2x(MOUNTAIN), {"w": "white", "m": "mist", "h": "haze"})
            elif tile == "C":
                legend = {
                    "y": "gold", "s": "umber", "c": "crimson", "w": "white", "m": "mist", "v": "void", "u": "umber", "h": "haze",
                }  # fmt: skip
                c.sprite(x - 6, y + 4, scale2x(CASTLE), legend, flip=flipped, outline="void")
                text(c, x + 3, y - 9, "v", "gold")

    road = [col for col, tile in enumerate(rows[4]) if tile == "p"]
    walkers = road[::-2] if not flipped else road[::2]  # every other tile, the leader nearest the castle
    party = ["gold", "rose", "sky"]
    for col, colour in zip(walkers, party):
        c.sprite(col * size, oy + 5 * size - 3 - len(AGENT_MINI), AGENT_MINI, coat(colour), flip=flipped, outline="void")

    c.rect(0, 0, W, 12, "void")  # the status bar
    for i, colour in enumerate(party):
        c.sprite(4 + i * 12, 2, AGENT_FACE, coat(colour))
    centred(c, W // 2, 2, "WORLD 1")
    art, legend = ICONS[6]
    c.sprite(W - 33, 2, art, legend)
    text(c, W - 22, 2, "x42")


def cartridge(c: Canvas, rng: random.Random) -> None:
    """A cartridge dropping into a console, with more waiting on the shelf."""
    c.rect(0, 0, W, H, "night")
    for r, level in ((62, 0.25), (48, 0.5), (34, 0.75)):
        for y in range(H):
            for x in range(W):
                if (x - 96) ** 2 + ((y - 52) * 1.25) ** 2 <= r * r and c.shade(x, y, level):
                    c.px(x, y, "dusk")
    c.rect(0, 108, W, 12, "void")
    c.hline(0, 108, W, "dusk")

    def cart(x: int, y: int, body: str, shadow: str, icon: int, w: int = 24, h: int = 32, grips: int = 2) -> None:
        c.rect(x - 1, y - 1, w + 2, h + 2, "void")
        c.rect(x, y, w, h, body)
        c.rect(x + w - 2, y, 2, h, shadow)
        c.rect(x, y + h - 2, w, 2, shadow)
        for cx in (x, x + w - 1):  # clipped top corners
            c.px(cx, y, "void")
        for k in range(grips):  # grip ridges
            c.rect(x + 4, y + 4 + k * 4, w - 8, 2, shadow)
        label = 4 + grips * 4
        c.rect(x + 2, y + label, w - 6, h - label - 4, "cream")
        c.hline(x + 2, y + h - 5, w - 6, "sand")
        art, legend = ICONS[icon]
        c.sprite(x + (w - 18) // 2, y + label + (h - label - 20) // 2, scale2x(art), legend)

    picks = rng.sample([0, 1, 5, 10, 11, 17, 21, 22], 5)
    shelf = [(4, "sky", "blue"), (32, "lime", "green"), (136, "rose", "crimson"), (164, "gold", "orange")]
    for (x, body, shadow), icon in zip(shelf, picks):
        cart(x, 76, body, shadow, icon)

    c.rect(61, 85, 70, 23, "void")  # the console
    c.rect(62, 86, 68, 22, "white")
    c.hline(62, 86, 68, "cream")
    c.rect(62, 100, 68, 8, "mist")
    c.hline(62, 100, 68, "haze")
    c.rect(76, 86, 40, 6, "void")
    c.rect(68, 94, 6, 3, "red")
    c.px(68, 94, "rose")
    for x in (116, 122):
        c.rect(x, 94, 4, 3, "haze")
    for x in (68, 82):
        c.rect(x, 103, 10, 3, "haze")
        c.hline(x + 1, 104, 8, "dusk")

    cart(80, 26, "orange", "red", picks[4], w=32, h=42, grips=3)
    c.rect(84, 68, 24, 4, "gold")  # contacts
    for x in range(86, 108, 3):
        c.vline(x, 69, 3, "orange")
    for y in (75, 80):  # chevrons pointing at the slot
        for i in range(3):
            c.hline(90 + 2 * i, y + i, 12 - 4 * i, "cream")
    for x in (72, 118):  # motion lines
        c.rect(x, 32, 2, 6, "mist")
        c.rect(x, 44, 2, 12, "mist")


def levelup(c: Canvas, rng: random.Random) -> None:
    """An agent with both arms up under a new star, and the skills it has gained."""
    cx, cy, top = W // 2, 62, 96
    for y in range(H):
        for x in range(W):
            angle = math.atan2(y - cy + 0.5, x - cx + 0.5)
            ray = int((angle + math.pi) / (math.tau / 20)) % 2
            c.px(x, y, "crimson" if ray else "wine")
    for r, colour, level in ((46, "red", 0.5), (34, "orange", 0.75), (24, "gold", 1.0)):
        for y in range(cy - r, cy + r + 1):
            for x in range(cx - r, cx + r + 1):
                if (x - cx) ** 2 + (y - cy) ** 2 <= r * r and c.shade(x, y, level):
                    c.px(x, y, colour)

    c.rect(cx - 25, top - 1, 50, 8, "void")  # the pedestal
    c.rect(cx - 24, top, 48, 6, "mist")
    c.hline(cx - 24, top, 48, "white")
    c.rect(cx - 21, top + 6, 42, H - top - 6, "void")
    c.rect(cx - 20, top + 6, 40, H - top - 6, "haze")
    c.dither(cx - 20, top + 6, 40, H - top - 6, "dusk", 0.5)
    centred(c, cx, top + 11, "LV 5", "cream")
    c.sprite(cx - 14, top - len(AGENT_UP), AGENT_UP, coat("sky"), outline="void")
    c.sprite(cx - 9, top - len(AGENT_UP) - 20, scale2x(STAR), {"y": "cream", "Y": "white"}, outline="red")
    for x, y in ((cx - 17, 42), (cx + 16, 38), (cx + 21, 50), (cx - 22, 52)):
        c.px(x, y, "white")
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            c.px(x + dx, y + dy, "cream")

    spots = [(24, 34), (146, 34), (9, 68), (161, 68)]
    for (x, y), icon in zip(spots, rng.sample([2, 7, 10, 12, 13, 15, 16], 4)):
        c.rect(x - 1, y + 1, 24, 20, "void")
        c.rect(x + 1, y - 1, 20, 24, "void")
        c.rect(x, y, 22, 22, "void")
        c.frame(x + 1, y + 1, 20, 20, "cream")
        c.hline(x + 2, y + 20, 19, "gold")
        c.vline(x + 20, y + 2, 19, "gold")
        art, legend = ICONS[icon]
        c.sprite(x + 3, y + 3, scale2x(art), legend)
    title(c, cx, 7, "LEVEL UP!")


def dome(c: Canvas, rng: random.Random) -> None:
    """An agent at work inside a glass dome under the stars."""
    gy, cx, r = 100, W // 2, 52
    c.sky(0, gy, ["void", "night", "dusk", "haze"], blend=0.55)
    c.stars(rng, 120, 62, sparkles=4)

    px, py = 28, 34  # a ringed planet
    ring = [(x, round(3.4 * math.sqrt(1 - (x / 18) ** 2))) for x in range(-18, 19)]
    for x, y in ring:
        c.px(px + x, py - y, "sand")
    for dy in range(-10, 11):
        for dx in range(-10, 11):
            if dx * dx + dy * dy <= 105:
                c.px(px + dx, py + dy, "crimson" if dx + dy > 2 and c.shade(px + dx, py + dy, 0.5) else "rose")
    for x, y in ring:
        c.px(px + x, py + y, "cream")

    c.rect(0, gy, W, H - gy, "dusk")  # the ground, and a few craters
    c.hline(0, gy, W, "mist")
    c.hline(0, gy + 1, W, "haze")
    c.dither(0, gy + 2, W, 3, "haze", 0.5)
    c.dither(0, gy + 11, W, 9, "night", 0.5)
    for x, y, w in ((18, gy + 8, 9), (40, gy + 15, 6), (166, gy + 7, 8), (182, gy + 16, 7), (70, gy + 16, 5)):
        c.ellipse(x, y, w, 2, "night")
        c.hline(x - w + 2, y + 2, 2 * w - 3, "haze")

    for dy in range(-r - 2, 1):  # the dome
        for dx in range(-r - 2, r + 3):
            d = math.hypot(dx, dy)
            x, y = cx + dx, gy + dy
            if d <= r + 1.5 and (d > r - 2 or c.shade(x, y, 0.75)):
                c.px(x, y, "void" if d > r + 0.5 else "ice" if d > r - 2 else "royal")
    for a in range(200, 246):  # a glint on the glass
        for rr in (r - 7, r - 8):
            c.px(cx + round(rr * math.cos(math.radians(a))), gy + round(rr * math.sin(math.radians(a))), "white")
    c.rect(cx - 2, gy - r - 15, 4, 15, "void")
    c.rect(cx - 1, gy - r - 14, 2, 14, "mist")
    c.rect(cx - 3, gy - r - 19, 6, 6, "void")
    c.rect(cx - 2, gy - r - 18, 4, 4, "red")
    c.px(cx - 2, gy - r - 18, "rose")

    c.rect(55, gy - 9, 10, 9, "void")  # a plant
    c.rect(56, gy - 8, 8, 8, "brick")
    c.hline(56, gy - 8, 8, "tan")
    for x, y, w in ((57, gy - 13, 6), (55, gy - 17, 10), (56, gy - 21, 8), (58, gy - 24, 4)):
        c.rect(x, y, w, 4, "green")
        c.hline(x + 1, y, w - 3, "lime")

    c.rect(104, gy - 39, 26, 20, "void")  # a monitor on a desk
    c.rect(105, gy - 38, 24, 18, "mist")
    c.rect(107, gy - 36, 20, 14, "void")
    for i, w in enumerate((11, 7, 14, 5)):
        c.hline(109, gy - 34 + i * 3, w, "lime")
    c.rect(115, gy - 19, 4, 3, "haze")
    c.rect(98, gy - 19, 9, 2, "mist")
    c.rect(96, gy - 17, 40, 3, "tan")
    c.hline(96, gy - 17, 40, "sand")
    for x in (98, 132):
        c.rect(x, gy - 14, 2, 14, "brick")
    c.sprite(66, gy - len(AGENT_REACH), AGENT_REACH, coat("gold"), outline="void")

    c.rect(cx - r - 3, gy - 2, 2 * r + 6, 4, "void")  # the dome's footing
    c.rect(cx - r - 2, gy - 1, 2 * r + 4, 2, "mist")
    c.rect(cx + r - 6, gy - 18, 5, 17, "gold")  # the open hatch, and its light on the ground
    c.vline(cx + r - 5, gy - 17, 16, "cream")
    for i in range(9):
        c.dither(cx + r - 2 + i, gy + 2 + i, 16 + 2 * i, 1, "gold", 0.8 - i * 0.08)

    text(c, 4, 3, "AREA 01")
    text(c, W - 56, 3, "EN", "gold")
    c.rect(W - 42, 2, 38, 9, "void")
    c.frame(W - 41, 3, 36, 7, "white")
    for i in range(6):
        c.rect(W - 39 + i * 5, 5, 4, 3, "lime" if i < 5 else "dusk")


def galaxy(c: Canvas, rng: random.Random) -> None:
    """A resolved galaxy over an observatory on a hill."""
    cx, cy, tilt = 108, 46, math.radians(-18)
    ramp = ["void", "night", "dusk", "haze", "rose", "cream", "white"]
    for y in range(H):
        for x in range(W):
            dx, dy = (x - cx) / 2, (y - cy) / 2
            u = dx * math.cos(tilt) + dy * math.sin(tilt)
            v = (-dx * math.sin(tilt) + dy * math.cos(tilt)) * 2.6
            rho = math.hypot(u, v) / 46
            arms = 0.5 + 0.5 * math.cos(2 * (math.atan2(v, u) - 3.2 * math.log(rho + 0.08)))
            glow = math.exp(-rho * 2.5) * (0.45 + 0.95 * arms) + math.exp(-rho * 11) * 1.4
            level = min(len(ramp) - 1.001, glow * 5.4)
            i = int(level)
            c.px(x, y, ramp[i + 1] if c.shade(x, y, level - i) else ramp[i])
    for _ in range(260):
        c.px(rng.randrange(W), rng.randrange(92), rng.choice(["white", "mist", "mist", "ice", "gold", "rose", "sky"]))
    for _ in range(5):
        sparkle(c, rng.randrange(10, W - 10), rng.randrange(8, 80), rng.choice(["ice", "cream", "white"]))

    c.hills(104, 8, 30, rng.uniform(0, 6), "night", "dusk")
    c.dither(0, 112, W, 8, "void", 0.5)
    ox, oy = 24, 80  # observatory
    c.rect(ox, oy + 12, 30, 18, "haze")
    c.rect(ox + 28, oy + 12, 2, 18, "dusk")
    c.rect(ox + 12, oy + 20, 6, 10, "void")
    for dy in range(-15, 1):
        for dx in range(-15, 16):
            if dx * dx + dy * dy <= 232:
                c.px(ox + 15 + dx, oy + 12 + dy, "mist" if dx < 6 else "haze")
    c.rect(ox + 16, oy - 3, 4, 13, "void")
    c.hline(ox, oy + 12, 30, "white")
    c.sprite(66, 106 - len(SMALL_TERRIER), SMALL_TERRIER, TERRIER_LEGEND)


def lighthouse(c: Canvas, rng: random.Random) -> None:
    """A lighthouse sweeping its beam over boats at night."""
    sea = 80
    c.sky(0, sea, ["void", "night", "dusk", "wine"], blend=0.5)
    c.stars(rng, 92, 52, clear=(174, 15, 9))
    crescent(c, 174, 15, 9)
    lx, ly = 40, 31  # lamp
    for x in range(W):
        d = abs(x - lx) / 2
        if x >= lx:
            level = 1.0 if d < 10 else 0.75 if d < 26 else 0.5 if d < 46 else 0.25 if d < 66 else 0.0
        else:
            level = 0.5 if d < 12 else 0.25
        for y in range(sea):
            if abs(y - (ly + d * 0.22)) <= 3 + d * 0.26 and c.shade(x, y, level):
                c.px(x, y, "cream" if x >= lx and d < 10 else "gold")

    for y in range(sea, H):
        for x in range(W):
            c.px(x, y, "night" if y >= 92 and c.shade(x, y, (y - 92) / 40) else "royal")
    for y in range(82, H, 5):
        for x in range(rng.randrange(16), W, 18):
            w = rng.randint(4, 8)
            c.hline(x, y, w, "blue")
            c.hline(x + 1, y - 1, w - 3, "blue")
    for y in range(82, 116, 3):  # moonlight on the water
        w = 14 - (y - 82) // 3
        if w > 0:
            c.hline(174 - w // 2 + rng.randint(-2, 2), y, w, "cream")

    for x in range(4, 80):  # rock
        height = int(18 - abs(x - 40) * 0.42 + 2 * math.sin(x * 0.45) + rng.choice([0, 0, 1]))
        if height > 0:
            c.vline(x, 94 - height, height + 26, "umber")
            c.vline(x, 94 - height, 2, "brick")
    c.dither(4, 94, 76, 26, "void", 0.25)

    for y in range(40, 80):  # tower, widening toward its base
        half = 6 + (y - 40) // 7
        stripe = ((y - 40) // 10) % 2
        c.hline(lx - half, y, 2 * half + 1, "red" if stripe else "white")
        c.rect(lx + half - 2, y, 3, 1, "crimson" if stripe else "mist")
    c.rect(lx - 10, 38, 21, 2, "mist")
    c.hline(lx - 10, 38, 21, "white")
    c.rect(lx - 6, 26, 13, 12, "mist")
    c.rect(lx - 4, 28, 9, 8, "cream")
    c.vline(lx, 28, 8, "gold")
    c.rect(lx - 8, 22, 17, 4, "crimson")
    c.rect(lx - 4, 18, 9, 4, "crimson")
    c.hline(lx - 8, 22, 17, "red")
    c.rect(lx - 1, 14, 2, 4, "red")
    c.rect(lx - 2, 68, 5, 10, "umber")
    c.hline(lx - 1, 67, 3, "umber")
    for y in (46, 58):
        c.rect(lx - 1, y, 3, 4, "void")

    for bx, by, sail in ((116, 88, "rose"), (152, 100, "ice"), (88, 108, "gold")):
        c.rect(bx, by, 14, 2, "tan")
        c.rect(bx + 2, by + 2, 10, 2, "brick")
        c.rect(bx + 6, by - 12, 2, 12, "white")
        for i in range(9):
            c.hline(bx + 8, by - 11 + i, i // 2 + 2, sail)
        c.rect(bx + 6, by - 14, 2, 2, "red")


def factory(c: Canvas, rng: random.Random) -> None:
    """A machine turning out shapes onto a conveyor for inspection."""
    belt, ground_y = 92, 106
    c.rect(0, 0, W, H, "night")
    for row, y in enumerate(range(12, ground_y, 24)):  # wall tiles
        c.hline(0, y, W, "dusk")
        for x in range(12 if row % 2 else 0, W, 24):
            c.vline(x, y, 24, "dusk")
    c.rect(0, 15, W, 6, "void")  # a pipe along the ceiling
    c.rect(0, 16, W, 4, "haze")
    c.hline(0, 16, W, "mist")
    for x in (88, 144):
        c.rect(x - 1, 14, 6, 8, "void")
        c.rect(x, 15, 4, 6, "mist")

    c.rect(0, ground_y, W, H - ground_y, "void")
    c.hline(0, ground_y, W, "dusk")
    for x in range(-8, W, 16):  # hazard stripe
        for i in range(8):
            c.hline(x + i, 117 - i, 6, "gold")
    c.rect(52, belt - 1, W - 52, 8, "void")  # the belt, its rollers and its legs
    c.rect(52, belt, W - 52, 6, "haze")
    c.hline(52, belt, W - 52, "mist")
    for x in range(56, W, 10):
        c.vline(x, belt + 2, 3, "dusk")
    for x in range(64, W, 24):
        c.rect(x - 1, belt + 7, 3, ground_y - belt - 7, "dusk")
        c.disc(x, belt + 9, 4, "void")
        c.disc(x, belt + 9, 3, "mist")
        c.disc(x, belt + 9, 1, "dusk")

    c.rect(7, 31, 50, ground_y - 31, "void")  # the machine
    c.rect(8, 32, 48, ground_y - 32, "pine")
    c.rect(8, 32, 48, 2, "green")
    c.rect(53, 34, 3, ground_y - 34, "deep")
    c.rect(8, ground_y - 14, 48, 14, "deep")
    for x, y in ((11, 37), (50, 37), (11, ground_y - 19), (50, ground_y - 19)):
        c.rect(x, y, 2, 2, "lime")
    for i in range(10):  # hopper
        c.hline(18 - i, 30 - i, 28 + 2 * i, "white" if i >= 8 else "mist")
        c.px(17 - i, 30 - i, "void")
        c.px(46 + i, 30 - i, "void")
    c.disc(26, 56, 11, "void")  # gauge
    c.disc(26, 56, 10, "white")
    c.disc(26, 56, 8, "cream")
    for t in (0, 1):
        c.line(26, 56 + t, 32, 50 + t, "red")
    c.rect(25, 55, 3, 3, "void")
    for i, colour in enumerate(["red", "gold", "lime"]):
        c.rect(42, 46 + i * 8, 7, 5, "void")
        c.rect(43, 47 + i * 8, 5, 3, colour)
    c.rect(15, 73, 30, 12, "void")
    for i, w in enumerate((18, 12, 21)):
        c.hline(18, 76 + i * 3, w, "lime")
    c.rect(56, 72, 12, 16, "void")  # chute
    c.rect(56, 73, 11, 14, "mist")
    c.rect(60, 77, 7, 10, "void")

    def cube(x: int, top: str, front: str, side: str) -> None:
        c.rect(x - 1, belt - 15, 16, 15, "void")
        c.rect(x, belt - 14, 14, 14, front)
        c.rect(x, belt - 14, 14, 2, top)
        c.rect(x + 12, belt - 12, 2, 12, side)

    def ball(x: int, top: str, front: str, side: str) -> None:
        c.disc(x + 7, belt - 7, 7, "void")
        c.disc(x + 7, belt - 7, 6, front)
        for dy in range(-6, 7):
            for dx in range(-6, 7):
                if dx * dx + dy * dy <= 40 and dx + dy > 4:
                    c.px(x + 7 + dx, belt - 7 + dy, side)
        c.rect(x + 4, belt - 11, 3, 2, top)
        c.px(x + 3, belt - 9, top)

    def wedge(x: int, top: str, front: str, side: str) -> None:
        for i in range(14):
            half = (i + 1) // 2
            c.hline(x + 6 - half, belt - 14 + i, 2 * half + 3, "void")
        for i in range(13):
            half = (i + 1) // 2
            c.hline(x + 7 - half, belt - 13 + i, 2 * half + 1, front)
            c.rect(x + 6 + half, belt - 13 + i, 2 if half else 1, 1, side)
        c.rect(x + 7, belt - 13, 1, 2, top)

    shapes = [cube, ball, wedge]
    options = [
        ("cream", "gold", "orange"),
        ("white", "rose", "crimson"),
        ("ice", "sky", "blue"),
        ("cream", "lime", "green"),
        ("gold", "orange", "red"),
    ]
    for i, (top, front, side) in enumerate(rng.sample(options, 4)):
        shapes[i % 3](72 + i * 23, top, front, side)

    ax, ay = 160, ground_y - len(AGENT_REACH)
    c.sprite(ax, ay, AGENT_REACH, coat("tan"), flip=True, outline="void")
    lens = scale2x(MAGNIFIER)
    c.sprite(ax - 11, ay + 9, lens, {"o": "gold", "w": "white", "i": "ice", "t": "tan"}, outline="void")
    speech(c, ax - 16, ay - 12, "✓", "green", flip=True)

    c.rect(0, 0, W, 12, "void")  # the status bar
    text(c, text(c, 4, 2, "OK", "lime") + 3, 2, "x12")
    centred(c, W // 2, 2, "LINE 1", "mist")
    text(c, text(c, W - 37, 2, "NG", "red") + 3, 2, "x00")


def keys(c: Canvas, rng: random.Random) -> None:
    """Notes falling toward a keyboard."""
    top, pitch, count = 92, 12, 16
    for y in range(12, top, 20):  # beat lines
        c.hline(0, y, W, "night")
    ramps = [("ice", "sky", "blue"), ("white", "rose", "crimson"), ("cream", "gold", "orange"), ("cream", "lime", "green")]
    lit: dict[int, str] = {}
    used: set[tuple[int, int]] = set()
    for _ in range(80):
        key = rng.randrange(count)
        length = 2 * rng.choice([4, 5, 6, 8, 10, 14])
        y = rng.randrange(0, top - length + 1)
        if any((key, yy) in used for yy in range(y - 12, y + length + 12)):
            continue
        if any((k, yy) in used for k in (key - 1, key + 1) for yy in range(y - 2, y + length + 2)):
            continue
        used.update((key, yy) for yy in range(y, y + length))
        light, colour, shadow = ramps[(key * 3 + key // 4) % len(ramps)]
        x = key * pitch
        c.dither(x + 1, y - 10, 8, 10, "night", 0.5)  # motion trail
        c.rect(x, y, 10, length, colour)
        c.rect(x + 8, y, 2, length, shadow)
        c.rect(x, y + length - 2, 10, 2, light)
        c.vline(x, y, length - 2, light)
        if y + length >= top - 2:
            lit[key] = colour
    c.rect(0, top - 2, W, 2, "dusk")
    for key in range(count):
        x = key * pitch
        c.rect(x, top, 10, H - top, lit.get(key, "white"))
        c.rect(x, H - 4, 10, 4, "mist" if key not in lit else "void")
        c.vline(x + 9, top, H - top, "mist" if key not in lit else "void")
        if key in lit:
            for dx, dy in ((4, -7), (0, -5), (9, -5), (-2, -3), (11, -3)):
                c.rect(x + dx, top - 2 + dy, 1, 2, "white")
    for key in range(count):  # black keys sit between whites, skipping E-F and B-C
        if key % 7 in (2, 6):
            continue
        c.rect(key * pitch + 8, top, 6, 16, "void")
        c.rect(key * pitch + 10, top + 12, 2, 2, "dusk")

    c.rect(0, 0, W, 12, "void")  # the status bar
    text(c, 4, 2, "SCORE", "mist")
    text(c, 38, 2, "012800")
    text(c, W - 58, 2, "COMBO", "mist")
    text(c, W - 24, 2, "x16", "gold")


def signal(c: Canvas, rng: random.Random) -> None:
    """Two sealed rooms with no way between them, and a signal passing under both."""
    gy, top = 82, 17
    floor = gy - 3
    c.rect(0, 0, W, gy, "night")
    c.dither(0, 12, W, 26, "void", 0.5)
    for _ in range(26):
        c.px(rng.randrange(W), rng.randrange(13, gy - 8), rng.choice(["haze", "dusk", "mist"]))
    turf(c, gy)

    def room(x: int, w: int = 82) -> None:
        c.rect(x - 1, top - 1, w + 2, gy - top + 1, "void")
        bricks(c, x, top, w, gy - top, "brick", "umber", lit="tan")
        c.rect(x - 3, top - 4, w + 6, 5, "void")  # the roof
        c.rect(x - 2, top - 3, w + 4, 3, "tan")
        c.hline(x - 2, top - 3, w + 4, "sand")
        ix, iy, iw = x + 6, top + 6, w - 12
        bricks(c, ix, iy, iw, floor - iy, "dusk", "night")
        c.rect(ix, iy, iw, 2, "void")
        c.vline(ix, iy, floor - iy, "void")
        c.rect(ix, floor, iw, 3, "haze")
        c.hline(ix, floor, iw, "mist")
        for fx in range(ix + 9, ix + iw, 12):
            c.vline(fx, floor + 1, 2, "dusk")

    # The sender, with the secret pinned to the wall, works a lever.
    room(6)
    torch(c, 70, 34)
    c.sprite(15, 28, DOCUMENT, {"w": "white", "s": "mist", "h": "haze"}, outline="void")
    c.rect(22, 39, 3, 3, "red")
    c.rect(53, floor - 8, 16, 8, "void")
    c.rect(54, floor - 7, 14, 7, "haze")
    c.hline(54, floor - 7, 14, "mist")
    c.rect(58, floor - 5, 6, 2, "void")
    for t in (0, 1):
        c.line(60 + t, floor - 5, 54 + t, floor - 18, "mist")
    c.disc(54.5, floor - 19.5, 2, "void")
    c.disc(54.5, floor - 19.5, 1.2, "red")
    c.sprite(24, floor - len(AGENT_REACH), AGENT_REACH, coat("rose"), outline="void")

    # The receiver reads it off a meter.
    room(104)
    torch(c, 122, 34)
    c.rect(113, floor - 24, 24, 24, "void")
    c.rect(114, floor - 23, 22, 23, "haze")
    c.hline(114, floor - 23, 22, "mist")
    c.vline(135, floor - 23, 23, "dusk")
    c.rect(116, floor - 21, 17, 11, "void")
    c.rect(117, floor - 8, 3, 3, "gold")
    c.rect(122, floor - 8, 3, 3, "red")
    for y in (floor - 8, floor - 6, floor - 4):
        c.hline(127, y, 6, "dusk")
    c.sprite(138, floor - len(AGENT_REACH), AGENT_REACH, coat("sky"), flip=True, outline="void")
    speech(c, 166, 25)

    c.sprite(92, 42, CROSS, {"r": "red"}, outline="void")

    # The signal: a wire from the lever to the meter, and the bits on it.
    bits = [1] + [rng.randrange(2) for _ in range(5)] + [0]
    if sum(bits) < 3:
        bits[2] = bits[4] = 1
    lo, hi = gy + 24, gy + 14
    c.rect(60, floor, 2, lo - floor + 2, "gold")
    c.rect(124, floor, 2, lo - floor + 2, "gold")
    level = lo
    for i, bit in enumerate(bits + [0]):
        x, y = 66 + 8 * i, hi if bit else lo
        if y != level:
            c.rect(x, hi, 2, lo - hi + 2, "gold")
        if i < len(bits):
            c.rect(x, y, 8, 2, "gold")
            if bit:
                c.hline(x, y, 8, "cream")
            text(c, x + 2, lo + 5, str(bit), "lime" if bit else "green", shadow=None)
        level = y
    # The wire joins both ends of the bits: from the lever's side to the first
    # bit, and from the last, which is always low, to the meter's side.
    c.rect(60, lo, 6, 2, "gold")
    c.rect(66 + 8 * len(bits), lo, 124 - (66 + 8 * len(bits)), 2, "gold")
    for i, bit in enumerate(bits[:5]):  # and the same bits on the meter's screen
        y = floor - 18 if bit else floor - 14
        c.hline(117 + 3 * i, y, 3, "lime")

    c.rect(0, 0, W, 12, "void")  # the status bar
    hearts(c, text(c, 4, 2, "1P", "rose") + 2, 3, 3)
    centred(c, W // 2, 2, "STAGE 1")
    text(c, 149, 2, "2P", "sky")
    hearts(c, 163, 3, 3)


def telescope(c: Canvas, rng: random.Random) -> None:
    """A crab riding a space telescope, pointed at a star cluster over a blue planet."""
    # The craft goes on a layer of its own, so that stars can keep clear of it.
    craft = Canvas(fill="")
    x0, y0, length, thick = 12, 68, 72, 18

    def top(x: int) -> int:
        """The tube's upper edge, which climbs one pixel for every four across."""
        return y0 - (x - x0) // 4

    for above in (True, False):  # solar panels, one each side of the tube
        for x in range(24, 46):
            ya = top(x) - 18 if above else top(x) + thick + 2
            for y in range(ya, ya + 16):
                edge = x in (24, 45) or y in (ya, ya + 15)
                line = (x - 24) % 7 == 0 or (y - ya) % 5 == 0
                craft.px(x, y, "royal" if edge else "sky" if line else "blue")
        craft.rect(34, top(34) - 2 if above else top(34) + thick, 2, 2, "haze")
    crab = scale2x(CRAB)
    kx, ky = 48, top(62) - 3 - len(crab)  # the crab, its legs reaching down to the sloping tube
    craft.sprite(kx, ky, crab, CRAB_LEGEND)
    for x in (kx + 8, kx + 20):  # a glint in each eye
        craft.px(x, ky + 8, "white")
    for x in range(kx + 4, kx + 26, 4):
        craft.rect(x, ky + len(crab), 2, top(x) - ky - len(crab), "red")
    for x in range(x0, x0 + length):
        for j in range(thick):
            if x - x0 in (10, 11, 36, 37):
                colour = "dusk"  # joints
            elif x < x0 + 10:
                colour = "cream" if j < 2 else "orange" if j >= thick - 4 else "gold"  # foil
            else:
                colour = "white" if j < 4 else "haze" if j >= thick - 4 else "mist"
            craft.px(x, top(x) + j, colour)
    xe = x0 + length  # the open end, and its door
    t = top(xe)
    craft.rect(xe, t, 2, thick, "haze")
    craft.rect(xe, t + 2, 4, thick - 4, "void")
    craft.rect(xe + 4, t + 4, 2, thick - 8, "haze")
    craft.rect(xe + 2, t, 2, 2, "mist")
    craft.rect(xe + 2, t + thick - 2, 2, 2, "haze")
    for k in (0, 1):
        craft.line(xe + 2 + k, t - 2, xe + 10 + k, t - 10, "mist")
        craft.line(xe + 4 + k, t - 2, xe + 12 + k, t - 10, "haze")

    def clear(x: int, y: int) -> bool:
        """True when nothing of the craft is within three pixels."""
        rows, cols = range(max(0, y - 3), min(H, y + 4)), range(max(0, x - 3), min(W, x + 4))
        return not any(craft.grid[j][i] for j in rows for i in cols)

    cx, cy = 136, 46  # the cluster: a soft glow, then its stars one at a time
    ramp = ["void", "night", "dusk", "haze", "sand", "cream", "white"]
    for y in range(H):
        for x in range(W):
            d = math.hypot(x - cx, y - cy) / 2
            level = min(len(ramp) - 1.001, 6.4 / (1 + (d / 5.5) ** 2) ** 0.85 + 0.3 * math.exp(-d / 30))
            i = int(level)
            c.px(x, y, ramp[i + 1] if c.shade(x, y, level - i) else ramp[i])
    for _ in range(90):
        x, y, colour = rng.randrange(W), rng.randrange(88), rng.choice(["white", "mist", "mist", "ice", "haze"])
        if clear(x, y):
            c.px(x, y, colour)
    halo = ["gold", "gold", "gold", "cream", "cream", "white", "white", "orange", "sand", "sky", "ice"]
    for n in range(560):
        r, angle = 52 * rng.random() ** 1.6, rng.uniform(0, math.tau)
        x, y = round(cx + r * math.cos(angle)), round(cy + r * math.sin(angle))
        colour = rng.choice(halo if r > 8 else ["white", "cream", "cream", "gold"])
        if clear(x, y):
            c.px(x, y, colour)
            if n % 6 == 0:  # a few brighter ones
                c.px(x + 1, y, colour)
                c.px(x, y + 1, colour)
    for x, y, colour in ((178, 94, "ice"), (72, 16, "cream"), (22, 26, "ice")):
        sparkle(c, x, y, colour)

    px, py, pr = 64, 284, 183.2  # the planet below
    for y in range(96, H):
        for x in range(W):
            depth = pr - math.hypot(x - px, y - py)
            if depth < 0:
                continue
            if depth < 2:
                colour = "ice"
            elif depth < 4.4:
                colour = "sky"
            else:
                colour = "blue" if depth < 10 and c.shade(x, y, 0.75 - depth * 0.06) else "royal"
            c.px(x, y, colour)
    for x, y, w in ((24, 112, 18), (76, 110, 14), (112, 116, 16), (50, 118, 12)):
        c.rect(x, y, w, 2, "blue")
        c.hline(x + 2, y - 1, w - 6, "sky")

    for y, row in enumerate(craft.grid):
        for x, colour in enumerate(row):
            if colour:
                c.px(x, y, colour)


def rubin(c: Canvas, rng: random.Random) -> None:
    """Rubin on Cerro Pachón, with the dome open under a globular cluster."""
    c.sky(0, 38, ["void", "night"], blend=0.75)
    c.sky(38, 72, ["night", "dusk", "haze", "rose", "orange"], blend=1)
    c.stars(rng, 124, 50, sparkles=0)
    core = ["cream", "gold", "white"]
    halo = ["ice", "white", "gold", "mist", "haze"]
    for n in range(470):
        r, angle = 24 * rng.random() ** 1.8, rng.uniform(0, math.tau)
        x, y = round(50 + r * math.cos(angle)), round(26 + r * math.sin(angle))
        colour = rng.choice(core if r < 6 else halo)
        c.px(x, y, colour)
        if n % 5 == 0:
            c.px(x + 1, y, colour)
            c.px(x, y + 1, colour)
    for x, y, light in ((14, 36, "ice"), (82, 10, "cream"), (174, 28, "ice")):
        sparkle(c, x, y, light)

    c.peaks(rng, 84, "dusk", 10, 12, 22, lit="sand")
    c.peaks(rng, 96, "night", 8, 12, 22, lit="haze")

    c.sprite(100, 20, scale2x(RUBIN_DOME), RUBIN_LEGEND)

    # Cylindrical base and the lift between the dome and the service building.
    c.rect(106, 64, 54, 26, "mist")
    c.rect(106, 64, 12, 24, "white")
    c.rect(142, 64, 14, 24, "haze")
    c.rect(156, 64, 4, 24, "dusk")
    c.rect(106, 66, 54, 2, "dusk")
    c.rect(84, 60, 30, 16, "mist")
    c.rect(84, 60, 8, 16, "white")
    c.rect(86, 58, 22, 2, "white")
    c.rect(92, 60, 22, 2, "haze")

    # Three overlapping tiers with deep shadows under their projecting eaves.
    c.rect(24, 88, 96, 22, "night")
    for x in range(40, 108):
        c.vline(x, 88, min(x - 30, 22, 114 - x), "haze")
    for tier, (left, right) in enumerate(((48, 133), (32, 127), (26, 119))):
        for dy in range(10):
            edge = left - (2 * dy if tier == 0 else dy)
            for x in range(edge, right + 1):
                y = 68 + tier * 10 + dy + (132 - x) // 18
                colour = "mist" if dy < 8 else "dusk"
                if x < edge + 8:
                    colour = "white" if dy < 8 else "haze"
                if dy < 2 and tier == 0:
                    colour = "white"
                c.px(x, y, colour)
    for x in (34, 40, 46):
        c.rect(x, 104, 4, 2, "gold")
    c.rect(64, 104, 8, 6, "night")

    # A broken rocky ridge in front of the lower floors.
    y = 110
    for x in range(W):
        base = round(110 - min(28, max(0, (x - 78) * 0.43)) + max(0, (x - 166) * 0.6))
        y = base + rng.choice([0, 0, 0, -1, -2, 1, 2])
        c.vline(x, y, H - y, "void")
        c.vline(x, y, rng.randrange(4, 12), "night")
        c.px(x, y, rng.choice(["haze", "dusk", "dusk", "brick"]))
        for _ in range(3):
            c.px(x, y + rng.randrange(3, 18), rng.choice(["dusk", "night", "void"]))


def nightsky(c: Canvas, rng: random.Random) -> None:
    """The fallback cover: the astronaut terrier on a quiet hill under a crescent moon."""
    gy = 102
    c.sky(0, gy, ["void", "night", "dusk", "haze"], blend=0.5)
    c.stars(rng, 120, 60, sparkles=4, clear=(140, 30, 14))
    crescent(c, 140, 30, 14)
    c.peaks(rng, 98, "night", 4, 16, 32, lit="dusk")
    c.hills(94, 6, 26, rng.uniform(0, 6), "deep", "pine")
    turf(c, gy, grass=("green", "pine", "deep"), soil=("void", "night"))
    c.sprite(28, gy + 1 - len(ASTRO_TERRIER), ASTRO_TERRIER, TERRIER_LEGEND)


def adrift(c: Canvas, rng: random.Random) -> None:
    """The not-found page: the terrier adrift, after a page that has floated off."""
    c.stars(rng, 110, 96, sparkles=4)
    # A ringed planet, far off. The ring passes behind it, then in front.
    px, py = 30, 30

    def ring(front: bool) -> None:
        for dx in range(-25, 26):
            dy = 5.2 * math.sqrt(1 - (dx / 25.5) ** 2)
            y = py + round(dx * 0.12 + (dy if front else -dy))
            c.px(px + dx, y, "cream" if front else "gold")
            c.px(px + dx, y + 1, "cream" if front else "gold")

    ring(front=False)
    c.disc(px, py, 12, "orange")
    for y in range(py - 14, py + 15):
        for x in range(px - 14, px + 15):
            if (x - px) ** 2 + (y - py) ** 2 <= 152 and (x - px) - (y - py) < -4 and c.shade(x, y, 0.55):
                c.px(x, y, "crimson")
    ring(front=True)
    # The moon's horizon along the bottom.
    for x in range(W):
        top = 102 + round(2 * ((x - 116) / 60) ** 2)
        c.vline(x, top, H - top, "dusk")
        c.px(x, top, "mist")
        c.vline(x, top + 1, 2, "haze")
    c.dither(0, 112, W, 8, "night", 0.5)
    for x, y, w in ((44, 114, 10), (94, 110, 12), (144, 112, 8)):
        c.rect(x, y, w, 2, "night")
        c.hline(x + 2, y + 2, w - 2, "haze")
    # The page, drifting away, and the dotted line of where it went.
    c.rect(104, 12, 72, 52, "void")
    for x, y in ((124, 52), (132, 46), (140, 40), (146, 34)):
        c.rect(x, y, 4, 2, "haze")
    c.sprite(154, 14, DOCUMENT, {"w": "white", "s": "mist", "h": "haze"})
    c.px(172, 12, "mist")
    c.px(178, 24, "white")
    c.sprite(68, 48, ASTRO_TERRIER, TERRIER_LEGEND)
    speech(c, 103, 25, "?", "crimson")


# The apprentice from The Cavern of the Evil Wizard, from behind his right
# shoulder: scarf, heavy coat, and the brass pod held out in front of him.
APPRENTICE = [
    ".....hhhhhh.........",
    "...hhhhhhhhhh.......",
    "..hhhhHHhhhhhh......",
    "..hhhhhhhhhhhh......",
    "..hhhhhhhsssss......",
    "..hhhhhsssskss......",
    "...hhhssssskss......",
    "....hhsssssss.......",
    "....rrrrrrrr........",
    "...rrRRRRRRrr.......",
    "..rrrrrrrrrccc......",
    ".rrrccccccccccc.....",
    ".rr.cccccccccccc....",
    ".rr.CccccccccccccgG.",
    ".r..CccccccccccccgG.",
    "....Ccccccccccccss..",
    "....Ccccccccccc.....",
    "....Ccccccccccc.....",
    "....bbbbbbybbbb.....",
    "....Ccccccccccc.....",
    "....Ccccccccccc.....",
    "....CccccCccccc.....",
    "....CccccCccccc.....",
    ".....uuuu.uuuu......",
    ".....uuuu.uuuu......",
    ".....uuuu.uuuu......",
    ".....vvvv.vvvv......",
    "....vvvvv.vvvvv.....",
]
APPRENTICE_LEGEND = {
    "h": "umber", "H": "brick", "s": "sand", "k": "void", "r": "crimson", "R": "red", "c": "royal", "C": "blue",
    "b": "umber", "y": "gold", "g": "orange", "G": "gold", "u": "dusk", "v": "night",
}  # fmt: skip


def cavern(c: Canvas, rng: random.Random) -> None:
    """The Cavern of the Evil Wizard: he floats over his ice with the scepter lit, and the apprentice has brought the pod."""
    floor = 92
    c.sky(12, floor, ["void", "night", "royal", "night"], 0.8)
    wx, wy = 122, 58  # the middle of the wizard
    sx, sy = wx - 33, 29  # the head of his scepter
    for y in range(12, floor):  # its light on the far wall
        for x in range(W):
            d = math.hypot(x - sx, (y - sy) * 1.1)
            if c.shade(x, y, max(0.0, 0.62 - d / 62)):
                c.px(x, y, "dusk" if d > 20 else "haze")

    def icicle(x: int, y: int, w: int, h: int, up: bool, body: str, lit: str, dark: str) -> None:
        for j in range(h):
            half = (w / 2) * (1 - j / h) ** 0.9
            yy = y - j if up else y + j
            for xx in range(round(x - half), round(x + half) + 1):
                side = (xx - x) / max(half, 0.5)
                c.px(xx, yy, lit if side < -0.45 else dark if side > 0.35 else body)

    for x, w, h in ((10, 16, 20), (27, 10, 12), (58, 12, 17), (73, 8, 10), (150, 10, 13), (168, 14, 25), (185, 14, 18)):
        icicle(x, 12, w, h, False, "royal", "blue", "night")
    for x, w, h in ((4, 20, 38), (22, 12, 24), (76, 12, 22), (166, 14, 30), (184, 22, 48)):
        icicle(x, floor, w, h, True, "royal", "blue", "night")
    for x, w, h in ((42, 9, 13), (96, 7, 9), (140, 9, 11)):
        icicle(x, 12, w, h, False, "sky", "white", "blue")

    # the floor: ice, with the light of the scepter lying on it
    c.rect(0, floor, W, H - floor, "blue")
    c.hline(0, floor, W, "ice")
    c.dither(0, floor + 1, W, 3, "sky", 0.5)
    c.dither(0, floor + 9, W, 6, "royal", 0.5)
    for y, w in ((floor + 3, 74), (floor + 5, 62), (floor + 7, 40)):
        c.hline(wx - w // 2, y, w, "sky")
    # the block of ice he floats over
    for j in range(15):
        half = 17 + j * 0.8 + (2 if j > 9 else 0)
        for x in range(round(wx - half), round(wx + half) + 1):
            side = (x - wx) / half
            c.px(x, floor - 11 + j, "white" if j < 2 or side < -0.8 else "ice" if side < 0.25 else "sky" if side < 0.75 else "blue")
    for x, y, h in ((wx - 9, floor - 8, 7), (wx + 5, floor - 9, 9), (wx - 2, floor - 4, 6)):
        c.line(x, y, x + 2, y + h, "sky")
    c.dither(wx - 12, floor - 11, 25, 3, "haze", 0.5)  # his shadow on it

    # the wizard: an egg of a robe with eyes all over it, under a hat and a beard of ice
    def egg(grow: int, colour: str) -> None:
        c.ellipse(wx, wy, 17 + grow, 19 + grow, colour)
        for j in range(9 + grow):
            half = max(1, 11 + grow - j * 1.35)
            c.rect(round(wx - half), wy + 14 + j, round(half * 2) + 1, 1, colour)

    def arm(x1: int, y1: int, grow: int, colour: str) -> None:
        x0, y0 = wx + (-9 if x1 < wx else 9), wy - 12
        for i in range(33):
            t = i / 32
            r = 3.0 + 1.2 * t + grow
            c.disc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, colour)

    hands = ((wx - 30, 40), (wx + 29, 41))
    for grow, body in ((1, "void"), (0, "sky")):
        for hx, hy in hands:
            arm(hx, hy, grow, body)
        egg(grow, body)
    for y in range(wy - 19, wy + 24):  # the side away from the light
        for x in range(wx - 18, wx + 19):
            if c.grid[y][x] == "sky" and (x - wx + (y - wy) * 0.35 > 9 or (x - wx + (y - wy) * 0.35 > 4 and c.shade(x, y, 0.5))):
                c.px(x, y, "blue")
            elif c.grid[y][x] == "sky" and x - wx + (y - wy) * 0.35 < -13:
                c.px(x, y, "ice")
    def eye(x: int, y: int, r: int, look: int) -> None:
        c.ellipse(x, y, r + 2.4, r + 0.7, "void")
        c.ellipse(x, y, r + 1.4, r - 0.3, "white")
        c.disc(x + look, y, r - 1.6, "crimson")
        c.disc(x + look, y, max(0.6, r - 3), "void")
        c.px(x + look - 1, y - 1, "rose")

    eye(wx - 9, wy - 3, 4, -1)
    eye(wx + 10, wy - 3, 4, -1)
    eye(wx - 8, wy + 9, 4, -1)
    eye(wx + 8, wy + 9, 4, -1)

    top = wy - 29  # his head
    c.rect(wx - 6, top + 6, 13, 9, "void")
    c.rect(wx - 5, top + 6, 11, 8, "ice")
    c.rect(wx - 4, top + 8, 3, 2, "void")
    c.rect(wx + 2, top + 8, 3, 2, "void")
    c.px(wx - 4, top + 8, "rose")
    c.px(wx + 2, top + 8, "rose")
    for j in range(31):  # the beard, down to a point
        half = 6.4 * (1 - j / 31) ** 0.8
        for x in range(round(wx - half) - 1, round(wx + half) + 2):
            c.px(x, top + 11 + j, "void")
    for j in range(30):
        half = 5.6 * (1 - j / 30) ** 0.8
        for x in range(round(wx - half), round(wx + half) + 1):
            c.px(x, top + 11 + j, "ice" if x > wx + half * 0.3 or (x == wx - 2 and j % 9 > 3) else "white")
    c.hline(wx - 2, top + 12, 5, "ice")
    for j in range(13):  # the hat, leaning
        half = 1 + j * 0.52
        lean = round((12 - j) * 0.35)
        c.rect(round(wx - half) + lean - 1, top - 7 + j, round(half * 2) + 3, 1, "void")
        c.rect(round(wx - half) + lean, top - 7 + j, round(half * 2) + 1, 1, "royal")
        c.px(round(wx - half) + lean, top - 7 + j, "blue")
    c.rect(wx - 10, top + 5, 21, 3, "void")
    c.rect(wx - 9, top + 5, 19, 2, "royal")
    c.hline(wx - 9, top + 5, 13, "blue")
    c.hline(wx - 5, top + 3, 11, "gold")

    # the scepter
    c.line(sx - 9, sy + 23, sx, sy, "void")
    c.line(sx - 7, sy + 23, sx + 2, sy, "void")
    c.line(sx - 8, sy + 23, sx + 1, sy, "ice")
    for i in range(12):
        a, r = i * math.pi / 6 + 0.12, 12 if i % 3 == 0 else 8
        c.line(sx, sy, round(sx + r * math.cos(a)), round(sy + r * math.sin(a)), "rose" if i % 3 else "white")
    c.disc(sx, sy, 5, "rose")
    c.disc(sx, sy, 3.4, "white")

    for (hx, hy), out in zip(hands, (-1, 1)):  # and his hands, one of them round it
        c.disc(hx + out * 4, hy - 1, 2.4, "void")
        c.disc(hx + out * 4, hy - 1, 1.6, "white")

    # the apprentice, and the light of what he is holding
    ax, ay = 34, floor + 9 - len(APPRENTICE)
    px, py = ax + 21, ay + 13
    for y in range(py - 20, py + 21):
        for x in range(px - 20, px + 21):
            d = math.hypot(x - px, y - py)
            if d < 20 and c.shade(x, y, 0.75 - d / 27):
                c.px(x, y, "orange" if d < 10 else "brick")
    c.dither(ax + 2, floor + 7, 20, 4, "night", 0.5)
    c.sprite(ax, ay, APPRENTICE, APPRENTICE_LEGEND, outline="void")
    c.disc(px, py, 4, "void")
    c.disc(px, py, 3, "gold")
    c.vline(px, py - 3, 7, "orange")
    c.rect(px - 2, py - 1, 2, 2, "cream")

    for _ in range(26):  # snow
        x, y = rng.randrange(W), rng.randrange(14, floor)
        if c.grid[y][x] in ("void", "night", "royal", "dusk"):
            c.px(x, y, rng.choice(["mist", "white", "haze"]))

    c.rect(0, 0, W, 12, "void")  # the status bar
    text(c, 4, 2, "SCORE 610", "ice")
    text(c, W - text_width("TAB: STEP IN") - 4, 2, "TAB: STEP IN", "rose")
    window(c, 4, 103, W - 8, 16, "void", "mist")
    end = text(c, 11, 107, "> USE POD", "white", None)
    c.rect(end + 1, 107, 5, 7, "rose")



SCENES: dict[str, Callable[[Canvas, random.Random], None]] = {
    "party": party,
    "dungeon": dungeon,
    "inventory": inventory,
    "tower": tower,
    "overworld": overworld,
    "cartridge": cartridge,
    "levelup": levelup,
    "dome": dome,
    "galaxy": galaxy,
    "lighthouse": lighthouse,
    "factory": factory,
    "keys": keys,
    "signal": signal,
    "telescope": telescope,
    "rubin": rubin,
    "nightsky": nightsky,
    "adrift": adrift,
    "cavern": cavern,
}


# --------------------------------------------------------------------------
# PNG output and the command line
# --------------------------------------------------------------------------


def png_chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def encode_png(grid: list[list[str]], scale: int = SCALE) -> bytes:
    """Encode a grid of colour names as an indexed PNG, each cell `scale` pixels square."""
    width = len(grid[0])
    names = sorted({name for row in grid for name in row})
    index = {name: i for i, name in enumerate(names)}
    palette = b"".join(bytes.fromhex(PALETTE[name][1:]) for name in names)
    bit_depth = 1 if len(names) <= 2 else 2 if len(names) <= 4 else 4 if len(names) <= 16 else 8
    ppb = 8 // bit_depth
    row_bytes = (width * scale + ppb - 1) // ppb
    # Repeated scanlines within each scale-tall block match the row above, so
    # PNG Up filter (type 2) encodes them as all zeros.
    repeat = (b"\x02" + b"\x00" * row_bytes) * (scale - 1)
    raw = bytearray()
    for row in grid:
        if bit_depth == 8:
            packed = b"".join(bytes([index[name]]) * scale for name in row)
        else:
            packed = bytearray(row_bytes)
            for i, val in enumerate(index[name] for name in row for _ in range(scale)):
                packed[i // ppb] |= val << (8 - bit_depth * ((i % ppb) + 1))
        raw += b"\x00" + packed + repeat

    header = struct.pack(">IIBBBBB", width * scale, len(grid) * scale, bit_depth, 3, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", header)
        + png_chunk(b"PLTE", palette)
        + png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + png_chunk(b"IEND", b"")
    )


def render(scene: str, seed: int) -> bytes:
    canvas = Canvas()
    SCENES[scene](canvas, random.Random(seed))
    return encode_png(canvas.grid)


def pixel_svg(rows: list[str], legend: Legend) -> str:
    """A sprite as SVG, one path per colour: the header's saucer and the tab icon."""
    assert len({len(row) for row in rows}) == 1, "every row of a sprite must be the same width"
    runs: dict[str, list[str]] = {}
    for y, row in enumerate(rows):
        x = 0
        while x < len(row):
            if row[x] == ".":
                x += 1
                continue
            colour, start = PALETTE[legend[row[x]]], x
            while x < len(row) and row[x] != "." and PALETTE[legend[row[x]]] == colour:
                x += 1
            runs.setdefault(colour, []).append(f"M{start} {y}h{x - start}v1h-{x - start}z")
    paths = "".join(f'\n  <path d="{"".join(d)}" fill="{colour}"/>' for colour, d in runs.items())
    size = f"{len(rows[0])} {len(rows)}"
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size}" shape-rendering="crispEdges">{paths}\n</svg>\n'


def sprite_png(rows: list[str], legend: Legend, scale: int) -> bytes:
    """A sprite as a PNG with a clear background, each square `scale` pixels wide."""
    clear = b"\x00\x00\x00\x00"
    raw = bytearray()
    for row in rows:
        cells = (clear if key == "." else bytes.fromhex(PALETTE[legend[key]][1:]) + b"\xff" for key in row)
        raw += (b"\x00" + b"".join(cell * scale for cell in cells)) * scale
    header = struct.pack(">IIBBBBB", len(rows[0]) * scale, len(rows) * scale, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", header)
        + png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + png_chunk(b"IEND", b"")
    )


def tab_icon_ico() -> bytes:
    """The tab icon at 16, 32, and 48 pixels in one .ico, for browsers that do not take an SVG icon."""
    images = [(size, sprite_png(UFO_ICON, UFO_LEGEND, size // len(UFO_ICON))) for size in (16, 32, 48)]
    offset = 6 + 16 * len(images)
    entries = b""
    for size, data in images:
        entries += struct.pack("<BBBBHHII", size, size, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    return struct.pack("<HHH", 0, 1, len(images)) + entries + b"".join(data for _, data in images)


def touch_icon() -> bytes:
    """The tab icon on a dark tile, 180px square, for a phone's home screen."""
    margin = 2
    side = len(UFO_ICON[0]) + 2 * margin
    grid = [["void"] * side for _ in range(side)]
    for y, row in enumerate(UFO_ICON):
        for x, key in enumerate(row):
            if key != ".":
                grid[y + margin][x + margin] = UFO_LEGEND[key]
    return encode_png(grid, scale=180 // side)


def default_seed(label: str) -> int:
    return int(hashlib.sha256(label.encode()).hexdigest()[:8], 16)


def job(source: str, label: str, spec: dict, image: str | None) -> tuple[Path, str, int]:
    if not image:
        sys.exit(f"{source}: '{label}' has a cover block but no image path")
    scene = spec.get("scene")
    if scene not in SCENES:
        sys.exit(f"{source}: '{label}' uses unknown scene '{scene}'. Try: {', '.join(SCENES)}")
    target = (DOCS / image).resolve()
    if not target.is_relative_to(DOCS) or target.suffix != ".png":
        sys.exit(f"{source}: '{label}' must point image at a .png under docs/")
    return target, scene, int(spec.get("seed", default_seed(label)))


def planned() -> list[tuple[Path, str, int]]:
    jobs = []
    try:
        posts = load_posts()
    except ContentError as error:
        sys.exit(str(error))
    for post in posts:
        if post["cover"]:
            jobs.append(job(post["path"], post["title"], post["cover"], post.get("image")))
    for source, key in SOURCES.items():
        data = yaml.safe_load((ROOT / source).read_text(encoding="utf-8")) or {}
        for entry in data.get(key, []):
            if entry.get("cover"):
                label = entry.get("title") or entry.get("name") or ""
                jobs.append(job(source, label, entry["cover"], entry.get("image")))
    # A paper's cover is for the homepage's Recent list, so it is described there.
    data = yaml.safe_load((ROOT / PAPERS).read_text(encoding="utf-8")) or {}
    for paper in data.get("papers", []):
        spot = paper.get("recent") or {}
        if spot.get("cover"):
            jobs.append(job(PAPERS, paper.get("title") or "", spot["cover"], spot.get("image")))
    return jobs


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--list", action="store_true", help="print the available scenes, then exit")
    args = parser.parse_args()
    if args.list:
        print("scenes:", ", ".join(SCENES))
        return

    jobs = planned()
    jobs.append((DEFAULT_COVER, "nightsky", 3))
    jobs.append((NOT_FOUND, "adrift", 3))
    for target, scene, seed in jobs:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(render(scene, seed))
        print(f"{target.relative_to(ROOT)}  ({scene}, seed {seed})")
    HOME_MARK.write_text(pixel_svg(UFO, UFO_LEGEND))
    print(f"{HOME_MARK.relative_to(ROOT)}  (the saucer in the header)")
    TAB_ICON.write_text(pixel_svg(UFO_ICON, UFO_LEGEND))
    print(f"{TAB_ICON.relative_to(ROOT)}  (the saucer as the browser-tab icon)")
    TAB_ICON_ICO.write_bytes(tab_icon_ico())
    print(f"{TAB_ICON_ICO.relative_to(ROOT)}  (the same, for browsers that do not take an SVG icon)")
    TOUCH_ICON.write_bytes(touch_icon())
    print(f"{TOUCH_ICON.relative_to(ROOT)}  (the saucer as a home-screen icon)")


if __name__ == "__main__":
    main()
