import { useRef, useState } from "react";
import { Tooltip } from "radix-ui";
import { Lightbulb } from "lucide-react";

export function IntensityHelp({
  row,
  formatUnrecognized = false,
}: {
  row: number;
  formatUnrecognized?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  return (
    <Tooltip.Provider delayDuration={200}>
      <Tooltip.Root open={open} onOpenChange={setOpen}>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            className="intensity-help-trigger"
            aria-label={`Formati intensità, riga ${row}`}
            onBlur={(event) => {
              if (content.current?.contains(event.relatedTarget))
                event.preventDefault();
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                event.stopPropagation();
                setOpen(true);
                requestAnimationFrame(() => content.current?.focus());
              }
            }}
            onClick={(event) => {
              event.preventDefault();
              setOpen(true);
            }}
          >
            <Lightbulb size={18} aria-hidden="true" />
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <aside aria-label="Guida ai formati intensità">
            <Tooltip.Content
              ref={content}
              tabIndex={0}
              onBlur={() => setOpen(false)}
              className="intensity-help-tooltip"
              side="bottom"
              align="end"
              sideOffset={6}
              collisionPadding={12}
            >
              {formatUnrecognized && (
                <p className="intensity-format-hint">
                  Formato non riconosciuto. Controlla gli esempi qui sotto o le
                  regole personalizzate. Il testo resta salvabile.
                </p>
              )}
              <strong>Formati predefiniti dell’intensità</strong>
              <dl>
                <dt>@8 · RPE 8</dt>
                <dd>
                  Intervallo di ±2,5% sul carico della tabella RPE, dal 1RM
                  confermato e dalle reps prescritte. Estremi arrotondati al
                  passo dell’esercizio.
                </dd>
                <dt>77%</dt>
                <dd>Percentuale del 1RM confermato del programma.</dd>
                <dt>-10%</dt>
                <dd>
                  Scegli un massimale in alto o la cella Intensità di un’altra
                  riga del programma. Per cambiare settimana usa i tab in basso.
                  Da 100 kg ottieni 90 kg, arrotondati al passo dell’esercizio.
                  Il carico segue le modifiche della riga scelta. Per RPE usa il
                  valore centrale. Se manca il riferimento, usa l’icona di
                  collegamento accanto alla percentuale.
                </dd>
                <dt>@8 cap 90kg</dt>
                <dd>Carico RPE con limite massimo di 90 kg.</dd>
                <dt>@8 80–90kg</dt>
                <dd>
                  Intervallo prescritto e stima RPE separata, anche se fuori
                  intervallo.
                </dd>
                <dt>100kg · 80–90kg</dt>
                <dd>Carico fisso oppure intervallo esplicito.</dd>
              </dl>
              <p>
                Decimali con punto o virgola. Il testo libero resta sempre
                consentito.
              </p>
              <p>Puoi personalizzare le regole in Impostazioni → Intensità.</p>
              <Tooltip.Arrow />
            </Tooltip.Content>
          </aside>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
