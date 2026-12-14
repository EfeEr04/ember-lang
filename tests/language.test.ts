import { describe, expect, it } from 'vitest';
import { runSource } from '../src/core/index.ts';

function run(source: string): string {
  const { output, error } = runSource(source, { maxSteps: 5_000_000 });
  if (error) throw error;
  return output.join('\n');
}

function fail(source: string): string {
  const { error } = runSource(source, { maxSteps: 1_000_000 });
  if (!error) throw new Error('Expected the program to fail');
  return `${error.kind}:${error.line}: ${error.message}`;
}

describe('expressions', () => {
  it.each([
    ['1 + 2 * 3', '7'],
    ['(1 + 2) * 3', '9'],
    ['10 - 4 - 3', '3'],
    ['-7 % 3', '2'],
    ['2 < 3 == true', 'true'],
    ['!nil and !false', 'true'],
    ['nil or "fallback"', 'fallback'],
    ['0 and "zero is truthy"', 'zero is truthy'],
    ['"a" + 1 + nil', 'a1nil'],
    ['[1, "two", [3]]', '[1, "two", [3]]'],
    ['[1] + [2]', '[1, 2]'],
    ['{a: 1, "b c": 2, [3]: 4}', '{"a": 1, "b c": 2, 3: 4}'],
    ['[1, 2, 3][-1]', '3'],
    ['"ember"[0]', 'e'],
    ['{a: {b: 5}}.a.b', '5'],
    ['{}.missing', 'nil'],
  ])('%s', (source, expected) => {
    expect(run(`print(${source});`)).toBe(expected);
  });

  it('short-circuits and leaves no extra value on the stack', () => {
    expect(run('fn f() { print("called"); return true; } print(false and f(), true or f());')).toBe(
      'false true',
    );
  });
});

describe('variables and scope', () => {
  it('shadows outer variables inside blocks', () => {
    expect(run('let x = 1; { let x = 2; print(x); } print(x);')).toBe('2\n1');
  });

  it('supports compound assignment on variables, arrays and maps', () => {
    expect(
      run(
        'let a = [1, 2]; let m = {n: 3}; let x = 4; a[0] += 10; m.n *= 2; x -= 1; print(a, m, x);',
      ),
    ).toBe('[11, 2] {"n": 6} 3');
  });

  it('evaluates the target of a compound assignment once', () => {
    expect(
      run(
        'let calls = 0; let a = [5]; fn at() { calls += 1; return 0; } a[at()] += 1; print(a, calls);',
      ),
    ).toBe('[6] 1');
  });
});

describe('control flow', () => {
  it('handles break and continue with captured loop variables', () => {
    expect(
      run(`
        let fns = [];
        for i in range(10) {
          let doubled = i * 2;
          if i == 1 { continue; }
          if i == 4 { break; }
          push(fns, fn() { return doubled; });
        }
        print(map(fns, fn(f) { return f(); }));
      `),
    ).toBe('[0, 4, 6]');
  });

  it('keeps the stack balanced when breaking out of nested loops', () => {
    expect(
      run(`
        fn search() {
          let before = "before";
          for x in range(5) {
            let a = x;
            while true { let b = a; if b > 2 { break; } a += 1; }
            if x == 2 { return before + x; }
          }
        }
        print(search(), search());
      `),
    ).toBe('before2 before2');
  });

  it('iterates over strings and map keys', () => {
    expect(run('for c in "ab" { print(c); } for k in {x: 1, y: 2} { print(k); }')).toBe(
      'a\nb\nx\ny',
    );
  });
});

describe('functions', () => {
  it('supports recursion and mutual recursion', () => {
    expect(
      run(`
        fn even(n) { if n == 0 { return true; } return odd(n - 1); }
        fn odd(n) { if n == 0 { return false; } return even(n - 1); }
        print(even(100), odd(100));
      `),
    ).toBe('true false');
  });

  it('shares captured variables between closures', () => {
    expect(
      run(`
        fn cell() {
          let value = 0;
          return [fn() { value += 1; }, fn() { return value; }];
        }
        let c = cell();
        c[0](); c[0]();
        print(c[1]());
      `),
    ).toBe('2');
  });

  it('captures variables through several function levels', () => {
    expect(
      run(
        'fn a() { let x = 1; return fn() { return fn() { x += 1; return x; }; }; } print(a()()());',
      ),
    ).toBe('2');
  });

  it('supports recursive local functions', () => {
    expect(
      run('{ fn fact(n) { if n < 2 { return 1; } return n * fact(n - 1); } print(fact(5)); }'),
    ).toBe('120');
  });
});

describe('builtins', () => {
  it.each([
    ['sort([3, 1, 2])', '[1, 2, 3]'],
    ['sort([1, 2, 3], fn(a, b) { return b - a; })', '[3, 2, 1]'],
    ['reduce(range(1, 5), fn(a, b) { return a * b; }, 1)', '24'],
    ['filter(range(6), fn(n) { return n % 2 == 0; })', '[0, 2, 4]'],
    ['range(5, 0, -2)', '[5, 3, 1]'],
    ['join(split("a,b", ","), "-")', 'a-b'],
    ['num("4.5") + 1', '5.5'],
    ['num("nope")', 'nil'],
    ['type(print)', 'function'],
    ['slice("ember", 1, 3)', 'mb'],
  ])('%s', (source, expected) => {
    expect(run(`print(${source});`)).toBe(expected);
  });

  it('prints self-referencing containers without looping', () => {
    expect(run('let a = [1]; push(a, a); print(a);')).toBe('[1, [...]]');
  });
});

describe('errors', () => {
  it.each([
    ['let = 1;', "syntax:1: Expected a variable name, found '='"],
    ['print("open);', 'syntax:1: Unterminated string'],
    ['1 + 2 = 3;', 'syntax:1: This expression cannot be assigned to'],
    ['fn f(a, a) {}', "syntax:1: Duplicate parameter 'a'"],
    ['{ let a = 1; let a = 2; }', "compile:1: 'a' is already declared in this scope"],
    ['break;', "compile:1: 'break' is only allowed inside a loop"],
    ['return 1;', "compile:1: 'return' is only allowed inside a function"],
    ['\nprint(missing);', "runtime:2: Undefined variable 'missing'"],
    ['print(1 / 0);', 'runtime:1: Division by zero'],
    ['print([1][5]);', 'runtime:1: Index 5 is out of range (length 1)'],
    ['nil();', 'runtime:1: Cannot call a value of type nil'],
    ['fn f(a) {} f();', 'runtime:1: f() expects 1 argument(s), got 0'],
    ['print(1 < "a");', "runtime:1: Operator '<' cannot be used with number and string"],
    ['fn f() { f(); } f();', 'runtime:1: Stack overflow'],
    ['fn f(x) { return map([x], f); } f(1);', 'runtime:1: Stack overflow'],
    ['while true {}', 'runtime:1: Execution step limit reached'],
  ])('%s', (source, expected) => {
    expect(fail(source)).toBe(expected);
  });

  it('reports a call trace', () => {
    const { error } = runSource(
      'fn inner() {\n  return nil + 1;\n}\nfn outer() {\n  inner();\n}\nouter();',
    );
    expect(error?.trace).toEqual([
      { name: 'inner', line: 2 },
      { name: 'outer', line: 5 },
      { name: '<script>', line: 7 },
    ]);
  });

  it('rejects code that is nested too deeply', () => {
    expect(fail(`print(${'('.repeat(5000)}1${')'.repeat(5000)});`)).toBe(
      'syntax:1: Code is nested too deeply',
    );
  });
});
