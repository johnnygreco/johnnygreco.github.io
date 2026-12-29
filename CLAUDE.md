# Repository notes for coding agents

This is Johnny Greco's personal site at `johnnygreco.dev`. It uses Zensical as
a build engine (Markdown, macros, sitemap), not Astro or a JavaScript frontend
framework. The stock Zensical theme is not used: `overrides/main.html` is a
standalone template, so none of the theme's stylesheets or scripts are loaded.

## Structure

```text
docs/                       Markdown pages and static public files
  index.md                  Homepage
  writing/index.md          Writing index: latest piece, the rest, category filter
  writing/<post>.md         One file per self-hosted post
  writing/<post>/<page>.md  A companion page to that post, listed nowhere
  projects/index.md         Projects index
  papers/index.md           Selected Papers: papers Johnny wrote or co-wrote, by year
  cavern/                   The Cavern of the Evil Wizard, a game: copied in by tools/cavern.py
  activity/index.html       Sends the address of the retired Activity page to Writing
  stylesheets/site.css      The site stylesheet: tokens, layout, components
  assets/writing/<post>/    Figures used inside a post, and its own CSS, script, and data if any
  assets/covers/            Generated 8-bit cover art for posts and links to writing
  assets/projects/          Generated 8-bit cover art for projects
  assets/papers/            Paper thumbnails, cut from the papers' own figures
  assets/fonts/             Self-hosted Inter and Newsreader
  assets/search.js          Search: the box in the header and its dialog
  assets/ufo.svg            The flying saucer and its alien in the header, generated
  assets/me.png             Johnny's photo: the share image only
  assets/me-320.jpg         The copy the homepage shows
  assets/me-160.jpg         The smaller copy in a post's byline
  favicon.svg, favicon.ico  The browser-tab icon: the saucer drawn 16 squares wide, generated
  apple-touch-icon.png      That icon on a dark tile, for phone home screens, generated
data/writing.yml            Links to writing hosted on other sites
data/projects.yml           The projects on the Projects page
data/papers.yml             The papers on the Selected Papers page
data/citations.json         Their citation counts, written by tools/citations.py
includes/cards.html         Jinja macros for cards, shared by the pages above
overrides/main.html         Page template: head, header, post layout, footer
overrides/404.html          Not-found page
overrides/sitemap.xml       Sitemap that leaves out posts whose canonical URL is elsewhere
tools/feed.py               Content model: reads writing, papers, and projects, names anchors
tools/covers.py             Pixel-art generator: covers, sprites, palette, mark, icons
tools/cavern.py             Copies the game's browser version into docs/cavern/
tools/figure.py             Cuts a paper's thumbnail from a figure in its arXiv PDF
tools/citations.py          Fetches the papers' citation counts from OpenAlex
zensical.toml               Site configuration, writing categories, extensions
pyproject.toml / uv.lock    Python dependency definition and lockfile
site/                       Generated output (ignored)
```

## Commands

```bash
uv sync --locked
uv run zensical serve
uv run zensical build --clean
uv run python tools/covers.py     # regenerate cover art, the 404 picture, the mark, and the icons
uv run --with pymupdf --with pillow python tools/figure.py   # cut the paper thumbnails again
uv run python tools/citations.py  # fetch the papers' citation counts
uv run python tools/cavern.py     # copy the game in again, after building it in its own repository
```

## Commits

Commits must be authored as Johnny's GitHub account, `johnnygreco`. On
December 28, 2026, told that six commits made on a Mac with no git identity
carried the machine's name as their address, he said: "it needs to be my
github as the author on all commits. That's username johnnygreco". Then,
told that 43 older commits (2016 to 2021, and one from March 2026) were
unattributed too: "set the global github user to be my github. then make
sure all commits are updated".

So that Mac's global git identity is "Johnny Greco" with GitHub's address
for the account, `10998105+johnnygreco@users.noreply.github.com`. The
address is an agent's choice: it attributes a commit to the account without
publishing an email address. He was told and did not ask for another. His
own commits from other machines use other addresses of his, which GitHub
attributes to him too, and those were left as they were.

The whole history was rebuilt that day, on all thirteen branches, so that
every commit GitHub could not attribute carries that identity. Only names
and addresses changed. Every commit id is different from before, so an id
quoted from an older note, pull request, or workflow run no longer names a
commit on a branch. Twelve commits made through GitHub's website lost their
"Verified" mark, which a rebuilt commit cannot keep.

Before committing on a machine or checkout you have not used, check
`git config user.email`. If it is unset, set that identity before the first
commit, not after: fixing it later means rewriting what was pushed. After
pushing, this should print `johnnygreco` for each commit:

```bash
gh api "repos/johnnygreco/johnnygreco.github.io/commits?per_page=5" --jq '.[].author.login'
```

## Content model

The site has three sections, and a thing belongs to one of them, by what it
is and not by what it discusses:

- **Writing**: posts and articles, hosted here or on another site. The
  Writing page.
- **Papers**: research papers, in `data/papers.yml`. The Selected Papers
  page.
- **Projects**: things built or led, in `data/projects.yml`. The Projects
  page.

Nothing is in two sections. An article about a project is Writing. A paper
is a Paper even when a post announced it. A launch, a release, or a team
being led is a Project: it gets a card on the Projects page, not an entry
among the writing. `tools/feed.py` reads all three, and every item it hands
to a page carries its section's name as `kind`: `Writing`, `Paper`, or
`Project`. (Why three, and what was there before: see "The sections" under
Design intent.)

A piece of writing is either self-hosted or a link, and `tools/feed.py`
merges the two by date into `writing`, the list the Writing page renders:

- **Self-hosted posts** are Markdown files in `docs/writing/`. A post's front
  matter is its only record: adding the file publishes it on the Writing page
  and the homepage. Nothing in `data/` is edited.
- **`data/writing.yml`** holds the links: writing that stays on another
  site. Only writing goes there: an entry whose `kind` is anything but
  `Writing` fails the build with a pointer to the other two files.

A file one folder further down, `docs/writing/<post>/<page>.md`, is a
companion page to that post (a walkthrough, an appendix). It is not a post: it
has no date, category, or cover, nothing lists it, and the post links to it.
`tools/feed.py` only checks that its folder matches a post and that it has a
`title` and `description`.

Where a piece lives is the switch. A file in `docs/writing/` makes it
self-hosted; without one it is a link. When both exist (the entry's `url` is the
post's `canonical`), the post is listed and the entry is ignored, so hosting a
linked piece means adding the file and un-hosting it means deleting the file.

The homepage lists each thing once. Selected Writing shows the pieces named
in `selected_writing` in `zensical.toml`, newest first, as large cards.
Recent, beside the intro, lists the three newest things across all three
sections, each labelled Writing, Paper, or Project. That list is `recent`
from `tools/feed.py`: every piece of writing that Selected Writing does not
already show, plus the papers and projects that ask to be there. A paper
asks with a `recent` block, which gives the full date that the list sorts by
(the file otherwise records only a year). A project asks with a `date`.
Without one, a paper or a project is listed on its own page only, as the
Nemotron papers and most of the projects are. A bundle of papers cannot ask.
The Writing page shows every post and every link, with a category filter.

A post needs `title`, `description`, `date`, and `category`. A link in
`data/writing.yml` needs those and `source` (the site it is on) and `url`.
The category must be one of `writing_categories` in `zensical.toml`
(Research, Announcements, Side Quests). Dates are written `2026-09-28` or
`September 28, 2026`, wherever a date goes: a post, a link, a paper's
`recent` block, a project's `date`.

A project needs `name`, `owner`, `description`, `url`, `image`, and
`language`. `tools/feed.py` checks that, though the Projects page gets its
list straight from the file (`include_yaml` in `zensical.toml`). `source` is
optional: the words that end the card, "GitHub" unless it says otherwise, as
the game's "Play in your browser" does. `post` is optional too, for a
project with a post here: the card opens the post and ends with two links, to
`url` and to its code, `github`.

Papers are `data/papers.yml`, shown on the Selected Papers page. A paper is
never also an entry in `data/writing.yml`. The one other place it can
appear is the homepage's Recent list, through its `recent` block, as the
Data Designer paper does: that row opens the paper on arXiv. `tools/feed.py`
reads the file (`load_papers`) and gives the page `papers`, newest year first, in
the file's order within a year. An entry with `papers` is a bundle: several
papers of one year shown as one row. It also writes each row's line of authors:
up to five names, or the first three and "et al.", with "(including Johnny
Greco)" added when his surname is not among the names printed, as on a paper
published under a team's name. The surname comes from `site_author` in
`zensical.toml`.

A paper's thumbnail is not generated art. It is part of one of the paper's
own figures, cut from the arXiv PDF by `tools/figure.py` into
`docs/assets/papers/<arXiv id>.webp`, the file the paper's `image` names (or
the `image` of the bundle the paper is in). The paper's `figure` line records
the version, page, and box, so the same picture can be cut again. The script needs PyMuPDF and Pillow, which are not
dependencies of the site: the pictures are committed, like the covers, and
neither the build nor the deploy runs it. `load_papers` fails the build when
`image` names a file that is not there, so cut the picture before, or in the
same edit as, naming it.

Each paper's citation count comes from OpenAlex, looked up by DOI (the
journal's, or the arXiv copy's `10.48550/arXiv.<id>` for a preprint).
`tools/citations.py` fetches the counts into `data/citations.json`, and
`load_papers` gives each paper `cited`, the words its row prints, which are
empty for a paper with no count. The file is committed: it is what the local
preview shows and what a manual deploy falls back on. The deploy workflow
runs the script before every build, so the published counts are as of the
last deploy, and the note that ends the page gives that day. Run the script
after adding a paper, so that the preview has its count. A count never
falls to nothing: the script keeps the old one when OpenAlex loses a paper
or answers zero for it.

The build is strict. A post, link, project, or paper with a missing or
invalid field or an unknown category raises `ContentError` in
`tools/feed.py` and fails the build, as does any macro rendering error.

Keep `docs/CNAME` and `docs/beacon/install.sh`; their deployed URLs are part of
the site's existing behavior. Keep `docs/activity/index.html` too: it is
not a page of the site but a plain file, copied as it is, that sends the
old `/activity/` address to the Writing page.

`docs/cavern/` is a whole game, The Cavern of the Evil Wizard, played at
`johnnygreco.dev/cavern/`. Johnny asked for it to be posted on this site
(December 29, 2026). It is plain files, about 100 MB, made in its own
repository (`the-cavern`) and copied in by `tools/cavern.py`: do not edit
them here, because the next run replaces the folder. It is not a page of the
site, so it has none of the header, search, or styles, and it is not in the
sitemap. Keep its address, which is meant to be shared. The address, its
cover, and its place in the Projects list were an agent's choices. The words
on its card began as his: "Playable version of the text-adventure game from
Big (1988)...". He also asked for the card to link both the game and its code,
and for its picture to open the post rather than the game.

The game's post is `docs/writing/cavern-of-the-evil-wizard.md`. Its project
had a `date`, which put a link straight to the game under Recent. He did not
like that ("I don't like that the recent activity link goes straight to the
game") and asked for a short post with the trailer and a link to play. So the
project has no `date`: do not add one, or the game is listed there twice. Of
the first draft he said: no synopsis of the game, no "free", just "play in
your browser" with no mention of phones (the experience there is not great),
a more fun title, no "We" in the description, and a more personal text. He
then rewrote the text himself and asked for a polish, so the words are mostly
his; the title is his too, and the sentences on Bloodshot are
an agent's. Of a description
that said the game "is now a real game" he said: "I don't like this ... type of
language. It sounds like marketing". So say plainly what was done. He then wrote one
himself, and once the title was about his agents and him, asked for one that
starts "We built a ...". He asked for the game's banner on the link to play it. The
trailer is a re-encoded copy (the master is over GitHub's 100 MB limit for a
file). `overrides/main.html` keeps `/cavern/` out of the hover prerender,
which would otherwise start the whole game in the background.

## Posts first published elsewhere

A self-hosted post that first appeared in another publication has two extra
front matter fields: `source` (the publication's name) and `canonical` (the
original URL). The template then says where it was originally published under
the byline, links to the original at the end, and names it as the page's
canonical URL, and the sitemap leaves the page out. `coauthors` lists the other
authors in the original's order, and the byline names them under Johnny.

Johnny's standing choice (December 2026): his OpenShell Research posts are
self-hosted, except "Introducing OpenShell Research", which stays a link in
`data/writing.yml`. Apply that to new OpenShell Research posts he asks to
add. For any other publication, host a copy only when he asks for that post.
Then:

1. Start from the post's Markdown source where it is public, such as the
   original site's repository, rather than converting rendered HTML. Check the
   repository's licence, and ask Johnny before copying from a site that has
   none.
2. Create `docs/writing/<slug>.md`. Copy the body without editing the prose.
   Leave out the original's title, hero image, and byline, because the template
   renders those from front matter. List every other author in `coauthors`.
3. Copy figures into `docs/assets/writing/<slug>/`, keeping any licence header
   inside the files, and point the post at them with paths relative to the
   Markdown file (`../assets/writing/<slug>/figure.svg`).
4. Rewrite links that were relative to the original site as absolute URLs.
5. An interactive figure can be hosted in full. Copy its script and data into
   `docs/assets/writing/<slug>/`, keep the licence header, say in the file what
   changed, and name the script in the post's `script` front matter; the
   template then loads it on that page only. Johnny asked for this twice in
   December 2026, each time for a figure that had been left as a callout
   linking to the original: the confinement post's trial explorer, then the
   leak post's transcript viewer. He has not stated a rule for every such
   figure. Reading those two requests as his preference for OpenShell Research
   posts is an inference, so for another one, ask him, or host it and say so
   when you report. For any other publication, leave a short callout that
   says what was left out and links to the original until he asks. A chart
   that a script only draws from fixed data can be drawn once as static SVG
   instead, with the same maths.
6. A page that accompanies the original post can be hosted as a companion
   page, `docs/writing/<slug>/<page>.md`, with `author` when someone else
   wrote it and its own `source` and `canonical`. Johnny asked for this for
   the confinement post's bonus walkthrough (December 2026), which is
   `docs/writing/confinement-problem-part-1/decoding.md`, under Gemini 4
   Neon's name. He has not said it applies to every such page, so for another
   one, ask him, or link to the original.
7. Maths on the original site is TeX set by a hosted script. Rewrite each
   expression as MathML (`<math>`), which needs no script, and check every one
   against the original.
8. A figure drawn as a picture for each theme keeps both: mark them
   `only-light` and `only-dark`, with `loading="lazy"`. Copied pictures may be
   re-encoded to make them smaller only if every pixel stays the same.
9. Figures with markup of their own need CSS. Put it in
   `docs/assets/writing/<slug>/figures.css`, written with this site's colour
   tokens, keep the source's licence header when adapting its rules, and name
   the file in the post's `stylesheet` front matter.
10. Keep what is not prose out of search (see Search below): write a BibTeX
    heading as `## BibTeX { data-search-exclude }`, and make the outermost
    element of a figure with controls a `<section data-search-exclude>`.
11. Leave any entry for the piece in `data/writing.yml`; the post replaces it.
12. Run `tools/covers.py` and the build, then look at the rendered post in both
    themes and at phone width.

## Thumbnails

A self-hosted post gets a generated cover from one line of front matter,
`cover: { scene: dungeon }`, written to `assets/covers/<post file name>.png`.
Entries in `data/writing.yml` and `data/projects.yml` name the file in `image`
beside their `cover` block. `tools/covers.py` draws all of them; the PNGs are
committed, so the deploy does not run the script. Anything without a `cover`
block can point `image` at a hand-made file, and an item with neither uses
`assets/covers/default.png` on cards.

A paper has no cover on the Selected Papers page: its thumbnail there is one
of its own figures (see Content model). The homepage's Recent list is the
one place a paper can have a cover, from `image` and `cover` inside its
`recent` block, so that the three rows of that list read as a set. The Data
Designer paper has one (`assets/covers/nemo-data-designer-paper.png`, the
`inventory` scene), kept from when the paper was an entry among the
writing. Keeping it is an agent's choice. Without `image` in the block, the
row shows the paper's figure.

The covers are original pixel-art scenes drawn in code: a 192x120 canvas,
ASCII sprite maps, ordered dithering, and one shared palette (`PALETTE` in
`tools/covers.py`), scaled up 8x. They read as a set because of that palette,
one size of square, and a recurring cast, so draw new scenes with the
existing colour names instead of adding colours, and add a scene in
`tools/covers.py` rather than editing generated PNGs, which the next run
overwrites. Keep the art original: do not reproduce characters or sprites
from existing games.

The scenes are meant to look like screens from console games of the late
1980s to the mid 1990s. Johnny asked for that on December 27, 2026: "I think
we can improve the agent characters and their 8-bit scenes in the thumbnails.
The trench coats look kinda funny. Make them instantly recognizable (even if
it means bumping up the resolution a bit). Make the scenes read as nostalgic
late 80's - mid 90's console video games." Until then the canvas was 96x60
and the agent 11 squares wide. What an agent did with that, which he has not
yet reviewed:

- The canvas was doubled, and all seventeen scenes were redrawn on it, so
  that every cover has squares of one size. Do not mix sizes: a scene drawn
  coarser sits wrongly beside the others on the Projects and Writing pages.
- The scenes with the agent in them got the furniture of a game screen: a
  status bar with hearts, counters, and a stage name in a 5x7 pixel font
  (`text`, `hearts`), dialogue and menu windows (`window`), a big two-tone
  heading (`title`), ground and walls that repeat like tiles (`turf`,
  `bricks`), and a dark outline round each sprite (`outline=` in
  `Canvas.sprite`). `inventory` and `keys` got a little of it too.
- The scenic ones (`rubin`, `galaxy`, `telescope`, `lighthouse`, `nightsky`,
  `adrift`) were redrawn finer and have no status bar: they are pictures of
  a place or of the mascot, not game screens. Nor has `cartridge`, which
  shows the console itself.
- The cast is drawn by hand at full size. `scale2x` doubles a small sprite
  and smooths its steps; it is for props and icons (gems, trees, the item
  icons), not for a character.

The cast is two characters, both sprites in `tools/covers.py`:

- **The agent** is a robot inspector: a metal head whose face is a dark
  screen with two lit eyes, a grille for a mouth and a bolt at each ear,
  under a fedora with a band, in a long belted trench coat with the collar
  up, lapels over a shirt and tie, two rows of buttons, and cuffs. It has
  five sprites: `AGENT_STAND`, `AGENT_REACH` (one arm held out), `AGENT_UP`
  (both arms up), `AGENT_MINI` (for maps), and `AGENT_FACE` (for a status
  bar), all coloured by `coat`. `MAGNIFIER` is its magnifying glass, which it
  holds in the `factory` scene. Wherever a scene needs an AI agent, it is
  this one. It replaced a boxy antenna robot that Johnny found generic, so do
  not bring that back. Its first version had a pale face under a dark
  visor. Johnny then asked (December 2026) for it to be "more recognizable as
  a robot dressed in an overcoat and hat like an inspector agent"; that the
  old face could pass for a man in sunglasses is an agent's reading of why,
  not his words. The version drawn for that was 11 squares wide and 16
  tall, and its coat came out as a short flared smock: those are the trench
  coats that "look kinda funny". So keep the screen face and metal, and make
  sure the coat still reads as a coat (its length, collar, lapels, buttons,
  and belt), when redrawing it. Scenes stand it on the ground by
  `len(AGENT_STAND)`, so a sprite of another height needs no new offsets.
- **The mascot** is a Boston terrier in a space helmet (`ASTRO_TERRIER`, and
  `SMALL_TERRIER` for dark skies). It stands for Johnny rather than for an
  agent, and appears in the `nightsky` and `galaxy` scenes, and in `adrift`,
  the picture on the 404 page (`assets/covers/not-found.png`). It was redrawn
  at twice its size with the agent, as the same dog.

The crab in the `telescope` scene is not a third member of the cast. It is a
prop for one cover, ArtPop Rust, whose own logo has a crab. Nor is the flying
saucer or the green alien flying it (`UFO`, and `UFO_ICON` for the icons):
they are the mark in the header and the browser-tab icon, and appear in no
scene. Nor are the wizard and the boy in the `cavern` scene: they are the
characters of Johnny's own game, drawn for its card.

## Templates and layout

Pages with `layout: wide` in their front matter supply their own layout (the
homepage and the three indexes). Every other page is treated as prose and gets
a reading column. A page under `writing/` is a post: `overrides/main.html`
builds its header, byline, cover, and outline from front matter, so a post body
starts with its first paragraph and has no `# Title` heading.

A page one folder below a post (`writing/<post>/<page>/`) accompanies it. The
template finds the post among the Writing section's pages, links back to it
in place of the Writing page, leaves out the cover and the list of other
posts, and shares the page with the post's cover. `author` in its front matter
replaces Johnny's name and photo in the byline.

`overrides/main.html` and `tools/feed.py` read the same post front matter. Keep
them in step when adding a field, including the default cover path and the
category slug, which both derive.

Links written in Markdown pages are relative to the Markdown file, and Zensical
rewrites them for the built page. The card macros therefore take a `root`
argument: `""` from `docs/index.md`, `"../"` from the index pages one level
down.

`zensical.toml` has no `nav` list on purpose: Zensical then discovers every
page, which is how new posts reach the sitemap. The header and footer links are
written out in `overrides/main.html`. The `watch` setting lists `docs/writing`,
the files in `data/`, and `includes/cards.html` so that a change to any of
them re-renders the listings.

Header, content, and footer all align to `.shell`, sized by `--shell` and
`--gutter` at the top of `docs/stylesheets/site.css`. Do not add page-specific
outer widths or margins; add only the layout needed inside the shared shell.

Deployment is intentionally manual. Do not add a `push` trigger to the GitHub
Pages workflow or deploy the site without explicit approval from Johnny.

He approved one exception on December 28, 2026. Asked "Do you approve a
weekly automatic deploy for the refresh, or should counts update only when
you deploy?", about the citation counts, he answered "yes to both" (the
other question was whether OpenAlex's counts would do). So
`.github/workflows/deploy.yml` also runs on a schedule, on Mondays. That
run is for the counts only, and an agent made it publish nothing else: it
looks up the last successful manual run of the workflow and rebuilds that
commit, so work pushed to `main` and not yet deployed stays unpublished.
It stops without deploying when it cannot find that commit or cannot reach
OpenAlex. Keep it that way: his approval covers refreshing the counts, not
publishing whatever is on `main`. Two things to know about it: the workflow
file a scheduled run uses is the one on `main`, while the site it builds is
the older commit, so a step added to the workflow has to work on both; and
GitHub switches a schedule off after 60 days without activity in a public
repository, and says so by email. It can be switched back on from the
Actions tab. The schedule had not yet run when this was written.

## Design intent

The site should read like a small research lab's publication: a short statement
of who Johnny is, then the work. On the Writing page the newest entry is
featured large and the rest follow as a grid of thumbnails. The homepage
gives its covers to Selected Writing instead (see below). Titles are set in
Newsreader and everything else in Inter.

### The sections

The site has three sections: Writing, Projects, and Papers, in the header's
order. Until December 28, 2026 there was a fourth, Activity: a page that
listed everything by year, from a feed (`data/activity.yml`) whose entries
had a `kind` of `Writing` or `Project`. The Data Designer paper was then
listed in three places (Writing, Selected Papers, Activity), and OpenShell
Research in two (its project card, and a feed entry, "Leading OpenShell
Research"). Johnny said: "I am starting to think that Writing, Projects,
Papers, and Activity are a confusing categories. How can we refine this?"
An agent proposed three sections that each say what a thing is, with
nothing in two of them and Activity retired, and offered as an option to
drop the Writing page's filter. He answered: "yes make the changes. the
writing section is my writing around the web and I like having tags/filters
for that". So:

- Writing is his writing, here and around the web, and it keeps its
  category filter (Research, Announcements, Side Quests). Both are his
  words. Do not remove the filter, and do not file a paper or a project
  under Writing.
- The Data Designer paper is under Papers only. It left the Writing page,
  where it had been filed as Research.
- "Leading OpenShell Research" was not a piece of writing, and its entry is
  gone. OpenShell Research's card on the Projects page stands for it, and
  the entry's date, June 23, 2026, is that project's `date`.
- The Activity page is gone, with its link in the footer. Its address
  still answers: `docs/activity/index.html` sends a visitor to Writing.
- The homepage's list beside the intro is "Recent". It was "Recent
  activity" and had a link, "All activity", to the page. It still shows the
  newest things from every section, and each row now says which section:
  Writing, Paper, or Project.

He approved those changes as a list. He has not reviewed how they were
built, and these parts are an agent's choices:

- The name `data/writing.yml`, and that a link has no `kind` line.
- That a paper or a project reaches the Recent list only by asking (a
  `recent` block, a `date`). The file gives a paper a year and no day to
  sort by, and the Nemotron papers would otherwise take the list over. The
  change left the list's three rows as they were.
- The paper's row there keeps its 8-bit cover (see Thumbnails) and opens
  arXiv, as it did when the paper was a feed entry.
- The old address goes to Writing, not to the homepage: most of what the
  Activity page listed is there. The redirect is a `meta refresh` in a
  plain file, with no script, so a `#fragment` on an old link is dropped.
- A search result for a link to writing elsewhere leads to the Writing page
  (see Search). It used to lead to the Activity page.

### The homepage

The homepage intro is his photo and name, the role "Head of OpenShell
Research @ NVIDIA" under them, then a three-sentence bio and the profile
links. His name is the page's `h1`. Until December 27, 2026 a large title
stood between the name and the role: "Building and securing AI agents",
from a brief he supplied that day. Later that day he asked to "try removing
the big title" so that the role is right below the photo and the bio below
that. The line is still the `tagline` in `zensical.toml`, which the browser
title and the footer show; he has not said whether to keep it there. The
same day he
asked for the bio to be "more like a mini bio" that says directly what his
research has focused on: agent security first, then synthetic data and
adversarial machine learning, with astrophysics mentioned. He asked for no
ArtPop, no years of experience, and no "I came to AI from" opening. He
turned down a draft that ended "and how to build sandboxes that hold": the
bio "needs to be written in a down-to-earth, human tone and style". So write
it the way he would say it aloud, in plain words, with no slogans or neat
turns of phrase. He also turned down a bio that began "These days I lead the
OpenShell Research team" (an opening he had suggested) and asked for "a
totally different approach". Replacing the title and the role with one long
first-person sentence at the title's size was tried that day and rejected:
"i really don't like that long intro as giant text". So keep the bio at
reading size. He also found a bio that described the team's experiments
"too specific about the last couple blogs i have written": it should be
"more general like Carlini's about" (Nicholas Carlini's site opens "I am a
researcher working at the intersection of machine learning and computer
security."). The bio now in `docs/index.md` follows that model, and most of
it is his own wording: "I'm an applied research scientist...", "Previously
my research focused on...", and "In a past life, I was an astrophysicist
searching for and simulating the most diffuse galaxies in the universe."
Only "working on building and securing AI agents", which ends the first
sentence, is an agent's, taken from the old title. He chose
the link order GitHub, Google Scholar, LinkedIn, X. The role uses Inter at
reading size with NVIDIA's mark before the company's name. A narrow screen
breaks the line before the "@".

Selected Writing is his heading (he preferred it to "Selected research"),
and its order is his: he asked to "reverse the order" so that the newest
comes first. He questioned whether its pieces needed subtitles, so each is a
cover, a date, and a title.

The homepage's layout has been through three arrangements, all on December
27, 2026, and what he said about each is the guide for the next change. The
list now called Recent was "Recent activity" then, and is called that in
this history and in his words:

1. Selected Writing as a row of cards between the intro and Recent activity,
   which showed the newest item large above six more cards. He said the
   section "just feels injected", suggested smaller thumbnails, and asked to
   "make it cohesive and have a great use of space".
2. Selected Writing as three small rows beside the intro, and Recent
   activity below with the newest item still large. He then said the page
   "feels out of balance": "Look how big the first 'recent activity' image
   is and how small the 'select writing' thumbnails are. Make this more
   clearly a home page that directs focus better".
3. Now: the two have changed places. An agent chose this arrangement in
   answer to that. Recent activity was first a list of text only; he then
   asked "what do you think about adding thumbnails to the recent
   activity?", and small covers were added. He has not otherwise commented
   on the arrangement.

How it works now:

- On a wide screen the intro and Recent stand side by side (`.intro` in
  `docs/stylesheets/site.css`, the same two columns as the Writing page's
  featured post). Recent is three rows: a small cover, the row's section
  and date, and a title. Its label is level with his name and its last
  cover with the profile links; whichever side is shorter stretches
  (`.hero` is a column whose links take its spare space, and the rows of
  `.rail__list` share theirs). The label is the only thing in its row, and
  `.rail` is offset by half the label's height to centre it on the photo:
  measure that again if the row gains a link.
- Selected Writing runs across the full width under them as large cards, so
  the pieces he chose are what a visitor looks at first. Its covers are
  about four times as wide as those in Recent, which are 96 pixels: half
  the width of the covers' canvas, so a screen with two device pixels to
  the pixel shows every square of the art as one of its own. A screen with
  one blends the squares in pairs, and those small covers are a little
  soft there; that came with doubling the canvas (see Thumbnails). Keep the
  difference in size: it is what tells the two lists apart.
- Nothing is listed twice: Recent leaves out what Selected Writing shows.
  The brief had allowed a piece in both places; that repetition is part of
  what made the first arrangement read as a copy of the grid.
- Below 62rem the page is one column in the order intro, Selected Writing,
  Recent. Recent comes second in the markup, so CSS `order` moves it down.
  Selected Writing stays three abreast down to 36rem. On the narrowest
  phones (below 22rem) a row's section and date only just share a line
  beside the cover, so the gap and the letter-spacing close up there.

The role and the bio are in `docs/index.md`. `tagline` in `zensical.toml`
is what the homepage's browser title and the footer show, and it and the
role are summarised in the `description` of `docs/index.md` and in
`site_description`: change them together.

NVIDIA's mark is the path from Simple Icons 16.41.0, written into
`docs/index.md` with its view box cropped to the outline. It is filled with
NVIDIA's green (`#76b900`) in both themes. It is a logo, not part of the
interface, so the rule below that violet is the one accent does not cover it.
The green is an agent's choice.

### Colour, the mark, and the icons

Colour comes from the 8-bit covers, which are deliberately playful against a
restrained page. The interface is black, white, and gray, with only a faint
indigo cast in the neutrals, and violet is the one accent. Johnny asked for the
purple to be present but not prominent, and for the dark theme to be built from
blacks and grays with purple alongside them: a near-black page, gray surfaces
and rules, violet accents. So keep violet to small things: `--accent` for prose
link hovers, focus rings, selection, and the default callout rule. Use `--tint`
behind what is marked (the Latest flag, the chosen category filter). Do not
tint the page or large surfaces purple again.

The mark in the header is a flying saucer with no name beside it, and it
links home. Johnny asked for that in December 2026, in place of the mascot's
head and his name. His name is on the homepage, where he asked in the same
note for it and his photo to be bigger. The first saucer had an empty dome;
he then said he liked "the UFO with the alien in it", so a little green alien
looks out of the dome. Keep it. `tools/covers.py` writes the mark to
`docs/assets/ufo.svg` from the `UFO` sprite, so change the sprite and rerun
the script instead of editing the SVG. The header shows it at a whole multiple
of its 22 by 12 grid (66 by 36 pixels, and 44 by 24 on the narrowest phones)
so that every square of it stays sharp.

Under the pointer the saucer lifts and a beam shoots out from under it, down
to the header's bottom edge. Johnny asked for that on December 27, 2026: "a
hover effect where when you hover a beam shoots out from under it", adding
"make sure it is efficient and everything must run smoothly". The beam is
not in the sprite. It is `.brand::before` in `docs/stylesheets/site.css`:
six rows of background layers on the saucer's grid (`--u` is one square),
uncovered a row at a time by a stepped `clip-path` transition. Its colours
are the palette's `sky` with an `ice` core, written as numbers, so change
them if `PALETTE` changes. The colour is an agent's choice: gold, lime, ice,
and lilac were also tried, and sky was the one that showed clearly on both
the light and the dark header. The saucer lifts four pixels so that the six
rows end exactly on the header's edge: change the two together. The beam
shows on hover only. On keyboard focus it would cross the focus ring.

The browser-tab icon is the same saucer. Johnny asked for that in December
2026: "make sure the icon that appears on the tab of my website is our ufo +
alien icon". Until then it was the mascot's head. A tab shows an icon 16
pixels wide, where the 22-wide saucer blurs and the alien's eyes run
together, so the icon has a sprite of its own, `UFO_ICON`: the same dome and
alien, square for square, on a narrower hull. Change the two sprites
together. The same run of `tools/covers.py` writes three files from it:
`docs/favicon.svg`; `docs/favicon.ico`, the icon at 16, 32, and 48 pixels,
for browsers that do not take an SVG icon and for anything that asks for
`/favicon.ico` without reading the page; and `docs/apple-touch-icon.png`,
the icon on a dark tile for phone home screens. He asked about the tab only;
changing the home-screen icon to match was an agent's choice, which he was
told about. `overrides/main.html` links all three with `?v=2`, because a
browser keeps a tab icon for days under an unchanged address: raise that
number in all three links when the icon changes.

Do not carry the pixel treatment further into the interface (no pixel fonts,
borders, or animations): the contrast between crisp typography and pixel art
is the point. The saucer's beam, described above, is not an exception to
that: it is part of the mark, and he asked for it.

### The Projects page

The Projects page lists projects in the order of `data/projects.yml`, and
that order is Johnny's. OpenShell Research was first and the rest ran
alphabetically until December 28, 2026, when he asked to "move data designer
to be the second project listed". So do not sort the file. The line under the
page's title is his wording too, from the same day: "Research, open-source
tools, and other stuff I've been building".

### The Selected Papers page

The Selected Papers page and the "Papers" link in the header are from
December 28, 2026. Johnny first asked: "Let's add a select papers tab in the
menu bar. With all my first-author papers listed". While that was being
built he changed three things. He gave the line under the title: "Some of my
publications over the years. See my Google Scholar for my full publication
list." He widened the list: "Let's change this to not only be first-author
papers. For example, the nemotron papers I am on would be good to highlight
here." And he asked for pictures: "It would be nice if there could be
thumbnails for each paper. could be a the best-looking plot from each
paper." Then, looking at the page with the six Nemotron papers each on a row
of its own, he asked to "find a way to bundle them so they don't take so
much space. the data designer paper should be on top", and, shown one bundle
of all six under 2026: "the grouping should be per-year". Last, "we should
add the astropy paper". An agent built the rest from that, and he has not
reviewed it:

- The list is seventeen papers in thirteen rows. Ten are the papers on his Google Scholar
  profile with his name first, checked against Crossref and arXiv; they agree
  with the "First-author publications" list on his 2020 site (in this
  repository's history) for the eight that were out by then. Six are the
  Nemotron papers, which arXiv lists under "NVIDIA" with his name among
  several hundred. One is the Astropy paper, which he asked for by name: the
  2018 one (AJ 156, 123), the only Astropy paper on his profile, where he is
  one of about 140 authors. It reads "The Astropy Collaboration (including
  Johnny Greco)" and stands last in 2018, after his three first-author
  papers of that year; that place is an agent's choice. The Nemotron papers
  were his example, not a limit: his other co-authored papers are on Google
  Scholar and are not here unless he names them. His thesis, conference abstracts, data catalogues, and software
  records are left out because they are not papers. Add a paper to
  `data/papers.yml` when he asks, or when he publishes a first-author or
  Nemotron paper.
- The Nemotron papers are bundled: one row for each year (`bundle` in
  `includes/cards.html`), with one picture, a heading, the authors, and a
  line for each paper that opens it. A bundle holds papers of one year and
  stands under that year, which is his rule; `load_papers` rejects a bundle
  that mixes years. So a Nemotron paper from a new year needs a new bundle
  entry, and its year's section. The heading, "Nemotron model papers", is
  an agent's wording, as is listing each paper by the part of its title
  before the colon (the whole title shows under the pointer): four of the
  six titles end in the same long phrase. Each bundle's picture is the
  figure of one of its papers, an agent's pick; the other four Nemotron
  thumbnails made earlier were deleted.
- A bundle's authors read "NVIDIA (including Johnny Greco)". The papers
  print no short author list to quote, and without his name the row would
  not say why it is on his page. The wording is an agent's. His name was
  checked in each paper's own contributor list and in its arXiv record.
- Within a year the page keeps the order of `data/papers.yml`, and the
  Data Designer paper is first in 2026 because he asked for it on top. Do
  not sort the file by date.
- The page's title is "Selected Papers", after "Selected Writing". The link
  in the header says "Papers": two words did not fit on a phone beside the
  saucer, the other two links, and the two buttons. Even so, the links close
  up and their text shrinks a little below 26rem (the rules above the
  reduced-motion block in `site.css`), so that the buttons keep their size.
  Measure the header from 320 to 430 pixels wide after adding or renaming a
  link.
- It is the last link in the header and in the footer, after Projects.
- The line under the title runs on one line in a desktop window. He said
  of it, wrapped onto two: "the subtitle seems like is it should fit on one
  line. Or at least it seems like there is wasted space on desktop with a
  normal-width window". So `.page-head p` may be 52rem wide, up from 36rem,
  on every index page: the Writing page's line had wrapped too. It fits
  one line down to a window about 900 pixels wide. Measure it again if the
  wording grows.
- The page's layout is a year beside its rows (`.timeline`, `.year`), which
  the Activity page had before it. A row
  (`paper` in `includes/cards.html`, `.row--paper` in `site.css`) is a
  thumbnail, where the paper appeared, its title in Newsreader, and its
  authors, which stay on a phone, where other rows drop their text. A
  paper's row is one link. A bundle's row is not a link, so it has none of
  a row's hover effects (`.row--bundle`); only its lines are links.
- Each thumbnail is a detail of one figure from that paper, as he asked,
  and not a generated cover: do not draw 8-bit covers for this page (a
  paper's row in the homepage's Recent list may have one). Which
  figure, and which part of it, were an agent's picks: the one that reads
  best at the size of a thumbnail, cut so that no label or legend is sliced.
  Swap one by changing the paper's `figure` line and running
  `tools/figure.py` (`--find` shows a paper's figures). Because they are the
  papers' real figures they do not share the covers' palette, and most are
  on white, in the dark theme too. That was left as it is.
- The small line that ends the page, "Each thumbnail is a detail from one of
  the paper's own figures.", is an agent's, and so is the decision to have
  one: the figures are other people's work as well as his, and the row links
  to the paper they come from. The arXiv copies of the Nemotron, Data
  Designer, and ArtPop papers are CC BY 4.0, and the Astropy paper's journal
  version is CC BY 3.0. The eight older ones are under
  arXiv's own non-exclusive licence, which does not itself grant reuse; all
  eight are papers he wrote as first author. He was told this and has not
  said more.
- A row opens the paper's arXiv page, which anyone can read, and falls back
  to the DOI for a paper with no arXiv copy. The journal is named in the
  row but not linked.
- Each paper shows its citation count. He asked "is it possible to have a
  live / auto-refreshed citation count next to each paper?" and, told that
  Google Scholar cannot be read by a program and that OpenAlex's counts
  differ from his profile's (lower for the astronomy papers, three to five
  times higher for the Nemotron ones), accepted OpenAlex. The counts are
  fetched when the site is built, not by a script in the page: the site
  keeps to two scripts, and nothing moves after a page appears. Where the
  count sits is an agent's choice: at the row's end above "arXiv" on a wide
  screen, under the authors on a narrow one (`.row__side`, `.cites`), and
  after the name on a bundle's line. A paper with no citations shows no
  count. The note that ends the page names OpenAlex and the day, because
  the numbers will not match the Google Scholar profile linked at the top.

### Scripts

Projects stay on the dedicated Projects page rather than the homepage. Avoid
reintroducing the earlier terminal aesthetic or a client runtime. Every page
runs two small scripts and no more: the inline theme toggle in
`overrides/main.html`, which follows the system colour scheme until the
visitor chooses one, and `docs/assets/search.js`, described under Search.
(The `speculationrules` block beside the toggle is a hint that lets a browser
start loading a page whose link is hovered; it runs nothing.) The
Writing page's category filter and the tabs inside posts are radio buttons
styled with CSS. A post may load one script of its own, named in its `script`
front matter, for an interactive figure it hosts: so far the trial explorer in
`docs/writing/confinement-problem-part-1.md` and the transcript viewer in
`docs/writing/leak-inside-the-sandbox.md`. Such a script stays in the post's
asset folder, uses no framework or third-party host, and the figure has to
degrade to a plain message without it. Data that is large is fetched when the
reader nears the figure, not with the page (the viewer's is 654 KB).

## Search

The stock Zensical theme had a search bar, and it went when the redesign
stopped using that theme. In December 2026 Johnny asked what had become of
it, which was read as wanting it back. That reading and everything about how
it works are choices he has not reviewed in detail.

The box in the header is a button that opens a `<dialog>`, both written in
`overrides/main.html`. `docs/assets/search.js` runs it: no library, loaded
with `defer` on every page. It fetches `search.json`, the index Zensical
writes on every build, when search is first opened or about to be (the
pointer or keyboard focus reaches the box). `/` and Cmd or Ctrl+K open it. A
query finds entries that hold every word typed, matched at the start of a
word ("shell" finds OpenShell; "rust" does not find "trust"). Without script
the box stays hidden, like the theme toggle.

The index has one entry for each page and one for each heading that has an
`id`. That decides how the listings are written:

- A self-hosted post is found through its own page and sections.
- A link to writing elsewhere, a project, and a paper have no page here. The
  heading of a link's card on the Writing page, of a project's card on the
  Projects page, and of a paper's row on the Selected Papers page gets an
  `id` from the `anchor` filter in `tools/feed.py`, so search finds it and
  leads to it there, where `:target` highlights it. A link is found by its
  title and description, and a paper by its title and by the authors the
  row prints. A bundle of papers is one entry,
  found by its heading and by the names of its papers; its id adds the year
  to the heading, since two bundles may share one. The index gives a
  heading only the text inside the element that holds it, which is why a
  bundle's list of papers is inside `.row__body`: outside it, the names
  were not indexed. Citation counts are left out of search: they change
  every week. `check_anchors` fails the build when two items on a
  page would share an id, or one would take an id the page already uses
  (a link titled "Earlier" would, on the Writing page).
- Each thing is found in one place, its own section. So every other listing
  of it carries `data-search-exclude` on the whole card: the cards and the
  Recent rows on the homepage, and a post's card on the Writing page, the
  featured one included. A link's card on the Writing page is the place a
  link is found, so only the lines around its title and description are
  marked: the category and date, and the site's name.
- Headings that only label a listing ("Recent", "Selected Writing",
  "Earlier", the years) are marked `data-search-exclude`, which drops the
  heading's own entry. The cards under it that have ids are still found.

`data-search-exclude` on any other element leaves its text out. The indexer
stops skipping at the first closing tag with the same name as the marked
element, so mark an element that holds none of its own kind: an `<a>`, a
`<p>`, a `<section>`, never a `<div>` with divs inside. That is why the
explorer and the transcript viewer have a `<section>` as their outermost
element. After changing a listing or adding a figure, read `site/search.json`
to see what a visitor can find.

## Loading and motion

These were measured or checked in a browser in December 2026. Keep them when
changing templates or styles.

- The homepage shows `docs/assets/me-320.jpg` (22 KB) and a post's byline
  `docs/assets/me-160.jpg` (9 KB), not `docs/assets/me.png` (184 KB), which is
  only the share image. Remake both copies if the photo changes;
  `DEVELOPMENT.md` has the commands.
- `assets/search.js` (14 KB, 5 KB compressed) is deferred, and the index
  (54 KB, 17 KB compressed) is not fetched until search is opened.
- The featured image and a post's cover load with `fetchpriority="high"`.
  Other thumbnails are lazy, except the homepage's six covers and the first
  three project cards and paper rows (`eager` in
  `includes/cards.html`).
- The theme script is in the head, before the stylesheet, and sets
  `data-theme` before first paint. Without script the toggle stays hidden.
- `site.css` declares stand-in fonts (`Inter Fallback`, `Newsreader Fallback`):
  local fonts resized to the web fonts' width, shown until those arrive, so
  that titles do not re-wrap and push the page down. Measure the numbers again
  if a font is replaced.
- Moving between pages is one cross-fade of the whole page, 0.2 seconds
  long, in CSS only (a cross-document view transition, `@view-transition` in
  `site.css`). Nothing in it moves, and no element has a
  `view-transition-name`. Do not add one. Until December 27, 2026 a post's
  cover shared a name with its thumbnails (`cover-<post file name>`), meant
  to make the thumbnail grow into the cover. The browser flies a named
  element between any two pages that both show it, so covers also crossed
  the screen between the homepage, the Writing page, and the Activity page
  (since retired),
  and flew in from thousands of pixels away on the way back from a post.
  Johnny's words: "When going back or clicking around the site, some images
  slide across the page into place. This is very much not what we want.
  everything must be smooth and seamless with every click." Taking the names
  off the covers is an agent's fix for that. Taking the header's name off
  too (`site-header`, which only kept covers from sliding over it) was an
  agent's choice. Reduced motion turns the transition off.
- Nothing should move after a page appears. The same day, every page was
  loaded on a slow connection with an empty cache and scrolled to its end:
  the browser recorded no layout shift above 0.0003 on any page but the
  walkthrough (below). Two things were fixed to get there. On the telescope
  post, the picture dropped 56 pixels when its script showed the toolbar
  above it; `comparison.css` now holds the toolbar's and the copy button's
  places wherever scripts run (`@media (scripting: enabled)`). So when a
  script reveals something, hold its space first. On the 404 page, the title
  fitted one line in the stand-in font and two in Newsreader; a `max-width`
  keeps it on two beside the picture. What is left is text re-wrapping by a
  line when a web font replaces its stand-in on a first visit over a slow
  connection (one outline entry and one line of the confinement walkthrough
  at 1300 pixels wide). That was left alone.
- A post's outline marks the section being read (CSS `scroll-target-group`,
  where supported) and folds into a disclosure on screens too narrow for the
  margin. The end of a post lists up to three other posts. `overrides/main.html`
  builds that list from the front matter Zensical passes to the template
  (`page.ancestors[0].children`), not from `tools/feed.py`, so it holds
  self-hosted posts only.
- Posts print without the site chrome (the print rules end `site.css`).
- The saucer's beam costs six small repaints on the way out and six on the
  way back. No animation runs before the pointer arrives, while it stays, or
  after it leaves. With the processor slowed six times, no frame took longer
  than 16.8 ms while the beam fired and retracted, on the homepage and on
  the confinement post (headless Chromium, December 2026). Do not give it a
  looping animation: that would run for as long as the pointer rests there.

Johnny asked in December 2026 for the site to run "buttery smooth", with no
bumpiness or lag in scrolling and clicking. Gemini 4 Neon made the changes
below and another agent checked and repaired them; he has not reviewed them
line by line. The timings are from headless Chromium slowed six times, not
from a phone or from Safari or Firefox, which nobody has tested.

- Changing theme is one cross-fade (a same-document view transition). While
  it runs, `<html>` carries `data-theme-switching`, and `site.css` uses that
  to switch off every element's own transition, so the browser fades one
  picture of the page. The script reads the two page colours from the
  `theme-color` tags in `overrides/main.html` instead of asking for a
  computed style, so those tags must repeat `--bg` for each theme: change
  them together.
- Reduced motion uses `transition: none`. It used to set a near-zero
  duration, which still starts a transition on every element: a theme change
  on the confinement post then blocked for 200 ms, and now takes about 40.
  Nothing on the site listens for `transitionend`.
- The trial explorer is built on the first frame, while the reader is still
  at the top of the post, so the page does not change height under them
  later. Arriving through a page transition, it waits for that to end, which
  keeps a long frame out of the fade. With a `#fragment` in the
  address, or when the reader comes back with Back, it is built at once:
  without that, a reader returning to a place below the explorer saw the
  wrong part of the page until it was built. The transcript viewer
  builds a transcript the first time its tab is chosen (about 1,900 elements
  at first instead of 7,700), which makes its first appearance about a
  quarter quicker and leaves switching between transcripts as it was.
- Both figures use CSS `contain`, so that work inside them does not reach
  the rest of the page. It moves their contents by up to a pixel against a
  build without it, so screenshots of them will not compare byte for byte.
  Do not put `position: fixed` inside them.
- In the explorer, the lock lens and the process strip move by `transform`.
  The lens is placed on whole device pixels so that it stays sharp, and the
  strip's axis is drawn by the track behind it so that it stays still. The
  memory bars still change `height`: scaling them left a pale line above
  each cap. Its caret blinks only while the figure is on screen.
- `content-visibility: auto` on the viewer's cards was tried and taken out.
  Switching transcripts got quicker (about 55 ms to 40), but the scroll
  length was wrong until every card had been drawn, by a fifth in one
  transcript and 2.3 times in another, so the scrollbar and the jump to the
  final answer could not be trusted.
