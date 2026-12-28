// The page behind the links in our emails. It asks before doing anything,
// because mail programs open links by themselves.
// SPDX-License-Identifier: AGPL-3.0-or-later
const said = document.querySelector("#said");
for (const b of document.querySelectorAll("button")) {
  b.addEventListener("click", async () => {
    said.textContent = "One moment.";
    try {
      const r = await fetch("/api/alerts/choose", { method: "POST", body: JSON.stringify({ token: location.hash.slice(1), choice: b.dataset.choice }) });
      said.textContent = await r.text();
      if (r.ok) document.querySelector("#choices").hidden = true;
    } catch {
      said.textContent = "The site can’t be reached. Check your connection and try again.";
    }
  });
}
