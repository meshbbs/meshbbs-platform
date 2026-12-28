// A button on every block of commands.
// SPDX-License-Identifier: AGPL-3.0-or-later
for (const pre of navigator.clipboard ? document.querySelectorAll("pre") : []) {
  const text = pre.textContent.trim();
  const button = Object.assign(document.createElement("button"), { type: "button", textContent: "Copy" });
  button.onclick = async () => {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
    setTimeout(() => (button.textContent = "Copy"), 1500);
  };
  const box = Object.assign(document.createElement("div"), { className: "code" });
  pre.replaceWith(box);
  box.append(pre, button);
}
