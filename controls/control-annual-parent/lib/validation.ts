import { ApiError } from "./errors";

export function validateSurveyDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(422, "VALIDATION_ERROR", "surveyDate 需为 YYYY-MM-DD 格式", ["surveyDate"]);
  }
  const parsed = new Date(value + "T00:00:00.000Z");
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new ApiError(422, "VALIDATION_ERROR", "surveyDate 不是真实日期", ["surveyDate"]);
  }
  return value;
}

export function optionalInteger(value: unknown, field: string, label: string): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new ApiError(422, "VALIDATION_ERROR", `${label}需为整数`, [field]);
  }
  return value;
}

export function optionalString(value: unknown, field: string, label: string, maxLength: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new ApiError(422, "VALIDATION_ERROR", `${label}需为文本`, [field]);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ApiError(422, "VALIDATION_ERROR", `${label}过长`, [field]);
  }
  return trimmed === "" ? null : trimmed;
}

export function optionalNote(value: unknown, field = "notes", maxLength = 2000): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new ApiError(422, "VALIDATION_ERROR", "备注需为文本", [field]);
  }
  if (value.length > maxLength) {
    throw new ApiError(422, "VALIDATION_ERROR", "备注过长", [field]);
  }
  return value;
}
