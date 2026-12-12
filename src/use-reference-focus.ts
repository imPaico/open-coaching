import { useLayoutEffect, type RefObject } from "react";

// Keep the real grid controls in place: no cloned inputs or overlay hit targets.
export function useReferenceFocus(
  grid: RefObject<HTMLDivElement | null>,
  active: boolean,
  close: () => void,
) {
  useLayoutEffect(() => {
    if (!active || !grid.current) return;
    const root = grid.current;
    const scope = root.closest(".program-editor") ?? root;
    const keep = "[data-reference-allowed], [data-reference-readable]";
    const controls = () =>
      Array.from(
        scope.querySelectorAll<HTMLElement>(
          "[data-reference-allowed]:not(:disabled)",
        ),
      );
    const context = new Set<Element>([
      ...root.querySelectorAll("thead, [data-reference-context]"),
      ...Array.from(
        root
          .closest("section")
          ?.querySelectorAll(".session-title, .session-calendar-date") ?? [],
      ),
    ]);
    const changed: { element: HTMLElement; inert: boolean; muted: boolean }[] =
      [];
    function isolate(element: HTMLElement) {
      if (element.matches("script, style, link") || element.matches(keep))
        return;
      if (
        element.contains(root) ||
        element.querySelector(keep) ||
        [...context].some((node) => element !== node && element.contains(node))
      ) {
        for (const child of element.children)
          if (child instanceof HTMLElement) isolate(child);
        return;
      }
      changed.push({
        element,
        inert: element.inert,
        muted: element.classList.contains("reference-muted"),
      });
      element.inert = true;
      if (!context.has(element)) element.classList.add("reference-muted");
    }
    isolate(document.body);
    function focus(event: FocusEvent) {
      if (!controls().includes(event.target as HTMLElement))
        controls()[0]?.focus({ preventScroll: true });
    }
    function key(event: KeyboardEvent) {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
      } else if (event.key === "Tab") {
        event.preventDefault();
        event.stopImmediatePropagation();
        const items = controls();
        const index = items.indexOf(document.activeElement as HTMLElement);
        items[
          (index + (event.shiftKey ? -1 : 1) + items.length) % items.length
        ]?.focus();
      } else if (
        (event.ctrlKey || event.metaKey) &&
        ["z", "y", "d", "r"].includes(event.key.toLowerCase())
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    document.addEventListener("focusin", focus, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("focusin", focus, true);
      document.removeEventListener("keydown", key, true);
      for (const { element, inert, muted } of changed) {
        element.inert = inert;
        if (!muted) element.classList.remove("reference-muted");
      }
    };
  });
}
