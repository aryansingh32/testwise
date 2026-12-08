#!/usr/bin/env node
import { performance } from 'node:perf_hooks';

const baseUrl = (process.env.BASE_URL ?? 'http://127.0.0.1:4000').replace(/\/$/, '');
const concurrency = Math.min(200, Math.max(1, Number(process.env.CONCURRENCY ?? 50)));
const duration = Math.min(60, Math.max(5, Number(process.env.DURATION ?? 10)));
const target = new URL(baseUrl);
if (!['localhost', '127.0.0.1', '::1'].includes(target.hostname) && process.env.ALLOW_REMOTE_LOAD_TEST !== '1') {
  throw new Error('Load test is limited to localhost. Set ALLOW_REMOTE_LOAD_TEST=1 only for an environment you own.');
}

const endpoints = [
  { method: 'GET', path: '/health', weight: 20 },
  { method: 'GET', path: '/v1/tournaments', weight: 15 },
  { method: 'GET', path: '/v1/tests', weight: 15 },
  { method: 'GET', path: '/v1/store/series', weight: 10 },
  { method: 'GET', path: '/v1/questions?page=1&pageSize=10', weight: 10 },
  { method: 'GET', path: '/v1/duels/matchmaking/queue', weight: 10 },
  { method: 'GET', path: '/v1/pet/state', weight: 10 },
  { method: 'GET', path: '/v1/notifications?page=1&pageSize=10', weight: 10 },
];

const weights = endpoints.reduce((sum, e) => sum + e.weight, 0);
function pickEndpoint() {
  const r = Math.random() * weights;
  let cumulative = 0;
  for (const e of endpoints) {
    cumulative += e.weight;
    if (r <= cumulative) return e;
  }
  return endpoints[0];
}

const samples = [];
const endpointStats = new Map();
let completed = 0;
let failed = 0;
const failuresByStatus = new Map();
let running = true;

async function virtualUser() {
  while (running) {
    const endpoint = pickEndpoint();
    const started = performance.now();
    try {
      const response = await fetch(`${baseUrl}${endpoint.path}`, {
        method: endpoint.method,
        signal: AbortSignal.timeout(10_000),
      });
      await response.arrayBuffer();
      const latency = performance.now() - started;
      samples.push(latency);
      completed++;

      if (!endpointStats.has(endpoint.path)) {
        endpointStats.set(endpoint.path, { latencies: [], count: 0, errors: 0 });
      }
      const stats = endpointStats.get(endpoint.path);
      stats.latencies.push(latency);
      stats.count++;

      if (!response.ok) {
        failed++;
        stats.errors++;
        failuresByStatus.set(String(response.status), (failuresByStatus.get(String(response.status)) ?? 0) + 1);
      }
    } catch (error) {
      const latency = performance.now() - started;
      samples.push(latency);
      completed++;
      failed++;
      const code = error?.cause?.code ?? error?.name ?? 'unknown';
      failuresByStatus.set(String(code), (failuresByStatus.get(String(code)) ?? 0) + 1);
    }

    // Small delay between requests to simulate realistic usage
    await new Promise(r => setTimeout(r, Math.random() * 100));
  }
}

const startedAt = performance.now();
const workers = Array.from({ length: concurrency }, () => virtualUser());

// Run for specified duration
setTimeout(() => { running = false; }, duration * 1000);
await Promise.all(workers);
const elapsedSeconds = (performance.now() - startedAt) / 1000;

samples.sort((a, b) => a - b);
const percentile = (arr, p) => arr.length ? Math.round(arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]) : null;

// Overall stats
const overall = {
  p50: percentile(samples, 0.5),
  p95: percentile(samples, 0.95),
  p99: percentile(samples, 0.99),
  max: samples.length ? Math.round(samples.at(-1)) : null,
  mean: samples.length ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length) : null,
};

// Per-endpoint stats
const endpointResults = {};
for (const [path, stats] of endpointStats) {
  const latencies = [...stats.latencies].sort((a, b) => a - b);
  endpointResults[path] = {
    requests: stats.count,
    errors: stats.errors,
    errorRate: stats.count > 0 ? Number((stats.errors / stats.count * 100).toFixed(2)) : 0,
    latencyMs: {
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
      p99: percentile(latencies, 0.99),
      max: latencies.length ? Math.round(latencies.at(-1)) : null,
      mean: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
    },
  };
}

const result = {
  baseUrl,
  concurrency,
  durationSeconds: duration,
  actualElapsedSeconds: Number(elapsedSeconds.toFixed(2)),
  totalRequests: completed,
  failures: failed,
  failuresByStatus: Object.fromEntries(failuresByStatus),
  requestsPerSecond: Number((completed / elapsedSeconds).toFixed(1)),
  overallLatencyMs: overall,
  perEndpoint: endpointResults,
};

console.log(JSON.stringify(result, null, 2));

// Exit with error code if failure rate > 5%
if (completed > 0 && (failed / completed) > 0.05) process.exitCode = 1;