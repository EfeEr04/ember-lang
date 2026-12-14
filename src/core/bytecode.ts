export const Op = {
  Constant: 0,
  Nil: 1,
  True: 2,
  False: 3,
  Pop: 4,
  Dup2: 5,
  GetLocal: 6,
  SetLocal: 7,
  GetGlobal: 8,
  SetGlobal: 9,
  DefineGlobal: 10,
  GetUpvalue: 11,
  SetUpvalue: 12,
  CloseUpvalue: 13,
  Add: 14,
  Subtract: 15,
  Multiply: 16,
  Divide: 17,
  Modulo: 18,
  Negate: 19,
  Not: 20,
  Equal: 21,
  NotEqual: 22,
  Less: 23,
  LessEqual: 24,
  Greater: 25,
  GreaterEqual: 26,
  Jump: 27,
  JumpIfFalse: 28,
  JumpIfFalseKeep: 29,
  JumpIfTrueKeep: 30,
  Array: 31,
  Map: 32,
  GetIndex: 33,
  SetIndex: 34,
  Call: 35,
  Closure: 36,
  Return: 37,
  Iterate: 38,
  Next: 39,
} as const;

export type OpCode = (typeof Op)[keyof typeof Op];

export const OP_NAMES: string[] = Object.entries(Op)
  .sort((a, b) => a[1] - b[1])
  .map(([name]) => name);

const WITH_OPERAND = new Set<number>([
  Op.Constant,
  Op.GetLocal,
  Op.SetLocal,
  Op.GetGlobal,
  Op.SetGlobal,
  Op.DefineGlobal,
  Op.GetUpvalue,
  Op.SetUpvalue,
  Op.Jump,
  Op.JumpIfFalse,
  Op.JumpIfFalseKeep,
  Op.JumpIfTrueKeep,
  Op.Array,
  Op.Map,
  Op.Call,
  Op.Closure,
  Op.Next,
]);

export const hasOperand = (op: number): boolean => WITH_OPERAND.has(op);

export interface UpvalueRef {
  isLocal: boolean;
  index: number;
}

export type Constant = number | string | FunctionProto;

export interface FunctionProto {
  kind: 'proto';
  name: string;
  arity: number;
  code: number[];
  lines: number[];
  constants: Constant[];
  upvalues: UpvalueRef[];
}

export function createProto(name: string, arity: number): FunctionProto {
  return { kind: 'proto', name, arity, code: [], lines: [], constants: [], upvalues: [] };
}
