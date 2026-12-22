import type { Measure, MeasureKind, RecordValue } from './types';

interface KindInfo {
  label: string;
  /** Unit choices; empty lets the user type their own. */
  units: string[];
  defaultUnit: string;
}

export const KINDS: Record<MeasureKind, KindInfo> = {
  duration: { label: 'Duration', units: ['min', 'h'], defaultUnit: 'min' },
  distance: { label: 'Distance', units: ['m', 'km', 'mi'], defaultUnit: 'km' },
  reps: { label: 'Repetitions', units: ['reps'], defaultUnit: 'reps' },
  weight: { label: 'Weight', units: ['kg', 'lb'], defaultUnit: 'kg' },
  quantity: { label: 'Quantity', units: [], defaultUnit: 'pages' },
  number: { label: 'Other number', units: [], defaultUnit: '' },
  journal: { label: 'Journal entry', units: [], defaultUnit: '' },
};

export const newMeasure = (kind: MeasureKind, unit = KINDS[kind].defaultUnit): Measure => ({
  id: crypto.randomUUID(),
  kind,
  unit,
});

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

export const formatValue = (v: RecordValue) => formatNumber(v.value, v.unit);

export const describeMeasures = (measures: Measure[]) =>
  measures.length === 0
    ? 'Checkbox'
    : measures
        .map((m) => (m.unit ? `${KINDS[m.kind].label} (${m.unit})` : KINDS[m.kind].label))
        .join(', ');

// Size of each unit in its group's base unit.
const FACTORS: Record<string, [group: string, factor: number]> = {
  min: ['time', 1],
  h: ['time', 60],
  m: ['length', 1],
  km: ['length', 1000],
  mi: ['length', 1609.344],
  kg: ['mass', 1],
  lb: ['mass', 0.45359237],
};

/** Null when the units can't be compared, such as pages and chapters. */
export function convert(value: number, from: string, to: string): number | null {
  if (from.trim().toLowerCase() === to.trim().toLowerCase()) return value;
  const a = FACTORS[from];
  const b = FACTORS[to];
  return a && b && a[0] === b[0] ? (value * a[1]) / b[1] : null;
}

export const formatNumber = (value: number, unit = '') =>
  unit ? `${number.format(value)} ${unit}` : number.format(value);

export type ParsedValues = { values: RecordValue[] } | { error: string };

/** Turns form input, keyed by measure id, into validated values. */
export function parseValues(
  measures: Measure[],
  input: Record<string, number | string | null | undefined>,
  note: string,
): ParsedValues {
  const values: RecordValue[] = [];
  for (const m of measures) {
    if (m.kind === 'journal') continue;
    const raw = input[m.id];
    if (raw === undefined || raw === null || raw === '') continue;
    const value = Number(raw);
    const label = KINDS[m.kind].label;
    if (!Number.isFinite(value)) return { error: `${label} needs to be a number.` };
    if (m.kind !== 'number' && value <= 0) return { error: `${label} needs to be more than 0.` };
    if ((m.kind === 'reps') && !Number.isInteger(value))
      return { error: `${label} needs to be a whole number.` };
    values.push({ measureId: m.id, kind: m.kind, unit: m.unit, value });
  }
  const journal = measures.some((m) => m.kind === 'journal');
  if (measures.length > 0 && values.length === 0 && !(journal && note.trim())) {
    return {
      error: journal && measures.length === 1 ? 'Write something first.' : 'Enter a measurement first.',
    };
  }
  return { values };
}
