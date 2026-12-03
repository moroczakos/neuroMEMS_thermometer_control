export interface AxisLimits {
  minimum: number | null;
  maximum: number | null;
}

export function parseAxisLimit(value: string): number | null | undefined {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function validateAxisLimits(limits: AxisLimits): boolean {
  return limits.minimum === null || limits.maximum === null || limits.minimum < limits.maximum;
}
