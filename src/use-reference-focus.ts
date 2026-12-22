import { useLayoutEffect, type RefObject } from "react";

// Keep the real grid controls in place: no cloned inputs or overlay hit targets.
export function useReferenceFocus(
  editor: RefObject<HTMLDivElement | null>,
  active: boolean,
  close: () => void,
) {
  useLayoutEffect(() => {
    if (!active || !editor.current) return;
    const root = editor.current;

    const keep = "[data-reference-allowed], [data-reference-readable]";
    const controls = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          "[data-reference-allowed]:not(:disabled)",
        ),
      );
    const context =
      "thead, [data-reference-context], .session-title, .session-calendar-date";
    const changed: { element: HTMLElement; inert: boolean; muted: boolean }[] =
      [];
    function isolate(element: HTMLElement) {
      if (element.matches("script, style, link") || element.matches(keep))
        return;
      if (
        element.contains(root) ||
        element.querySelector(keep + ", " + context)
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
      if (!element.matches(context)) element.classList.add("reference-muted");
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
