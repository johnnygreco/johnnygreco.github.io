#!/usr/bin/env python3
"""Copy the browser version of The Cavern of the Evil Wizard into ``docs/cavern/``.

    uv run python tools/cavern.py [path to the game's repository]

The game lives in its own repository (``the-cavern``), next to this one in a
folder called ``cavern`` unless a path is given. Build it there first
(``node tools/dist.mjs``). What it puts in ``dist/web/`` is copied as it is,
except for the head of ``index.html``: sites that show a picture beside a
shared link want its whole address, so that is filled in here.
"""

from __future__ import annotations

import filecmp
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "docs/cavern"
ADDRESS = "https://johnnygreco.dev/cavern/"
PICTURE = '<meta property="og:image" content="card.png">'


def main() -> None:
    game = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "cavern"
    source = game / "dist/web"
    if not (source / "index.html").is_file():
        sys.exit(f"{source} has no index.html. Run `node tools/dist.mjs` in the game's repository first")
    page = (source / "index.html").read_text(encoding="utf-8")
    if page.count(PICTURE) != 1:
        sys.exit(f"index.html no longer has the line {PICTURE!r}. Update tools/cavern.py")

    if TARGET.exists():
        shutil.rmtree(TARGET)
    shutil.copytree(source, TARGET)
    lines = [
        f'<meta property="og:image" content="{ADDRESS}card.png">',
        f'<meta property="og:url" content="{ADDRESS}">',
        '<meta property="og:type" content="website">',
        f'<link rel="canonical" href="{ADDRESS}">',
    ]
    (TARGET / "index.html").write_text(page.replace(PICTURE, "\n".join(lines)), encoding="utf-8")

    files = [path for path in source.rglob("*") if path.is_file()]
    for path in files:
        copy = TARGET / path.relative_to(source)
        if path.name != "index.html" and not filecmp.cmp(path, copy, shallow=False):
            sys.exit(f"{copy} did not copy")
    print(f"docs/cavern/: {len(files)} files, {sum(path.stat().st_size for path in files) / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
