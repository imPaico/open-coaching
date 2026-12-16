import type { RmRow, RmPreview } from "./client-rm";
const kgFormat = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 3 });
export const weight = (kg: number | null) =>
  kg === null ? "Non registrato" : `${kgFormat.format(kg)} kg`;

export const kind = (row: RmRow) =>
  row.kg === null
    ? "Non registrato"
    : row.kind === "measured"
      ? "Rilevato"
      : "Stimato";

export function RmComparison({
  preview,
}: {
  preview: Pick<RmPreview, "before" | "after">;
}) {
  return (
    <div className="rm-confirm-table">
      <table>
        <thead>
          <tr>
            <th>RM</th>
            <th>Prima</th>
            <th>Dopo</th>
          </tr>
        </thead>
        <tbody>
          {preview.before.map((row, i) => {
            const after = preview.after[i],
              changed = row.kg !== after.kg || row.kind !== after.kind;
            return (
              <tr key={row.reps} className={changed ? "rm-changed" : ""}>
                <th scope="row">{row.reps}RM</th>
                <td>
                  {row.kg === null ? "-" : weight(row.kg)}
                  {row.kg !== null && <small>{kind(row)}</small>}
                </td>
                <td>
                  {after.kg === null ? "-" : weight(after.kg)}
                  {after.kg !== null && (
                    <small>
                      {kind(after)}
                      {row.kg !== null &&
                      after.kg !== null &&
                      after.kg !== row.kg
                        ? after.kg > row.kg
                          ? " · Aumento"
                          : " · Diminuzione"
                        : ""}
                    </small>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
