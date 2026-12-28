import type { SurveyStatus, TaxonRow } from "./types";

export type EffortMode = "draft" | "submit";

export interface EffortFields {
  protocol: string | null;
  durationMinutes: number | null;
  distanceMeters: number | null;
}

export const PROTOCOL_VALUES = ["stationary", "traveling"] as const;
export const BREEDING_CODE_VALUES = ["P1", "P2", "R1", "R2", "C1", "C2"] as const;

export type BreedingLevel = "possible" | "probable" | "confirmed";

const BREEDING_LEVEL: Record<string, BreedingLevel> = {
  P1: "possible",
  P2: "possible",
  R1: "probable",
  R2: "probable",
  C1: "confirmed",
  C2: "confirmed"
};

export function breedingLevelFor(code: string | null | undefined): BreedingLevel | null {
  if (!code) return null;
  return BREEDING_LEVEL[code] ?? null;
}

export function normalizeBreedingCode(value: unknown): { value: string | null; valid: boolean } {
  if (value === undefined || value === null) return { value: null, valid: true };
  if (typeof value !== "string") return { value: null, valid: false };
  const trimmed = value.trim();
  if (trimmed === "") return { value: null, valid: true };
  if ((BREEDING_CODE_VALUES as readonly string[]).includes(trimmed)) return { value: trimmed, valid: true };
  return { value: null, valid: false };
}

export function effortErrors(fields: EffortFields, mode: EffortMode): string[] {
  const errors: string[] = [];
  if (mode === "submit" && fields.protocol === null) errors.push("protocol");
  if (
    fields.protocol !== null &&
    fields.protocol !== "stationary" &&
    fields.protocol !== "traveling"
  ) {
    errors.push("protocol");
  }
  if (fields.durationMinutes === null) {
    if (mode === "submit") errors.push("durationMinutes");
  } else if (
    !Number.isInteger(fields.durationMinutes) ||
    fields.durationMinutes < 1 ||
    fields.durationMinutes > 1440
  ) {
    errors.push("durationMinutes");
  }
  if (fields.protocol === "stationary") {
    if (fields.distanceMeters !== null) errors.push("distanceMeters");
  } else if (fields.protocol === "traveling") {
    if (fields.distanceMeters === null) {
      if (mode === "submit") errors.push("distanceMeters");
    } else if (
      !Number.isInteger(fields.distanceMeters) ||
      fields.distanceMeters < 1 ||
      fields.distanceMeters > 100000
    ) {
      errors.push("distanceMeters");
    }
  } else if (fields.distanceMeters !== null) {
    errors.push("distanceMeters");
  }
  return Array.from(new Set(errors));
}

export function effortStatusFor(status: SurveyStatus, fields: EffortFields): "valid" | "incomplete" | "legacy-incomplete" {
  const complete = effortErrors(fields, "submit").length === 0;
  if (status === "submitted") return complete ? "valid" : "legacy-incomplete";
  return complete ? "valid" : "incomplete";
}

export function parseEffortPatch(
  body: Record<string, unknown>,
  current: EffortFields,
  mode: EffortMode
): { fields: EffortFields; errors: string[] } {
  const typeErrors: string[] = [];
  let protocol = current.protocol;
  if (Object.prototype.hasOwnProperty.call(body, "protocol")) {
    const value = body.protocol;
    if (value === null || value === undefined) protocol = null;
    else if (typeof value === "string") protocol = value.trim() === "" ? null : value.trim();
    else typeErrors.push("protocol");
  }
  let durationMinutes = current.durationMinutes;
  if (Object.prototype.hasOwnProperty.call(body, "durationMinutes")) {
    const value = body.durationMinutes;
    if (value === null || value === undefined) durationMinutes = null;
    else if (typeof value === "number" && Number.isInteger(value)) durationMinutes = value;
    else typeErrors.push("durationMinutes");
  }
  let distanceMeters = current.distanceMeters;
  if (Object.prototype.hasOwnProperty.call(body, "distanceMeters")) {
    const value = body.distanceMeters;
    if (value === null || value === undefined) distanceMeters = null;
    else if (typeof value === "number" && Number.isInteger(value)) distanceMeters = value;
    else typeErrors.push("distanceMeters");
  }
  const fields: EffortFields = { protocol, durationMinutes, distanceMeters };
  const errors = Array.from(new Set([...typeErrors, ...effortErrors(fields, mode)]));
  return { fields, errors };
}

export function fieldOrder(fields: string[]): string[] {
  const order = ["protocol", "durationMinutes", "distanceMeters"];
  return order.filter((name) => fields.includes(name)).concat(fields.filter((name) => !order.includes(name)));
}

export type TaxonLifecycle = "effective" | "not_effective" | "retired";

export function taxonLifecycle(taxon: TaxonRow, date: string): TaxonLifecycle {
  if (taxon.retired_on && date >= taxon.retired_on) return "retired";
  if (taxon.effective_from && date < taxon.effective_from) return "not_effective";
  return "effective";
}