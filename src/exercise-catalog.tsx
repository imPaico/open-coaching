import { useEffect, useMemo, type Dispatch, type SetStateAction } from "react";
import {
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Columns3,
  ChevronLeft,
  ChevronRight,
  Pencil,
  X,
} from "lucide-react";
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
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableCell,
  TableRow,
} from "@/components/ui/table";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverClose,
} from "@/components/ui/popover";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { categoryLabels, TagFilterOptions } from "./exercise-ui";
import { filterExercises } from "./exercises";
import {
  catalogColumns,
  columnTags,
  sortCatalog,
  type CatalogView,
  type CatalogColumn,
} from "./catalog-view";
import type { Classification, Exercise, Tag } from "./model";

export function ExerciseCatalog({
  exercises,
  classifications,
  tags,
  view,
  onViewChange,
  onEdit,
}: {
  exercises: Exercise[];
  classifications: Classification[];
  tags: Tag[];
  view: CatalogView;
  onViewChange: Dispatch<SetStateAction<CatalogView>>;
  onEdit: (exercise: Exercise) => void;
}) {
  const tagMap = useMemo(
    () => new Map(tags.map((tag) => [tag.id, tag])),
    [tags],
  );
  const results = useMemo(
    () =>
      sortCatalog(
        filterExercises(exercises, view.search, view.tagIds),
        tagMap,
        view.sort,
        view.direction,
      ),
    [exercises, tagMap, view.search, view.tagIds, view.sort, view.direction],
  );
  const pages = Math.max(1, Math.ceil(results.length / view.pageSize));
  const page = Math.min(view.page, pages - 1);
  const columns = catalogColumns.filter(
    (c) => c.key === "name" || view.columns.includes(c.key),
  );
  const activeTags = view.tagIds.flatMap((id) =>
    tagMap.has(id) ? [tagMap.get(id)!] : [],
  );
  useEffect(() => {
    if (view.page >= pages)
      onViewChange((current) => ({ ...current, page: pages - 1 }));
  }, [view.page, pages, onViewChange]);
  function update(change: Partial<CatalogView>) {
    onViewChange((current) => ({ ...current, ...change, page: 0 }));
  }
  function toggleSort(column: CatalogColumn["key"]) {
    update({
      sort: column,
      direction:
        view.sort === column && view.direction === "asc" ? "desc" : "asc",
    });
  }
  return (
    <section className="catalog" aria-label="Catalogo esercizi">
      <div className="catalog-toolbar">
        <Field className="catalog-search">
          <FieldLabel htmlFor="catalog-search" className="sr-only">
            Cerca esercizio
          </FieldLabel>
          <div className="catalog-search-input">
            <Search aria-hidden="true" />
            <Input
              id="catalog-search"
              value={view.search}
              onChange={(e) => update({ search: e.target.value })}
              placeholder="Cerca esercizio…"
            />
          </div>
        </Field>
        <div className="catalog-tools">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" aria-label="Filtri">
                <SlidersHorizontal data-icon="inline-start" />
                Filtri
                {view.tagIds.length > 0 && <Badge>{view.tagIds.length}</Badge>}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="catalog-panel catalog-filter-panel"
              aria-label="Filtri catalogo"
            >
              <h2 className="sr-only">Filtri catalogo</h2>
              <TagFilterOptions
                tags={tags}
                value={view.tagIds}
                onChange={(tagIds) => update({ tagIds })}
              />
              <PopoverClose asChild>
                <Button variant="outline" className="catalog-panel-close">
                  Chiudi filtri
                </Button>
              </PopoverClose>
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline">
                <ArrowUpDown data-icon="inline-start" />
                Ordina
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="catalog-panel"
              aria-label="Ordina catalogo"
            >
              <h2 className="sr-only">Ordina catalogo</h2>
              <FieldGroup>
                <Field>
                  <FieldLabel>Ordina per</FieldLabel>
                  <Select
                    value={view.sort}
                    onValueChange={(sort: CatalogView["sort"]) =>
                      update({ sort })
                    }
                  >
                    <SelectTrigger aria-label="Ordina per">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {catalogColumns.map((c) => (
                          <SelectItem key={c.key} value={c.key}>
                            {c.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Direzione</FieldLabel>
                  <Select
                    value={view.direction}
                    onValueChange={(direction: CatalogView["direction"]) =>
                      update({ direction })
                    }
                  >
                    <SelectTrigger aria-label="Direzione ordinamento">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="asc">Crescente (A–Z)</SelectItem>
                        <SelectItem value="desc">Decrescente (Z–A)</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </FieldGroup>
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline">
                <Columns3 data-icon="inline-start" />
                Colonne
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="catalog-panel"
              aria-label="Colonne catalogo"
            >
              <FieldSet>
                <FieldLegend>Colonne visibili</FieldLegend>
                <p className="muted">Nome e Azioni sono sempre visibili.</p>
                {catalogColumns
                  .filter((c) => c.key !== "name")
                  .map((c) => (
                    <label className="tag-choice" key={c.key}>
                      <input
                        type="checkbox"
                        checked={view.columns.includes(c.key)}
                        onChange={(e) =>
                          onViewChange((current) => ({
                            ...current,
                            columns: e.target.checked
                              ? [...current.columns, c.key]
                              : current.columns.filter((key) => key !== c.key),
                          }))
                        }
                      />
                      {c.label}
                    </label>
                  ))}
              </FieldSet>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      {(view.search.trim() || activeTags.length > 0) && (
        <div className="catalog-active-filters" aria-label="Filtri attivi">
          {view.search.trim() && (
            <Button
              size="sm"
              variant="outline"
              aria-label="Rimuovi ricerca"
              onClick={() => update({ search: "" })}
            >
              <span>Ricerca: {view.search.trim()}</span>
              <X data-icon="inline-end" />
            </Button>
          )}
          {activeTags.map((tag) => (
            <Button
              size="sm"
              variant="outline"
              key={tag.id}
              className="exercise-tag"
              data-category={tag.category}
              aria-label={`Rimuovi filtro ${categoryLabels[tag.category]}: ${tag.name}`}
              onClick={() =>
                update({ tagIds: view.tagIds.filter((id) => id !== tag.id) })
              }
            >
              <span>
                {categoryLabels[tag.category]}: {tag.name}
              </span>
              <X data-icon="inline-end" />
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => update({ search: "", tagIds: [] })}
          >
            Cancella filtri
          </Button>
        </div>
      )}
      <div className="catalog-summary">
        <p>
          {results.length} {results.length === 1 ? "esercizio" : "esercizi"}
        </p>
        <p>
          Ordine: {catalogColumns.find((c) => c.key === view.sort)!.label} ·{" "}
          {view.direction === "asc" ? "A–Z" : "Z–A"}
        </p>
      </div>
      <Table
        containerProps={{
          className: "data-table-frame",
          tabIndex: 0,
          role: "region",
          "aria-label": "Tabella esercizi",
        }}
        className="data-table catalog-table"
        style={{ minWidth: 426 + (columns.length - 1) * 139 }}
      >
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead
                key={c.key}
                aria-sort={
                  view.sort === c.key
                    ? view.direction === "asc"
                      ? "ascending"
                      : "descending"
                    : undefined
                }
              >
                <Button
                  variant="ghost"
                  aria-label={`Ordina per ${c.label}`}
                  onClick={() => toggleSort(c.key)}
                >
                  {c.label}
                  {view.sort === c.key ? (
                    view.direction === "asc" ? (
                      <ArrowUp aria-hidden="true" />
                    ) : (
                      <ArrowDown aria-hidden="true" />
                    )
                  ) : (
                    <ArrowUpDown aria-hidden="true" />
                  )}
                </Button>
              </TableHead>
            ))}
            <TableHead>Classificazione</TableHead>
            <TableHead className="catalog-actions">
              <span className="sr-only">Azioni</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {results
            .slice(page * view.pageSize, (page + 1) * view.pageSize)
            .map((exercise) => (
              <TableRow key={exercise.id}>
                {columns.map((column) => (
                  <TableCell key={column.key}>
                    {column.key === "name" ? (
                      <span className="catalog-exercise-name">
                        {exercise.name}
                      </span>
                    ) : columnTags(exercise, column, tagMap).length ? (
                      <div className="catalog-cell-tags">
                        {columnTags(exercise, column, tagMap).map((tag) => (
                          <Badge
                            key={tag.id}
                            className="exercise-tag"
                            data-category={tag.category}
                            data-role={column.role ?? undefined}
                          >
                            {tag.name}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span
                        className="muted"
                        aria-label="Nessuna classificazione"
                      >
                        —
                      </span>
                    )}
                  </TableCell>
                ))}
                <TableCell>
                  {classifications.find(
                    (c) => c.id === exercise.classification_id,
                  )?.name ?? "—"}
                </TableCell>
                <TableCell className="catalog-actions">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Modifica esercizio ${exercise.name}`}
                    onClick={() => onEdit(exercise)}
                  >
                    <Pencil />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
      {!results.length && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nessun esercizio trovato</EmptyTitle>
            <EmptyDescription>
              Prova un altro nome o rimuovi un tag dai filtri.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <footer className="catalog-footer">
        <p aria-live="polite">
          {results.length ? page * view.pageSize + 1 : 0}–
          {Math.min((page + 1) * view.pageSize, results.length)} di{" "}
          {results.length}
        </p>
        <div className="catalog-pagination">
          <Field orientation="horizontal">
            <FieldLabel>Righe per pagina</FieldLabel>
            <Select
              value={String(view.pageSize)}
              onValueChange={(size) => update({ pageSize: Number(size) })}
            >
              <SelectTrigger aria-label="Righe per pagina">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {[25, 50, 100].map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <nav aria-label="Paginazione esercizi">
            <Button
              variant="outline"
              size="icon"
              aria-label="Pagina precedente"
              disabled={page === 0}
              onClick={() =>
                onViewChange((current) => ({ ...current, page: page - 1 }))
              }
            >
              <ChevronLeft />
            </Button>
            <span>
              Pagina {page + 1} di {pages}
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label="Pagina successiva"
              disabled={page >= pages - 1}
              onClick={() =>
                onViewChange((current) => ({ ...current, page: page + 1 }))
              }
            >
              <ChevronRight />
            </Button>
          </nav>
        </div>
      </footer>
    </section>
  );
}
