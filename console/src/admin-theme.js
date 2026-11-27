// Use the host admin's actual design tokens and locally hosted font faces.
// Both documents are same-origin; no credentials or messages cross origins.
export function mountAdminTheme() {
  const root = document.documentElement;
  root.dataset.embedded = "true";
  if (window.parent === window) return;
  const host = window.parent.document;
  const tokens = {
    "--canvas": "--color-bg-base",
    "--surface": "--color-bg-card",
    "--input": "--color-bg-input",
    "--hover": "--color-bg-card-hover",
    "--ink": "--color-text-base",
    "--muted": "--color-text-muted",
    "--line": "--color-border-soft",
    "--blue": "--color-accent",
    "--link": "--color-accent-light",
    "--success": "--color-success",
    "--danger": "--color-hot",
    "--warning": "--color-stock-low",
    "--overlay": "--color-overlay",
  };
  function sync() {
    const styles = window.parent.getComputedStyle(host.documentElement);
    for (const [local, source] of Object.entries(tokens)) {
      const value = styles.getPropertyValue(source).trim();
      if (value) root.style.setProperty(local, value);
    }
    root.dataset.theme = host.documentElement.dataset.theme || "dark";
    root.style.setProperty(
      "--studio-font",
      window.parent.getComputedStyle(host.body).fontFamily,
    );
  }
  sync();
  const faces = [];
  function copyFaces(rules, base) {
    for (const rule of rules) {
      if (rule.type === 5) {
        faces.push(
          rule.cssText.replace(
            /url\(["']?([^)'"\s]+)["']?\)/g,
            (_match, url) => `url("${new URL(url, base).href}")`,
          ),
        );
      } else if (rule.cssRules) copyFaces(rule.cssRules, base);
    }
  }
  for (const sheet of host.styleSheets) {
    try {
      if (!sheet.href || new URL(sheet.href).origin === location.origin)
        copyFaces(sheet.cssRules, sheet.href || host.baseURI);
    } catch {
      /* Ignore stylesheets the browser disallows reading. */
    }
  }
  const fonts = document.createElement("style");
  fonts.dataset.adminFonts = "true";
  fonts.textContent = faces.join("\n");
  document.head.append(fonts);
  const observer = new MutationObserver(sync);
  observer.observe(host.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  });
  let scheduled = false;
  function alignOverlays() {
    const frame = window.frameElement;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const top = Math.max(16, 16 - rect.top);
    const bottom = Math.min(
      window.innerHeight - 16,
      window.parent.innerHeight - rect.top - 16,
    );
    const available = Math.max(160, bottom - top);
    root.style.setProperty("--toast-top", `${Math.max(top, bottom - 64)}px`);
    root.style.setProperty("--dialog-height", `${available}px`);
    const dialog = document.querySelector("dialog[open]");
    root.style.setProperty(
      "--dialog-top",
      `${top + Math.max(0, (available - (dialog?.offsetHeight || available)) / 2)}px`,
    );
  }
  const resize = new ResizeObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      if (window.frameElement)
        window.frameElement.style.height = `${Math.max(720, Math.ceil(document.querySelector("#app").getBoundingClientRect().height) + 4)}px`;
      alignOverlays();
    });
  });
  resize.observe(document.querySelector("#app"));
  const dialogs = new MutationObserver(alignOverlays);
  dialogs.observe(document.querySelector("#app"), {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["open"],
  });
  window.parent.addEventListener("scroll", alignOverlays, { passive: true });
  window.parent.addEventListener("resize", alignOverlays);
  alignOverlays();
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    observer.disconnect();
    resize.disconnect();
    dialogs.disconnect();
    window.parent.removeEventListener("scroll", alignOverlays);
    window.parent.removeEventListener("resize", alignOverlays);
  });
  window.addEventListener("pageshow", () => {
    sync();
    alignOverlays();
  });
}
