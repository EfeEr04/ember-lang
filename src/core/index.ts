import { compile } from './compiler.ts';
import { EmberError } from './errors.ts';
import { parse } from './parser.ts';
import { Vm, type VmOptions } from './vm.ts';

export { compile } from './compiler.ts';
export { disassemble } from './disassembler.ts';
export { EmberError } from './errors.ts';
export { KEYWORDS, tokenize } from './lexer.ts';
export { parse } from './parser.ts';
export { Vm } from './vm.ts';

export interface RunResult {
  output: string[];
  error: EmberError | null;
  steps: number;
}

export function runSource(source: string, options: Omit<VmOptions, 'print'> = {}): RunResult {
  const output: string[] = [];
  const vm = new Vm({ ...options, print: (text) => output.push(text) });
  try {
    vm.run(compile(parse(source)));
    return { output, error: null, steps: vm.steps };
  } catch (error) {
    if (error instanceof EmberError) return { output, error, steps: vm.steps };
    throw error;
  }
}
