import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldGroup,
} from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { clientLifts } from "./client-lifts";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ExerciseTagEditor } from "./exercise-ui";
import { request } from "./db-client";
import { unclassified } from "./exercises";
import { ClassificationSelect } from "./classification-ui";
import type { Classification, Exercise, Tag } from "./model";

export function ExerciseEditor({
  exercise,
  maximumReference,
  groups,
  classifications,
  tags,
  onClose,
  onSaved,
  onTagCreated,
}: {
  exercise?: Exercise;
  maximumReference?: string;
  groups?: import("./model").ClassificationGroup[];
  classifications: Classification[];
  tags: Tag[];
  onClose: () => void;
  onSaved: () => Promise<void>;
  onTagCreated: (tag: Tag) => void;
}) {
  const [id] = useState(() => exercise?.id ?? crypto.randomUUID());
  const [returnFocus] = useState(
    () => document.activeElement as HTMLElement | null,
  );
  const [classificationId, setClassificationId] = useState(
    exercise?.classification_id ?? null,
  );
  const [name, setName] = useState(exercise?.name ?? "");
  const [reference, setReference] = useState(maximumReference ?? "specific");
  const [links, setLinks] = useState(
    exercise?.tags ??
      (tags.some((t) => t.id === unclassified.id)
        ? [{ tag_id: unclassified.id, role: null }]
        : []),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request("saveExercise", {
        id,
        name,
        tags: links,
        classification_id: classificationId,
        maximumReference: reference === "specific" ? null : reference,
      });
      await onSaved();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Impossibile salvare l’esercizio.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className="exercise-editor"
        showCloseButton={!busy}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (returnFocus?.isConnected
            ? returnFocus
            : document.getElementById("add-exercise")
          )?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {exercise ? "Modifica esercizio" : "Aggiungi esercizio"}
          </DialogTitle>
          <DialogDescription>
            Ogni variante ha un nome distinto e almeno un tag.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)}>
          <fieldset disabled={busy}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="exercise-name">Nome esercizio</FieldLabel>
                <Input
                  id="exercise-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Es. Squat con pausa"
                  maxLength={150}
                  required
                />
              </Field>
              <Field>
                <FieldLabel>Classificazione predefinita</FieldLabel>
                <ClassificationSelect
                  groups={groups}
                  classifications={classifications}
                  value={classificationId}
                  label="Classificazione predefinita"
                  disabled={busy}
                  onChange={(c) => setClassificationId(c?.id ?? null)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="exercise-maximum">
                  Massimale di riferimento
                </FieldLabel>
                <Select
                  value={reference}
                  onValueChange={setReference}
                  disabled={busy}
                >
                  <SelectTrigger
                    id="exercise-maximum"
                    aria-describedby="exercise-maximum-help"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="specific">
                      Solo massimale specifico
                    </SelectItem>
                    {clientLifts.map((lift) => (
                      <SelectItem key={lift.id} value={lift.id}>
                        {lift.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription id="exercise-maximum-help">
                  Squat, Panca e Stacco usano il massimale della
                  classificazione. Per le altre classificazioni vale prima il
                  1RM specifico, poi questa scelta. Puoi cambiare il riferimento
                  sulla singola riga.
                </FieldDescription>
              </Field>
              <ExerciseTagEditor
                tags={tags}
                value={links}
                onChange={setLinks}
                onBusyChange={setBusy}
                onTagCreated={onTagCreated}
              />
            </FieldGroup>
          </fieldset>
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="editor-footer">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onClose}
            >
              Annulla
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Salvataggio…" : "Salva"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
