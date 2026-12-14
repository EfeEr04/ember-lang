import {
  type MapKey,
  type NativeContext,
  type NativeFunction,
  stringify,
  typeName,
  type Value,
} from './values.ts';

const MAX_RANGE = 10_000_000;

function native(
  name: string,
  minArgs: number,
  maxArgs: number,
  run: NativeFunction['run'],
): [string, NativeFunction] {
  return [name, { kind: 'native', name, minArgs, maxArgs, run }];
}

function asNumber(value: Value | undefined, what: string, context: NativeContext): number {
  if (typeof value === 'number') return value;
  return context.fail(`${what} must be a number, got ${typeName(value ?? null)}`);
}

function asString(value: Value | undefined, what: string, context: NativeContext): string {
  if (typeof value === 'string') return value;
  return context.fail(`${what} must be a string, got ${typeName(value ?? null)}`);
}

function asArray(value: Value | undefined, what: string, context: NativeContext): Value[] {
  if (Array.isArray(value)) return value;
  return context.fail(`${what} must be an array, got ${typeName(value ?? null)}`);
}

function asMap(value: Value | undefined, what: string, ctx: NativeContext): Map<MapKey, Value> {
  if (value instanceof Map) return value;
  return ctx.fail(`${what} must be a map, got ${typeName(value ?? null)}`);
}

const math = (name: string, fn: (x: number) => number) =>
  native(name, 1, 1, ([x], ctx) => fn(asNumber(x, `${name}() argument`, ctx)));

function compareValues(a: Value, b: Value, context: NativeContext): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  return context.fail(`Cannot compare ${typeName(a)} with ${typeName(b)}`);
}

export const BUILTINS: ReadonlyMap<string, NativeFunction> = new Map([
  native('print', 0, Number.POSITIVE_INFINITY, (args, ctx) => {
    ctx.print(args.map((arg) => stringify(arg)).join(' '));
    return null;
  }),
  native('str', 1, 1, ([value]) => stringify(value!)),
  native('type', 1, 1, ([value]) => typeName(value!)),
  native('num', 1, 1, ([value], ctx) => {
    if (typeof value === 'number') return value;
    const text = asString(value, 'num() argument', ctx).trim();
    const parsed = Number(text);
    return text === '' || Number.isNaN(parsed) ? null : parsed;
  }),
  native('len', 1, 1, ([value], ctx) => {
    if (typeof value === 'string' || Array.isArray(value)) return value.length;
    if (value instanceof Map) return value.size;
    return ctx.fail(`len() does not accept ${typeName(value!)}`);
  }),
  native('range', 1, 3, (args, ctx) => {
    const numbers = args.map((arg) => asNumber(arg, 'range() argument', ctx));
    const [start, end] = args.length === 1 ? [0, numbers[0]!] : [numbers[0]!, numbers[1]!];
    const step = numbers[2] ?? 1;
    if (step === 0) ctx.fail('range() step must not be zero');
    const count = Math.max(0, Math.ceil((end - start) / step));
    if (!(count <= MAX_RANGE)) ctx.fail('range() is too large');
    return Array.from({ length: count }, (_, i) => start + i * step);
  }),
  native('push', 2, 2, ([array, value], ctx) => {
    asArray(array, 'push() target', ctx).push(value!);
    return null;
  }),
  native('pop', 1, 1, ([array], ctx) => asArray(array, 'pop() target', ctx).pop() ?? null),
  native('slice', 2, 3, ([value, from, to], ctx) => {
    const start = asNumber(from, 'slice() start', ctx);
    const end = to === undefined ? undefined : asNumber(to, 'slice() end', ctx);
    if (typeof value === 'string') return value.slice(start, end);
    return asArray(value, 'slice() target', ctx).slice(start, end);
  }),
  native('map', 2, 2, ([array, fn], ctx) =>
    asArray(array, 'map() target', ctx).map((item) => ctx.call(fn!, [item])),
  ),
  native('filter', 2, 2, ([array, fn], ctx) =>
    asArray(array, 'filter() target', ctx).filter((item) => {
      const keep = ctx.call(fn!, [item]);
      return keep !== null && keep !== false;
    }),
  ),
  native('reduce', 3, 3, ([array, fn, initial], ctx) => {
    let result: Value = initial ?? null;
    for (const item of asArray(array, 'reduce() target', ctx))
      result = ctx.call(fn!, [result, item]);
    return result;
  }),
  native('sort', 1, 2, ([array, fn], ctx) =>
    [...asArray(array, 'sort() target', ctx)].sort((a, b) =>
      fn === undefined
        ? compareValues(a, b, ctx)
        : asNumber(ctx.call(fn, [a, b]), 'sort() comparator result', ctx),
    ),
  ),
  native('keys', 1, 1, ([map], ctx) => [...asMap(map, 'keys() argument', ctx).keys()]),
  native('values', 1, 1, ([map], ctx) => [...asMap(map, 'values() argument', ctx).values()]),
  native('has', 2, 2, ([container, key], ctx) => {
    if (typeof container === 'string') return container.includes(asString(key, 'has() key', ctx));
    if (Array.isArray(container)) return container.includes(key!);
    return asMap(container, 'has() target', ctx).has(key as MapKey);
  }),
  native('remove', 2, 2, ([map, key], ctx) =>
    asMap(map, 'remove() target', ctx).delete(key as MapKey),
  ),
  native('split', 2, 2, ([text, separator], ctx) =>
    asString(text, 'split() text', ctx).split(asString(separator, 'split() separator', ctx)),
  ),
  native('join', 2, 2, ([array, separator], ctx) =>
    asArray(array, 'join() target', ctx)
      .map((item) => stringify(item))
      .join(asString(separator, 'join() separator', ctx)),
  ),
  native('upper', 1, 1, ([text], ctx) => asString(text, 'upper() argument', ctx).toUpperCase()),
  native('lower', 1, 1, ([text], ctx) => asString(text, 'lower() argument', ctx).toLowerCase()),
  native('ord', 1, 1, ([text], ctx) => {
    const value = asString(text, 'ord() argument', ctx);
    return value.length === 1 ? value.charCodeAt(0) : ctx.fail('ord() needs a single character');
  }),
  native('chr', 1, 1, ([code], ctx) => String.fromCharCode(asNumber(code, 'chr() argument', ctx))),
  math('floor', Math.floor),
  math('ceil', Math.ceil),
  math('round', Math.round),
  math('abs', Math.abs),
  math('sqrt', Math.sqrt),
  math('sin', Math.sin),
  math('cos', Math.cos),
  native(
    'pow',
    2,
    2,
    ([base, exponent], ctx) =>
      asNumber(base, 'pow() base', ctx) ** asNumber(exponent, 'pow() exponent', ctx),
  ),
  native('min', 1, Number.POSITIVE_INFINITY, (args, ctx) =>
    Math.min(...args.map((arg) => asNumber(arg, 'min() argument', ctx))),
  ),
  native('max', 1, Number.POSITIVE_INFINITY, (args, ctx) =>
    Math.max(...args.map((arg) => asNumber(arg, 'max() argument', ctx))),
  ),
  native('clock', 0, 0, () => performance.now() / 1000),
]);
