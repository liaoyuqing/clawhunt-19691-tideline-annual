export type SurveyStatus = "draft" | "submitted";

export interface StationRow {
  code: string;
  name: string;
  habitat: string;
  description: string;
}

export interface TaxonRow {
  code: string;
  name: string;
  group_name: string;
  description: string;
  parent_code: string | null;
  effective_from: string | null;
  retired_on: string | null;
}

export interface SurveyRow {
  id: number;
  station_code: string;
  station_name: string;
  survey_date: string;
  status: SurveyStatus;
  observer: string;
  protocol: string | null;
  duration_minutes: number | null;
  distance_meters: number | null;
  notes: string;
  created_at: string;
  submitted_at: string | null;
  observation_count: number;
}

export interface ObservationRow {
  id: number;
  survey_id: number;
  taxon_code: string;
  taxon_name: string;
  individuals: number;
  breeding_code: string | null;
  note: string;
  created_at: string;
}

export interface RawRow {
  survey_id: number;
  station_code: string;
  survey_date: string;
  status: string;
  observer: string;
  taxon_code: string;
  taxon_name: string;
  individuals: number;
  observation_note: string;
  survey_note: string;
  protocol: string | null;
  duration_minutes: number | null;
  distance_meters: number | null;
  breeding_code: string | null;
}
