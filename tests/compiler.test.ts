import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compile, disassemble, parse, runSource, tokenize } from '../src/core/index.ts';

const EXAMPLES = new URL('../examples/', import.meta.url);

describe('tokenizer', () => {
  it('tracks line and column and skips comments', () => {
    const tokens = tokenize('let a = 1; # comment\n  a;');
    expect(tokens.map((t) => `${t.text}@${t.line}:${t.column}`)).toEqual([
      'let@1:1',
      'a@1:5',
      '=@1:7',
      '1@1:9',
      ';@1:10',
      'a@2:3',
      ';@2:4',
      '@2:5',
    ]);
  });
});

describe('compiler', () => {
  it('folds constant expressions', () => {
    const text = disassemble(compile(parse('print(2 * 3 + 4);')));
    expect(text).toContain('Constant          1  10');
    expect(text).not.toContain('Multiply');
  });

  it('does not fold a division by zero', () => {
    expect(disassemble(compile(parse('print(1 / 0);')))).toContain('Divide');
  });

  it('disassembles nested functions', () => {
    const text = disassemble(compile(parse('fn outer(x) { return fn() { return x; }; }')));
    expect(text).toContain('== outer (arity 1, upvalues 0) ==');
    expect(text).toContain('== <anonymous> (arity 0, upvalues 1) ==');
    expect(text).toContain('GetUpvalue');
  });
});

describe('example programs', () => {
  const files = readdirSync(EXAMPLES).filter((name) => name.endsWith('.ember'));

  it.each(files)('%s runs without errors', (name) => {
    const result = runSource(readFileSync(new URL(name, EXAMPLES), 'utf8'));
    expect(result.error).toBeNull();
    expect(result.output.length).toBeGreaterThan(0);
  });
});
