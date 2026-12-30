// The strip on the page of numbers, played once, when somebody can see it.
// SPDX-License-Identifier: AGPL-3.0-or-later

const strip = document.querySelector("#strip");
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  new IntersectionObserver((seen, me) => {
    if (!seen.some((s) => s.isIntersecting)) return;
    me.disconnect();
    strip.classList.add("run");
  }, { threshold: 0.2 }).observe(strip);
}
