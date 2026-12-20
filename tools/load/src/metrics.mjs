export function percentile(values, fraction) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(0, Math.ceil(fraction * sorted.length) - 1);
  return round(sorted[index]);
}

export function latencySummary(values) {
  return {
    samples: values.length,
    minMs: values.length === 0 ? 0 : round(Math.min(...values)),
    p50Ms: percentile(values, 0.5),
    p95Ms: percentile(values, 0.95),
    p99Ms: percentile(values, 0.99),
    maxMs: values.length === 0 ? 0 : round(Math.max(...values)),
  };
}

export function round(value) {
  return Math.round(value * 1000) / 1000;
}
