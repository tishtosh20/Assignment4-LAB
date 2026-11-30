/** Shared hide/reopen controls. Hiding a panel never leaves the shared session. */
export function addPanelControls(
  panel: HTMLElement,
  title: HTMLElement,
  label: string,
  side: "left" | "right",
) {
  panel.classList.add("moon-panel");
  const header = document.createElement("div");
  header.className = "panel-titlebar";
  const moon = document.createElement("span");
  moon.className = "pixel-moon";
  moon.setAttribute("aria-hidden", "true");
  title.classList.add("panel-heading");

  const close = document.createElement("button");
  close.type = "button";
  close.className = "panel-close";
  close.textContent = "×";
  close.setAttribute("aria-label", `Hide ${label.toLowerCase()} panel`);
  close.title = `Hide ${label.toLowerCase()} panel`;

  const reopen = document.createElement("button");
  reopen.type = "button";
  reopen.className = `panel-reopen panel-reopen-${side}`;
  reopen.textContent = `☾ ${label}`;
  reopen.setAttribute("aria-label", `Show ${label.toLowerCase()} panel`);
  reopen.setAttribute("aria-controls", panel.id);
  reopen.setAttribute("aria-expanded", "true");
  reopen.hidden = true;

  function hide() {
    panel.hidden = true;
    reopen.hidden = false;
    reopen.setAttribute("aria-expanded", "false");
    reopen.focus();
  }
  close.addEventListener("click", hide);
  reopen.addEventListener("click", () => {
    panel.hidden = false;
    reopen.hidden = true;
    reopen.setAttribute("aria-expanded", "true");
    close.focus();
  });
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      hide();
    }
  });
  header.append(moon, title, close);
  panel.prepend(header);
  document.body.append(reopen);
}
