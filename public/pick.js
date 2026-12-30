// Buttons that each show one thing: the steps in the picture, and what you have.
// SPDX-License-Identifier: AGPL-3.0-or-later

const calm = matchMedia("(prefers-reduced-motion: reduce)");

for (const group of document.querySelectorAll("[data-picks]")) {
  const buttons = [...group.querySelectorAll("[data-pick]")];
  const parts = group.querySelectorAll("[data-for]");
  const scene = group.querySelector(".scene");
  buttons.forEach((button, n) => {
    button.onclick = () => {
      for (const b of buttons) b.setAttribute("aria-pressed", b === button);
      for (const p of parts) p.toggleAttribute("hidden", p.dataset.for !== button.dataset.pick);
      // On a phone the picture is wider than the screen: go to where something happens
      scene?.scrollTo({ left: ((scene.scrollWidth - scene.clientWidth) * n) / (buttons.length - 1), behavior: calm.matches ? "auto" : "smooth" });
    };
  });
}
