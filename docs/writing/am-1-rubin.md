---
title: How to give your AI agent a virtual telescope
description: I gave GPT-6.3 Astra one prompt and a reference image. In under ten minutes, it simulated an entire patch of sky as Rubin Observatory would see it.
date: 2026-12-24
category: Side Quests
cover: { scene: rubin, seed: 1193 }
show_cover: false
stylesheet: assets/writing/am-1-rubin/comparison.css
script: assets/writing/am-1-rubin/comparison.js
---

<figure class="am1" data-search-exclude>
  <div class="am1-toolbar" hidden>
    <div class="am1-views" role="group" aria-label="View of Arp–Madore 1">
      <button type="button" data-view="compare" aria-pressed="true">Compare</button>
      <button type="button" data-view="simulation" aria-pressed="false">Simulation</button>
      <button type="button" data-view="core" aria-pressed="false">Core</button>
    </div>
    <span class="am1-scale">10.16′ across</span>
  </div>
  <div class="am1-sky">
    <img class="am1-simulation" src="../assets/writing/am-1-rubin/simulation.png" alt="Simulated AM-1, a round swarm of stars in the center of a field of foreground stars and faint galaxies." width="800" height="800" fetchpriority="high">
    <img class="am1-core" src="../assets/writing/am-1-rubin/core.png" alt="The central 160 arcseconds of the simulation, showing individual stars in AM-1’s crowded core." width="800" height="800" loading="lazy" hidden>
    <div class="am1-split" hidden>
      <img class="am1-reference" src="../assets/writing/am-1-rubin/reference.png" alt="Reference image of AM-1 aligned with the simulated field." width="800" height="800">
      <input type="range" min="0" max="100" value="50" aria-label="Percentage of the simulation visible on the left">
      <span class="am1-divider" aria-hidden="true"><span>‹ ›</span></span>
      <span class="am1-label am1-left">Simulation</span>
      <span class="am1-label am1-right">Reference</span>
    </div>
  </div>
  <figcaption>
    <span class="am1-caption" aria-live="polite">Simulated view of Arp–Madore 1 through three of Rubin’s filters.</span>
    <noscript>Enable JavaScript to drag the divider, or open the <a href="../assets/writing/am-1-rubin/reference.png">reference image</a> and <a href="../assets/writing/am-1-rubin/core.png">simulated core</a> separately.</noscript>
  </figcaption>
</figure>

**No generative AI model drew this image.** Astra used [`artpop-rust`](https://github.com/johnnygreco/artpop-rust) to simulate everything you see, from the globular cluster Arp–Madore 1 (AM-1) to the two tiny galaxies that look like orange smudges near the top.

`artpop-rust` is a Rust port of [ArtPop](https://arxiv.org/abs/2109.13943), the Python package Shany Danieli and I built (by hand 😱) to simulate dwarf galaxies and star clusters one star at a time. We never imagined that just a few years later, an AI agent would be one of our users!

Try it yourself. Attach the reference image to a chat with your coding agent and paste this prompt.

<blockquote class="am1-prompt"><p>Run <code>uvx artpop-rust agent simulate 'Arp–Madore 1 (AM-1) observed with Rubin'</code>. Make it look as close to the attached image as possible, with real physics and astrophysics motivating your choices.</p>
  <div class="am1-actions" data-search-exclude>
    <button type="button" hidden aria-live="polite">Copy prompt</button>
    <a href="../assets/writing/am-1-rubin/reference.png" download="am-1-rubin.png">Download reference image</a>
  </div>
</blockquote>

## What Astra did

<ul class="am1-steps" role="list">
  <li><span aria-hidden="true">🔭</span> Looked up <a href="https://arxiv.org/abs/2611.10127">AM-1’s age, mass, size, metallicity, and distance</a>.</li>
  <li><span aria-hidden="true">⭐</span> Simulated <strong>55,700 cluster stars</strong> using <a href="https://mist.science/">MIST</a> stellar evolution models.</li>
  <li><span aria-hidden="true">🌌</span> Added foreground stars and thousands of background galaxies using <a href="https://gaia.aip.de/metadata/gaiadr3/">Gaia</a> and <a href="https://datalab.noirlab.edu/data/dark-energy-survey">Dark Energy Survey</a> data.</li>
  <li><span aria-hidden="true">📷</span> Modeled Earth’s atmosphere, Rubin’s optics, and detector noise.</li>
  <li><span aria-hidden="true">🎨</span> Tuned the colors and the halos around bright stars.</li>
  <li><span aria-hidden="true">🔁</span> Reran the simulation without the reference image and got the same result, pixel for pixel.</li>
</ul>

Watch the cluster as you drag the divider. The surrounding stars and galaxies line up because Astra used their catalog positions. AM-1 keeps its shape, but the stars inside it shuffle around. ArtPop drew a fresh population of stars from the cluster’s measured properties.
