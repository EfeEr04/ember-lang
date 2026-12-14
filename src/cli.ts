import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { compile, disassemble, EmberError, parse, Vm } from './core/index.ts';

const USAGE = `Usage: ember [options] <file.ember>

Options:
  -d, --disassemble  print the bytecode instead of running the program
  -h, --help         show this help`;

function main(argv: string[]): number {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      disassemble: { type: 'boolean', short: 'd' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [file] = positionals;
  if (values.help || file === undefined) {
    console.log(USAGE);
    return values.help ? 0 : 2;
  }

  const source = readFileSync(file, 'utf8');
  try {
    const proto = compile(parse(source));
    if (values.disassemble) console.log(disassemble(proto));
    else new Vm({ print: (text) => console.log(text) }).run(proto);
    return 0;
  } catch (error) {
    if (!(error instanceof EmberError)) throw error;
    console.error(error.format(source));
    return 1;
  }
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
