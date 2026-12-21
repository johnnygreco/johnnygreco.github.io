/*
 * Search: the box in the header.
 *
 * The build writes search.json, with one entry for each page and for each
 * heading in it that has an id. This script fetches that file the first time
 * the box is opened and ranks its entries against what is typed. It uses no
 * library, and nothing typed leaves the page.
 *
 * The markup is in overrides/main.html and the styles are in
 * docs/stylesheets/site.css. What the index holds is decided where the pages
 * are written: see the note on search in includes/cards.html.
 */
(() => {
  // This file is assets/search.js, so the site's root is one folder up.
  const site = new URL("../", document.currentScript.src);
  const dialog = document.getElementById("site-search");
  const opener = document.querySelector(".search-open");
  if (!dialog || !opener) return;
  if (typeof dialog.showModal !== "function") {
    opener.hidden = true;
    return;
  }
  const form = dialog.querySelector(".search__form");
  const input = dialog.querySelector(".search__input");
  const status = dialog.querySelector(".search__status");
  const list = dialog.querySelector(".search__results");

  const LIMIT = 30; // results shown
  const PER_PAGE = 4; // of which, from any one page
  const SNIPPET = 170; // characters of text under a result

  // Lower case, with typographic quotes and dashes as the keys that type
  // them. One character stays one character, so that a match found in the
  // folded text is at the same place in the original.
  const fold = (text) =>
    text
      .toLowerCase()
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, "-");
  const wordPattern = /[\p{L}\p{N}]/u;
  const isWord = (text, index) => {
    const code = text.charCodeAt(index);
    if (code < 128) return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
    return wordPattern.test(text[index]);
  };
  const isLower = (text, index) => {
    const code = text.charCodeAt(index);
    if (code < 128) return code >= 97 && code <= 122;
    const ch = text[index];
    return ch !== ch.toUpperCase();
  };
  const isUpper = (text, index) => {
    const code = text.charCodeAt(index);
    if (code < 128) return code >= 65 && code <= 90;
    const ch = text[index];
    return ch !== ch.toLowerCase() && ch === ch.toUpperCase();
  };

  // A piece of an entry, as written and folded. Matches are looked for in the
  // folded text and judged against the original.
  const both = (text) => {
    const folded = fold(text);
    return { text, folded: folded.length === text.length ? folded : text.toLowerCase() };
  };

  // True when `at` begins a word in `text`: after anything that is not a letter
  // or a digit, or at a capital inside a name ("shell" finds OpenShell; "rust"
  // does not find "trust").
  function isStart(text, at) {
    if (at === 0) return true;
    return !isWord(text, at - 1) || (isLower(text, at - 1) && at < text.length && isUpper(text, at));
  }

  // Where each word of the piece that begins with the term begins.
  function starts(piece, term) {
    const found = [];
    const { text, folded } = piece;
    let at = -1;
    while ((at = folded.indexOf(term, at + 1)) !== -1) {
      if (isStart(text, at)) found.push(at);
    }
    return found;
  }

  // An entry's title and text are escaped, with a few tags left in the text.
  const plain = (html) =>
    html
      .replace(/<\/?[a-z]+>/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();

  function prepare({ items }) {
    const pages = new Map();
    for (const item of items) {
      if (!item.location.includes("#")) pages.set(item.location, plain(item.title));
    }
    const entries = [];
    for (const item of items) {
      const [page, hash] = item.location.split("#");
      const title = plain(item.title);
      if (!title) continue;
      // Where the entry sits: the pages above it, and its own page for a
      // heading inside one.
      const folders = page.split("/").filter(Boolean);
      const depth = hash ? folders.length : folders.length - 1;
      const trail = [];
      for (let i = 1; i <= depth; i++) {
        const name = pages.get(`${folders.slice(0, i).join("/")}/`);
        if (name) trail.push(name);
      }
      entries.push({
        url: new URL(item.location, site).href,
        page,
        top: !hash,
        title: both(title),
        text: both(plain(item.text)),
        where: both(trail.join(" › ")),
      });
    }
    return entries;
  }

  let index = null;
  let resolved = null;
  function load() {
    index ||= fetch(new URL("search.json", site))
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data) => (resolved = prepare(data)))
      .catch((error) => {
        index = null; // so that opening the box again tries again
        throw error;
      });
    return index;
  }

  // How well a term matches a piece: 0 not at all, 2 the start of a word,
  // 3 a whole word. Stops early once the best strength (and count cap, if any)
  // is reached so common prefixes do not scan the rest of a long section.
  function matchPiece(piece, term, countCap = 0) {
    const { text, folded } = piece;
    const len = term.length;
    const end = folded.length;
    let best = 0;
    let count = 0;
    let first = -1;
    let at = -1;
    while ((at = folded.indexOf(term, at + 1)) !== -1) {
      if (!isStart(text, at)) continue;
      if (first === -1) first = at;
      count++;
      const after = at + len;
      if (best < 3) best = after >= end || !isWord(folded, after) ? 3 : 2;
      if (best === 3 && count >= countCap) break;
    }
    return { best, count, first };
  }

  // Every term has to be somewhere in the entry. The title counts for most,
  // and text that comes back to a term counts for more than text that
  // mentions it once.
  function score(entry, terms, phrase) {
    let total = 0;
    let first = -1;
    for (const term of terms) {
      const title = matchPiece(entry.title, term).best;
      const inText = matchPiece(entry.text, term, 5);
      const where = matchPiece(entry.where, term).best;
      if (!title && !inText.best && !where) return null;
      if (inText.first !== -1 && (first === -1 || inText.first < first)) first = inText.first;
      total += title * 8 + inText.best * 2 + Math.min(inText.count, 5) + where;
    }
    if (entry.title.folded === phrase) total += 24;
    else if (terms.length > 1 && entry.title.folded.includes(phrase)) total += 12;
    if (terms.length > 1 && entry.text.folded.includes(phrase)) total += 4;
    if (entry.top) total += 3;
    return { value: total, first };
  }

  function search(entries, query) {
    const phrase = fold(query).trim().replace(/\s+/g, " ");
    const terms = [...new Set(phrase.split(" ").filter(Boolean))];
    if (!terms.length) return { terms, results: [], total: 0 };
    const ranked = [];
    for (let order = 0; order < entries.length; order++) {
      const entry = entries[order];
      const hit = score(entry, terms, phrase);
      if (hit) ranked.push({ entry, order, value: hit.value, first: hit.first });
    }
    ranked.sort((a, b) => b.value - a.value || a.order - b.order);
    const perPage = new Map();
    const results = [];
    for (const match of ranked) {
      const count = perPage.get(match.entry.page) || 0;
      if (count >= PER_PAGE) continue;
      perPage.set(match.entry.page, count + 1);
      results.push(match);
      if (results.length === LIMIT) break;
    }
    return { terms, results, total: ranked.length };
  }

  // The stretch of an entry's text around the first place a term appears.
  function snippet(entry, first) {
    const { text } = entry.text;
    if (text.length <= SNIPPET) return text;
    let start = Math.max(0, first - 50);
    if (start > 0) {
      const space = text.indexOf(" ", start);
      start = space !== -1 && space < first ? space + 1 : start;
    }
    let end = Math.min(text.length, start + SNIPPET);
    if (end < text.length) {
      const space = text.lastIndexOf(" ", end);
      if (space > start + SNIPPET / 2) end = space;
    }
    return `${start > 0 ? "… " : ""}${text.slice(start, end)}${end < text.length ? " …" : ""}`;
  }

  // Text with the terms marked, built from text nodes: nothing is parsed as HTML.
  function marked(text, terms) {
    const fragment = document.createDocumentFragment();
    const piece = both(text);
    const spans = [];
    for (const term of terms) {
      for (const at of starts(piece, term)) spans.push([at, at + term.length]);
    }
    spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let position = 0;
    for (const [from, to] of spans) {
      if (from < position) continue;
      fragment.append(text.slice(position, from));
      const mark = document.createElement("mark");
      mark.textContent = text.slice(from, to);
      fragment.append(mark);
      position = to;
    }
    fragment.append(text.slice(position));
    return fragment;
  }

  function part(className, content) {
    const node = document.createElement("span");
    node.className = className;
    node.append(content);
    return node;
  }

  function show(entries) {
    const query = input.value;
    const { terms, results, total } = search(entries, query);
    if (!terms.length) {
      if (list.childElementCount) list.replaceChildren();
      status.textContent = "";
      return;
    }
    if (!results.length) {
      if (list.childElementCount) list.replaceChildren();
      status.textContent = `No results for “${query.trim()}”.`;
      return;
    }
    status.textContent =
      total === 1 ? "1 result" : total > results.length ? `${results.length} of ${total} results` : `${total} results`;
    const fragment = document.createDocumentFragment();
    results.forEach(({ entry, first }, position) => {
      const link = document.createElement("a");
      link.className = "search__result";
      link.href = entry.url;
      // Enter in the field opens the first result.
      if (position === 0) link.dataset.active = "";
      link.append(part("search__where", entry.where.text || "Page"));
      link.append(part("search__title", marked(entry.title.text, terms)));
      const text = snippet(entry, first);
      if (text) link.append(part("search__text", marked(text, terms)));
      const item = document.createElement("li");
      item.append(link);
      fragment.append(item);
    });
    list.replaceChildren(fragment);
    if (list.scrollTop !== 0) list.scrollTop = 0;
  }

  let latest = 0;
  function update() {
    const turn = ++latest;
    if (!input.value.trim()) {
      if (list.childElementCount) list.replaceChildren();
      status.textContent = "";
      if (!index) return;
    } else if (!resolved) {
      status.textContent = "Searching…";
    }
    if (resolved) {
      show(resolved);
      return;
    }
    load().then(
      (entries) => {
        if (turn === latest) show(entries);
      },
      (error) => {
        if (turn !== latest) return;
        list.replaceChildren();
        status.textContent = "Search could not load. Close this and try again.";
        console.error("Search:", error);
      },
    );
  }

  function open() {
    if (dialog.open) return;
    dialog.showModal();
    input.focus();
    input.select();
    update();
  }

  opener.addEventListener("click", open);
  // Start fetching the index as the pointer or the focus reaches the box.
  const warm = () => load().catch(() => {});
  opener.addEventListener("pointerenter", warm, { once: true });
  opener.addEventListener("focus", warm, { once: true });

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    const typing = event.target.closest?.("input, textarea, select, [contenteditable], [role='slider']");
    const slash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !typing;
    const command = event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
    if (!slash && !command) return;
    if (dialog.open) {
      if (command) {
        event.preventDefault();
        dialog.close();
      }
      return;
    }
    // Another dialog on the page (a figure's, say) keeps the keys.
    if (document.querySelector("dialog[open]")) return;
    event.preventDefault();
    open();
  });

  input.addEventListener("input", update);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    list.querySelector(".search__result")?.click();
  });
  dialog.querySelector(".search__close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    // A click on the dialog itself is a click on the backdrop around it.
    if (event.target === dialog) dialog.close();
    // A result on the page being read only moves the page, so close up.
    else if (event.target.closest(".search__result")) dialog.close();
  });

  // The arrow keys move between the field and the results.
  dialog.addEventListener("keydown", (event) => {
    const links = [...list.querySelectorAll(".search__result")];
    const at = links.indexOf(document.activeElement);
    if (event.key === "Escape") {
      // The browser closes a dialog on Escape itself; this covers one that does not.
      event.preventDefault();
      dialog.close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!links.length) return;
      event.preventDefault();
      const next = at + (event.key === "ArrowDown" ? 1 : -1);
      if (next < 0) input.focus();
      else links[Math.min(next, links.length - 1)].focus();
    } else if (at !== -1 && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key.length === 1 || event.key === "Backspace")) {
      // Typing while a result has the focus goes on in the field.
      if (event.key !== " ") input.focus();
    }
  });
})();
