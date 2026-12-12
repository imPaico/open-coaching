import { useState, useRef, type ReactNode, type ComponentProps } from "react";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectLabel,
  SelectItem,
  SelectSeparator,
} from "@/components/ui/select";
import { ContextMenu, Tooltip } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type {
  Classification,
  ClassificationGroup,
  ProgramTag,
  RowTag,
  ProgramRow,
  Snapshot,
} from "./model";
import {
  initialClassificationGroups,
  initialProgramTags,
  classificationColor,
} from "./classifications";
import { request } from "./db-client";

export function ClassificationSelect({
  classifications,
  groups = initialClassificationGroups,
  indicator,
  blocked = false,
  value,
  label,
  displayName,
  onChange,
  triggerProps,
  disabled,
  open: controlledOpen,
  onOpenChange,
}: {
  classifications: Classification[];
  groups?: ClassificationGroup[];
  indicator?: ReactNode;
  blocked?: boolean;
  value: string | null;
  label: string;
  displayName?: string;
  onChange: (value: Classification | null) => void;
  triggerProps?: ComponentProps<typeof SelectTrigger>;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const current = classifications.find((c) => c.id === value);
  const available = (c: Classification) =>
    c.active && groups.some((g) => g.id === c.group && g.active);
  return (
    <Select
      value={value ?? "__none"}
      open={open && !blocked}
      onOpenChange={(next) => {
        if (!blocked) {
          setOpen(next);
          onOpenChange?.(next);
        }
      }}
      disabled={disabled}
      onValueChange={(id) =>
        onChange(classifications.find((c) => c.id === id) ?? null)
      }
    >
      <SelectTrigger
        {...triggerProps}
        aria-label={label}
        onKeyDown={(event) => {
          if (open) return;
          if (
            event.key === "Enter" ||
            event.key === " " ||
            (!event.shiftKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              ["ArrowUp", "ArrowDown"].includes(event.key))
          )
            return;
          triggerProps?.onKeyDown?.(event);
        }}
      >
        {indicator}
        <SelectValue>
          {displayName ?? current?.name ?? "Classificazione…"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        className="classification-menu"
        position="popper"
        align="start"
        collisionPadding={8}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <SelectGroup>
          <SelectItem value="__none">Nessuna classificazione</SelectItem>
        </SelectGroup>
        {value && (!current || !available(current)) && (
          <SelectGroup>
            <SelectItem value={value} disabled>
              {displayName || current?.name || "Classificazione precedente"}{" "}
              (disattivata)
            </SelectItem>
          </SelectGroup>
        )}
        {groups
          .filter((g) => g.active)
          .map((group) => (
            <SelectGroup key={group.id}>
              <SelectSeparator />
              <SelectLabel>{group.name}</SelectLabel>
              {classifications
                .filter((c) => c.active && c.group === group.id)
                .map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
            </SelectGroup>
          ))}
      </SelectContent>
    </Select>
  );
}

export function ClassificationIndicator({
  tag,
  color,
  name,
}: {
  tag: RowTag;
  color: string;
  name: string;
}) {
  const label = `${tag.name.charAt(0).toUpperCase()}${tag.name.slice(1)} ${name}`;
  return (
    <Tooltip.Provider delayDuration={300}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <span
            className="classification-indicator"
            style={{ color }}
            role="img"
            aria-label={label}
          >
            {tag.number}
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content className="classification-tooltip" sideOffset={4}>
            {label}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

export function RowClassification({
  row,
  tags = initialProgramTags,
  onTag,
  ...props
}: ComponentProps<typeof ClassificationSelect> & {
  row: ProgramRow;
  tags?: ProgramTag[];
  onTag: (tag: RowTag | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLDivElement>(null);
  const outside = useRef(false);
  const color =
    row.classification_color ??
    classificationColor(row.classification_id ?? "");
  function openAt(target: HTMLElement) {
    if (props.disabled) return;
    const rect = target.getBoundingClientRect();
    trigger.current?.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + 12,
        clientY: rect.top + 12,
      }),
    );
  }
  return (
    <ContextMenu.Root
      modal={false}
      open={open}
      onOpenChange={(value) => {
        outside.current = false;
        setOpen(value);
      }}
    >
      <ContextMenu.Trigger
        asChild
        disabled={props.disabled}
        onContextMenu={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div
          ref={trigger}
          className="row-classification"
          data-classification-menu
          onMouseDownCapture={(event) => {
            if (open) event.preventDefault();
          }}
          onClickCapture={(event) => {
            if (open) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onKeyDown={(event) => {
            if (
              (event.shiftKey && event.key === "F10") ||
              event.key === "ContextMenu"
            ) {
              event.preventDefault();
              event.stopPropagation();
              openAt(event.currentTarget);
            }
          }}
        >
          <ClassificationSelect
            {...props}
            blocked={open}
            triggerProps={{
              ...props.triggerProps,
              "aria-description": row.role_tag
                ? `${row.role_tag.name} ${row.classification_name}`
                : undefined,
            }}
            indicator={
              row.role_tag && (
                <ClassificationIndicator
                  tag={row.role_tag}
                  color={color}
                  name={row.classification_name}
                />
              )
            }
          />
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal
        container={trigger.current?.closest("main") ?? undefined}
      >
        <ContextMenu.Content
          className="row-context-menu"
          aria-label={`Tag ${row.classification_name || "classificazione"}`}
          collisionPadding={8}
          onKeyDown={(event) => event.stopPropagation()}
          onInteractOutside={() => {
            outside.current = true;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!outside.current)
              trigger.current?.querySelector("button")?.focus();
          }}
        >
          <ContextMenu.Label>Ruolo dell’esercizio</ContextMenu.Label>
          {!row.classification_id && (
            <ContextMenu.Label>
              Seleziona prima una classificazione
            </ContextMenu.Label>
          )}
          <ContextMenu.RadioGroup value={row.role_tag?.id ?? "__none"}>
            <ContextMenu.RadioItem value="__none" onSelect={() => onTag(null)}>
              Nessuno <ContextMenu.ItemIndicator>✓</ContextMenu.ItemIndicator>
            </ContextMenu.RadioItem>
            {tags
              .filter((t) => t.active)
              .map((tag) => (
                <ContextMenu.RadioItem
                  key={tag.id}
                  value={tag.id}
                  disabled={!row.classification_id}
                  onSelect={() =>
                    onTag({ id: tag.id, name: tag.name, number: tag.number })
                  }
                >
                  <span
                    className="classification-indicator"
                    style={{ color }}
                    aria-hidden="true"
                  >
                    {tag.number}
                  </span>
                  {tag.name}
                  <ContextMenu.ItemIndicator>✓</ContextMenu.ItemIndicator>
                </ContextMenu.RadioItem>
              ))}
            {row.role_tag &&
              !tags.some((t) => t.id === row.role_tag!.id && t.active) && (
                <ContextMenu.RadioItem value={row.role_tag.id} disabled>
                  {row.role_tag.name} (disattivato)
                </ContextMenu.RadioItem>
              )}
          </ContextMenu.RadioGroup>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

type DefinitionDraft =
  | { kind: "classification"; value: Classification }
  | { kind: "group"; value: ClassificationGroup }
  | { kind: "tag"; value: ProgramTag };
export function ClassificationManager({
  data,
  onData,
}: {
  data: Snapshot;
  onData: (data: Snapshot) => void;
}) {
  const [editing, setEditing] = useState<DefinitionDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const groups = data.classificationGroups ?? initialClassificationGroups;
  const tags = data.programTags ?? initialProgramTags;
  async function save(draft: DefinitionDraft) {
    setBusy(true);
    setError("");
    try {
      const next =
        draft.kind === "classification"
          ? await request("saveClassification", draft.value)
          : draft.kind === "group"
            ? await request("saveClassificationGroup", draft.value)
            : await request("saveProgramTag", draft.value);
      onData(next);
      setEditing(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Impossibile salvare le modifiche.",
      );
    } finally {
      setBusy(false);
    }
  }
  function begin(draft: DefinitionDraft) {
    setError("");
    setEditing(draft);
  }
  const kindLabel =
    editing?.kind === "classification"
      ? "classificazione"
      : editing?.kind === "group"
        ? "gruppo"
        : "tag";
  const controls = (draft: DefinitionDraft) => (
    <>
      <Button
        variant="ghost"
        disabled={busy}
        aria-label={`Modifica ${draft.kind === "classification" ? "classificazione" : draft.kind === "group" ? "gruppo" : "tag"} ${draft.value.name}`}
        onClick={() => begin(draft)}
      >
        Modifica
      </Button>
      <Button
        variant="ghost"
        disabled={busy}
        aria-label={`${draft.value.active ? "Disattiva" : "Riattiva"} ${draft.value.name}`}
        onClick={() =>
          void save({
            ...draft,
            value: { ...draft.value, active: !draft.value.active },
          } as DefinitionDraft)
        }
      >
        {draft.value.active ? "Disattiva" : "Riattiva"}
      </Button>
    </>
  );
  return (
    <section
      className="classification-settings"
      aria-label="Classificazioni e tag"
    >
      <h2>Classificazioni e tag</h2>
      <p>
        Il colore identifica la classificazione, il numero il ruolo. Le
        modifiche valgono per le nuove assegnazioni; le righe già salvate
        conservano il proprio aspetto.
      </p>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save(editing);
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="definition-name">
                Nome {kindLabel}
              </FieldLabel>
              <Input
                autoFocus
                id="definition-name"
                required
                maxLength={100}
                value={editing.value.name}
                disabled={busy}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    value: { ...editing.value, name: event.target.value },
                  } as DefinitionDraft)
                }
              />
            </Field>
            {editing.kind === "classification" && (
              <>
                <Field>
                  <FieldLabel>Gruppo</FieldLabel>
                  <Select
                    value={editing.value.group}
                    disabled={busy}
                    onValueChange={(group) =>
                      setEditing({
                        ...editing,
                        value: { ...editing.value, group },
                      })
                    }
                  >
                    <SelectTrigger aria-label="Gruppo classificazione">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {groups
                          .filter(
                            (g) => g.active || g.id === editing.value.group,
                          )
                          .map((g) => (
                            <SelectItem
                              key={g.id}
                              value={g.id}
                              disabled={!g.active}
                            >
                              {g.name}
                              {!g.active && " (disattivato)"}
                            </SelectItem>
                          ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="classification-color">
                    Colore classificazione
                  </FieldLabel>
                  <div className="classification-color-input">
                    <input
                      aria-label="Scegli colore classificazione"
                      type="color"
                      value={
                        editing.value.color ??
                        classificationColor(editing.value.id)
                      }
                      disabled={busy}
                      onChange={(event) =>
                        setEditing({
                          ...editing,
                          value: {
                            ...editing.value,
                            color: event.target.value,
                          },
                        })
                      }
                    />
                    <Input
                      id="classification-color"
                      maxLength={7}
                      value={
                        editing.value.color ??
                        classificationColor(editing.value.id)
                      }
                      disabled={busy}
                      onChange={(event) =>
                        setEditing({
                          ...editing,
                          value: {
                            ...editing.value,
                            color: event.target.value,
                          },
                        })
                      }
                    />
                  </div>
                  <p>Usa un colore scuro, leggibile sullo sfondo bianco.</p>
                </Field>
                <div
                  className="classification-preview"
                  aria-label="Anteprima indicatore"
                >
                  <ClassificationIndicator
                    tag={
                      tags[0] ?? { id: "preview", name: "primary", number: 1 }
                    }
                    color={
                      editing.value.color ??
                      classificationColor(editing.value.id)
                    }
                    name={editing.value.name || "Classificazione"}
                  />
                  <span>{editing.value.name || "Classificazione"}</span>
                </div>
              </>
            )}
            {editing.kind === "tag" && (
              <Field>
                <FieldLabel htmlFor="tag-number">Numero tag</FieldLabel>
                <Input
                  id="tag-number"
                  type="number"
                  min={1}
                  max={Number.MAX_SAFE_INTEGER}
                  step={1}
                  required
                  disabled={busy}
                  value={editing.value.number || ""}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      value: {
                        ...editing.value,
                        number: Number(event.target.value),
                      },
                    })
                  }
                />
              </Field>
            )}
            <div className="backup-actions">
              <Button type="submit" disabled={busy}>
                Salva {kindLabel}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setEditing(null);
                  setError("");
                }}
              >
                Annulla
              </Button>
            </div>
          </FieldGroup>
        </form>
      ) : (
        <>
          <section>
            <header>
              <h3>Classificazioni</h3>
              <Button
                disabled={busy || !groups.some((g) => g.active)}
                onClick={() =>
                  begin({
                    kind: "classification",
                    value: {
                      id: crypto.randomUUID(),
                      name: "",
                      group:
                        groups.find((g) => g.active && g.id === "accessory")
                          ?.id ?? groups.find((g) => g.active)!.id,
                      color: "#475569",
                      active: true,
                    },
                  })
                }
              >
                Aggiungi classificazione
              </Button>
            </header>
            {groups.map((group) => (
              <section key={group.id}>
                <h4>
                  {group.name}
                  {!group.active && " (disattivato)"}
                </h4>
                {data.classifications
                  .filter((c) => c.group === group.id)
                  .map((c) => (
                    <div className="classification-item" key={c.id}>
                      <span className="classification-name">
                        <span
                          className="classification-swatch"
                          style={{
                            backgroundColor:
                              c.color ?? classificationColor(c.id),
                          }}
                          aria-hidden="true"
                        />
                        {c.name}
                        {!c.active && " (disattivata)"}
                      </span>
                      {controls({ kind: "classification", value: c })}
                    </div>
                  ))}
              </section>
            ))}
          </section>
          <section>
            <header>
              <h3>Gruppi</h3>
              <Button
                disabled={busy}
                onClick={() =>
                  begin({
                    kind: "group",
                    value: { id: crypto.randomUUID(), name: "", active: true },
                  })
                }
              >
                Aggiungi gruppo
              </Button>
            </header>
            {groups.map((g) => (
              <div className="classification-item" key={g.id}>
                <span>
                  {g.name}
                  {!g.active && " (disattivato)"}
                </span>
                {controls({ kind: "group", value: g })}
              </div>
            ))}
          </section>
          <section>
            <header>
              <h3>Tag delle righe</h3>
              <Button
                disabled={busy}
                onClick={() =>
                  begin({
                    kind: "tag",
                    value: {
                      id: crypto.randomUUID(),
                      name: "",
                      number: Math.max(0, ...tags.map((t) => t.number)) + 1,
                      active: true,
                    },
                  })
                }
              >
                Aggiungi tag
              </Button>
            </header>
            {tags.map((t) => (
              <div className="classification-item" key={t.id}>
                <span className="classification-name">
                  <span className="classification-indicator" aria-hidden="true">
                    {t.number}
                  </span>
                  {t.name}
                  {!t.active && " (disattivato)"}
                </span>
                {controls({ kind: "tag", value: t })}
              </div>
            ))}
          </section>
        </>
      )}
    </section>
  );
}
