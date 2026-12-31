function niceStep(rough) {
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].find((size) => size * magnitude >= rough) * magnitude;
}

export function linearTicks(max, count) {
  const step = niceStep(max / count);
  return Array.from({ length: Math.floor(max / step) + 1 }, (_, index) => index * step);
}

// Uses powers of ten, then the steps between them, then even steps for a range
// that is too narrow for either.
export function logTicks(min, max, count) {
  const first = Math.floor(Math.log10(min));
  const last = Math.ceil(Math.log10(max));
  const powers = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  const ticksFor = (sizes) =>
    powers
      .flatMap((power) => sizes.map((size) => Number(`${size}e${power}`)))
      .filter((tick) => tick >= min && tick <= max);
  const decades = ticksFor([1]);
  if (decades.length >= 3) {
    const skip = Math.ceil(decades.length / count);
    return decades.filter((_, index) => index % skip === 0);
  }
  const finer = [[1, 2, 5], [1, 3]].map(ticksFor).find((ticks) => ticks.length <= count) ?? decades;
  if (finer.length >= 2) return finer;
  const step = niceStep((max - min) / count);
  const start = Math.ceil(min / step);
  return Array.from(
    { length: Math.floor(max / step) - start + 1 },
    (_, index) => (start + index) * step,
  );
}
