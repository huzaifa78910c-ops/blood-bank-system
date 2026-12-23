/**
 * NFR-01 load test: 100 concurrent users against a RUNNING server.
 * Normally started by `npm run perf -w server` (scripts/perf.ts), which runs it
 * against a temporary copy of the app on port 4100 with its own temporary database.
 *
 * Signs in the 20 perf_staff_* accounts created by perf:seed (rate limit
 * allows that), then 100 workers share those sessions and loop through a mix
 * of page loads and search / stock queries. Prints p50 / p95 / p99 / max
 * response time per request type and checks the SRS targets:
 * pages under 2.0 s, search and stock queries under 3 s (95th percentile),
 * with no errors. Writes the result to perf-results.json.
 */
import { writeFileSync } from 'node:fs';
import { BLOOD_GROUPS } from '@bbms/shared';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]! : fallback;
};
const BASE = arg('url', 'http://localhost:4000');
const USERS = Number(arg('users', '100'));
const SECONDS = Number(arg('seconds', '60'));
const PASSWORD = 'PerfTest123';

interface Session {
  cookie: string;
}
type Kind = 'page' | 'query';
interface Scenario {
  name: string;
  kind: Kind;
  path: () => string;
}
const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)]!;
const CITIES = ['Lahore', 'Karachi', 'Multan', 'Quetta'];

async function login(n: number): Promise<Session> {
  const csrfRes = await fetch(`${BASE}/api/auth/csrf`);
  const cookie0 = (csrfRes.headers.get('set-cookie') ?? '').split(';')[0]!;
  const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, Cookie: cookie0 },
    body: JSON.stringify({ identifier: `perf_staff_${String(n).padStart(2, '0')}`, password: PASSWORD }),
  });
  if (res.status !== 200) throw new Error(`login perf_staff_${n} failed: ${res.status} ${await res.text()}`);
  return { cookie: (res.headers.get('set-cookie') ?? cookie0).split(';')[0]! };
}

async function main() {
  // Static assets of the built web app (index.html references them).
  const html = await (await fetch(`${BASE}/`)).text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]!);
  const scenarios: Scenario[] = [
    { name: 'page: / (index.html)', kind: 'page', path: () => '/' },
    { name: 'page: /app/inventory (index.html)', kind: 'page', path: () => '/app/inventory' },
    ...assets.map((a) => ({ name: `page asset: ${a.replace(/-[\w]+\./, '.')}`, kind: 'page' as const, path: () => a })),
    { name: 'stock: inventory summary', kind: 'query', path: () => '/api/inventory/summary' },
    { name: 'stock: expiry alerts', kind: 'query', path: () => '/api/inventory/expiry-alerts' },
    { name: 'stock: units by group', kind: 'query', path: () => `/api/inventory/units?status=Available&bloodGroup=${encodeURIComponent(pick(BLOOD_GROUPS))}` },
    { name: 'search: availability', kind: 'query', path: () => `/api/availability?bloodGroup=${encodeURIComponent(pick(BLOOD_GROUPS))}&units=2` },
    { name: 'search: donors', kind: 'query', path: () => `/api/donors?bloodGroup=${encodeURIComponent(pick(BLOOD_GROUPS))}&city=${pick(CITIES)}&eligibility=Eligible` },
    { name: 'search: donor by name', kind: 'query', path: () => `/api/donors?search=${pick(['Khan', 'Ayesha', 'DNR-P00', 'Malik'])}` },
    { name: 'search: request queue', kind: 'query', path: () => `/api/requests?status=${pick(['Pending', 'Approved'])}` },
    { name: 'search: donations list', kind: 'query', path: () => '/api/donations?pageSize=20' },
  ];

  const sessions: Session[] = [];
  for (let i = 1; i <= 20; i++) sessions.push(await login(i));
  console.log(`Signed in ${sessions.length} staff sessions. Running ${USERS} concurrent users for ${SECONDS} s against ${BASE} ...`);

  const times = new Map<string, number[]>();
  const errors = new Map<string, number>();
  const deadline = Date.now() + SECONDS * 1000;
  async function worker(id: number) {
    const s = sessions[id % sessions.length]!;
    while (Date.now() < deadline) {
      const sc = pick(scenarios);
      const t = performance.now();
      try {
        const res = await fetch(BASE + sc.path(), { headers: { Cookie: s.cookie, Accept: sc.kind === 'query' ? 'application/json' : '*/*' } });
        await res.arrayBuffer();
        if (!res.ok) errors.set(sc.name, (errors.get(sc.name) ?? 0) + 1);
      } catch {
        errors.set(sc.name, (errors.get(sc.name) ?? 0) + 1);
      }
      const ms = performance.now() - t;
      if (!times.has(sc.name)) times.set(sc.name, []);
      times.get(sc.name)!.push(ms);
    }
  }
  const started = Date.now();
  await Promise.all(Array.from({ length: USERS }, (_, i) => worker(i)));
  const elapsed = (Date.now() - started) / 1000;

  const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]!;
  const rows = scenarios.map((sc) => {
    const a = (times.get(sc.name) ?? []).sort((x, y) => x - y);
    const limit = sc.kind === 'page' ? 2000 : 3000;
    const p95 = a.length ? pct(a, 95) : NaN;
    return {
      name: sc.name,
      kind: sc.kind,
      requests: a.length,
      errors: errors.get(sc.name) ?? 0,
      p50: Math.round(pct(a, 50)),
      p95: Math.round(p95),
      p99: Math.round(pct(a, 99)),
      max: Math.round(a[a.length - 1] ?? NaN),
      limitMs: limit,
      pass: a.length > 0 && p95 < limit && !(errors.get(sc.name) ?? 0),
    };
  });
  const total = rows.reduce((s, r) => s + r.requests, 0);
  console.log(`\n${total} requests in ${elapsed.toFixed(0)} s (${(total / elapsed).toFixed(0)} req/s), ${USERS} concurrent users\n`);
  console.log('Request'.padEnd(42), 'count'.padStart(6), 'err'.padStart(4), 'p50'.padStart(6), 'p95'.padStart(6), 'p99'.padStart(6), 'max'.padStart(6), ' limit  result');
  for (const r of rows) {
    console.log(r.name.padEnd(42), String(r.requests).padStart(6), String(r.errors).padStart(4), String(r.p50).padStart(6), String(r.p95).padStart(6), String(r.p99).padStart(6), String(r.max).padStart(6), `  ${r.limitMs}  ${r.pass ? 'PASS' : 'FAIL'}`);
  }
  const ok = rows.every((r) => r.pass);
  writeFileSync('perf-results.json', JSON.stringify({ at: new Date().toISOString(), base: BASE, users: USERS, seconds: elapsed, totalRequests: total, rows, pass: ok }, null, 2));
  console.log(`\nNFR-01 ${ok ? 'PASS' : 'FAIL'} (times in ms, p95 compared with the limit). Saved perf-results.json`);
  process.exit(ok ? 0 : 1);
}

void main();
