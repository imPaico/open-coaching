import { lazy, Suspense, useState } from "react";
import { Tabs } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ClassificationManager } from "./classification-ui";
import { request } from "./db-client";
import { calculateAsync } from "./intensity-client";
import { defaultCalculator, type Calculator } from "./intensity";
import { newRow } from "./programs";
import type { Snapshot } from "./model";
type Props = { data: Snapshot; onData: (data: Snapshot) => void };
const GoogleSettings = lazy(() => import("./google-settings"));

export default function SettingsPage({
  section,
  onSection,
  ...props
}: Props & { section: string; onSection: (value: string) => void }) {
  return (
    <>
      <header className="page-heading">
        <div>
          <h1>Impostazioni</h1>
          <p>
            Configura il calcolo dei carichi, le classificazioni degli esercizi
            e le integrazioni facoltative.
          </p>
        </div>
      </header>
      <Tabs.Root
        className="settings-tabs"
        value={section}
        onValueChange={onSection}
      >
        <Tabs.List aria-label="Sezioni delle impostazioni">
          <Tabs.Trigger value="intensity" asChild>
            <Button variant="outline">Intensità</Button>
          </Tabs.Trigger>
          <Tabs.Trigger value="classifications" asChild>
            <Button variant="outline">Classificazioni e tag</Button>
          </Tabs.Trigger>
          <Tabs.Trigger value="integrations" asChild>
            <Button variant="outline">Integrazioni</Button>
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content
          value="intensity"
          forceMount
          hidden={section !== "intensity"}
        >
          <CalculatorSettings {...props} />
        </Tabs.Content>
        <Tabs.Content value="classifications">
          <ClassificationManager {...props} />
        </Tabs.Content>
        <Tabs.Content value="integrations">
          <Suspense fallback={<p>Caricamento…</p>}>
            <GoogleSettings />
          </Suspense>
        </Tabs.Content>
      </Tabs.Root>
    </>
  );
}
function CalculatorSettings({ data, onData }: Props) {
  const [draft, setDraft] = useState<Calculator>(() =>
    structuredClone(data.calculator ?? defaultCalculator()),
  );
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [testing, setTesting] = useState(false);
  const [sample, setSample] = useState("@8"),
    [reps, setReps] = useState(8),
    [max, setMax] = useState(100),
    [preview, setPreview] = useState("");
  const [stepExercise, setStepExercise] = useState(""),
    [stepValue, setStepValue] = useState(2.5);
  const [newReps, setNewReps] = useState(15),
    [newRpe, setNewRpe] = useState(8),
    [newPercent, setNewPercent] = useState(60);
  const repColumns = [
    ...new Set(Object.keys(draft.chart).map((k) => Number(k.split("|")[0]))),
  ].sort((a, b) => a - b);
  const rpeRows = [
    ...new Set(Object.keys(draft.chart).map((k) => Number(k.split("|")[1]))),
  ].sort((a, b) => b - a);
  function updateRule(i: number, key: string, value: string) {
    setDraft({
      ...draft,
      rules: draft.rules.map((r, j) => (j === i ? { ...r, [key]: value } : r)),
    });
  }
  async function test() {
    setTesting(true);
    try {
      const row = {
        ...newRow(),
        exercise_id: "example",
        sets: 4,
        reps,
        intensity: sample,
      };
      const result = await calculateAsync({
        id: "test",
        name: "Prova",
        folder_id: null,
        updated_at: new Date().toISOString(),
        calculation: {
          config: draft,
          client_name: "Prova",
          captured_at: new Date().toISOString(),
          maxima: [
            {
              exercise_id: "example",
              kg: max,
              step: 2.5,
              date: "2026-10-20",
            },
          ],
        },
        weeks: [
          {
            id: "w",
            name: "Prova",
            sessions: [{ id: "s", name: "Prova", rows: [row] }],
          },
        ],
      });
      setPreview(
        `${result[row.id].rule ?? "Nessuna regola"} · ${result[row.id].text}`,
      );
    } catch (e) {
      setPreview((e as Error).message);
    } finally {
      setTesting(false);
    }
  }
  return (
    <section className="calculator-settings">
      <h2>Regole intensità</h2>
      <p>
        La prima regex che riconosce tutto il testo viene applicata. I gruppi
        nominati devono contenere numeri. Le modifiche si applicano ai programmi
        con «Aggiorna dati di calcolo».
      </p>
      <details>
        <summary>Guida alle formule</summary>
        <p>
          Variabili: reps, sets, max1rm e gruppi numerici della regex.
          Operazioni: + − * / ^, confronti &lt; &gt; &lt;= &gt;= == !=.
          Funzioni: if(condizione, sì, no), min, max, abs, round(numero,
          decimali), floor, ceil, pct(reps, rpe). pct restituisce una frazione,
          per esempio 0.739. Usare il punto decimale nelle formule.
        </p>
        <p>
          Il suggerimento RPE è un intervallo di ±2,5% sul carico della tabella,
          con estremi arrotondati al passo dell’esercizio. Il cap è un limite,
          l’intervallo resta una prescrizione separata. Lasciare vuoti i
          risultati non utilizzati. Regex e formule incomplete si possono
          salvare, ma non producono stime.
        </p>
      </details>
      {draft.rules.map((r, i) => (
        <details className="rule-editor" key={r.id}>
          <summary>
            {i + 1}. {r.name || "Nuova regola"} · {r.example}
          </summary>
          <div className="calculator-form">
            {(
              [
                "name",
                "pattern",
                "load",
                "low",
                "high",
                "cap",
                "example",
              ] as const
            ).map((k) => (
              <label key={k}>
                {
                  {
                    name: "Nome",
                    pattern: "Regex (gruppi nominati)",
                    load: "Formula carico",
                    low: "Formula minimo intervallo",
                    high: "Formula massimo intervallo",
                    cap: "Formula cap",
                    example: "Esempio",
                  }[k]
                }
                <Input
                  value={r[k]}
                  onChange={(e) => updateRule(i, k, e.target.value)}
                />
              </label>
            ))}
            <div className="backup-actions">
              <Button
                variant="outline"
                disabled={i === 0}
                onClick={() => {
                  const rules = [...draft.rules];
                  [rules[i - 1], rules[i]] = [rules[i], rules[i - 1]];
                  setDraft({ ...draft, rules });
                }}
              >
                Sposta su
              </Button>
              <Button
                variant="outline"
                disabled={i === draft.rules.length - 1}
                onClick={() => {
                  const rules = [...draft.rules];
                  [rules[i + 1], rules[i]] = [rules[i], rules[i + 1]];
                  setDraft({ ...draft, rules });
                }}
              >
                Sposta giù
              </Button>
              <Button variant="outline" onClick={() => setSample(r.example)}>
                Usa esempio
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  setDraft({
                    ...draft,
                    rules: draft.rules.filter((x) => x.id !== r.id),
                  })
                }
              >
                Rimuovi regola
              </Button>
            </div>
          </div>
        </details>
      ))}
      <Button
        variant="outline"
        onClick={() =>
          setDraft({
            ...draft,
            rules: [
              ...draft.rules,
              {
                id: crypto.randomUUID(),
                name: "Nuova regola",
                pattern: "",
                load: "",
                low: "",
                high: "",
                cap: "",
                example: "",
              },
            ],
          })
        }
      >
        Aggiungi regola
      </Button>
      <fieldset className="calculator-preview">
        <legend>Prova immediata</legend>
        <label>
          Intensità
          <Input value={sample} onChange={(e) => setSample(e.target.value)} />
        </label>
        {[
          { label: "Reps prescritte", v: reps, set: setReps },
          { label: "1RM confermato (kg)", v: max, set: setMax },
        ].map((x) => (
          <label key={x.label}>
            {x.label}
            <Input
              type="number"
              step="any"
              value={x.v}
              onChange={(e) => x.set(Number(e.target.value))}
            />
          </label>
        ))}
        <Button disabled={testing} onClick={() => void test()}>
          Prova calcolo
        </Button>
        {preview && <p role="status">{preview}</p>}
      </fieldset>
      <details>
        <summary>Passi di carico per esercizio</summary>
        <p>
          Default 2,5 kg. Il passo specificato nei massimali del cliente ha
          precedenza.
        </p>
        <div className="calculator-preview">
          <label>
            Esercizio
            <select
              aria-label="Esercizio passo carico"
              value={stepExercise}
              onChange={(e) => setStepExercise(e.target.value)}
            >
              <option value="">Scegli esercizio</option>
              {data.exercises.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Passo (kg)
            <Input
              type="number"
              step="any"
              min="0.001"
              value={stepValue}
              onChange={(e) => setStepValue(Number(e.target.value))}
            />
          </label>
          <Button
            variant="outline"
            disabled={!stepExercise || stepValue <= 0}
            onClick={() =>
              setDraft({
                ...draft,
                steps: { ...draft.steps, [stepExercise]: stepValue },
              })
            }
          >
            Imposta passo
          </Button>
        </div>
        {Object.entries(draft.steps ?? {}).map(([id, step]) => (
          <div className="client-item" key={id}>
            <span>
              {data.exercises.find((e) => e.id === id)?.name ?? id} · {step} kg
            </span>
            <Button
              variant="ghost"
              onClick={() => {
                const steps = { ...draft.steps };
                delete steps[id];
                setDraft({ ...draft, steps });
              }}
            >
              Ripristina default
            </Button>
          </div>
        ))}
      </details>
      <details>
        <summary>Tabella RPE modificabile (%)</summary>
        <p>
          RTS: 1–12 reps, RPE 6,5–10. PowerSheets: estensione RPE 5–6, fino a 10
          reps. Celle vuote: nessuna stima.
        </p>
        <div className="rpe-table-scroll">
          <table className="rpe-table">
            <thead>
              <tr>
                <th>RPE / Reps</th>
                {repColumns.map((r) => (
                  <th key={r}>{r}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rpeRows.map((rpe) => (
                <tr key={rpe}>
                  <th>{rpe}</th>
                  {repColumns.map((r) => (
                    <td key={r}>
                      <input
                        aria-label={`${r} reps RPE ${rpe}`}
                        type="number"
                        min="0.01"
                        max="100"
                        step="any"
                        value={
                          draft.chart[`${r}|${rpe}`] === undefined
                            ? ""
                            : Number(
                                (draft.chart[`${r}|${rpe}`] * 100).toFixed(4),
                              )
                        }
                        onChange={(e) => {
                          const chart = { ...draft.chart };
                          if (e.target.value === "")
                            delete chart[`${r}|${rpe}`];
                          else
                            chart[`${r}|${rpe}`] = Number(e.target.value) / 100;
                          setDraft({ ...draft, chart });
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="calculator-preview">
          {[
            { label: "Nuove reps", v: newReps, set: setNewReps },
            { label: "Nuovo RPE", v: newRpe, set: setNewRpe },
            { label: "Percentuale", v: newPercent, set: setNewPercent },
          ].map((x) => (
            <label key={x.label}>
              {x.label}
              <Input
                type="number"
                step="any"
                value={x.v}
                onChange={(e) => x.set(Number(e.target.value))}
              />
            </label>
          ))}
          <Button
            variant="outline"
            onClick={() =>
              setDraft({
                ...draft,
                chart: {
                  ...draft.chart,
                  [`${newReps}|${newRpe}`]: newPercent / 100,
                },
              })
            }
          >
            Aggiungi combinazione
          </Button>
        </div>
      </details>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            onData(await request("saveCalculator", draft));
            setMessage(
              "Regole salvate. I programmi esistenti mantengono la propria versione.",
            );
          } catch (e) {
            setMessage((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Salva regole e tabella
      </Button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
