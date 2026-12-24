---
title: Can a coding agent simulate a globular cluster?
description: I gave Codex an image of Arp–Madore 1 (AM-1) and asked it to simulate the view through Rubin Observatory.
date: 2026-12-24
category: Musings
cover: { scene: telescope, seed: 1193 }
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
    <span class="am1-caption" aria-live="polite">Simulated AM-1 in Rubin’s g, r, and i bands.</span>
    <noscript>Enable JavaScript to drag the divider, or open the <a href="../assets/writing/am-1-rubin/reference.png">reference image</a> and <a href="../assets/writing/am-1-rubin/core.png">simulated core</a> separately.</noscript>
  </figcaption>
</figure>

Watch the bright star just to the right of AM-1 as you drag the divider. It barely moves. Codex matched 78 stars in the reference image to [Gaia](https://gaia.aip.de/metadata/gaiadr3/) to set the scale, then used Gaia and [Dark Energy Survey](https://datalab.noirlab.edu/data/dark-energy-survey) catalogs to rebuild the surrounding field.

Inside the cluster, the stars change places. Codex used [AM-1’s measured age, mass, metallicity, and size](https://arxiv.org/pdf/2611.10127) to draw a new population of 55,700 stars with [ArtPop Rust](https://github.com/johnnygreco/artpop-rust). It modeled atmospheric blurring, diffraction spikes, and detector noise, then tuned the colors to match the reference.

## Try it yourself

Attach the <a href="../assets/writing/am-1-rubin/reference.png" download="am-1-rubin.png">reference image</a> to a chat with your coding agent and give it this prompt.

<blockquote class="am1-prompt"><p>Run <code>uvx artpop-rust agent simulate 'AM-1 observed with Rubin'</code>. Use published measurements of AM-1 and Rubin’s instrument model to match the attached image as closely as possible.</p>
  <button type="button" hidden aria-live="polite">Copy prompt</button>
</blockquote>
