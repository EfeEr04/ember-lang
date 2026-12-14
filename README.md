# EmberLang

A small programming language built from scratch in TypeScript: lexer, parser, bytecode compiler and
stack-based virtual machine, with a command line runner and a browser playground. No runtime
dependencies.

![Playground](docs/images/playground.png)

| The same program as bytecode               |
| ------------------------------------------ |
| ![Bytecode view](docs/images/bytecode.png) |

## The language

```
fn memoize(f) {
  let cache = {};
  return fn(n) {
    if !has(cache, n) { cache[n] = f(n); }
    return cache[n];
  };
}

let fib = memoize(fn(n) {
  if n < 2 { return n; }
  return fib(n - 1) + fib(n - 2);
});

print(fib(70));
```

- **Values:** numbers, strings, booleans, `nil`, arrays, maps and functions
- **Functions are values:** real closures that share captured variables; every `for` turn gets its
  own loop variable
- **Control flow:** `if` / `else if` / `else`, `while`, `for ... in` over arrays, strings and map
  keys, `break`, `continue`
- **Operators:** arithmetic, comparison, short-circuit `and` / `or`, `+=` and friends
- **35 builtins:** `print`, `map`, `filter`, `reduce`, `sort`, `range`, `split`, `join`, ...
- **Useful errors:** position, source line and call trace

```
runtime error at 2: Operator '+' cannot be used with number and nil
2 |   return x + nil;
  in f (line 2)
  in <script> (line 5)
```

Only `nil` and `false` are falsy. `%` is a floored modulo, so `-7 % 3` is `2`. Negative indexes count
from the end. More programs are in [examples/](examples/), including a Brainfuck interpreter.

## How it works

```mermaid
flowchart LR
    S[Source text] --> L[Lexer] --> P[Parser] --> A[AST]
    A --> O[Constant folding] --> C[Compiler] --> B[Bytecode]
    B --> V[Stack VM] --> R[Output]
    B --> D[Disassembler]
```

| File                                        | Job                                                         |
| ------------------------------------------- | ----------------------------------------------------------- |
| [lexer.ts](src/core/lexer.ts)               | Text to tokens with line and column                         |
| [parser.ts](src/core/parser.ts)             | Recursive descent, precedence climbing for binary operators |
| [optimizer.ts](src/core/optimizer.ts)       | Folds constant expressions                                  |
| [compiler.ts](src/core/compiler.ts)         | Resolves locals, upvalues and globals; emits bytecode       |
| [vm.ts](src/core/vm.ts)                     | Call frames, operand stack, open and closed upvalues        |
| [disassembler.ts](src/core/disassembler.ts) | Readable bytecode listing                                   |

Closures use the upvalue technique from Lua: a captured variable lives on the stack while its scope
is active and moves to the heap when the scope ends.

## Run it

Requires Node.js 24 or newer.

```bash
npm ci
npm run dev                                 # playground
node src/cli.ts examples/closures.ember     # run a file
node src/cli.ts -d examples/closures.ember  # show its bytecode
```

## Develop

```bash
npm test        # language, compiler and example programs
npm run lint
npm run build   # static site in dist/
```

## Limits

- Programs are a single file; there is no module system.
- All numbers are 64-bit floats.
- The playground stops a program after 50 million instructions, so an endless loop cannot freeze
  the page for long.

## License

MIT
