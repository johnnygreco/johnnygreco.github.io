# johnnygreco.dev

Johnny Greco's personal website, built with [Zensical](https://zensical.org/).
The homepage introduces Johnny beside a short list of what is recent, then
shows three pieces under Selected Writing with their 8-bit covers.

The site has three sections, and a thing goes in one of them:

| Section | Holds | Where it lives |
| --- | --- | --- |
| Writing | Posts and articles, hosted here or on the site that published them | `docs/writing/` and `data/writing.yml` |
| Projects | Things built or led | `data/projects.yml` |
| Papers | Research papers | `data/papers.yml` |

## Run it locally

You need Python 3.10+ and [uv](https://docs.astral.sh/uv/).

```bash
uv sync --locked
uv run zensical serve
```

Open <http://127.0.0.1:8000>. To make a production build:

```bash
uv run zensical build --clean
```

The generated site is written to `site/`.

## Add a piece of writing

Each piece is either self-hosted or a link, and where you put it decides which:

| You want | Add |
| --- | --- |
| The post hosted on this site | A Markdown file in `docs/writing/` |
| A link to where it was published | An entry in `data/writing.yml` |

Both kinds appear together on the Writing page and the homepage, and the
newest one is featured automatically.

### A self-hosted post

Create one Markdown file in `docs/writing/`. Its file name becomes the URL, so
`docs/writing/my-post.md` is published at `/writing/my-post/`.

```markdown
---
title: My post
description: One sentence, shown under the title and on cards.
date: 2026-12-01
category: Side Quests
cover: { scene: overworld }
---

Start writing here.
```

Then generate its thumbnail (`--list` prints the available scenes):

```bash
uv run python tools/covers.py
```

If the post first appeared in another publication, say where, and name anyone
you wrote it with:

```yaml
source: OpenShell Research
canonical: https://example.com/the-original-post/
coauthors:
  - Ada Lovelace
  - Alan Turing
```

The post then reads "with Ada Lovelace and Alan Turing" under your name, says
"Originally published on OpenShell Research", and links to the original.

### A link

For writing that stays on another site, add an entry to `data/writing.yml`:

```yaml
  - title: Your article title
    image: assets/covers/your-article.png
    cover: { scene: overworld }
    description: One sentence for the card.
    date: September 1, 2026
    category: Research
    source: Publication name
    url: https://example.com/your-article
```

Only writing goes there, even when the article describes a project. A paper
goes in `data/papers.yml` and a project in `data/projects.yml`; either can
still show up under Recent on the homepage (see
[DEVELOPMENT.md](DEVELOPMENT.md)).

### Switching between the two

To host a piece that is currently a link, add its Markdown file with `canonical`
set to the entry's `url`. The post replaces the link everywhere, and you can
leave the entry where it is. To stop hosting a piece, delete its Markdown file:
if it has an entry, the link comes back.

See [DEVELOPMENT.md](DEVELOPMENT.md) for the details.

## Important files

- `docs/writing/` — the Writing page and the self-hosted posts, one Markdown file each
- `data/writing.yml` — links to writing published elsewhere
- `data/projects.yml` — the projects on the Projects page
- `data/papers.yml` — the papers on the Selected Papers page
- `data/citations.json` — their citation counts, written by `tools/citations.py`
- `zensical.toml` — site configuration, writing categories, profile links
- `docs/` — Markdown pages and static assets
- `docs/stylesheets/site.css` — the site's visual design and layout tokens
- `includes/cards.html` — card markup shared by the homepage and indexes
- `overrides/main.html` — the page template: head, header, post layout, footer
- `docs/assets/search.js` — the search box in the header
- `tools/feed.py` — reads the posts and merges them with `data/writing.yml`, and reads the papers and projects
- `tools/covers.py` — generates the 8-bit cover art used as thumbnails
- `tools/figure.py` — cuts a paper's thumbnail from one of its figures
- `tools/citations.py` — fetches the papers' citation counts from OpenAlex
- `.github/workflows/deploy.yml` — GitHub Pages deployment

Deployment is intentionally manual through the GitHub Actions workflow. The one
automatic run is weekly: it rebuilds the commit last deployed by hand with fresh
citation counts, and publishes nothing else.
