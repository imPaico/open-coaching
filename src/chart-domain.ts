export function adaptiveChartDomain([minimum, maximum]: readonly [
  number,
  number,
]): [number, number] {
  const padding =
    maximum > minimum
      ? (maximum - minimum) * 0.25
      : Math.max(2.5, maximum * 0.025);
  return [Math.max(0, minimum - padding), maximum + padding];
}
