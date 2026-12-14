import { BUILTINS } from './builtins.ts';
import { type FunctionProto, Op } from './bytecode.ts';
import { EmberError, type TraceFrame } from './errors.ts';
import {
  type Closure,
  isTruthy,
  type MapKey,
  type NativeContext,
  type NativeFunction,
  stringify,
  typeName,
  type Upvalue,
  type Value,
  type ValueIterator,
} from './values.ts';

interface Frame {
  closure: Closure;
  ip: number;
  base: number;
}

export interface VmOptions {
  print?: (text: string) => void;
  maxSteps?: number;
  maxFrames?: number;
}

const DEFAULT_MAX_FRAMES = 1000;
const MAX_NATIVE_DEPTH = 100;

export class Vm {
  steps = 0;
  private readonly stack: Value[] = [];
  private readonly frames: Frame[] = [];
  private readonly globals = new Map<string, Value>(BUILTINS);
  private readonly openUpvalues = new Map<number, Upvalue>();
  private readonly maxSteps: number;
  private readonly maxFrames: number;
  private readonly context: NativeContext;
  private nativeDepth = 0;

  constructor(options: VmOptions = {}) {
    this.maxSteps = options.maxSteps ?? Number.POSITIVE_INFINITY;
    this.maxFrames = options.maxFrames ?? DEFAULT_MAX_FRAMES;
    this.context = {
      print: options.print ?? (() => {}),
      call: (fn, args) => this.callFromNative(fn, args),
      fail: (message) => this.fail(message),
    };
  }

  run(proto: FunctionProto): void {
    const closure: Closure = { kind: 'closure', proto, upvalues: [] };
    this.stack.push(closure);
    this.frames.push({ closure, ip: 0, base: 0 });
    this.execute(0);
  }

  private fail(message: string): never {
    const trace: TraceFrame[] = this.frames.toReversed().map(({ closure, ip }) => ({
      name: closure.proto.name,
      line: closure.proto.lines[Math.max(0, ip - 1)] ?? 0,
    }));
    throw new EmberError('runtime', message, trace[0]?.line ?? 0, undefined, trace.slice(0, 10));
  }

  private callFromNative(fn: Value, args: Value[]): Value {
    if (++this.nativeDepth > MAX_NATIVE_DEPTH) this.fail('Stack overflow');
    const depth = this.frames.length;
    this.stack.push(fn, ...args);
    this.call(args.length);
    if (this.frames.length > depth) this.execute(depth);
    this.nativeDepth--;
    return this.stack.pop()!;
  }

  private call(argCount: number): void {
    const base = this.stack.length - argCount - 1;
    const callee = this.stack[base]!;
    if (callee === null || typeof callee !== 'object' || !('kind' in callee)) {
      this.fail(`Cannot call a value of type ${typeName(callee)}`);
    }
    if (callee.kind === 'closure') {
      const { arity, name } = callee.proto;
      if (argCount !== arity) {
        this.fail(`${name}() expects ${arity} argument(s), got ${argCount}`);
      }
      if (this.frames.length >= this.maxFrames) this.fail('Stack overflow');
      this.frames.push({ closure: callee, ip: 0, base });
      return;
    }
    if (callee.kind === 'native') {
      this.callNative(callee, base, argCount);
      return;
    }
    this.fail(`Cannot call a value of type ${typeName(callee)}`);
  }

  private callNative(callee: NativeFunction, base: number, argCount: number): void {
    const { minArgs, maxArgs, name } = callee;
    if (argCount < minArgs || argCount > maxArgs) {
      const expected =
        maxArgs === Number.POSITIVE_INFINITY
          ? `at least ${minArgs}`
          : minArgs === maxArgs
            ? `${minArgs}`
            : `${minArgs} to ${maxArgs}`;
      this.fail(`${name}() expects ${expected} argument(s), got ${argCount}`);
    }
    const result = callee.run(this.stack.slice(base + 1), this.context);
    this.stack.length = base;
    this.stack.push(result);
  }

  private captureUpvalue(slot: number): Upvalue {
    let upvalue = this.openUpvalues.get(slot);
    if (!upvalue) {
      upvalue = { slot, closed: false, value: null };
      this.openUpvalues.set(slot, upvalue);
    }
    return upvalue;
  }

  private closeUpvaluesFrom(slot: number): void {
    for (const [openSlot, upvalue] of this.openUpvalues) {
      if (openSlot < slot) continue;
      upvalue.value = this.stack[openSlot]!;
      upvalue.closed = true;
      this.openUpvalues.delete(openSlot);
    }
  }

  private arithmeticError(symbol: string, a: Value, b: Value): never {
    this.fail(`Operator '${symbol}' cannot be used with ${typeName(a)} and ${typeName(b)}`);
  }

  private compare(symbol: string, test: (a: number | string, b: number | string) => boolean): void {
    const b = this.stack.pop()!;
    const a = this.stack.pop()!;
    const comparable =
      (typeof a === 'number' && typeof b === 'number') ||
      (typeof a === 'string' && typeof b === 'string');
    if (!comparable) this.arithmeticError(symbol, a, b);
    this.stack.push(test(a as number, b as number));
  }

  private arithmetic(symbol: string, apply: (a: number, b: number) => number): void {
    const b = this.stack.pop()!;
    const a = this.stack.pop()!;
    if (typeof a !== 'number' || typeof b !== 'number') this.arithmeticError(symbol, a, b);
    this.stack.push(apply(a, b));
  }

  private arrayIndex(length: number, index: Value): number {
    if (typeof index !== 'number' || !Number.isInteger(index)) {
      this.fail(`Index must be an integer, got ${stringify(index, true)}`);
    }
    const resolved = index < 0 ? length + index : index;
    if (resolved < 0 || resolved >= length) {
      this.fail(`Index ${index} is out of range (length ${length})`);
    }
    return resolved;
  }

  private mapKey(key: Value): MapKey {
    if (typeof key === 'string' || typeof key === 'number' || typeof key === 'boolean') return key;
    this.fail(`A ${typeName(key)} cannot be used as a map key`);
  }

  private getIndex(object: Value, index: Value): Value {
    if (Array.isArray(object)) return object[this.arrayIndex(object.length, index)]!;
    if (typeof object === 'string') return object[this.arrayIndex(object.length, index)]!;
    if (object instanceof Map) return object.get(this.mapKey(index)) ?? null;
    this.fail(`Cannot index a value of type ${typeName(object)}`);
  }

  private setIndex(object: Value, index: Value, value: Value): void {
    if (Array.isArray(object)) object[this.arrayIndex(object.length, index)] = value;
    else if (object instanceof Map) object.set(this.mapKey(index), value);
    else this.fail(`Cannot assign to an index of type ${typeName(object)}`);
  }

  private createIterator(value: Value): ValueIterator {
    if (Array.isArray(value) || typeof value === 'string') {
      let i = 0;
      return { kind: 'iterator', next: () => (i < value.length ? value[i++] : undefined) };
    }
    if (value instanceof Map) {
      const keys = [...value.keys()];
      let i = 0;
      return { kind: 'iterator', next: () => keys[i++] };
    }
    this.fail(`Cannot iterate over a value of type ${typeName(value)}`);
  }

  private execute(stopDepth: number): void {
    const { stack, frames } = this;
    let frame = frames.at(-1)!;
    let { code, constants } = frame.closure.proto;

    while (true) {
      if (++this.steps > this.maxSteps) this.fail('Execution step limit reached');
      const op = code[frame.ip++]!;
      switch (op) {
        case Op.Constant:
          stack.push(constants[code[frame.ip++]!] as number | string);
          break;
        case Op.Nil:
          stack.push(null);
          break;
        case Op.True:
          stack.push(true);
          break;
        case Op.False:
          stack.push(false);
          break;
        case Op.Pop:
          stack.pop();
          break;
        case Op.Dup2:
          stack.push(stack.at(-2)!, stack.at(-1)!);
          break;
        case Op.GetLocal:
          stack.push(stack[frame.base + code[frame.ip++]!]!);
          break;
        case Op.SetLocal:
          stack[frame.base + code[frame.ip++]!] = stack.at(-1)!;
          break;
        case Op.GetGlobal: {
          const name = constants[code[frame.ip++]!] as string;
          const value = this.globals.get(name);
          if (value === undefined) this.fail(`Undefined variable '${name}'`);
          stack.push(value);
          break;
        }
        case Op.SetGlobal: {
          const name = constants[code[frame.ip++]!] as string;
          if (!this.globals.has(name)) this.fail(`Undefined variable '${name}'`);
          this.globals.set(name, stack.at(-1)!);
          break;
        }
        case Op.DefineGlobal:
          this.globals.set(constants[code[frame.ip++]!] as string, stack.pop()!);
          break;
        case Op.GetUpvalue: {
          const upvalue = frame.closure.upvalues[code[frame.ip++]!]!;
          stack.push(upvalue.closed ? upvalue.value : stack[upvalue.slot]!);
          break;
        }
        case Op.SetUpvalue: {
          const upvalue = frame.closure.upvalues[code[frame.ip++]!]!;
          if (upvalue.closed) upvalue.value = stack.at(-1)!;
          else stack[upvalue.slot] = stack.at(-1)!;
          break;
        }
        case Op.CloseUpvalue:
          this.closeUpvaluesFrom(stack.length - 1);
          stack.pop();
          break;
        case Op.Add: {
          const b = stack.pop()!;
          const a = stack.pop()!;
          if (typeof a === 'number' && typeof b === 'number') stack.push(a + b);
          else if (typeof a === 'string' || typeof b === 'string') {
            stack.push(stringify(a) + stringify(b));
          } else if (Array.isArray(a) && Array.isArray(b)) stack.push([...a, ...b]);
          else this.arithmeticError('+', a, b);
          break;
        }
        case Op.Subtract:
          this.arithmetic('-', (a, b) => a - b);
          break;
        case Op.Multiply:
          this.arithmetic('*', (a, b) => a * b);
          break;
        case Op.Divide:
          if (stack.at(-1) === 0) this.fail('Division by zero');
          this.arithmetic('/', (a, b) => a / b);
          break;
        case Op.Modulo:
          if (stack.at(-1) === 0) this.fail('Division by zero');
          this.arithmetic('%', (a, b) => a - b * Math.floor(a / b));
          break;
        case Op.Negate: {
          const value = stack.pop()!;
          if (typeof value !== 'number') this.fail(`Cannot negate a ${typeName(value)}`);
          stack.push(-value);
          break;
        }
        case Op.Not:
          stack.push(!isTruthy(stack.pop()!));
          break;
        case Op.Equal: {
          const b = stack.pop()!;
          stack.push(stack.pop()! === b);
          break;
        }
        case Op.NotEqual: {
          const b = stack.pop()!;
          stack.push(stack.pop()! !== b);
          break;
        }
        case Op.Less:
          this.compare('<', (a, b) => a < b);
          break;
        case Op.LessEqual:
          this.compare('<=', (a, b) => a <= b);
          break;
        case Op.Greater:
          this.compare('>', (a, b) => a > b);
          break;
        case Op.GreaterEqual:
          this.compare('>=', (a, b) => a >= b);
          break;
        case Op.Jump:
          frame.ip = code[frame.ip]!;
          break;
        case Op.JumpIfFalse:
          frame.ip = isTruthy(stack.pop()!) ? frame.ip + 1 : code[frame.ip]!;
          break;
        case Op.JumpIfFalseKeep:
          frame.ip = isTruthy(stack.at(-1)!) ? frame.ip + 1 : code[frame.ip]!;
          break;
        case Op.JumpIfTrueKeep:
          frame.ip = isTruthy(stack.at(-1)!) ? code[frame.ip]! : frame.ip + 1;
          break;
        case Op.Array: {
          const count = code[frame.ip++]!;
          stack.push(stack.splice(stack.length - count, count));
          break;
        }
        case Op.Map: {
          const count = code[frame.ip++]! * 2;
          const flat = stack.splice(stack.length - count, count);
          const map = new Map<MapKey, Value>();
          for (let i = 0; i < flat.length; i += 2) map.set(this.mapKey(flat[i]!), flat[i + 1]!);
          stack.push(map);
          break;
        }
        case Op.GetIndex: {
          const index = stack.pop()!;
          const object = stack.pop()!;
          stack.push(this.getIndex(object, index));
          break;
        }
        case Op.SetIndex: {
          const value = stack.pop()!;
          const index = stack.pop()!;
          const object = stack.pop()!;
          this.setIndex(object, index, value);
          stack.push(value);
          break;
        }
        case Op.Call:
          this.call(code[frame.ip++]!);
          frame = frames.at(-1)!;
          ({ code, constants } = frame.closure.proto);
          break;
        case Op.Closure: {
          const proto = constants[code[frame.ip++]!] as FunctionProto;
          const { base, closure } = frame;
          const upvalues = proto.upvalues.map(({ isLocal, index }) =>
            isLocal ? this.captureUpvalue(base + index) : closure.upvalues[index]!,
          );
          stack.push({ kind: 'closure', proto, upvalues });
          break;
        }
        case Op.Return: {
          const result = stack.pop()!;
          this.closeUpvaluesFrom(frame.base);
          stack.length = frame.base;
          stack.push(result);
          frames.pop();
          if (frames.length === stopDepth) return;
          frame = frames.at(-1)!;
          ({ code, constants } = frame.closure.proto);
          break;
        }
        case Op.Iterate:
          stack.push(this.createIterator(stack.pop()!));
          break;
        case Op.Next: {
          const value = (stack.at(-1) as ValueIterator).next();
          if (value === undefined) frame.ip = code[frame.ip]!;
          else {
            frame.ip++;
            stack.push(value);
          }
          break;
        }
      }
    }
  }
}
