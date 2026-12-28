---
title: Projects
description: Selected projects from Johnny Greco.
layout: wide
---

{% import "cards.html" as cards %}

<header class="page-head">
  <h1>Projects</h1>
  <p>Research, open-source tools, and other stuff I’ve been building.</p>
</header>

<section class="section section--first" aria-label="All projects">
  <div class="grid">
  {% for item in projects %}
    {{ cards.project(item, "../", eager=loop.index <= 3) }}
  {% endfor %}
  </div>
</section>
