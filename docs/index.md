---
title: Johnny Greco
description: Johnny Greco — Building and securing AI agents. Head of OpenShell Research at NVIDIA.
layout: wide
---

{% import "cards.html" as cards %}

{#- Each piece is listed once: what Selected Writing shows is left out of
    Recent activity. -#}
{% set recent = activity | reject("in", selected) | list %}
<div class="intro">
<section class="hero">
  <h1 class="hero__who"><img class="hero__avatar" src="assets/me-320.jpg" alt="" width="320" height="320" decoding="async">Johnny Greco</h1>
  <p class="hero__role">
    <span>Head of OpenShell Research</span>
    <span class="hero__org"><span class="hero__at">@</span> <svg class="hero__logo" viewBox="0 4.063 24 15.874" aria-hidden="true" focusable="false"><path d="M8.948 8.798v-1.43a6.7 6.7 0 0 1 .424-.018c3.922-.124 6.493 3.374 6.493 3.374s-2.774 3.851-5.75 3.851c-.398 0-.787-.062-1.158-.185v-4.346c1.528.185 1.837.857 2.747 2.385l2.04-1.714s-1.492-1.952-4-1.952a6.016 6.016 0 0 0-.796.035m0-4.735v2.138l.424-.027c5.45-.185 9.01 4.47 9.01 4.47s-4.08 4.964-8.33 4.964c-.37 0-.733-.035-1.095-.097v1.325c.3.035.61.062.91.062 3.957 0 6.82-2.023 9.593-4.408.459.371 2.34 1.263 2.73 1.652-2.633 2.208-8.772 3.984-12.253 3.984-.335 0-.653-.018-.971-.053v1.864H24V4.063zm0 10.326v1.131c-3.657-.654-4.673-4.46-4.673-4.46s1.758-1.944 4.673-2.262v1.237H8.94c-1.528-.186-2.73 1.245-2.73 1.245s.68 2.412 2.739 3.11M2.456 10.9s2.164-3.197 6.5-3.533V6.201C4.153 6.59 0 10.653 0 10.653s2.35 6.802 8.948 7.42v-1.237c-4.84-.6-6.492-5.936-6.492-5.936z"/></svg> NVIDIA</span>
  </p>
  <p class="hero__bio prose" id="about">I’m an applied research scientist working on building and securing AI agents. Previously my research focused on synthetic data generation and adversarial machine learning. In a past life, I was an astrophysicist searching for and simulating the most diffuse galaxies in the universe.</p>
  <ul class="hero__links" aria-label="Find Johnny elsewhere" data-search-exclude>
  {% for item in social %}
    <li><a href="{{ item.link }}"{% if item.label is defined %} aria-label="{{ item.label | e }}"{% endif %}{% if item.link.startswith("http") %} target="_blank" rel="noopener noreferrer"{% endif %}>{{ item.name }}</a></li>
  {% endfor %}
  </ul>
</section>
<section class="rail" aria-labelledby="recent">
  <div class="section__head">
    <h2 class="section__label" id="recent" data-search-exclude>Recent activity</h2>
    <a class="text-link" href="activity/">All activity <span class="arrow" aria-hidden="true">→</span></a>
  </div>
  <div class="rail__list">
  {% for item in recent[:3] %}
    {{ cards.brief(item) }}
  {% endfor %}
  </div>
</section>
<section class="picks" aria-labelledby="selected">
  <div class="section__head">
    <h2 class="section__label" id="selected" data-search-exclude>Selected Writing</h2>
    <a class="text-link" href="writing/">All writing <span class="arrow" aria-hidden="true">→</span></a>
  </div>
  <div class="grid grid--selected">
  {% for item in selected %}
    {{ cards.selected(item) }}
  {% endfor %}
  </div>
</section>
</div>
