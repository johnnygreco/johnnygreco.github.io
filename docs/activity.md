---
title: Activity
description: Recent writing and projects from Johnny Greco.
layout: wide
---

{% import "cards.html" as cards %}
{% set years = [] %}
{% for item in activity %}
  {% set year = item.date.split(", ")[-1] %}
  {% if year not in years %}{% set _ = years.append(year) %}{% endif %}
{% endfor %}

<header class="page-head">
  <h1>Activity</h1>
  <p>Recent writing and things I’m building.</p>
</header>

<div class="timeline">
{% set shown = namespace(count=0) %}
{% for year in years %}
  <section class="year" aria-labelledby="y{{ year }}">
    {#- Search has an entry for each link listed below, not for the year. -#}
    <h2 class="year__label" id="y{{ year }}" data-search-exclude>{{ year }}</h2>
    <div class="rows">
    {% for item in activity if item.date.endswith(year) %}
      {% set shown.count = shown.count + 1 %}
      {{ cards.row(item, eager=shown.count <= 3) }}
    {% endfor %}
    </div>
  </section>
{% endfor %}
</div>
