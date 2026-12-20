---
title: Writing
description: Writing by Johnny Greco on safe autonomous agents, synthetic data, and research engineering, published here and elsewhere.
layout: wide
---

{% import "cards.html" as cards %}

<div class="writing">

<header class="page-head">
  <h1>Writing</h1>
  <p>Notes, essays, and technical writing published here and around the web.</p>
</header>

{% if not writing %}
<p class="empty">Nothing here yet.</p>
{% else %}

{#- The radio buttons drive the filter with CSS alone; overrides/main.html
    writes one rule per category into the page head. -#}
{% if categories | length > 1 %}
<fieldset class="filter" data-search-exclude>
  <legend>Filter writing by category</legend>
  <label><input type="radio" name="category" id="filter-all" checked>All</label>
  {% for category in categories %}
  <label><input type="radio" name="category" id="filter-{{ category.slug }}">{{ category.name }}</label>
  {% endfor %}
</fieldset>
{% endif %}

<div class="writing__list">
{{ cards.feature(writing[0], "../", label="category") }}
{% if writing | length > 1 %}
<section aria-labelledby="earlier">
  <div class="section__head">
    <h2 class="section__label" id="earlier" data-search-exclude>Earlier</h2>
  </div>
  <div class="grid">
  {% for item in writing[1:] %}
    {{ cards.card(item, "../", label="category") }}
  {% endfor %}
  </div>
</section>
{% endif %}
</div>

{% endif %}

</div>
