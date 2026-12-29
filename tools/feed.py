"""The site's content model: writing, papers, and what is recent.

Zensical's macros extension loads this module (``module_name`` in
``zensical.toml``) and calls ``define_env`` while rendering each page. That
gives every Markdown page these variables:

    posts       Self-hosted posts, newest first. Each one is a Markdown file
                in ``docs/writing/``, described by its own front matter.
    writing     Everything written, newest first: the posts plus the links
                in ``data/writing.yml`` to pieces hosted on other sites.
    selected    Writing chosen for the homepage, newest first.
    recent      What the homepage lists under Recent, newest first: the
                writing that ``selected`` does not show, with the papers and
                projects that carry a date for it.
    categories  The writing categories in use, in the order they are listed
                under ``writing_categories`` in ``zensical.toml``.
    papers      The rows of the Selected Papers page, newest year first,
                from ``data/papers.yml``: a paper, or a bundle of papers
                listed under one heading.
    citations   Where the papers' citation counts come from and the day
                they were last fetched (``data/citations.json``, which
                ``tools/citations.py`` writes).

The site has three sections, and a thing belongs to one of them: Writing
(posts and articles), Papers, and Projects (``data/projects.yml``, which the
macros extension hands to the Projects page as ``projects``). Each item
carries its section's name as ``kind``: Writing, Paper, or Project.

A piece of writing is self-hosted when it has a Markdown file in
``docs/writing/``, and it is a link when it only has an entry in
``data/writing.yml``. Where both exist (the entry's ``url`` is the post's
``canonical``), the post is the one listed, so adding or deleting the file is
all it takes to switch.

A file one folder further down, ``docs/writing/<post>/<page>.md``, is a
companion page to that post. It is not a post: nothing lists it, and the post
links to it. ``check_companions`` only makes sure it has a post to belong to.

It also gives the card macros one filter, ``anchor``, which turns a title
into the id of that item's heading on the Writing, Projects, or Selected
Papers page. Search results for a link, a project, or a paper lead there (see
``check_anchors``).

A mistake in a post's front matter, in a link, in a project, or in a paper
raises ``ContentError`` naming the file, which fails the build.

``tools/covers.py`` imports ``load_posts`` to find the covers it should draw,
and ``tools/citations.py`` imports ``citation_key`` to name the papers it
asks about.
"""

from __future__ import annotations

import datetime as dt
import json
import re
import unicodedata
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
WRITING = DOCS / "writing"
LINKS = ROOT / "data" / "writing.yml"
PROJECTS = ROOT / "data" / "projects.yml"
PAPERS = ROOT / "data" / "papers.yml"
CITATIONS = ROOT / "data" / "citations.json"

MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]

POST_FIELDS = ("title", "description", "date", "category")
LINK_FIELDS = ("title", "description", "date", "category", "source", "url")
PROJECT_FIELDS = ("name", "owner", "description", "url", "image", "language")
PAPER_FIELDS = ("title", "authors", "year", "venue")
# A bundle is several papers of one year in one row.
BUNDLE_FIELDS = ("title", "authors", "year", "venue", "papers")
# A paper with more authors than this is listed by its first three and "et al."
AUTHORS_SHOWN = 5
CATEGORY_NAME = re.compile(r"[A-Za-z0-9]+( [A-Za-z0-9]+)*")
# Ids that overrides/main.html, docs/writing/index.md, and docs/papers/index.md
# already use on a page.
RESERVED_ANCHOR = re.compile(r"content|site-search(-results)?|y\d{4}|earlier|filter-[a-z0-9-]+")


class ContentError(ValueError):
    """A post, link, project, or paper that cannot be published as written."""


def slugify(name: str) -> str:
    """'Case Studies' -> 'case-studies'. main.html derives the same slug."""
    return name.lower().replace(" ", "-")


def anchor(title: Any) -> str:
    """'Data Designer Got Skills' -> 'data-designer-got-skills'.

    The id of an item's heading where it is listed. The search index has one
    entry for each heading with an id, so this is what makes a linked piece or
    a project something search can find and lead to.
    """
    plain = unicodedata.normalize("NFKD", str(title)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-")


def check_anchors(titles: list[str], where: str) -> None:
    """Every item listed on one page needs an id of its own."""
    seen: dict[str, str] = {}
    for title in titles:
        name = anchor(title)
        if not name or RESERVED_ANCHOR.fullmatch(name):
            raise ContentError(f"{where}: '{title}' cannot be linked to; its id would be {name!r}. Reword it")
        if name in seen:
            raise ContentError(f"{where}: '{title}' and '{seen[name]}' would share the id {name!r}. Reword one")
        seen[name] = title


def load_projects() -> list[dict[str, Any]]:
    """Read data/projects.yml, which the Projects page lists in the file's order.

    A project with a ``date`` gets ``recent``: the item that can stand for it
    under Recent on the homepage.
    """
    data = yaml.safe_load(PROJECTS.read_text(encoding="utf-8")) or {}
    projects = []
    for raw in data.get("projects") or []:
        if not isinstance(raw, dict) or not raw.get("name"):
            raise ContentError("data/projects.yml: every project needs a name")
        where = f"data/projects.yml: '{raw['name']}'"
        missing = [key for key in PROJECT_FIELDS if not raw.get(key)]
        if missing:
            raise ContentError(f"{where} is missing {', '.join(missing)}")
        project = {"name": str(raw["name"])}
        if raw.get("date"):
            day = parse_date(raw["date"], where)
            project["recent"] = {
                "title": project["name"],
                "kind": "Project",
                "date": long_date(day),
                "iso": day.isoformat(),
                "url": str(raw["url"]),
                "external": True,
                "source": str(raw.get("source") or "GitHub"),
                "image": str(raw["image"]),
            }
        projects.append(project)
    return projects


def parse_date(value: Any, where: str) -> dt.date:
    """Accept 2026-09-26 or 'September 26, 2026'."""
    if isinstance(value, dt.datetime):
        return value.date()
    if isinstance(value, dt.date):
        return value
    if isinstance(value, str):
        try:
            return dt.date.fromisoformat(value.strip())
        except ValueError:
            pass
        match = re.fullmatch(r"([A-Z][a-z]+) (\d{1,2}), (\d{4})", value.strip())
        if match and match[1] in MONTHS:
            try:
                return dt.date(int(match[3]), MONTHS.index(match[1]) + 1, int(match[2]))
            except ValueError:
                pass
    raise ContentError(f"{where}: date must look like 2026-09-26 or 'September 26, 2026', not {value!r}")


def long_date(day: dt.date) -> str:
    return f"{MONTHS[day.month - 1]} {day.day}, {day.year}"


def check_category(category: Any, categories: list[str] | None, where: str) -> str:
    if not isinstance(category, str):
        raise ContentError(f"{where}: category must be a single name, such as 'category: Research'")
    if categories is not None and category not in categories:
        raise ContentError(
            f"{where}: unknown category {category!r}. Use one of {', '.join(categories)}, "
            "or add it to writing_categories in zensical.toml"
        )
    return category


def front_matter(path: Path) -> dict[str, Any]:
    text = path.read_text(encoding="utf-8")
    match = re.match(r"---\r?\n(.*?)\r?\n---\s*(\r?\n|$)", text, re.DOTALL)
    if not match:
        raise ContentError(f"{path.relative_to(ROOT)}: a post must start with front matter between '---' lines")
    try:
        meta = yaml.safe_load(match[1])
    except yaml.YAMLError as error:
        raise ContentError(f"{path.relative_to(ROOT)}: front matter is not valid YAML ({error})") from error
    if not isinstance(meta, dict):
        raise ContentError(f"{path.relative_to(ROOT)}: front matter must be a set of 'key: value' lines")
    return meta


def check_origin(meta: dict[str, Any], where: str) -> None:
    if bool(meta.get("canonical")) != bool(meta.get("source")):
        raise ContentError(
            f"{where}: a page first published elsewhere needs both 'source' (the publication) "
            "and 'canonical' (the original URL)"
        )


def check_companions() -> None:
    """Check the pages that accompany a post: docs/writing/<post>/<page>.md."""
    for path in sorted(WRITING.glob("*/*.md")):
        where = str(path.relative_to(ROOT))
        post = WRITING / f"{path.parent.name}.md"
        if not post.is_file():
            raise ContentError(f"{where}: a page in this folder accompanies {post.relative_to(ROOT)}, which does not exist")
        meta = front_matter(path)
        missing = [key for key in ("title", "description") if not meta.get(key)]
        if missing:
            raise ContentError(f"{where}: front matter is missing {', '.join(missing)}")
        check_origin(meta, where)


def load_posts(categories: list[str] | None = None) -> list[dict[str, Any]]:
    """Read every self-hosted post in docs/writing/, newest first.

    Pass the configured ``categories`` to reject posts filed under anything
    else. Each post carries the fields the card macros expect from a link
    in data/writing.yml, plus ``canonical``, ``coauthors``, ``cover``, and
    ``path``.
    """
    posts = []
    for path in sorted(WRITING.glob("*.md")):
        if path.name == "index.md":
            continue
        where = str(path.relative_to(ROOT))
        meta = front_matter(path)

        missing = [key for key in POST_FIELDS if not meta.get(key)]
        if missing:
            raise ContentError(f"{where}: front matter is missing {', '.join(missing)}")
        category = check_category(meta["category"], categories, where)
        check_origin(meta, where)
        coauthors = meta.get("coauthors") or []
        if not isinstance(coauthors, list) or not all(isinstance(name, str) for name in coauthors):
            raise ContentError(f"{where}: coauthors must be a list of names")

        day = parse_date(meta["date"], where)
        post = {
            "title": str(meta["title"]),
            "description": str(meta["description"]),
            "date": long_date(day),
            "iso": day.isoformat(),
            "kind": "Writing",
            "category": category,
            "category_slug": slugify(category),
            "url": f"writing/{path.stem}/",
            "external": False,
            "source": str(meta.get("source") or ""),
            "canonical": str(meta.get("canonical") or ""),
            "coauthors": coauthors,
            "cover": meta.get("cover"),
            "path": where,
        }
        # main.html applies the same default: a generated cover is named after the post.
        if meta.get("image"):
            post["image"] = str(meta["image"])
        elif meta.get("cover"):
            post["image"] = f"assets/covers/{path.stem}.png"
        posts.append(post)

    return sorted(posts, key=lambda post: post["iso"], reverse=True)


def load_links(categories: list[str] | None = None) -> list[dict[str, Any]]:
    """Read data/writing.yml: links to writing hosted on other sites."""
    data = yaml.safe_load(LINKS.read_text(encoding="utf-8")) or {}
    entries = []
    for raw in data.get("writing") or []:
        if not isinstance(raw, dict):
            raise ContentError("data/writing.yml: every entry must be a set of 'key: value' lines")
        where = f"data/writing.yml: '{raw.get('title', '?')}'"
        if raw.get("kind", "Writing") != "Writing":
            raise ContentError(
                f"{where}: this file holds writing only. A paper belongs in data/papers.yml "
                "and a project in data/projects.yml"
            )
        missing = [key for key in LINK_FIELDS if not raw.get(key)]
        if missing:
            raise ContentError(f"{where} is missing {', '.join(missing)}")

        day = parse_date(raw["date"], where)
        category = check_category(raw["category"], categories, where)
        entries.append(
            {
                **raw,
                "date": long_date(day),
                "iso": day.isoformat(),
                "kind": "Writing",
                "category": category,
                "category_slug": slugify(category),
                "external": True,
            }
        )
    return entries


def newest_first(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    # sorted() is stable, so same-day items keep the order they were given in.
    return sorted(items, key=lambda item: item["iso"], reverse=True)


def load_writing(posts: list[dict[str, Any]], categories: list[str] | None = None) -> list[dict[str, Any]]:
    """Merge the posts with data/writing.yml, newest first.

    An entry whose ``url`` is a post's ``canonical`` is the same piece, so the
    self-hosted copy stands in for it.
    """
    hosted = {post["canonical"].rstrip("/") for post in posts if post["canonical"]}
    entries = [entry for entry in load_links(categories) if str(entry["url"]).rstrip("/") not in hosted]
    return newest_first(posts + entries)


def paper_year(raw: dict[str, Any], where: str) -> int:
    year = raw.get("year")
    if not isinstance(year, int) or isinstance(year, bool) or not 1900 <= year <= 2100:
        raise ContentError(f"{where}: year must be a year, such as 2022, not {year!r}")
    return year


def paper_link(raw: dict[str, Any], where: str) -> tuple[str, str, list[str]]:
    """Where a paper leads: that address, the name of the site, and every address the paper has."""
    # An identifier such as 1202.0824 is a number to YAML unless it is quoted.
    for key in ("arxiv", "doi"):
        if key in raw and not isinstance(raw[key], str):
            raise ContentError(f"{where}: put {key} in quotes, so that it is read as written")
    links = {
        "arXiv": f"https://arxiv.org/abs/{raw['arxiv'].strip()}" if raw.get("arxiv") else "",
        "DOI": f"https://doi.org/{raw['doi'].strip()}" if raw.get("doi") else "",
    }
    if not any(links.values()):
        raise ContentError(f"{where} needs arxiv, doi, or both, so that it has somewhere to link to")
    # The arXiv copy when there is one, because anyone can read it.
    source = "arXiv" if links["arXiv"] else "DOI"
    return links[source], source, [url for url in links.values() if url]


def paper_byline(authors: Any, where: str, me: str) -> str:
    """The line of authors under a title: up to five names, or the first three and "et al."."""
    if not isinstance(authors, list) or not all(isinstance(name, str) and name.strip() for name in authors):
        raise ContentError(f"{where}: authors must be a list of names")
    authors = [name.strip() for name in authors]
    shown = authors if len(authors) <= AUTHORS_SHOWN else [*authors[:3], "et al."]
    byline = ", ".join(shown)
    if me and not any(name.split()[-1] == me.split()[-1] for name in shown):
        byline += f" (including {me})"
    return byline


def citation_key(raw: dict[str, Any]) -> str:
    """The DOI a paper's citations are counted under: the journal's, or else the arXiv copy's."""
    if raw.get("doi"):
        return str(raw["doi"]).strip().lower()
    return f"10.48550/arxiv.{str(raw.get('arxiv', '')).strip().lower()}"


def load_citations() -> dict[str, Any]:
    """Read data/citations.json: a count for each paper, the source, and the day it was fetched.

    ``tools/citations.py`` writes the file. Without it no row shows a count.
    """
    if not CITATIONS.is_file():
        return {"counts": {}, "source": "", "updated": ""}
    where = "data/citations.json"
    try:
        data = json.loads(CITATIONS.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise ContentError(f"{where} is not valid JSON ({error}). Run tools/citations.py to write it again") from error
    counts = data.get("counts") if isinstance(data, dict) else None
    if not isinstance(counts, dict) or not all(
        isinstance(count, int) and not isinstance(count, bool) and count >= 0 for count in counts.values()
    ):
        raise ContentError(f"{where}: counts must give a whole number for each DOI. Run tools/citations.py")
    return {
        "counts": {str(key).lower(): count for key, count in counts.items()},
        "source": str(data.get("source") or ""),
        "updated": long_date(parse_date(data.get("updated"), where)) if counts else "",
    }


def cited(raw: dict[str, Any], counts: dict[str, int]) -> str:
    """What a row says about a paper's citations, or nothing for a paper with none."""
    count = counts.get(citation_key(raw), 0)
    return f"{count:,} citation{'' if count == 1 else 's'}" if count else ""


def load_papers(me: str = "") -> list[dict[str, Any]]:
    """Read data/papers.yml, newest year first, keeping the file's order within a year.

    A row is a paper, or a bundle: an entry with ``papers``, which lists
    several papers of one year under one heading and one line of authors.
    Each of its papers is listed by its ``name``, the part of its title
    before the colon. Two bundles may share a heading, one for each year, so
    a row's ``anchor`` (what its id is made from) adds the year to a
    bundle's title.

    ``me`` is the site's author. Where the names a row prints do not include
    that surname (a long author list cut short, or a paper under a team's
    name), the row adds "(including <me>)".

    A paper's ``cited`` is its citation count as the row prints it, from
    data/citations.json, and empty for a paper with no count.

    A paper with a ``recent`` block gets ``recent``: the item that can stand
    for it under Recent on the homepage, on that block's date and with that
    block's picture.
    """
    data = yaml.safe_load(PAPERS.read_text(encoding="utf-8")) or {}
    counts = load_citations()["counts"]
    rows = []
    for raw in data.get("papers") or []:
        if not isinstance(raw, dict):
            raise ContentError("data/papers.yml: every paper must be a set of 'key: value' lines")
        where = f"data/papers.yml: '{raw.get('title', '?')}'"
        bundle = "papers" in raw
        missing = [key for key in (BUNDLE_FIELDS if bundle else PAPER_FIELDS) if not raw.get(key)]
        if missing:
            raise ContentError(f"{where} is missing {', '.join(missing)}")
        row = {
            "title": str(raw["title"]),
            "anchor": str(raw["title"]),
            "byline": paper_byline(raw["authors"], where, me),
            "year": paper_year(raw, where),
            "venue": str(raw["venue"]),
        }
        if bundle:
            if not isinstance(raw["papers"], list) or not all(isinstance(member, dict) for member in raw["papers"]):
                raise ContentError(f"{where}: papers must be a list of papers, each a set of 'key: value' lines")
            row["papers"] = []
            for member in raw["papers"]:
                inside = f"{where}: '{member.get('title', '?')}'"
                if not member.get("title"):
                    raise ContentError(f"{inside} is missing title")
                if member.get("year") not in (None, row["year"]):
                    raise ContentError(f"{inside} is not from {row['year']}: a bundle holds papers of one year")
                title = str(member["title"])
                row["papers"].append(
                    {
                        "title": title,
                        "name": title.split(": ")[0],
                        "url": paper_link(member, inside)[0],
                        "cited": cited(member, counts),
                    }
                )
            row["anchor"] = f"{row['title']} {row['year']}"
            if raw.get("recent"):
                raise ContentError(f"{where}: a bundle cannot be listed under Recent; only a paper with its own row can")
        else:
            url, source, _ = paper_link(raw, where)
            row["reference"] = str(raw.get("reference") or "")
            row["url"] = url
            row["source"] = source
            row["cited"] = cited(raw, counts)
        # Without a picture the row shows the default cover, as the card macros do for any item.
        if raw.get("image"):
            row["image"] = str(raw["image"])
            if not (DOCS / row["image"]).is_file():
                raise ContentError(f"{where}: there is no picture at docs/{row['image']}")
        if raw.get("recent"):
            spot = raw["recent"]
            if not isinstance(spot, dict) or not spot.get("date"):
                raise ContentError(f"{where}: recent needs a date, such as 'date: September 15, 2026'")
            day = parse_date(spot["date"], where)
            row["recent"] = {
                "title": row["title"],
                "kind": "Paper",
                "date": long_date(day),
                "iso": day.isoformat(),
                "url": row["url"],
                "external": True,
                "source": row["source"],
            }
            picture = str(spot.get("image") or row.get("image") or "")
            if picture:
                if not (DOCS / picture).is_file():
                    raise ContentError(f"{where}: there is no picture at docs/{picture}. Run tools/covers.py")
                row["recent"]["image"] = picture
        rows.append(row)
    # sorted() is stable, so rows of one year keep the order they were given in.
    return sorted(rows, key=lambda row: row["year"], reverse=True)


def define_env(env: Any) -> None:
    """Entry point for zensical.extensions.macros."""
    extra = env.conf.get("extra") or {}
    configured = extra.get("writing_categories") or []
    for name in configured:
        if not isinstance(name, str) or not CATEGORY_NAME.fullmatch(name):
            raise ContentError(f"zensical.toml: category {name!r} may only contain letters, digits, and spaces")

    posts = load_posts(configured)
    check_companions()
    writing = load_writing(posts, configured)
    check_anchors([item["title"] for item in writing if item["external"]], "data/writing.yml")
    projects = load_projects()
    check_anchors([project["name"] for project in projects], "data/projects.yml")
    papers = load_papers(str(env.conf.get("site_author") or ""))
    check_anchors([paper["anchor"] for paper in papers], "data/papers.yml")
    env.filter(anchor)
    # A link can become a local post without changing the homepage selection.
    by_url = {item["url"].rstrip("/"): item for item in writing}
    by_url.update({post["canonical"].rstrip("/"): post for post in posts if post["canonical"]})
    selected = []
    for url in extra.get("selected_writing", []):
        if not isinstance(url, str) or url.rstrip("/") not in by_url:
            raise ContentError(f"zensical.toml: selected_writing refers to unknown writing {url!r}")
        selected.append(by_url[url.rstrip("/")])

    # The homepage lists a piece once: Recent leaves out what Selected Writing shows.
    dated = [item["recent"] for item in papers + projects if "recent" in item]
    recent = newest_first([item for item in writing if item not in selected] + dated)

    used = {item["category"] for item in writing}
    env.variables["posts"] = posts
    env.variables["writing"] = writing
    env.variables["selected"] = newest_first(selected)
    env.variables["recent"] = recent
    env.variables["categories"] = [{"name": name, "slug": slugify(name)} for name in configured if name in used]
    env.variables["papers"] = papers
    env.variables["citations"] = {key: value for key, value in load_citations().items() if key != "counts"}
