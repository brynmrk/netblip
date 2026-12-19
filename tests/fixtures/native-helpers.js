// Small test-only helpers for queued responses and assertion parity.
import assert from 'node:assert/strict';
import { mock, it, afterEach } from 'node:test';
import { format } from 'node:util';

const tracked = new Set();
const originals = Object.fromEntries(['fetch', 'performance'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
export function fn(implementation = () => undefined) {
  let current = implementation;
  const queue = [];
  const native = mock.fn(function (...args) {
    return (queue.length ? queue.shift() : current).apply(this, args);
  });
  function wrapped(...args) { return native.apply(this, args); }
  Object.defineProperty(wrapped, 'mock', { get: () => ({ calls: native.mock.calls.map(call => call.arguments) }) });
  wrapped.mockImplementation = value => { current = value; return wrapped; };
  wrapped.mockReturnValue = value => wrapped.mockImplementation(() => value);
  wrapped.mockResolvedValue = value => wrapped.mockImplementation(() => Promise.resolve(value));
  wrapped.mockRejectedValue = value => wrapped.mockImplementation(() => Promise.reject(value));
  wrapped.mockReturnValueOnce = value => { queue.push(() => value); return wrapped; };
  wrapped.mockResolvedValueOnce = value => { queue.push(() => Promise.resolve(value)); return wrapped; };
  wrapped.mockRejectedValueOnce = value => { queue.push(() => Promise.reject(value)); return wrapped; };
  wrapped.reset = () => { native.mock.resetCalls(); queue.length = 0; current = implementation; };
  tracked.add(wrapped);
  return wrapped;
}
export function clearMocks() { for (const item of tracked) item.reset(); }
const spies = new Map();
export function spyOn(object, key) {
  const original = object[key];
  const spy = fn(original);
  object[key] = spy;
  spy.mockRestore = () => { object[key] = original; spies.delete(spy); };
  spies.set(spy, spy.mockRestore);
  return spy;
}
export function restoreMocks() { for (const restore of spies.values()) restore(); }
afterEach(restoreMocks);
export function restoreGlobals() {
  for (const [key, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}
export function each(rows) {
  return (name, callback) => rows.forEach(row => {
    const args = Array.isArray(row) ? row : [row];
    let index = 0;
    const title = name.replace(/%[sdifjo]/g, token => format(token, args[index++]));
    it(title, () => callback(...args));
  });
}
const matcher = Symbol('matcher');
function matches(actual, expected, partial = false) {
  if (expected && expected[matcher]) return expected[matcher](actual);
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') return false;
    if (Array.isArray(actual) !== Array.isArray(expected)) return false;
    if (Array.isArray(expected) && actual.length !== expected.length) return false;
    if (!partial && Object.getPrototypeOf(actual) !== Object.getPrototypeOf(expected)) return false;
    if (!partial && Object.keys(actual).length !== Object.keys(expected).length) return false;
    return Object.keys(expected).every(key => key in actual && matches(actual[key], expected[key], partial));
  }
  return Object.is(actual, expected);
}
export function expect(actual) {
  function build(negated = false, mode = '') {
    function check(predicate, description) {
      function verify(value) { assert.ok(Boolean(predicate(value)) !== negated, description); }
      if (mode === 'rejects') return assert.rejects(async () => await actual, error => { verify(error); return true; });
      if (mode === 'resolves') return Promise.resolve(actual).then(verify);
      verify(actual);
    }
    return {
      get not() { return build(!negated, mode); },
      get rejects() { return build(negated, 'rejects'); },
      get resolves() { return build(negated, 'resolves'); },
      toBe: expected => check(value => Object.is(value, expected), `strict equality: expected ${format('%o', expected)}`),
      toEqual: expected => check(value => matches(value, expected), `deep equality: expected ${format('%o', expected)}`),
      toMatchObject: expected => check(value => matches(value, expected, true), `partial object equality: expected ${format('%o', expected)}`),
      toContain: expected => check(value => value.includes(expected), 'contains expected value'),
      toHaveLength: expected => check(value => value.length === expected, 'length'),
      toBeUndefined: () => check(value => value === undefined, 'undefined'),
      toBeDefined: () => check(value => value !== undefined, 'defined'),
      toBeNull: () => check(value => value === null, 'null'),
      toBeGreaterThan: expected => check(value => value > expected, 'greater than'),
      toBeCloseTo: (expected, digits = 2) => check(value => Math.abs(value - expected) < 0.5 * 10 ** -digits, 'numeric tolerance'),
      toHaveProperty: path => check(value => path.split('.').every(key => { if (value == null || !(key in Object(value))) return false; value = value[key]; return true; }), 'property exists'),
      toHaveBeenCalled: () => check(value => value.mock.calls.length > 0, 'mock called'),
      toHaveBeenCalledTimes: expected => check(value => value.mock.calls.length === expected, 'mock call count'),
      toHaveBeenCalledWith: (...expected) => check(value => value.mock.calls.some(args => matches(args, expected)), 'mock arguments'),
      toThrow: expected => check(value => {
        let error = value;
        if (typeof value === 'function') { try { value(); return false; } catch (caught) { error = caught; } }
        return error instanceof Error && (expected === undefined || String(error.message).includes(expected));
      }, 'expected error'),
    };
  }
  return build();
}
expect.any = type => ({ [matcher]: value => type === Number ? typeof value === 'number' : value instanceof type });
expect.stringContaining = part => ({ [matcher]: value => typeof value === 'string' && value.includes(part) });
