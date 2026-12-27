(() => {
  const figure = document.querySelector(".am1");
  const split = figure.querySelector(".am1-split");
  const slider = split.querySelector("input");
  const buttons = figure.querySelectorAll("[data-view]");
  const captions = {
    compare: "Drag the divider or use the arrow keys to compare the images.",
    simulation: "Simulated Rubin g, r, and i images combined in color. Each band represents 24 exposures of 30 seconds.",
    core: "AM-1’s simulated core at Rubin’s native scale of 0.2 arcseconds per pixel.",
  };

  function setView(view) {
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.view === view));
    }
    split.hidden = view !== "compare";
    figure.querySelector(".am1-simulation").hidden = view === "core";
    figure.querySelector(".am1-core").hidden = view !== "core";
    figure.querySelector(".am1-scale").textContent = view === "core" ? "2.67′ across" : "10.16′ across";
    figure.querySelector(".am1-caption").textContent = captions[view];
  }

  function moveDivider() {
    const position = slider.valueAsNumber;
    split.style.setProperty("--split", position + "%");
    split.querySelector(".am1-left").hidden = position < 30;
    split.querySelector(".am1-right").hidden = position > 70;
    slider.setAttribute("aria-valuetext", position + "% simulation, " + (100 - position) + "% reference");
  }

  slider.addEventListener("input", moveDivider);
  for (const button of buttons) {
    button.addEventListener("click", () => setView(button.dataset.view));
  }
  moveDivider();
  setView("compare");
  figure.querySelector(".am1-toolbar").hidden = false;

  const copy = document.querySelector(".am1-prompt button");
  if (!navigator.clipboard) {
    // comparison.css holds the button's place until it is shown: give it back.
    copy.remove();
    return;
  }
  copy.hidden = false;
  let reset;
  copy.addEventListener("click", async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(document.querySelector(".am1-prompt p").textContent);
      copy.textContent = "Copied!";
    } catch {
      copy.textContent = "Select the prompt to copy it";
    }
    reset = setTimeout(() => { copy.textContent = "Copy prompt"; }, 2500);
  });
})();
