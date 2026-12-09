/**
 * The sheet tabs are `<a class="item" data-tab>` without `href`: the browser skips them with the keyboard.
 * Makes them reachable (`Tab`) and activable (`Enter`, `Space`) by delegating to the click that
 * Foundry's tab controller already handles, and keeps `aria-selected` in step with its `active` class.
 * @param {HTMLElement} root  The rendered sheet.
 */
export function makeTabsKeyboardAccessible(root) {
  for (const nav of root.querySelectorAll("nav.sheet-tabs")) {
    nav.setAttribute("role", "tablist");
    const tabs = Array.from(nav.querySelectorAll("a.item[data-tab]"));
    const sync = () => tabs.forEach((tab) => tab.setAttribute("aria-selected", String(tab.classList.contains("active"))));
    for (const tab of tabs) {
      tab.setAttribute("role", "tab");
      tab.setAttribute("tabindex", "0");
      tab.addEventListener("click", () => queueMicrotask(sync));
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        tab.click();
      });
    }
    sync();
  }
}
