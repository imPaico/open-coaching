import { clientLifts } from "./client-history";
import type { CalculationSnapshot } from "./intensity";

export function ProgramReferenceMaxima({
  calculation,
  picking = false,
  selectedId,
  onSelect,
}: {
  calculation?: CalculationSnapshot;
  picking?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  return (
    <section
      className="program-reference-maxima"
      aria-label="Massimali di riferimento"
    >
      <h2 className="sr-only">Massimali di riferimento</h2>
      <dl>
        {clientLifts.map((lift) => {
          const max = calculation?.maxima.find(
            (item) => item.exercise_id === lift.id,
          );
          return (
            <div
              className="program-reference-lift"
              key={lift.id}
              data-reference-readable={picking || undefined}
              title={
                max
                  ? `Riferimento del ${max.date.split("-").reverse().join("/")}`
                  : "Non disponibile"
              }
            >
              <dt>{lift.name}</dt>
              <dd>
                {picking && max ? (
                  <button
                    type="button"
                    className="program-maximum-candidate"
                    data-reference-allowed
                    aria-label={`Usa massimale ${lift.name}: ${max.kg.toLocaleString("it-IT")} kg`}
                    aria-pressed={selectedId === lift.id}
                    onClick={() => onSelect?.(lift.id)}
                  >
                    <span className="program-reference-weight">
                      {max.kg.toLocaleString("it-IT", {
                        maximumFractionDigits: 3,
                      })}
                      <span className="program-reference-unit"> kg</span>
                    </span>
                  </button>
                ) : (
                  <span className="program-reference-weight">
                    {max ? (
                      <>
                        {max.kg.toLocaleString("it-IT", {
                          maximumFractionDigits: 3,
                        })}
                        <span className="program-reference-unit"> kg</span>
                      </>
                    ) : (
                      <span aria-hidden="true">—</span>
                    )}
                  </span>
                )}
                <span className="program-reference-date sr-only">
                  {max ? (
                    <>
                      <span className="sr-only">Riferimento del </span>
                      <time dateTime={max.date}>
                        {max.date.split("-").reverse().join("/")}
                      </time>
                    </>
                  ) : (
                    "Non disponibile"
                  )}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
