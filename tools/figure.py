"""Cut the thumbnails on the Selected Papers page from the papers' own figures.

A paper in data/papers.yml, on a row of its own or inside a bundle, can say
which part of which page of its arXiv PDF is its thumbnail:

    figure: { version: 1, page: 4, centre: [447.0, 195.5], width: 209.6 }

``version`` is the arXiv version whose pages are meant. ``centre`` and
``width`` are in PDF points, measured from the page's top-left corner. The
box is always 8 wide to 5 high, the shape of every thumbnail on the site, so
its height follows from its width. The picture is written to
``docs/assets/papers/<arXiv id>.webp``, 640 by 400 pixels, which is the file
the paper's ``image`` names, or the ``image`` of the bundle it is in.

    uv run --with pymupdf --with pillow python tools/figure.py              # every paper with a figure
    uv run --with pymupdf --with pillow python tools/figure.py 2109.13943   # that paper only
    uv run --with pymupdf --with pillow python tools/figure.py --find 2109.13943

``--find`` is for choosing a figure. It writes a sheet of every figure it can
find in that paper's PDF, each labelled with its page and its box in points
(left, top, right, bottom), and prints where the sheet is.

PyMuPDF and Pillow are not among the site's dependencies, because the build
does not need them: the thumbnails are committed, like the covers. PDFs are
fetched from arXiv once and kept in the system's temporary folder.
"""

from __future__ import annotations

import argparse
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from typing import Any

import pymupdf
import yaml
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PAPERS = ROOT / "data" / "papers.yml"
OUT = ROOT / "docs" / "assets" / "papers"
CACHE = Path(tempfile.gettempdir()) / "papers-pdf"
SIZE = (640, 400)


def pdf(arxiv: str, version: int | None = None) -> pymupdf.Document:
    """A paper's PDF, fetched from arXiv the first time it is asked for."""
    name = f"{arxiv}v{version}" if version else arxiv
    path = CACHE / f"{name}.pdf"
    if not path.is_file():
        CACHE.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(f"https://export.arxiv.org/pdf/{name}", headers={"User-Agent": "figure.py"})
        with urllib.request.urlopen(request, timeout=120) as response:
            path.write_bytes(response.read())
        time.sleep(3)  # arXiv asks automated readers to pause between requests
    return pymupdf.open(path)


def cut(paper: dict[str, Any]) -> Path:
    """Draw the box a paper's ``figure`` names and save it as the paper's thumbnail."""
    spec = paper["figure"]
    document = pdf(paper["arxiv"], spec.get("version"))
    if not 1 <= spec["page"] <= len(document):
        sys.exit(f"{paper['arxiv']}: there is no page {spec['page']}; the PDF has {len(document)}")
    page = document[spec["page"] - 1]
    (x, y), width = spec["centre"], spec["width"]
    height = width * SIZE[1] / SIZE[0]
    box = pymupdf.Rect(x - width / 2, y - height / 2, x + width / 2, y + height / 2)
    if not page.rect.contains(box):
        sys.exit(f"{paper['arxiv']}: the box {tuple(round(v) for v in box)} runs off page {spec['page']}")
    # Drawn at twice the size and then reduced, which keeps thin lines smooth.
    zoom = 2 * SIZE[0] / width
    pixels = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=box, alpha=False)
    image = Image.frombytes("RGB", (pixels.width, pixels.height), pixels.samples).resize(SIZE, Image.LANCZOS)
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{paper['arxiv']}.webp"
    image.save(path, "WEBP", quality=86, method=6)
    return path


def figures(page: pymupdf.Page) -> list[pymupdf.Rect]:
    """The boxes of the figures on a page: its pictures and its groups of line drawing."""
    boxes = [pymupdf.Rect(info["bbox"]) for info in page.get_image_info()]
    boxes += [pymupdf.Rect(box) for box in page.cluster_drawings(x_tolerance=12, y_tolerance=12)]
    boxes = [box & page.rect for box in boxes if box.width > 40 and box.height > 40]
    # Join boxes that touch or nearly do, so that a figure of several panels is found whole.
    joined = True
    while joined:
        joined = False
        kept: list[pymupdf.Rect] = []
        for box in boxes:
            for index, other in enumerate(kept):
                if (other + (-14, -14, 14, 14)).intersects(box):
                    kept[index] = other | box
                    joined = True
                    break
            else:
                kept.append(box)
        boxes = kept
    area = page.rect.width * page.rect.height
    found = [box for box in boxes if box.width > 0.22 * page.rect.width and box.height > 70 and box.get_area() < 0.93 * area]
    return sorted(found, key=lambda box: (box.y0, box.x0))


def find(arxiv: str) -> Path:
    """Lay every figure found in a paper on one sheet, to choose a thumbnail from."""
    cell_w, cell_h, label_h, columns = 380, 262, 22, 5
    cells = []
    for number, page in enumerate(pdf(arxiv), start=1):
        for box in figures(page):
            zoom = 2 * min(cell_w / box.width, (cell_h - label_h) / box.height)
            pixels = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=box, alpha=False)
            picture = Image.frombytes("RGB", (pixels.width, pixels.height), pixels.samples)
            picture.thumbnail((cell_w, cell_h - label_h), Image.LANCZOS)
            cell = Image.new("RGB", (cell_w, cell_h), (235, 235, 240))
            cell.paste(picture, ((cell_w - picture.width) // 2, label_h + (cell_h - label_h - picture.height) // 2))
            label = f"page {number}   box {', '.join(str(round(v)) for v in box)}"
            ImageDraw.Draw(cell).text((6, 5), label, fill=(150, 0, 0))
            cells.append(cell)
    if not cells:
        sys.exit(f"{arxiv}: no figures found")
    rows = (len(cells) + columns - 1) // columns
    sheet = Image.new("RGB", (columns * cell_w, rows * cell_h), "white")
    for index, cell in enumerate(cells):
        sheet.paste(cell, ((index % columns) * cell_w, (index // columns) * cell_h))
    path = CACHE / f"{arxiv}-figures.png"
    sheet.save(path)
    return path


def main() -> None:
    parser = argparse.ArgumentParser(description="Cut paper thumbnails from the papers' figures.")
    parser.add_argument("arxiv", nargs="*", help="arXiv identifiers; every paper with a figure when none is given")
    parser.add_argument("--find", action="store_true", help="write a sheet of each named paper's figures instead")
    args = parser.parse_args()

    if args.find:
        if not args.arxiv:
            parser.error("--find needs an arXiv identifier")
        for arxiv in args.arxiv:
            print(find(arxiv))
        return

    rows = (yaml.safe_load(PAPERS.read_text(encoding="utf-8")) or {}).get("papers") or []
    # A bundle is a row that lists papers of its own, and any of those can have a figure.
    papers = [paper for row in rows for paper in (row, *(row.get("papers") or []))]
    chosen = [paper for paper in papers if paper.get("figure") and (not args.arxiv or paper.get("arxiv") in args.arxiv)]
    missing = set(args.arxiv) - {paper["arxiv"] for paper in chosen}
    if missing:
        sys.exit(f"data/papers.yml has no paper with a figure and the arXiv id {', '.join(sorted(missing))}")
    for paper in chosen:
        path = cut(paper)
        print(f"{path.relative_to(ROOT)}  {path.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
