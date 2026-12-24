---
title: Can GPT-6.3 Astra simulate a globular cluster?
description: I gave it an image of Arp–Madore 1 and asked for the view through Rubin Observatory.
date: 2026-12-24
category: Musings
cover: { scene: telescope, seed: 1193 }
show_cover: false
stylesheet: assets/writing/am-1-rubin/comparison.css
script: assets/writing/am-1-rubin/comparison.js
---

<blockquote class="am1-prompt"><p>Run <code>uvx artpop-rust agent simulate 'Arp–Madore 1 (AM-1) observed with Rubin'</code>. Use published measurements of AM-1 and Rubin’s instrument model to match the attached image as closely as possible.</p>
  <div class="am1-actions" data-search-exclude>
    <button type="button" hidden aria-live="polite">Copy prompt</button>
    <a href="../assets/writing/am-1-rubin/reference.png" download="am-1-rubin.png">Download reference image</a>
  </div>
</blockquote>

Shany Danieli and I built [ArtPop](https://arxiv.org/abs/2109.13943), a Python package that simulates images of galaxies and star clusters one star at a time. My Rust port, [`artpop-rust`](https://github.com/johnnygreco/artpop-rust), includes the `agent simulate` command to guide a coding agent through a simulation.

## What Astra did

<ul class="am1-steps" role="list">
  <li><span aria-hidden="true">🔭</span> Looked up <a href="https://arxiv.org/abs/2611.10127">AM-1’s age, mass, size, metallicity, and distance</a>.</li>
  <li><span aria-hidden="true">⭐</span> Simulated <strong>55,700 cluster stars</strong> using <a href="https://mist.science/">MIST</a> stellar evolution models.</li>
  <li><span aria-hidden="true">🌌</span> Aligned the field using 78 <a href="https://gaia.aip.de/metadata/gaiadr3/">Gaia</a> stars and added background galaxies from the <a href="https://datalab.noirlab.edu/data/dark-energy-survey">Dark Energy Survey</a>.</li>
  <li><span aria-hidden="true">📷</span> Simulated Rubin’s <em>g</em>, <em>r</em>, and <em>i</em> images with atmospheric blur, diffraction spikes, and detector noise.</li>
  <li><span aria-hidden="true">🎨</span> Tuned the color balance and the halos around bright stars to match the reference.</li>
</ul>

## Which stars stay put?

Drag the divider across the bright blue star just to the right of AM-1. Its diffraction spikes change, but its center barely moves. Now sweep back across the cluster.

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

AM-1 keeps its shape even as individual stars seem to jump around. Astra used catalog positions for the surrounding stars. For the cluster itself, ArtPop drew positions at random from a model of AM-1’s density profile.

One bright white star near the center stays put, too. Select **Core** and look just above and left of center. It looks like a cluster member, but [its Gaia parallax](https://vizier.cfa.harvard.edu/viz-bin/VizieR-4?-source=I/355/gaiadr3&Source=4829785802044557312&-out=Source,RA_ICRS,DE_ICRS,Gmag,Plx,e_Plx) puts it about 5,200 light-years away. AM-1 is nearly 390,000 light-years away.
