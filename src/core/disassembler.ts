import { type FunctionProto, hasOperand, OP_NAMES, Op } from './bytecode.ts';

const USES_CONSTANT = new Set<number>([
  Op.Constant,
  Op.GetGlobal,
  Op.SetGlobal,
  Op.DefineGlobal,
  Op.Closure,
]);

function describeConstant(proto: FunctionProto, index: number): string {
  const value = proto.constants[index]!;
  return typeof value === 'object' ? `<fn ${value.name}>` : JSON.stringify(value);
}

export function disassemble(proto: FunctionProto): string {
  const output = [`== ${proto.name} (arity ${proto.arity}, upvalues ${proto.upvalues.length}) ==`];
  const nested: FunctionProto[] = [];
  let previousLine = -1;

  for (let i = 0; i < proto.code.length; i++) {
    const offset = i;
    const op = proto.code[i]!;
    const line = proto.lines[i]!;
    const lineLabel = line === previousLine ? '   |' : String(line).padStart(4);
    previousLine = line;
    let text = `${String(offset).padStart(4, '0')} ${lineLabel}  ${OP_NAMES[op]}`;
    if (hasOperand(op)) {
      const operand = proto.code[++i]!;
      text = `${text.padEnd(28)} ${operand}`;
      if (USES_CONSTANT.has(op)) text += `  ${describeConstant(proto, operand)}`;
      if (op === Op.Closure) nested.push(proto.constants[operand] as FunctionProto);
    }
    output.push(text);
  }

  return [output.join('\n'), ...nested.map(disassemble)].join('\n\n');
}
