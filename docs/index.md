---
title: Johnny Greco
description: Johnny Greco — AI researcher and builder, working on AI safety and security.
layout: wide
---

{% import "cards.html" as cards %}

<section class="hero">
  <p class="hero__who"><img class="hero__avatar" src="assets/me-320.jpg" alt="" width="320" height="320" decoding="async">Johnny Greco</p>
  <h1 class="hero__title">AI researcher and builder.</h1>
  <p class="hero__subtitle">Working on AI safety and security.</p>
  <ul class="hero__links" aria-label="Find Johnny elsewhere" data-search-exclude>
  {% for item in social %}
    <li><a href="{{ item.link }}"{% if item.link.startswith("http") %} target="_blank" rel="noopener noreferrer"{% endif %}>{{ item.name }}</a></li>
  {% endfor %}
  </ul>
</section>

<section class="section section--first" aria-label="Latest post">
  {{ cards.feature(activity[0]) }}
</section>

<section class="section" aria-labelledby="recent">
  <div class="section__head">
    <h2 class="section__label" id="recent" data-search-exclude>Recent</h2>
    <a class="text-link" href="activity/">All activity <span class="arrow" aria-hidden="true">→</span></a>
  </div>
  <div class="grid">
  {% for item in activity[1:7] %}
    {{ cards.card(item) }}
  {% endfor %}
  </div>
</section>
