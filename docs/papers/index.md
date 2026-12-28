---
title: Selected Papers
description: Selected papers by Johnny Greco.
layout: wide
---

{% import "cards.html" as cards %}
{% set years = [] %}
{% for item in papers %}
  {% if item.year not in years %}{% set _ = years.append(item.year) %}{% endif %}
{% endfor %}

<header class="page-head">
  <h1>Selected Papers</h1>
  <p>Some of my publications over the years. See my <a href="{{ config.extra.social | selectattr('name', 'equalto', 'Google Scholar') | map(attribute='link') | first }}" target="_blank" rel="noopener noreferrer">Google Scholar</a> for my full publication list.</p>
</header>

<div class="timeline">
{% set shown = namespace(count=0) %}
{% for year in years %}
  <section class="year" aria-labelledby="y{{ year }}">
    {#- Search has an entry for each paper or bundle listed below, not for the year. -#}
    <h2 class="year__label" id="y{{ year }}" data-search-exclude>{{ year }}</h2>
    <div class="rows">
    {% for item in papers if item.year == year %}
      {% set shown.count = shown.count + 1 %}
      {% if "papers" in item %}{{ cards.bundle(item, "../", eager=shown.count <= 3) }}{% else %}{{ cards.paper(item, "../", eager=shown.count <= 3) }}{% endif %}
    {% endfor %}
    </div>
  </section>
{% endfor %}
</div>

<p class="page-note">Each thumbnail is a detail from one of the paper’s own figures.{% if citations.updated %} Citation counts are from <a href="https://openalex.org/" target="_blank" rel="noopener noreferrer">{{ citations.source | e }}</a>, as of {{ citations.updated }}.{% endif %}</p>
