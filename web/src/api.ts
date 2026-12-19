// Choose at build time. A failed live request must never fall back to sample data.
const connected = import.meta.env.MODE === 'connected';
const adapter = connected ? await import('./google-api') : await import('./mock-api');
export const api = adapter.api;
export const demo = 'demo' in adapter ? adapter.demo : null;
export const connection = 'connection' in adapter ? adapter.connection : null;
export const participation = adapter.participation;
