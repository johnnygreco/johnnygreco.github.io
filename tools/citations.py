"""Fetch the citation counts shown on the Selected Papers page.

Each paper in data/papers.yml, on a row of its own or inside a bundle, is
looked up in OpenAlex (https://openalex.org) by DOI: the journal's DOI when
the paper has one, and the arXiv copy's (10.48550/arXiv.<id>) otherwise. The
counts are written to data/citations.json, which tools/feed.py reads.

    uv run python tools/citations.py

The deploy workflow runs this before every build, so the site shows the
counts as of its last deploy, and a scheduled run of that workflow refreshes
them every week. The file is committed as well: it is what the local preview
shows, and what a deploy falls back on when OpenAlex cannot be reached.

OpenAlex is used because it is free, needs no key, and knows every paper on
the page. Its counts are not Google Scholar's, which has no interface for
programs: they run lower for the astronomy papers and higher for the Nemotron
ones.

A count never falls to nothing here. If OpenAlex has lost a paper, or
answers with zero for one that had citations, the old count is kept and the
paper is named in the output. If the request fails, the file is left as it
was and the script exits with an error.
"""

from __future__ import annotations

import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

import yaml

from feed import CITATIONS, PAPERS, citation_key

API = "https://api.openalex.org/works"
# OpenAlex takes a limited number of values in one filter.
BATCH = 40


def papers() -> dict[str, str]:
    """Every paper in data/papers.yml: the DOI it is counted under, and its title."""
    rows = (yaml.safe_load(PAPERS.read_text(encoding="utf-8")) or {}).get("papers") or []
    found = {}
    for row in rows:
        for paper in row.get("papers") or [row]:
            found[citation_key(paper)] = str(paper.get("title", "?"))
    return found


def fetch(keys: list[str]) -> dict[str, int]:
    """Ask OpenAlex for the counts of these DOIs. A DOI it does not know is left out."""
    counts: dict[str, int] = {}
    for start in range(0, len(keys), BATCH):
        query = urllib.parse.urlencode(
            {
                "filter": "doi:" + "|".join(keys[start : start + BATCH]),
                "select": "doi,cited_by_count",
                "per-page": 200,
            },
            safe=":|/",
        )
        request = urllib.request.Request(f"{API}?{query}", headers={"User-Agent": "citations.py"})
        works = attempt(request)["results"]
        for work in works:
            key = str(work.get("doi") or "").lower().removeprefix("https://doi.org/")
            # Two records for one DOI are rare; the larger count is the fuller record.
            counts[key] = max(counts.get(key, 0), int(work.get("cited_by_count") or 0))
    return counts


def attempt(request: urllib.request.Request, tries: int = 3) -> dict[str, Any]:
    for turn in range(1, tries + 1):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            if turn == tries:
                sys.exit(f"OpenAlex could not be read ({error}). {CITATIONS.name} is unchanged.")
            time.sleep(5 * turn)
    raise AssertionError("unreachable")


def main() -> None:
    wanted = papers()
    old = json.loads(CITATIONS.read_text(encoding="utf-8")).get("counts", {}) if CITATIONS.is_file() else {}
    new = fetch(sorted(wanted))

    counts = {}
    for key, title in wanted.items():
        before, now = old.get(key), new.get(key)
        if now or before is None:
            counts[key] = now or 0
        else:
            counts[key] = before
        if now is None:
            note = f"not in OpenAlex; kept {counts[key]}"
        elif counts[key] != now:
            note = f"OpenAlex says {now}; kept {before}"
        elif before is None:
            note = "new"
        else:
            note = f"{now - before:+d}" if now != before else ""
        print(f"{counts[key]:>7,}  {title[:60]:<60}  {note}")

    data = {
        "source": "OpenAlex",
        "updated": dt.datetime.now(dt.timezone.utc).date().isoformat(),
        "counts": dict(sorted(counts.items())),
    }
    CITATIONS.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {CITATIONS.name}: {len(counts)} papers")


if __name__ == "__main__":
    main()
