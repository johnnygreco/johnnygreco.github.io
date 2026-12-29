# Development guide

## Setup and preview

Install [uv](https://docs.astral.sh/uv/) and run:

```bash
uv sync --locked
uv run zensical serve
```

Zensical watches the Markdown, the files in `data/`, the templates, and the stylesheet, and
rebuilds the preview at <http://127.0.0.1:8000>.

Before committing, run the production build:

```bash
uv run zensical build --clean
```

## How content is organised

The site has three sections, and a thing goes in one of them, by what it is:

| Section | Holds | Where it lives |
| --- | --- | --- |
| Writing | Posts and articles, hosted here or on another site. | `docs/writing/` and `data/writing.yml` |
| Papers | Research papers. | `data/papers.yml` |
| Projects | Things built or led. | `data/projects.yml` |

Nothing is in two sections. An article about a project is Writing; the
project itself is a Project. A paper is a Paper, even when a post announced
it.

A piece of writing is either self-hosted or a link to the site that published
it, and `tools/feed.py` merges the two by date:

- **Self-hosted posts** are Markdown files in `docs/writing/`, one per post. A
  post is described entirely by its own front matter.
- **`data/writing.yml`** holds the links: writing that stays on another site.

| Page | Shows |
| --- | --- |
| Homepage | A short bio beside Recent, a list of the three newest things from any section, then Selected Writing as three large cards. |
| Writing | All writing: the newest featured, the rest in a grid, a category filter. |
| Projects | Every project, in the order of `data/projects.yml`. |
| Selected Papers | The papers, by year. |

To change Selected Writing, edit `selected_writing` in `zensical.toml`. List
each local path (such as `writing/leak-inside-the-sandbox/`) or external URL.
The build reads titles, dates, and thumbnails from the writing and fails
if a selection cannot be found. Selected Writing and Recent both
show the newest item first, whatever order the list is written in.

Each thing appears once on the homepage. Recent lists the three newest that
Selected Writing does not show, so selecting a piece moves it out of that
list, and each row says which section it is from: Writing, Paper, or Project.
All writing can appear there. A paper or a project appears only if it asks
to, because most should not: see [the papers](#on-the-homepage) and
[the projects](#update-the-projects). Selected Writing has the page's large
covers, and its cards share one row however many are chosen
(`.grid--selected` in `docs/stylesheets/site.css`), so three or four read
best. On a narrow screen the page is one column: the intro, Selected Writing,
then Recent.

### Choosing which pieces are self-hosted

Where a piece lives decides it. A Markdown file in `docs/writing/` is hosted
here; an entry in `data/writing.yml` links out.

To host a piece that is listed as a link, add its Markdown file with
`canonical` set to the entry's `url`. The post takes the link's place in every
listing, so the entry can stay where it is. To stop hosting a piece, delete its
Markdown file. If it has an entry, the link comes back; if not, add one.

## Self-hosted posts

Create `docs/writing/my-post.md`. The file name becomes the URL
(`/writing/my-post/`).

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

Do not add a `# Title` heading. The title, description, date, category,
byline, and cover are rendered from the front matter.

| Field | Notes |
| --- | --- |
| `title` | Required. |
| `description` | Required. One sentence. |
| `date` | Required. `2026-12-01` or `December 1, 2026`. |
| `category` | Required. One of the categories in `zensical.toml`. |
| `cover` | Optional. Generates the thumbnail; see [Thumbnails](#thumbnails). |
| `image` | Optional. A hand-made thumbnail, relative to `docs/`, instead of `cover`. |
| `source`, `canonical` | For a post first published elsewhere; see [Posts first published elsewhere](#posts-first-published-elsewhere). |
| `coauthors` | Optional. A list of names, shown under yours in the byline. |
| `subtitle` | Optional. Shown under the title in place of `description`, which cards still use. |
| `stylesheet` | Optional. A CSS file for the post's own figures, relative to `docs/`. |
| `script` | Optional. A script for an interactive figure the post hosts, relative to `docs/`. |
| `toc` | Optional. `false` hides the outline. |

A missing or invalid field fails the build with a message naming the file.

### Categories

The categories are `writing_categories` in `zensical.toml`: `Research`,
`Announcements`, and `Side Quests`. Edit that list to add, rename, or reorder them.
Posts and the links in `data/writing.yml` are filed under one
each. The Writing page shows a filter once the pieces span more than one
category, and only offers categories that are in use.

### What you can use in a post

Everything is plain Markdown plus a few extensions:

- **Headings.** `##` sections get a link anchor. A post with three or more of
  them shows an outline: in the margin on wide screens, where the section being
  read is marked, and folded under "On this page" above the post on narrower
  ones.
- **Callouts.** `!!! note "Title"` followed by an indented body. Use
  `??? note "Title"` for one that starts closed. The type sets the colour of
  the rule: `note` or `abstract` (violet), `tip` or `success` (green),
  `question` or `example` (blue), `warning` (orange), `danger` or `failure`
  (red).
- **Tabs.** `=== "Label"` followed by an indented body, repeated for each tab,
  up to eight.
- **Code.** Fenced blocks with a language are syntax highlighted.
- **Tables, footnotes, and block quotes.**
- **Figures.** Put a post's images in `docs/assets/writing/<post>/` and
  reference them relative to the Markdown file:

  ```html
  <figure class="wide">
    <div class="figure__scroll">
      <img src="../assets/writing/my-post/diagram.svg" alt="What the diagram shows." width="1320" height="520">
    </div>
    <figcaption><span class="figure__label">Figure 1</span> The caption.</figcaption>
  </figure>
  ```

  `class="wide"` lets a figure run past the reading column. The
  `figure__scroll` wrapper makes a detailed diagram scroll sideways on a phone
  instead of shrinking; leave both out for an ordinary image.

  A picture drawn once for each theme goes in twice, one marked `only-light`
  and the other `only-dark` (on the image, or on a link around it). Give both
  `loading="lazy"` so that a reader's browser fetches only the one it shows.
- **Video.** A `<video controls playsinline preload="none">` in a figure, with
  its `width`, `height`, and a `poster`. The build does not rewrite the poster's
  path, so write that one relative to the built page, with one more `../` than
  the others, as `docs/writing/cavern-of-the-evil-wizard.md` does. GitHub
  refuses a file over 100 MB.
- **Maths.** Write it as MathML, which browsers draw without a script:
  `<math><mi>K</mi><mo>=</mo><mn>15</mn></math>` in a sentence, and
  `<math display="block">` on a line of its own for a displayed equation.
  `docs/writing/confinement-problem-part-1/decoding.md` has examples.
- **Link cards.** A boxed link to a companion page, here or on another site.
  The picture is optional:

  ```html
  <div class="link-card">
    <span class="link-card__media">
      <img src="../assets/writing/my-post/thumbnail.png" alt="What it shows." width="720" height="450" loading="lazy">
    </span>
    <a href="my-post/walkthrough.md">Title of the page</a>
    <span>A line about it.</span>
  </div>
  ```

Bare URLs and email addresses in prose become links. To show an address as
plain text, write the `@` as `&#64;`.

Pages run two small scripts, the theme toggle and [search](#search). A post
can bring one script of its own for an interactive figure, described below.

A post with bespoke figures can bring its own CSS. Put the file beside the
post's images and name it in the front matter, as
`docs/writing/confinement-problem-part-1.md` does:

```yaml
stylesheet: assets/writing/my-post/figures.css
```

Use the colour tokens from `docs/stylesheets/site.css` (`--ink`, `--muted`,
`--line`, `--bg`, `--accent`) so the figures follow the light and dark themes.

An interactive figure works the same way. Put its script, and any data it
reads, in the same folder and name the script in the front matter:

```yaml
script: assets/writing/my-post/figure.js
```

The page loads it with `defer`, on that post only. Write it without a
framework, have it find its data relative to its own URL
(`new URL("data.json", document.currentScript.src)`), and leave a message in
the markup for readers without JavaScript. There are two examples, each with
its markup in the post and everything else in the post's asset folder:

- the trial explorer in `docs/writing/confinement-problem-part-1.md`
  (`signal-reel.js`, `trials.json`, and its rules in `figures.css`);
- the transcript viewer in `docs/writing/leak-inside-the-sandbox.md`
  (`pi-traces.js`, `viewer.json`, and `figures.css`). Its data is 654 KB, so
  the script fetches it only when the reader gets near the viewer.

### Posts first published elsewhere

To host a post that first appeared in another publication, write it as a normal
post and add where it came from:

```yaml
source: OpenShell Research
canonical: https://nvidia.github.io/OpenShell-Research/dev-notes/posts/2026-09-26-network-redaction-is-not-enough/
coauthors:
  - Ada Lovelace
  - Alan Turing
```

With `source` and `canonical` the post:

- shows "Originally published on OpenShell Research" under your name, and a
  link to the original at the end;
- tells search engines that the original is the canonical version, so the copy
  here does not compete with it;
- is left out of this site's sitemap.

`coauthors` lists everyone else who wrote it, in the original's order. The
byline then reads "with Ada Lovelace and Alan Turing" under your name. It works
on any post, not only ones published elsewhere.

Then paste in the body and tidy it for this site:

1. Remove the original's title, hero image, and byline.
2. Copy its figures into `docs/assets/writing/<post>/` and update the paths.
3. Turn links that pointed within the original site into full URLs.
4. Decide what to do with anything that needed a script. An interactive
   figure can be hosted in full with the `script` field above, as the trial
   explorer in `docs/writing/confinement-problem-part-1.md` and the
   transcript viewer in `docs/writing/leak-inside-the-sandbox.md` are: copy
   the script and its data, keep the licence header, and note what you
   changed. Otherwise replace it with a callout that says what was left out
   and links to the original. A chart that a script only draws from fixed
   data can be drawn once as a static SVG instead, as the delivery-times
   chart in the confinement post is.
5. Keep what is not prose out of [search](#search): a BibTeX heading, and
   any figure with controls.
6. If the piece has an entry in `data/writing.yml`, you can leave it: the post
   is listed in its place.

Posts from the OpenShell Research Dev Notes need the least work, because that
site is also built with Zensical: the callout, tab, footnote, and code syntax
is the same. Its maths is the exception. That site typesets TeX with a hosted
script, so rewrite each expression as MathML.

### Companion pages

A post can have pages of its own, such as a walkthrough or an appendix. Put
one in a folder named after the post:

```text
docs/writing/my-post.md
docs/writing/my-post/walkthrough.md     ->  /writing/my-post/walkthrough/
```

A companion page is laid out like a post, with an outline, but it is not one:
it has no date, category, or cover, and it appears in no listing. Its link back
leads to its post rather than to the Writing page. Link to it from the post,
with a link card or in a sentence.

```yaml
---
title: Decoding a message from thread counts
description: One sentence, used when the page is shared.
author: Gemini 4 Neon
---
```

`title` and `description` are required. `author` names who wrote the page, in
place of your name and photo; leave it out for a page you wrote. `source` and
`canonical` work as they do on a post, and `stylesheet`, `script`, and `toc`
are available too. The build fails if the folder does not match a post.
`docs/writing/confinement-problem-part-1/decoding.md` is the example: the
bonus walkthrough from that post, first published on OpenShell Research.

## Links to writing elsewhere

`data/writing.yml` holds links to writing published on other sites. Entries
are sorted by date, so their order in the file does not matter. Each one has:

| Field | Notes |
| --- | --- |
| `title` | Shown as the card title. |
| `description` | One sentence. |
| `date` | `September 28, 2026` or `2026-09-28`. |
| `category` | One of the categories in `zensical.toml`. |
| `source` | Where it was published. Shown on the card. |
| `url` | The full URL. It opens in a new tab. |
| `image` | Thumbnail path relative to `docs/`. Optional; a default cover is used without it. |
| `cover` | Optional. Tells `tools/covers.py` how to generate `image`. |

Only writing goes in this file: articles and essays, even when they describe
a project. A paper goes in `data/papers.yml` and a project in
`data/projects.yml`, and the build says so if an entry is marked as anything
else. A missing field or an unknown category fails the build with a message
naming the entry. So do two links with the same title, capitals and
punctuation aside, because search leads to a link by an address made from
its title (`/writing/#data-designer-got-skills`).

## Thumbnails

Cover art is generated: each thumbnail is a pixel-art scene drawn in code, in
the manner of a console game from the late 1980s to the mid 1990s, and every
scene uses the same 25-colour palette so the set looks like it came from one
game.

A self-hosted post needs one line of front matter. The image is written to
`docs/assets/covers/<post file name>.png`:

```yaml
cover: { scene: overworld }
```

An entry in `data/writing.yml` or `data/projects.yml` also names the file:

```yaml
    image: assets/covers/my-article.png
    cover: { scene: overworld }
```

Then run:

```bash
uv run python tools/covers.py
```

The script writes one PNG per `cover` block and commits nothing itself: add the
new file to your commit. Output is deterministic. Stars, clouds, and other
scattered details are placed from a seed, so to get a different arrangement of
the same scene, add one:

```yaml
cover: { scene: overworld, seed: 12 }
```

`uv run python tools/covers.py --list` prints the scenes:

| Scene | What it shows |
| --- | --- |
| `party` | A team of agents beside a dome at dusk, over a line of dialogue. |
| `dungeon` | An agent in a brick room while gems escape through the door. |
| `inventory` | An item menu with one slot selected. |
| `tower` | A fort of stacked, colour-coded floors with a guard on top and bugs at its foot. |
| `overworld` | A top-down map with a small party on the road to a castle. |
| `cartridge` | A console with a cartridge dropping in and more on the shelf. |
| `levelup` | An agent on a pedestal under a star and the words "LEVEL UP!", with new abilities around it. |
| `dome` | An agent at a desk inside a glass dome on another planet. |
| `galaxy` | A spiral galaxy over a small observatory, with the astronaut terrier looking up. |
| `lighthouse` | A lighthouse beam sweeping over boats at night. |
| `factory` | A machine feeding shapes down a conveyor to an inspector with a magnifying glass. |
| `keys` | A piano keyboard with notes falling toward it. |
| `signal` | Two agents in sealed rooms, passing a file as pulses through the ground they share. |
| `telescope` | A crab riding a space telescope, pointed at a star cluster over a blue planet. |
| `rubin` | Rubin Observatory on its ridge, the dome open under a star cluster. |
| `nightsky` | The astronaut terrier under a crescent moon. Used for `assets/covers/default.png`. |
| `adrift` | The astronaut terrier floating after a page that has drifted off. Used for the 404 page. |

To add a scene, write a function in `tools/covers.py` that draws on the
192x120 canvas using the colour names in `PALETTE`, and register it in
`SCENES`. Sprites are small ASCII maps, so they can be edited as text. The
pieces of a game screen are there to reuse: `text` and `centred` write in a
5x7 pixel font, `title` writes a large heading, `hearts` draws a row of
lives, `window` a menu or dialogue box, `turf` and `bricks` tiled ground and
walls, and `speech` a speech bubble.

Two characters recur. The agent is a robot inspector: a metal head with a
screen for a face and two lit eyes, a fedora, and a long belted trench coat.
It stands (`AGENT_STAND`), holds one arm out (`AGENT_REACH`), raises both
(`AGENT_UP`), and has a small version for maps (`AGENT_MINI`) and a face for
status bars (`AGENT_FACE`). `coat("tan")` picks its coat: tan, sky, rose,
gold, lime, or white, each with a matching hat. Draw it with
`outline="void"` so that it stands out from the scene. The mascot is a Boston
terrier in a space helmet (`ASTRO_TERRIER`, and `SMALL_TERRIER` where the sky
is dark).

To use your own image instead, leave out `cover` and point `image` at the file.
Thumbnails are cropped to 16:10, so keep the subject near the centre. A post
with neither `cover` nor `image` uses a default cover on cards and shows no
cover on its own page. A PNG cover is also the preview image when a post is
shared.

## Update the projects

Project details live in `data/projects.yml`. Every entry appears on the Projects
page and needs a name, owner, description, URL, language, and image. The card
says it opens GitHub; for anything else, give it a `source` with the words to
show, such as `source: Play in your browser`. If the project has
a post here, name it as `post` (`writing/my-post/`) and give the code's address
as `github`: the card then opens the post, and ends with links to both.
The page lists them in the file's order, which is chosen by hand.
Project covers are generated the same way as post covers and live in
`docs/assets/projects/`. Names have to be distinct, because search leads to a
project by an address made from its name (`/projects/#data-designer`).

A project can also have a `date`, for when it began or launched:

```yaml
    date: June 23, 2026
```

That is what lets it appear under Recent on the homepage, labelled Project,
when it is among the three newest things. A project without a date is listed
on the Projects page only. Announcing a project is not a piece of writing:
give the project a date here, and add a link or a post to the writing only
if there is an article to read.

## Update the game

The Cavern of the Evil Wizard is played at `/cavern/`. Its files are made in
its own repository and copied here. With that repository beside this one, in a
folder called `cavern`:

```bash
(cd ../cavern && node tools/dist.mjs)
uv run python tools/cavern.py
```

That replaces `docs/cavern/`, so do not edit the files there.

## Update the papers

The Selected Papers page (`/papers/`, "Papers" in the menu bar) lists the
papers Johnny wrote as first author and others he is an author of that he
wants shown, such as the Nemotron papers. It is a selection: the page sends
readers to Google Scholar for the full list. The papers live in
`data/papers.yml`:

```yaml
  - title: "ArtPop: A Stellar Population and Image Simulation Python Package"
    authors:
      - Johnny P. Greco
      - Shany Danieli
    year: 2022
    venue: The Astrophysical Journal
    reference: 941, 26
    doi: 10.3847/1538-4357/ac75b7
    arxiv: "2109.13943"
    image: assets/papers/2109.13943.webp
    figure: { version: 1, page: 4, centre: [447.0, 195.5], width: 209.6 }
```

A paper needs `title`, `authors`, `year`, and `venue`, plus `arxiv`, `doi`, or
both. `reference` (the volume and page) is optional. Put the arXiv identifier
in quotes, or YAML reads it as a number and drops a trailing zero.

List every author, in the paper's order: the page prints up to five names, and
the first three and "et al." for a longer list. A paper published under a
team's name with hundreds of contributors lists the team alone
(`authors: [NVIDIA]`). When Johnny's surname is not among the names the page
prints, it adds "(including Johnny Greco)".

The page groups papers by year, newest first, and keeps the file's order
within a year, which is chosen by hand (the Data Designer paper leads 2026).
A row opens the arXiv copy when the paper has one and the DOI
otherwise. A preprint has `venue: arXiv preprint` and no `reference` or `doi`;
when it is published, change the venue and add those two.

Titles have to be distinct, because search leads to a paper by an address made
from its title. A paper is listed here and not among the writing: do not
add it to `data/writing.yml` as well.

### On the homepage

A paper is on the Selected Papers page only, unless it has a `recent` block.
With one, it can appear under Recent on the homepage, labelled Paper, when
it is among the three newest things:

```yaml
    recent:
      date: September 15, 2026
      image: assets/covers/nemo-data-designer-paper.png
      cover: { scene: inventory }
```

`date` is required: the list is sorted by day, and a paper otherwise has only
a year. `image` and `cover` are optional and give that row an 8-bit cover,
drawn by `tools/covers.py` like any other, so that it matches the rows
around it. Without them the row shows the paper's own thumbnail. The row
opens the paper where its row on the Selected Papers page does. A bundle
cannot have a `recent` block.

### Bundles

A set of papers that would fill the page, such as the Nemotron papers, goes
in a bundle: one row with one thumbnail, a heading, the authors, and a line
for each paper.

```yaml
  - title: Nemotron model papers
    authors: [NVIDIA]
    year: 2025
    venue: arXiv preprints
    image: assets/papers/2512.20856.webp
    papers:
      - title: "NVIDIA Nemotron 3: Efficient and Open Intelligence"
        arxiv: "2512.20856"
        figure: { version: 1, page: 2, centre: [170.1, 137.7], width: 112.4 }
      - title: "Nemotron 3 Nano: Open, Efficient Mixture-of-Experts Hybrid Mamba-Transformer Model for Agentic Reasoning"
        arxiv: "2512.20848"
```

The bundle needs `title` (its heading), `authors`, `year`, `venue`, and
`papers`. Each paper in it needs `title` and `arxiv` or `doi`. The row lists
a paper by the part of its title before the colon, and shows the whole title
under the pointer.

A bundle holds papers of one year and stands under that year. For a set that
runs over several years, write a bundle for each year; they can share a
heading. To add a paper to a set, add it to the bundle of its year, or start
that year's bundle.

The bundle's `image` is one of its papers' figures. Put the `figure` line on
that paper, and `tools/figure.py` cuts it like any other.

Search finds a bundle by its heading and by the names of the papers in it.

### Paper thumbnails

A paper's thumbnail is part of one of its own figures, cut from the arXiv PDF
by `tools/figure.py`. The script needs PyMuPDF and Pillow, which `uv` fetches
for that one run; they are not dependencies of the site. To add one:

1. See the paper's figures. This writes one sheet of all of them, each
   labelled with its page and its box in PDF points (left, top, right,
   bottom), and prints where the sheet is:

   ```bash
   uv run --with pymupdf --with pillow python tools/figure.py --find 2109.13943
   ```

2. Choose the part to show and write it in the paper's `figure` line: the
   arXiv `version` the page numbers belong to, the `page`, the `centre` of the
   box, and its `width`, in points measured from the page's top-left corner.
   The box is always 8 wide to 5 high, so its height is five eighths of its
   width. A figure of another shape has to be cropped: pick the part that
   reads best small, and keep labels and legends whole or leave them out.

3. Cut it, then name the file in `image`:

   ```bash
   uv run --with pymupdf --with pillow python tools/figure.py 2109.13943
   ```

   The picture is written to `docs/assets/papers/<arXiv id>.webp`, 640 by 400
   pixels. Without an identifier the script cuts every paper's again.

Name the file in `image` only once it exists: the build fails on a picture
that is not there. A paper with no `image` gets the default cover. Commit the
pictures; the deploy does not run the script.

Check that the paper's licence allows its figures to be shown, or that the
figure is Johnny's own, before using one. The arXiv page names the licence.
The page ends with a line saying where the thumbnails come from.

### Citation counts

Each paper shows how often it has been cited, according to
[OpenAlex](https://openalex.org/), a free index that needs no key. Google
Scholar has no interface for programs, so the numbers will not match the
Scholar profile: OpenAlex runs lower for the astronomy papers and higher for
the Nemotron ones. The page's last line names the source and the day.

```bash
uv run python tools/citations.py
```

That looks up every paper in `data/papers.yml` by DOI (the journal's, or the
arXiv copy's for a preprint) and writes `data/citations.json`. Run it after
adding a paper, so that the preview shows its count, and commit the file. A
paper with no citations shows no count.

Nothing else needs doing. The deploy workflow runs the script before every
build, and runs by itself every Monday to refresh the counts. The weekly run
rebuilds the commit that was last deployed by hand, so it never publishes
work that is on `main` but not yet deployed, and it deploys nothing when it
cannot reach OpenAlex. GitHub switches a schedule off after 60 days without
activity in the repository, and emails when it does; switch it back on from
the repository's Actions tab.

## Search

The box in the header searches the whole site. `/` opens it from anywhere, as
does Cmd+K or Ctrl+K. Results are pages, sections of posts, links to writing
elsewhere (which lead to their card on the Writing page), projects (which
lead to their card on the Projects page), and papers (which lead to their row
on the Selected Papers page). Each thing is found once, in its own section. A query finds what holds every word
typed, matching at the start of a word, so "shell" finds OpenShell and "rust"
does not find "trust".

Nothing needs maintaining. Zensical writes the index, `site/search.json`, on
every build, and `docs/assets/search.js` fetches it the first time someone
opens the box. Without JavaScript the box is hidden.

To keep something out of search, mark it with `data-search-exclude`:

- On a heading, it drops the heading and everything under it up to the next
  heading. In Markdown:

  ```markdown
  ## BibTeX { data-search-exclude }
  ```

- On another element, it drops that element's text. Mark an element that has
  none of its own kind inside it, such as a `<section>` around a figure built
  from `<div>`s. A marked `<div>` that contains other `<div>`s is only skipped
  as far as the first one that closes.

Posts are found through their own pages, so the cards that list them are
already marked, in `includes/cards.html`, as is everything in the homepage's
two lists. To see exactly what can be found, build the site and read
`site/search.json`.

## Design and assets

`overrides/main.html` is the page template. It is standalone: it does not load
the stock Zensical theme, so the header, footer, and theme toggle are defined
there and all styling is in `docs/stylesheets/site.css`. It also lays out
self-hosted posts, reading the same front matter that `tools/feed.py` validates.

Pages with `layout: wide` in their front matter (the homepage and the indexes)
supply their own layout, using the card macros in `includes/cards.html`. Any
other Markdown page is set as prose in a reading column.

Shared widths and gutters are defined once at the top of the stylesheet as
`--shell` and `--gutter`, alongside the colour tokens for the light and dark
themes. Keep page-specific CSS inside the shared shell rather than adding
route-specific container widths.

The palette is black, white, and gray, with violet as the one accent. `--bg`,
`--raise`, `--line`, `--text`, `--muted`, and `--ink` are the neutrals;
`--accent` colours hovers, focus rings, selection, and the default callout rule.
`--tint` and `--tint-ink` sit behind the few things that are marked, such as the Latest
flag and the chosen category filter. The two `theme-color` tags in
`overrides/main.html` repeat `--bg` for the light and dark themes, and the
theme toggle reads them, so change them along with `--bg`.

The header and footer links are written in `overrides/main.html`. Profile links
in the homepage intro, footer, and article follow block come from
`[[project.extra.social]]` in `zensical.toml`. The browser title and the
footer share `tagline`. The role and the bio are in `docs/index.md`. Keep the
homepage `description` and `site_description` in sync with both. The profile image and the
self-hosted Inter and Newsreader fonts live in `docs/assets/`. The flying saucer in the header, with an alien
in its dome, links home. It is `docs/assets/ufo.svg`, which `tools/covers.py`
writes from the `UFO` sprite; edit the sprite and rerun the script to change
it. The beam that shoots out from under it when the pointer is over it is
not part of that picture: it is drawn in CSS (`.brand::before` in
`docs/stylesheets/site.css`). The same run writes
the browser-tab icon from the `UFO_ICON` sprite, which is the same saucer
drawn 16 squares wide, the size a tab shows it at: `docs/favicon.svg`, and
`docs/favicon.ico` for browsers that do not take an SVG icon. It also writes
the icon a phone uses when the site is added to its home screen
(`docs/apple-touch-icon.png`, the tab icon on a dark tile), and the picture
on the 404 page (`docs/assets/covers/not-found.png`). After changing the
icon, raise the `?v=` number on the three icon links in
`overrides/main.html`; browsers otherwise keep showing the old icon for
days. Zensical
copies non-Markdown files in `docs/` into the build, including `CNAME` and
`beacon/install.sh`.

The photo is three files. `docs/assets/me.png` is the original, and the
preview image when the homepage is shared. Pages show smaller copies: the
homepage `docs/assets/me-320.jpg`, and a post's byline
`docs/assets/me-160.jpg`, which is about a twentieth of the original's size.
After changing the photo, remake both in any image editor, or with:

```bash
ffmpeg -i docs/assets/me.png -vf scale=320:320:flags=lanczos -frames:v 1 -q:v 3 docs/assets/me-320.jpg
ffmpeg -i docs/assets/me.png -vf scale=160:160:flags=lanczos -frames:v 1 -q:v 2 docs/assets/me-160.jpg
```

A few things happen without any upkeep:

- **Page transitions.** Moving between pages is one short cross-fade of the
  whole page, in which nothing moves. This is CSS (`@view-transition` in
  `site.css`). No element has a `view-transition-name`, and none should get
  one: the browser would fly it across the screen between pages. Browsers
  without the feature, and visitors who ask for reduced motion, get an
  ordinary page load.
- **More writing.** The end of a post lists up to three other self-hosted
  posts, newest first, from their front matter.
- **Stand-in fonts.** `site.css` declares `Inter Fallback` and
  `Newsreader Fallback`: fonts already on the visitor's device, resized to
  match, and shown until the real ones load so that titles keep their line
  breaks. The numbers fit these two fonts and need measuring again if either is
  replaced.
- **Printing.** A post prints as the article alone, in ink on white.
