// Citizens filing tax certificates: draft, ID upload, submit. Exercises the gapless registration counter
// (one locked row per submit, ADR 0005), the outbox and the document lock across services.
// Every iteration creates a real request: run it against a database you can reset (docker compose down -v).
//   docker compose --profile app --profile loadtest run --rm k6 run /loadtest/submit.js
import http from 'k6/http'
import { check } from 'k6'
import { CASE_API, DOCUMENT_API, citizenTokens, json } from './lib.js'

const idCard = open('/fixtures/fictional-id-card.png', 'b')
const RATE = Number(__ENV.SUBMIT_RATE || 5)

export const options = {
  scenarios: {
    citizens: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 20,
      maxVUs: 60,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:submit}': ['p(95)<1500'],
    checks: ['rate>0.99'],
  },
}

export function setup() {
  return { tokens: citizenTokens() }
}

export default function ({ tokens }) {
  const token = tokens[__VU % tokens.length]

  const draft = http.post(`${CASE_API}/api/cases`, JSON.stringify({
    requestTypeCode: 'TAX_CERTIFICATE',
    formData: { cnp: '1960101330019', address: 'Str. Mărăști 5, Suceava', purpose: 'BANK' },
  }), { ...json(token), tags: { name: 'create draft' } })
  if (!check(draft, { 'draft created': (r) => r.status === 201 })) return
  const caseId = draft.json('id')

  const upload = http.post(`${DOCUMENT_API}/api/documents`, {
    caseId,
    documentType: 'ID_CARD',
    file: http.file(idCard, 'buletin.png', 'image/png'),
  }, { headers: { Authorization: `Bearer ${token}` }, tags: { name: 'upload' } })
  if (!check(upload, { 'document uploaded': (r) => r.status === 201 })) return

  const submit = http.post(`${CASE_API}/api/cases/${caseId}/submit`, null, { ...json(token), tags: { name: 'submit' } })
  check(submit, { 'submitted with a number': (r) => r.status === 200 && /^CD-\d{4}-\d{6}$/.test(r.json('registrationNumber')) })
}
