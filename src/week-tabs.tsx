import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { ContextMenu, Tabs } from "radix-ui";
import { Plus, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProgramWeek } from "./model";

export function WeekTabs({
  weeks,
  activeId,
  barRef,
  rowDragging,
  picking,
  onDraggingChange,
  onMove,
  onRename,
  onDuplicate,
  onDelete,
  onAdd,
}: {
  weeks: ProgramWeek[];
  activeId: string;
  barRef: RefObject<HTMLDivElement | null>;
  rowDragging: boolean;
  picking: boolean;
  onDraggingChange: (dragging: boolean) => void;
  onMove: (id: string, beforeId: string | null) => void;
  onRename: (week: ProgramWeek) => void;
  onDuplicate: (week: ProgramWeek) => void;
  onDelete: (week: ProgramWeek) => void;
  onAdd: () => void;
}) {
  const tabs = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({
    overflow: false,
    left: false,
    right: false,
  });
  function updateScroll() {
    const list = tabs.current,
      bar = barRef.current;
    if (!list || !bar) return;
    const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
    const controlsWidth = Array.from(
      bar.querySelectorAll<HTMLElement>("[data-week-scroll]"),
    ).reduce((width, button) => width + button.offsetWidth + gap, 0);
    const available = list.clientWidth + controlsWidth;
    const style = getComputedStyle(list);
    const maxWidth = parseFloat(style.getPropertyValue("--week-tab-max-width"));
    const items = Array.from(
      list.querySelectorAll<HTMLElement>('[role="tab"]'),
    );
    // Measure untruncated labels without arrows, even when the visible tabs are narrower.
    const contentWidth =
      items.reduce(
        (width, tab) =>
          width +
          Math.min(
            available,
            maxWidth,
            tab.scrollWidth + tab.offsetWidth - tab.clientWidth,
          ),
        0,
      ) +
      Math.max(0, items.length - 1) * (parseFloat(style.columnGap) || 0);
    const overflow = contentWidth > available + 1;
    const next = {
      overflow,
      left: overflow && list.scrollLeft > 1,
      right:
        overflow && list.scrollWidth - list.clientWidth - list.scrollLeft > 1,
    };
    setScroll((current) =>
      current.overflow === next.overflow &&
      current.left === next.left &&
      current.right === next.right
        ? current
        : next,
    );
  }
  useLayoutEffect(() => {
    const list = tabs.current;
    if (!list) return;
    updateScroll();
    const observer = new ResizeObserver(updateScroll);
    observer.observe(list);
    list
      .querySelectorAll('[role="tab"]')
      .forEach((tab) => observer.observe(tab));
    return () => observer.disconnect();
  }, [weeks]);
  function scrollTabs(direction: number) {
    const list = tabs.current;
    if (list) list.scrollBy({ left: direction * list.clientWidth * 0.8 });
    updateScroll();
  }
  const [menuId, setMenuId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<{ beforeId: string | null } | null>(
    null,
  );
  const acted = useRef(false);
  function targetAt(x: number, y: number) {
    const element = document.elementFromPoint(x, y);
    if (!element || !tabs.current?.contains(element)) return null;
    const tab = element.closest<HTMLElement>("[data-week-id]");
    if (!tab) return { beforeId: null };
    const bounds = tab.getBoundingClientRect();
    return {
      beforeId:
        x < bounds.left + bounds.width / 2
          ? tab.dataset.weekId!
          : ((tab.nextElementSibling as HTMLElement | null)?.dataset.weekId ??
            null),
    };
  }
  function showTarget(next: { beforeId: string | null } | null) {
    setTarget((current) =>
      current?.beforeId === next?.beforeId ? current : next,
    );
  }
  function perform(action: () => void) {
    acted.current = true;
    setMenuId(null);
    requestAnimationFrame(action);
  }
  useEffect(() => {
    onDraggingChange(!!dragId);
    if (!dragId) return;
    let pointer: { x: number; y: number } | null = null;
    let frame = 0,
      previous = performance.now();
    const cancel = () => {
      setDragId(null);
      setTarget(null);
    };
    const over = (event: DragEvent) => {
      event.preventDefault();
      pointer = { x: event.clientX, y: event.clientY };
      const next = targetAt(pointer.x, pointer.y);
      if (event.dataTransfer)
        event.dataTransfer.dropEffect = next ? "move" : "none";
      showTarget(next);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) {
        pointer = null;
        showTarget(null);
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      cancel();
    };
    const scroll = (now: number) => {
      const elapsed = Math.min(now - previous, 32);
      previous = now;
      const list = tabs.current,
        bounds = list?.getBoundingClientRect();
      if (
        pointer &&
        list &&
        bounds &&
        pointer.y >= bounds.top &&
        pointer.y <= bounds.bottom &&
        pointer.x >= bounds.left &&
        pointer.x <= bounds.right
      ) {
        const direction =
          pointer.x < bounds.left + 36
            ? -1
            : pointer.x > bounds.right - 36
              ? 1
              : 0;
        if (direction) {
          list.scrollLeft += direction * elapsed * 0.5;
          showTarget(targetAt(pointer.x, pointer.y));
        }
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragend", cancel);
    window.addEventListener("drop", drop);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", cancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragend", cancel);
      window.removeEventListener("drop", drop);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", cancel);
      onDraggingChange(false);
    };
  }, [dragId, onDraggingChange]);
  useLayoutEffect(() => {
    setDragId(null);
    setTarget(null);
    setMenuId(null);
  }, [activeId]);
  const activeIndex = weeks.findIndex((week) => week.id === activeId);
  const activeName = weeks[activeIndex]?.name;
  useLayoutEffect(() => {
    const list = tabs.current;
    if (!list) return;
    const reveal = () => {
      const active = list.querySelector<HTMLElement>('[data-state="active"]');
      if (!active) return;
      const item = active.getBoundingClientRect(),
        viewport = list.getBoundingClientRect();
      // Reveal the active tab without scrolling the document.
      if (item.left < viewport.left)
        list.scrollLeft += item.left - viewport.left;
      else if (item.right > viewport.right)
        list.scrollLeft += item.right - viewport.right;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [activeId, activeIndex, activeName, weeks.length]);
  return (
    <div ref={barRef} className="week-tabs-bar" data-week-dragging={!!dragId}>
      {scroll.overflow && (
        <Button
          variant="ghost"
          size="icon"
          data-week-scroll
          data-reference-allowed={picking || undefined}
          aria-label="Scorri settimane a sinistra"
          title="Scorri settimane a sinistra"
          disabled={!scroll.left}
          onClick={() => scrollTabs(-1)}
        >
          <ChevronLeft />
        </Button>
      )}
      <Tabs.List
        ref={tabs}
        aria-label="Settimane del programma"
        className="week-tabs"
        onScroll={updateScroll}
        onDragOver={(event) => {
          if (dragId) event.preventDefault();
        }}
        onDrop={(event) => {
          if (!dragId) return;
          event.preventDefault();
          const next = targetAt(event.clientX, event.clientY);
          if (next) onMove(dragId, next.beforeId);
          setDragId(null);
          setTarget(null);
        }}
      >
        {weeks.map((week, index) => (
          <ContextMenu.Root
            key={week.id}
            modal={false}
            open={menuId === week.id && !dragId && !rowDragging && !picking}
            onOpenChange={(open) => {
              if (open) acted.current = false;
              setMenuId(open ? week.id : null);
            }}
          >
            <ContextMenu.Trigger
              asChild
              disabled={!!dragId || rowDragging || picking}
            >
              <Tabs.Trigger
                value={week.id}
                className="week-tab"
                // Both Radix triggers use data-state; preserve the tab's selection state.
                data-state={activeId === week.id ? "active" : "inactive"}
                data-week-id={week.id}
                title={week.name}
                draggable={!rowDragging && !picking}
                data-reference-allowed={picking || undefined}
                data-dragging={dragId === week.id}
                data-drop-before={!!dragId && target?.beforeId === week.id}
                data-drop-after={
                  !!dragId &&
                  target?.beforeId === null &&
                  index === weeks.length - 1
                }
                onMouseDown={(event) => {
                  // Ignore the compatibility mouse event after a touch long press.
                  if (menuId) event.preventDefault();
                }}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData(
                    "application/x-open-coaching-week",
                    week.id,
                  );
                  setMenuId(null);
                  setDragId(week.id);
                  setTarget(null);
                }}
                onKeyDown={(event) => {
                  if (picking) return;
                  if (
                    (event.shiftKey && event.key === "F10") ||
                    event.key === "ContextMenu"
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    const bounds = event.currentTarget.getBoundingClientRect();
                    event.currentTarget.dispatchEvent(
                      new MouseEvent("contextmenu", {
                        bubbles: true,
                        cancelable: true,
                        clientX: bounds.left + 12,
                        clientY: bounds.top + 12,
                      }),
                    );
                  }
                }}
              >
                {week.name}
              </Tabs.Trigger>
            </ContextMenu.Trigger>
            <ContextMenu.Portal
              container={barRef.current?.closest("main") ?? undefined}
            >
              <ContextMenu.Content
                className="week-context-menu"
                aria-label={`Azioni tab ${week.name}`}
                side="top"
                collisionPadding={8}
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  if (!acted.current)
                    tabs.current
                      ?.querySelector<HTMLElement>(
                        `[data-week-id="${CSS.escape(week.id)}"]`,
                      )
                      ?.focus();
                }}
                onInteractOutside={() => {
                  acted.current = true;
                }}
              >
                <ContextMenu.Item
                  onSelect={() => perform(() => onRename(week))}
                >
                  Rinomina settimana
                </ContextMenu.Item>
                <ContextMenu.Item
                  onSelect={() => perform(() => onDuplicate(week))}
                >
                  Duplica settimana
                </ContextMenu.Item>
                <ContextMenu.Item
                  disabled={index === 0}
                  onSelect={() =>
                    perform(() => onMove(week.id, weeks[index - 1].id))
                  }
                >
                  Sposta settimana a sinistra
                </ContextMenu.Item>
                <ContextMenu.Item
                  disabled={index === weeks.length - 1}
                  onSelect={() =>
                    perform(() => onMove(week.id, weeks[index + 2]?.id ?? null))
                  }
                >
                  Sposta settimana a destra
                </ContextMenu.Item>
                <ContextMenu.Separator />
                <ContextMenu.Item
                  className="destructive"
                  disabled={weeks.length === 1}
                  onSelect={() => perform(() => onDelete(week))}
                >
                  Elimina settimana
                </ContextMenu.Item>
              </ContextMenu.Content>
            </ContextMenu.Portal>
          </ContextMenu.Root>
        ))}
      </Tabs.List>
      {scroll.overflow && (
        <Button
          variant="ghost"
          size="icon"
          data-week-scroll
          data-reference-allowed={picking || undefined}
          aria-label="Scorri settimane a destra"
          title="Scorri settimane a destra"
          disabled={!scroll.right}
          onClick={() => scrollTabs(1)}
        >
          <ChevronRight />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label="Aggiungi settimana"
        onClick={onAdd}
      >
        <Plus />
      </Button>
    </div>
  );
}
