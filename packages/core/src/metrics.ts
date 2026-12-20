export interface MetricLabels {
  readonly [name: string]: string;
}

interface CounterRecord {
  help: string;
  value: number;
  labels: MetricLabels;
}

type GaugeRecord = CounterRecord;

interface HistogramRecord {
  help: string;
  count: number;
  sum: number;
  labels: MetricLabels;
}

export class MetricsRegistry {
  private readonly counters = new Map<string, CounterRecord>();
  private readonly gauges = new Map<string, GaugeRecord>();
  private readonly histograms = new Map<string, HistogramRecord>();

  increment(name: string, amount = 1, labels: MetricLabels = {}, help = ""): number {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error(`Metric increment for "${name}" must be a non-negative number.`);
    }
    const key = metricKey(name, labels);
    const existing = this.counters.get(key);
    const value = (existing?.value ?? 0) + amount;
    this.counters.set(key, { help: existing?.help ?? help, value, labels: { ...labels } });
    return value;
  }

  set(name: string, value: number, labels: MetricLabels = {}, help = ""): number {
    if (!Number.isFinite(value)) {
      throw new Error(`Gauge value for "${name}" must be finite.`);
    }
    this.gauges.set(metricKey(name, labels), { help, value, labels: { ...labels } });
    return value;
  }

  observe(name: string, value: number, labels: MetricLabels = {}, help = ""): void {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Histogram observation for "${name}" must be a non-negative number.`);
    }
    const key = metricKey(name, labels);
    const existing = this.histograms.get(key);
    if (existing) {
      existing.count += 1;
      existing.sum += value;
      return;
    }
    this.histograms.set(key, { help, count: 1, sum: value, labels: { ...labels } });
  }

  renderPrometheus(additionalLines: readonly string[] = []): string {
    const lines = [...additionalLines];
    this.renderRecords(lines, "counter", this.counters);
    this.renderRecords(lines, "gauge", this.gauges);
    const emitted = new Set<string>();
    for (const [key, record] of this.histograms) {
      const name = metricNameFromKey(key);
      if (!emitted.has(name)) {
        lines.push(`# TYPE ${name} histogram`);
        if (record.help) lines.push(`# HELP ${name} ${escapeHelp(record.help)}`);
        emitted.add(name);
      }
      const labels = formatLabels(record.labels);
      lines.push(`${name}_bucket${formatLabels({ ...record.labels, le: "+Inf" })} ${record.count}`);
      lines.push(`${name}_count${labels} ${record.count}`);
      lines.push(`${name}_sum${labels} ${record.sum}`);
    }
    return `${lines.filter(Boolean).join("\n")}\n`;
  }

  private renderRecords(
    lines: string[],
    type: "counter" | "gauge",
    records: ReadonlyMap<string, CounterRecord>,
  ): void {
    const emitted = new Set<string>();
    for (const [key, record] of records) {
      const name = metricNameFromKey(key);
      if (!emitted.has(name)) {
        lines.push(`# TYPE ${name} ${type}`);
        if (record.help) {
          lines.push(`# HELP ${name} ${escapeHelp(record.help)}`);
        }
        emitted.add(name);
      }
      lines.push(`${name}${formatLabels(record.labels)} ${record.value}`);
    }
  }
}

function metricKey(name: string, labels: MetricLabels): string {
  validateMetricName(name);
  const normalized = Object.entries(labels)
    .map(([label, value]) => {
      validateMetricName(label);
      return [label, value] as const;
    })
    .sort(([left], [right]) => left.localeCompare(right));
  return `${name}\0${JSON.stringify(normalized)}`;
}

function metricNameFromKey(key: string): string {
  return key.split("\0", 1)[0] ?? "";
}

function formatLabels(labels: MetricLabels): string {
  const entries = Object.entries(labels).sort(([left], [right]) => left.localeCompare(right));
  if (entries.length === 0) {
    return "";
  }
  return `{${entries
    .map(
      ([name, value]) =>
        `${name}="${value
          .replaceAll("\\", "\\\\")
          .replaceAll('"', '\\"')
          .replaceAll("\n", "\\n")
          .replaceAll("\r", "\\r")}"`,
    )
    .join(",")}}`;
}

function validateMetricName(name: string): void {
  if (!/^[a-zA-Z_:][a-zA-Z0-9_:]*$/u.test(name)) {
    throw new Error(`Invalid Prometheus metric name "${name}".`);
  }
}

function escapeHelp(help: string): string {
  return help.replaceAll("\\", "\\\\").replaceAll("\n", "\\n");
}
