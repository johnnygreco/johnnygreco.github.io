"""The site's content model: self-hosted posts and the activity feed.

Zensical's macros extension loads this module (``module_name`` in
``zensical.toml``) and calls ``define_env`` while rendering each page. That
gives every Markdown page these variables:

    posts       Self-hosted posts, newest first. Each one is a Markdown file
                in ``docs/writing/``, described by its own front matter.
    writing     Everything written, newest first: the posts plus the
                ``kind: Writing`` entries in ``data/activity.yml``, which link
                to pieces hosted on other sites.
    selected    Writing chosen for the homepage, newest first.
    activity    The whole feed, newest first: ``writing`` plus the project
                announcements in ``data/activity.yml``.
    categories  The writing categories in use, in the order they are listed
                under ``writing_categories`` in ``zensical.toml``.

A piece is self-hosted when it has a Markdown file in ``docs/writing/``, and
it is a link when it only has an entry in ``data/activity.yml``. Where both
exist (the entry's ``url`` is the post's ``canonical``), the post is the one
listed, so adding or deleting the file is all it takes to switch.

A file one folder further down, ``docs/writing/<post>/<page>.md``, is a
companion page to that post. It is not a post: nothing lists it, and the post
links to it. ``check_companions`` only makes sure it has a post to belong to.

It also gives the card macros one filter, ``anchor``, which turns a title
into the id of that item's heading on the Activity or Projects page. Search
results for a link or a project lead there (see ``check_anchors``).

A mistake in a post's front matter or in a feed entry raises ``ContentError``
naming the file, which fails the build.

``tools/covers.py`` imports ``load_posts`` to find the covers it should draw.
"""

from __future__ import annotations

import datetime as dt
import re
import unicodedata
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
WRITING = DOCS / "writing"
ACTIVITY = ROOT / "data" / "activity.yml"
PROJECTS = ROOT / "data" / "projects.yml"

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
ENTRY_FIELDS = ("title", "description", "date", "kind", "source", "url")
KINDS = ("Writing", "Project")
CATEGORY_NAME = re.compile(r"[A-Za-z0-9]+( [A-Za-z0-9]+)*")
# Ids that overrides/main.html and docs/activity.md already use on a page.
RESERVED_ANCHOR = re.compile(r"content|site-search(-results)?|y\d{4}")


class ContentError(ValueError):
    """A post or feed entry that cannot be published as written."""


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


def load_project_names() -> list[str]:
    """The names in data/projects.yml, which the Projects page lists."""
    data = yaml.safe_load(PROJECTS.read_text(encoding="utf-8")) or {}
    names = []
    for raw in data.get("projects") or []:
        if not isinstance(raw, dict) or not raw.get("name"):
            raise ContentError("data/projects.yml: every project needs a name")
        names.append(str(raw["name"]))
    return names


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
    else. Each post carries the fields the card macros expect from a feed
    entry, plus ``slug``, ``canonical``, ``coauthors``, ``cover``, and ``path``.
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
            "slug": path.stem,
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


def load_entries(categories: list[str] | None = None) -> list[dict[str, Any]]:
    """Read data/activity.yml: links to writing hosted elsewhere, and project news."""
    data = yaml.safe_load(ACTIVITY.read_text(encoding="utf-8")) or {}
    entries = []
    for raw in data.get("activity") or []:
        if not isinstance(raw, dict):
            raise ContentError("data/activity.yml: every entry must be a set of 'key: value' lines")
        where = f"data/activity.yml: '{raw.get('title', '?')}'"
        missing = [key for key in ENTRY_FIELDS if not raw.get(key)]
        if missing:
            raise ContentError(f"{where} is missing {', '.join(missing)}")
        if raw["kind"] not in KINDS:
            raise ContentError(f"{where}: kind must be {' or '.join(KINDS)}, not {raw['kind']!r}")

        day = parse_date(raw["date"], where)
        entry = {**raw, "date": long_date(day), "iso": day.isoformat(), "external": True}
        if entry["kind"] == "Writing":
            if not entry.get("category"):
                raise ContentError(f"{where} is missing category")
            entry["category"] = check_category(entry["category"], categories, where)
            entry["category_slug"] = slugify(entry["category"])
        elif "category" in entry:
            raise ContentError(f"{where}: only Writing entries have a category")
        entries.append(entry)
    return entries


def newest_first(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    # sorted() is stable, so same-day items keep the order they were given in.
    return sorted(items, key=lambda item: item["iso"], reverse=True)


def load_feed(posts: list[dict[str, Any]], categories: list[str] | None = None) -> list[dict[str, Any]]:
    """Merge the posts with data/activity.yml, newest first.

    An entry whose ``url`` is a post's ``canonical`` is the same piece, so the
    self-hosted copy stands in for it.
    """
    hosted = {post["canonical"].rstrip("/") for post in posts if post["canonical"]}
    entries = [entry for entry in load_entries(categories) if str(entry["url"]).rstrip("/") not in hosted]
    return newest_first(posts + entries)


def define_env(env: Any) -> None:
    """Entry point for zensical.extensions.macros."""
    extra = env.conf.get("extra") or {}
    configured = extra.get("writing_categories") or []
    for name in configured:
        if not isinstance(name, str) or not CATEGORY_NAME.fullmatch(name):
            raise ContentError(f"zensical.toml: category {name!r} may only contain letters, digits, and spaces")

    posts = load_posts(configured)
    check_companions()
    activity = load_feed(posts, configured)
    check_anchors([item["title"] for item in activity if item["external"]], "data/activity.yml")
    check_anchors(load_project_names(), "data/projects.yml")
    env.filter(anchor)
    writing = [item for item in activity if item["kind"] == "Writing"]
    # A link can become a local post without changing the homepage selection.
    by_url = {item["url"].rstrip("/"): item for item in writing}
    by_url.update({post["canonical"].rstrip("/"): post for post in posts if post["canonical"]})
    selected = []
    for url in extra.get("selected_writing", []):
        if not isinstance(url, str) or url.rstrip("/") not in by_url:
            raise ContentError(f"zensical.toml: selected_writing refers to unknown writing {url!r}")
        selected.append(by_url[url.rstrip("/")])

    used = {item["category"] for item in writing}
    env.variables["posts"] = posts
    env.variables["writing"] = writing
    env.variables["selected"] = newest_first(selected)
    env.variables["activity"] = activity
    env.variables["categories"] = [{"name": name, "slug": slugify(name)} for name in configured if name in used]
