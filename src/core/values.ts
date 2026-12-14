import type { FunctionProto } from './bytecode.ts';

export interface Upvalue {
  slot: number;
  closed: boolean;
  value: Value;
}

export interface Closure {
  kind: 'closure';
  proto: FunctionProto;
  upvalues: Upvalue[];
}

export interface NativeContext {
  print(text: string): void;
  call(fn: Value, args: Value[]): Value;
  fail(message: string): never;
}

export interface NativeFunction {
  kind: 'native';
  name: string;
  minArgs: number;
  maxArgs: number;
  run(args: Value[], context: NativeContext): Value;
}

export interface ValueIterator {
  kind: 'iterator';
  next: () => Value | undefined;
}

export type MapKey = string | number | boolean;

export type Value =
  | number
  | string
  | boolean
  | null
  | Value[]
  | Map<MapKey, Value>
  | Closure
  | NativeFunction
  | ValueIterator;

export const isTruthy = (value: Value): boolean => value !== null && value !== false;

export function typeName(value: Value): string {
  if (value === null) return 'nil';
  if (Array.isArray(value)) return 'array';
  if (value instanceof Map) return 'map';
  if (typeof value === 'object') return value.kind === 'iterator' ? 'iterator' : 'function';
  return typeof value === 'boolean' ? 'bool' : typeof value;
}

const isContainer = (value: Value): value is Value[] | Map<MapKey, Value> =>
  Array.isArray(value) || value instanceof Map;

export function stringify(value: Value, nested = false, parents: Value[] = []): string {
  if (value === null) return 'nil';
  if (typeof value === 'string') return nested ? JSON.stringify(value) : value;
  if (typeof value === 'number') return Object.is(value, -0) ? '0' : String(value);
  if (typeof value === 'boolean') return String(value);
  if (isContainer(value)) {
    if (parents.includes(value)) return Array.isArray(value) ? '[...]' : '{...}';
    const inner = [...parents, value];
    if (Array.isArray(value)) {
      return `[${value.map((item) => stringify(item, true, inner)).join(', ')}]`;
    }
    const entries = [...value].map(
      ([key, item]) => `${stringify(key, true)}: ${stringify(item, true, inner)}`,
    );
    return `{${entries.join(', ')}}`;
  }
  if (value.kind === 'closure') return `<fn ${value.proto.name}>`;
  if (value.kind === 'native') return `<native fn ${value.name}>`;
  return '<iterator>';
}
