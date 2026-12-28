import { assert, assertEqual, CheckError } from "./harness.mjs";

export function validDraft(overrides = {}) {
  return {
    stationCode: "S01",
    surveyDate: "2026-06-15",
    protocol: "stationary",
    durationMinutes: 60,
    distanceMeters: null,
    notes: "verifier",
    ...overrides
  };
}

export async function createDraft(http, overrides = {}, expectedStatus = 201) {
  const res = await http.post("/api/surveys", validDraft(overrides));
  if (expectedStatus === 201) {
    assertEqual(res.status, 201, `POST /api/surveys (${JSON.stringify(overrides)})`);
    assert(res.json?.survey?.id, "create survey response missing survey.id");
    return res.json.survey;
  }
  return res;
}

export async function addObservation(http, surveyId, body, expectedStatus = 201) {
  const res = await http.post(`/api/surveys/${surveyId}/observations`, body);
  if (expectedStatus === 201) {
    assertEqual(res.status, 201, `POST observation ${JSON.stringify(body)}`);
    assert(res.json?.observation?.id, "add observation response missing observation.id");
    return res.json.observation;
  }
  return res;
}

export async function submitSurvey(http, surveyId, expectedStatus = 200) {
  const res = await http.post(`/api/surveys/${surveyId}/submit`);
  if (expectedStatus === 200) {
    assertEqual(res.status, 200, `POST submit survey #${surveyId}`);
    return res.json.survey;
  }
  return res;
}

export async function createSubmitted(http, options = {}) {
  const survey = await createDraft(http, options.survey ?? {});
  const observations = options.observations ?? [{ taxonCode: "TL-001", individuals: 2 }];
  for (const observation of observations) {
    await addObservation(http, survey.id, { individuals: 1, ...observation });
  }
  await submitSurvey(http, survey.id);
  return survey;
}

export async function getSurvey(http, id) {
  const res = await http.get(`/api/surveys/${id}`);
  assertEqual(res.status, 200, `GET /api/surveys/${id}`);
  assert(res.json?.survey && Array.isArray(res.json.observations), "survey detail shape");
  return res.json;
}

export function throwIfFailed(res, label) {
  if (res.status >= 400) throw new CheckError(`${label}: HTTP ${res.status} ${String(res.text).slice(0, 300)}`);
  return res;
}

export { assert, assertEqual };
