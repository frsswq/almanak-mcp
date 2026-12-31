function niceStep(rough) {
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].find((size) => size * magnitude >= rough) * magnitude;
}

const clean = (value) => Number(value.toPrecision(12));

export function linearTicks(max, count) {
  if (!(max > 0) || !Number.isFinite(max) || !Number.isInteger(count) || count < 1) return [];
  const step = niceStep(max / count);
  if (!(step > 0) || !Number.isFinite(step)) return [0, max];
  return Array.from({ length: Math.floor(max / step + 1e-12) + 1 }, (_, i) => clean(i * step))
    .filter((tick) => tick <= max);
}

// Uses powers of ten, then the steps between them, then even steps for a range
// that is too narrow for either.
export function logTicks(min, max, count) {
  if (!(min > 0 && max > min) || !Number.isFinite(max) || !Number.isInteger(count) || count < 1)
    return [];
  if (count === 1) return [min];
  const first = Math.floor(Math.log10(min));
  const last = Math.ceil(Math.log10(max));
  const powers = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const ticksFor = (sizes) =>
    powers
      .flatMap((power) => sizes.map((size) => Number(`${size}e${power}`)))
      .filter((tick) => tick >= min && tick <= max);
  const decades = ticksFor([1]);
  if (decades.length >= 3) {
    const skip = Math.ceil(decades.length / count);
    return decades.filter((_, i) => i % skip === 0);
  }
  const finer = [[1, 2, 5], [1, 3]].map(ticksFor).find((ticks) => ticks.length <= count) ?? decades;
  if (finer.length >= 2) return finer;
  const rangeTicks = (step) => {
    if (!(step > 0)) return [min, max];
    const start = Math.ceil(min / step - 1e-12);
    const end = Math.floor(max / step + 1e-12);
    return Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => clean((start + i) * step))
      .filter((tick) => tick >= min && tick <= max);
  };
  let step = niceStep((max - min) / count);
  let ticks = rangeTicks(step);
  for (let tries = 0; tries < 8 && ticks.length < 2; tries++) {
    step = niceStep(step / 2.5);
    ticks = rangeTicks(step);
  }
  // Rounding can merge adjacent labels when the range is very narrow.
  if (ticks.length < 2 || new Set(ticks).size !== ticks.length) return [min, max];
  if (ticks.length <= count) return ticks;
  const skip = Math.ceil(ticks.length / count);
  const reduced = ticks.filter((_, i) => i % skip === 0);
  return reduced.length >= 2 ? reduced : [ticks[0], ticks.at(-1)];
}
