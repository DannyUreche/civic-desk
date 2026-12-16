// Anonymous visitors on the public pages: catalog, figures and open jobs (no rate-limited endpoint).
//   docker compose --profile app --profile loadtest run --rm k6 run /loadtest/browse.js
import http from 'k6/http'
import { check, sleep } from 'k6'
import { CASE_API, DOCUMENT_API } from './lib.js'

export const options = {
  scenarios: {
    visitors: {
      executor: 'ramping-vus',
      stages: [
        { duration: '30s', target: 50 },
        { duration: '1m', target: 50 },
        { duration: '15s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:catalog}': ['p(95)<500'],
    'http_req_duration{name:stats}': ['p(95)<500'],
    'http_req_duration{name:jobs}': ['p(95)<500'],
  },
}

export default function () {
  const pages = http.batch([
    ['GET', `${CASE_API}/api/public/request-types`, null, { tags: { name: 'catalog' } }],
    ['GET', `${CASE_API}/api/public/stats`, null, { tags: { name: 'stats' } }],
    ['GET', `${DOCUMENT_API}/api/public/dossiers`, null, { tags: { name: 'jobs' } }],
  ])
  check(pages, { 'public pages answer 200': (r) => r.every((x) => x.status === 200) })
  // A visitor reads for a moment before the next page.
  sleep(1 + Math.random())
}
