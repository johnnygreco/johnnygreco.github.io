---
title: My agents helped me melt the evil wizard from Big
description: We built a playable version of the text-adventure computer game from Big (1988). Written in Blood 🩸.
date: 2026-12-29
category: Side Quests
cover: { scene: cavern }
show_cover: false
stylesheet: assets/writing/cavern-of-the-evil-wizard/post.css
---

<figure class="wide" data-search-exclude>
  <video controls playsinline preload="none" poster="../../assets/writing/cavern-of-the-evil-wizard/poster.jpg" width="1920" height="1080" aria-label="Trailer for The Cavern of the Evil Wizard">
    <source src="../assets/writing/cavern-of-the-evil-wizard/trailer.mp4" type="video/mp4">
    <a href="../assets/writing/cavern-of-the-evil-wizard/trailer.mp4">Watch the trailer</a>
  </video>
  <figcaption>The trailer. One minute, best with sound.</figcaption>
</figure>

Growing up, I always wanted to play the TUI game that Josh plays in the movie *Big*. You only see a few moments of it: an evil wizard, a cavern of ice, and a cursor waiting for Josh to type how he wants to melt the wizard.

I tried to create this game back when Claude Code first became popular, but the models weren’t quite ready. The landscape looks very different today, with GPT-6.3 Astra and Claude Opus 5.6, so I figured it was a good time to try again. And, yeah... my mind was blown (though I should have seen it coming).

I used Opus 5.6 as the main driver, with Astra and Gemini 4 Neon as reviewers. With these models, making the text-adventure game as it appeared in the movie was child’s play. To make it more challenging, I suggested letting the player switch seamlessly between the terminal and a modern first-person puzzle game, in any scene. The results were amazing! It definitely took some handholding to get the style and gameplay where I wanted them, but the agents went way harder out of the box than I was expecting.

To make this even more fun, the game is written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly, so it runs right in your browser. The wizard and his cavern were modeled in code with [Bloodshot](https://github.com/anomalyco/bloodshot), a film studio that is itself written in Blood. It also shot the short films that play at the game’s big moments.

The code is open source and [on GitHub](https://github.com/johnnygreco/the-cavern). If you [play it](https://johnnygreco.dev/cavern/), watch out for the lift.

<div class="link-card link-card--banner">
  <span class="link-card__media">
    <picture>
      <source srcset="../../assets/writing/cavern-of-the-evil-wizard/banner.png" media="(prefers-reduced-motion: reduce)">
      <img src="../assets/writing/cavern-of-the-evil-wizard/banner.gif" alt="Type O Games presents The Cavern of the Evil Wizard: a text adventure, written in Blood." width="1920" height="800" loading="lazy">
    </picture>
  </span>
  <a href="https://johnnygreco.dev/cavern/">Play in your browser <span class="arrow" aria-hidden="true">→</span></a>
</div>
