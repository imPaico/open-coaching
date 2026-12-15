export const clientLifts = [
  {
    id: "fedb:Barbell_Full_Squat",
    name: "Squat",
    color: "#137960",
    dash: undefined,
  },
  {
    id: "fedb:Barbell_Bench_Press_-_Medium_Grip",
    name: "Panca",
    color: "#3868ad",
    dash: "7 4",
  },
  {
    id: "fedb:Barbell_Deadlift",
    name: "Stacco",
    color: "#96511D",
    dash: "2 4",
  },
] as const;

export const isClientLift = (id: string) =>
  clientLifts.some((lift) => lift.id === id);

export function initialMaximumReferences(exerciseIds: Set<string>) {
  const [, bench, deadlift] = clientLifts;
  const pairs = [
    ["fedb:Bench_Press_-_Powerlifting", bench.id],
    ["fedb:Sumo_Deadlift", deadlift.id],
  ];
  return Object.fromEntries(
    pairs.filter(([id, lift]) => exerciseIds.has(id) && exerciseIds.has(lift)),
  );
}
