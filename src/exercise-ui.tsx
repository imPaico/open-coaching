import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Field,
  FieldLabel,
  FieldGroup,
  FieldSet,
  FieldLegend,
} from "@/components/ui/field";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { request } from "./db-client";
import {
  tagCategories,
  type Tag,
  type Exercise,
  type ExerciseTag,
} from "./model";

export const categoryLabels: Record<Tag["category"], string> = {
  muscle: "Muscolo",
  movement: "Movimento",
  equipment: "Attrezzatura",
  category: "Categoria",
  custom: "Personalizzato",
};
export function ExerciseTags({
  exercise,
  tags,
}: {
  exercise: Exercise;
  tags: Tag[];
}) {
  const byId = new Map(tags.map((t) => [t.id, t]));
  return (
    <div className="exercise-tags">
      {exercise.tags.map((link) => {
        const t = byId.get(link.tag_id);
        return (
          t && (
            <Badge key={t.id} title={categoryLabels[t.category]}>
              {t.name}
              {link.role && (
                <span className="tag-role">
                  {" "}
                  · {link.role === "primary" ? "principale" : "secondario"}
                </span>
              )}
            </Badge>
          )
        );
      })}
    </div>
  );
}
export function TagFilterOptions({
  tags,
  value,
  onChange,
  filtering = true,
}: {
  tags: Tag[];
  value: string[];
  onChange: (ids: string[]) => void;
  filtering?: boolean;
}) {
  const [search, setSearch] = useState("");
  const inputId = useId();
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor={inputId}>Cerca tag</FieldLabel>
        <Input
          id={inputId}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Field>
      <div className="tag-options">
        {tagCategories.map((category) => {
          const options = tags.filter(
            (t) =>
              t.category === category &&
              t.name
                .toLocaleLowerCase("en-US")
                .includes(search.trim().toLocaleLowerCase("en-US")),
          );
          return (
            options.length > 0 && (
              <FieldSet key={category}>
                <FieldLegend>{categoryLabels[category]}</FieldLegend>
                {options.map((t) => (
                  <label key={t.id} className="tag-choice">
                    <input
                      type="checkbox"
                      checked={value.includes(t.id)}
                      onChange={(e) =>
                        onChange(
                          e.target.checked
                            ? [...value, t.id]
                            : value.filter((id) => id !== t.id),
                        )
                      }
                    />
                    <Badge className="exercise-tag" data-category={t.category}>
                      {t.name}
                    </Badge>
                  </label>
                ))}
              </FieldSet>
            )
          );
        })}
      </div>
      {filtering && (
        <p className="muted">
          Devono corrispondere tutti i tag. Sono inclusi i muscoli secondari.
        </p>
      )}
    </FieldGroup>
  );
}
export function TagFilters({
  tags,
  value,
  onChange,
  label = "Filtra per tag",
}: {
  tags: Tag[];
  value: string[];
  onChange: (ids: string[]) => void;
  label?: string;
}) {
  return (
    <details className="tag-filters">
      <summary>
        {label}
        {value.length ? ` (${value.length})` : ""}
      </summary>
      <TagFilterOptions
        tags={tags}
        value={value}
        onChange={onChange}
        filtering={label === "Filtra per tag"}
      />
    </details>
  );
}
export function ExerciseTagEditor({
  tags,
  value,
  onChange,
  onBusyChange,
  onTagCreated,
}: {
  tags: Tag[];
  value: ExerciseTag[];
  onChange: (links: ExerciseTag[]) => void;
  onBusyChange: (busy: boolean) => void;
  onTagCreated: (tag: Tag) => void;
}) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Tag["category"]>("custom");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  async function create() {
    setBusy(true);
    onBusyChange(true);
    setError("");
    try {
      const t = await request("saveTag", {
        id: crypto.randomUUID(),
        name,
        category,
      });
      onTagCreated(t);
      if (!value.some((link) => link.tag_id === t.id))
        onChange([
          ...value,
          { tag_id: t.id, role: t.category === "muscle" ? "primary" : null },
        ]);
      setName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Impossibile creare il tag.");
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  return (
    <FieldGroup>
      <TagFilters
        label="Associa tag"
        tags={tags}
        value={value.map((t) => t.tag_id)}
        onChange={(ids) =>
          onChange(
            ids.map(
              (id) =>
                value.find((link) => link.tag_id === id) ?? {
                  tag_id: id,
                  role:
                    tags.find((t) => t.id === id)?.category === "muscle"
                      ? "primary"
                      : null,
                },
            ),
          )
        }
      />
      <p className="muted">
        Associa almeno un tag. Puoi riutilizzare quelli esistenti o crearne uno.
      </p>
      {value.map((link) => {
        const t = tags.find((t) => t.id === link.tag_id);
        if (!t) return null;
        return (
          <Field
            key={t.id}
            orientation="horizontal"
            className="exercise-tag-row"
          >
            <Badge
              className="exercise-tag"
              data-category={t.category}
              data-role={link.role ?? undefined}
            >
              {t.name}
            </Badge>
            {t.category === "muscle" && (
              <Select
                value={link.role ?? "primary"}
                onValueChange={(role: "primary" | "secondary") =>
                  onChange(
                    value.map((entry) =>
                      entry.tag_id === t.id ? { ...entry, role } : entry,
                    ),
                  )
                }
              >
                <SelectTrigger aria-label={`Ruolo ${t.name}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="primary">Principale</SelectItem>
                    <SelectItem value="secondary">Secondario</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}
            <Button
              type="button"
              variant="ghost"
              aria-label={`Rimuovi tag ${t.name}`}
              onClick={() =>
                onChange(value.filter((entry) => entry.tag_id !== t.id))
              }
            >
              Rimuovi
            </Button>
          </Field>
        );
      })}
      <Field>
        <FieldLabel htmlFor={inputId}>Nome nuovo tag</FieldLabel>
        <Input
          id={inputId}
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
        />
      </Field>
      <Field>
        <FieldLabel>Tipo nuovo tag</FieldLabel>
        <Select
          value={category}
          onValueChange={(value: Tag["category"]) => setCategory(value)}
          disabled={busy}
        >
          <SelectTrigger aria-label="Tipo nuovo tag">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {tagCategories.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {categoryLabels[kind]}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={busy || !name.trim()}
        onClick={() => void create()}
      >
        {busy ? "Creazione…" : "Crea e associa tag"}
      </Button>
    </FieldGroup>
  );
}
