/**
 * Randomness Service — the engine's only source of randomness and outcomes.
 *
 * Re-exports the public randomness API: types (draw options, draw-record
 * payloads, the service interface), the typed error model, and the service
 * factory. The PRNG machinery and resume logic are internal — outcomes
 * flow through the service, which records every draw as a journal fact.
 */
export * from './types.js';
export * from './errors.js';
export * from './service.js';
