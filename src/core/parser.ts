import type { AssignTarget, BinaryOperator, Expr, FunctionExpr, Stmt } from './ast.ts';
import { EmberError } from './errors.ts';
import { type Token, tokenize } from './lexer.ts';

const BINARY_PRECEDENCE: Record<string, number> = {
  '==': 1,
  '!=': 1,
  '<': 2,
  '<=': 2,
  '>': 2,
  '>=': 2,
  '+': 3,
  '-': 3,
  '*': 4,
  '/': 4,
  '%': 4,
};

const MAX_NESTING = 200;

class Parser {
  private readonly tokens: Token[];
  private pos = 0;
  private depth = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  parseProgram(): Stmt[] {
    const body: Stmt[] = [];
    while (this.current.type !== 'eof') body.push(this.statement());
    return body;
  }

  private get current(): Token {
    return this.tokens[this.pos]!;
  }

  private check(text: string): boolean {
    const { type } = this.current;
    return this.current.text === text && type !== 'string' && type !== 'eof';
  }

  private advance(): Token {
    const token = this.current;
    if (token.type !== 'eof') this.pos++;
    return token;
  }

  private match(text: string): boolean {
    if (!this.check(text)) return false;
    this.pos++;
    return true;
  }

  private expect(text: string, context: string): Token {
    if (this.check(text)) return this.advance();
    throw this.error(`Expected '${text}' ${context}, found ${this.describe(this.current)}`);
  }

  private identifier(context: string): string {
    if (this.current.type === 'identifier') return this.advance().text;
    throw this.error(`Expected ${context}, found ${this.describe(this.current)}`);
  }

  private describe(token: Token): string {
    if (token.type === 'eof') return 'end of input';
    return token.type === 'string' ? 'a string' : `'${token.text}'`;
  }

  private error(message: string, token = this.current): EmberError {
    return new EmberError('syntax', message, token.line, token.column);
  }

  private nested<T>(parse: () => T): T {
    if (++this.depth > MAX_NESTING) throw this.error('Code is nested too deeply');
    const result = parse();
    this.depth--;
    return result;
  }

  private statement(): Stmt {
    return this.nested(() => this.statementInner());
  }

  private statementInner(): Stmt {
    const { line } = this.current;
    if (this.match('let')) {
      const name = this.identifier('a variable name');
      const value = this.match('=') ? this.expression() : null;
      this.expect(';', 'after the variable declaration');
      return { kind: 'let', name, value, line };
    }
    if (this.check('fn') && this.tokens[this.pos + 1]?.type === 'identifier') {
      this.advance();
      const name = this.advance().text;
      return { kind: 'fn', name, fn: { ...this.functionRest(name), line }, line };
    }
    if (this.match('if')) return this.ifRest(line);
    if (this.match('while')) {
      const condition = this.expression();
      return { kind: 'while', condition, body: this.block(), line };
    }
    if (this.match('for')) {
      const name = this.identifier('a loop variable');
      this.expect('in', 'after the loop variable');
      const iterable = this.expression();
      return { kind: 'for', name, iterable, body: this.block(), line };
    }
    if (this.match('return')) {
      const value = this.check(';') ? null : this.expression();
      this.expect(';', 'after the return value');
      return { kind: 'return', value, line };
    }
    if (this.match('break')) {
      this.expect(';', "after 'break'");
      return { kind: 'break', line };
    }
    if (this.match('continue')) {
      this.expect(';', "after 'continue'");
      return { kind: 'continue', line };
    }
    if (this.check('{')) return { kind: 'block', body: this.block(), line };

    const expr = this.expression();
    this.expect(';', 'after the expression');
    return { kind: 'expression', expr, line };
  }

  private ifRest(line: number): Stmt {
    const condition = this.expression();
    const then = this.block();
    let otherwise: Stmt[] | null = null;
    if (this.match('else')) {
      const elseLine = this.current.line;
      otherwise = this.match('if') ? [this.nested(() => this.ifRest(elseLine))] : this.block();
    }
    return { kind: 'if', condition, then, otherwise, line };
  }

  private block(): Stmt[] {
    this.expect('{', 'to open a block');
    const body: Stmt[] = [];
    while (!this.check('}')) {
      if (this.current.type === 'eof') throw this.error("Expected '}' to close the block");
      body.push(this.statement());
    }
    this.advance();
    return body;
  }

  private functionRest(name: string): FunctionExpr {
    this.expect('(', 'before the parameters');
    const params: string[] = [];
    while (!this.check(')')) {
      const token = this.current;
      const param = this.identifier('a parameter name');
      if (params.includes(param)) throw this.error(`Duplicate parameter '${param}'`, token);
      params.push(param);
      if (!this.match(',')) break;
    }
    this.expect(')', 'after the parameters');
    return { kind: 'function', name, params, body: this.block() };
  }

  private expression(): Expr {
    return this.nested(() => this.assignment());
  }

  private assignment(): Expr {
    const start = this.current;
    const left = this.or();
    const operator = this.current.text;
    if (this.current.type !== 'operator' || !['=', '+=', '-=', '*=', '/='].includes(operator)) {
      return left;
    }
    this.advance();
    if (left.kind !== 'variable' && left.kind !== 'index') {
      throw this.error('This expression cannot be assigned to', start);
    }
    const target: AssignTarget = left;
    const value = this.expression();
    if (operator === '=') return { kind: 'assign', target, value, line: start.line };
    return {
      kind: 'update',
      target,
      operator: operator[0] as '+' | '-' | '*' | '/',
      value,
      line: start.line,
    };
  }

  private or(): Expr {
    let left = this.and();
    while (this.check('or')) {
      const { line } = this.advance();
      left = { kind: 'logical', operator: 'or', left, right: this.and(), line };
    }
    return left;
  }

  private and(): Expr {
    let left = this.binary(1);
    while (this.check('and')) {
      const { line } = this.advance();
      left = { kind: 'logical', operator: 'and', left, right: this.binary(1), line };
    }
    return left;
  }

  private binary(minPrecedence: number): Expr {
    let left = this.unary();
    while (this.current.type === 'operator') {
      const precedence = BINARY_PRECEDENCE[this.current.text];
      if (precedence === undefined || precedence < minPrecedence) break;
      const { text, line } = this.advance();
      const right = this.binary(precedence + 1);
      left = { kind: 'binary', operator: text as BinaryOperator, left, right, line };
    }
    return left;
  }

  private unary(): Expr {
    if (this.check('-') || this.check('!')) {
      const { text, line } = this.advance();
      const operand = this.nested(() => this.unary());
      return { kind: 'unary', operator: text as '-' | '!', operand, line };
    }
    return this.postfix();
  }

  private postfix(): Expr {
    let expr = this.primary();
    while (true) {
      const { line } = this.current;
      if (this.match('(')) {
        const args = this.list(')', 'after the arguments');
        expr = { kind: 'call', callee: expr, args, line };
      } else if (this.match('[')) {
        const index = this.expression();
        this.expect(']', 'after the index');
        expr = { kind: 'index', object: expr, index, line };
      } else if (this.match('.')) {
        const name = this.identifier("a property name after '.'");
        expr = { kind: 'index', object: expr, index: { kind: 'literal', value: name, line }, line };
      } else {
        return expr;
      }
    }
  }

  private list(close: string, context: string): Expr[] {
    const items: Expr[] = [];
    while (!this.check(close)) {
      items.push(this.expression());
      if (!this.match(',')) break;
    }
    this.expect(close, context);
    return items;
  }

  private primary(): Expr {
    const token = this.current;
    const { line } = token;
    switch (token.type) {
      case 'number':
        this.advance();
        return { kind: 'literal', value: Number(token.text), line };
      case 'string':
        this.advance();
        return { kind: 'literal', value: token.text, line };
      case 'identifier':
        this.advance();
        return { kind: 'variable', name: token.text, line };
    }
    if (this.match('true')) return { kind: 'literal', value: true, line };
    if (this.match('false')) return { kind: 'literal', value: false, line };
    if (this.match('nil')) return { kind: 'literal', value: null, line };
    if (this.match('fn')) return { ...this.functionRest('<anonymous>'), line };
    if (this.match('(')) {
      const expr = this.expression();
      this.expect(')', 'after the expression');
      return expr;
    }
    if (this.match('[')) {
      return { kind: 'array', items: this.list(']', 'after the array items'), line };
    }
    if (this.match('{')) return this.mapRest(line);
    throw this.error(`Expected an expression, found ${this.describe(token)}`);
  }

  private mapRest(line: number): Expr {
    const entries: { key: Expr; value: Expr }[] = [];
    while (!this.check('}')) {
      const token = this.current;
      let key: Expr;
      if (token.type === 'identifier' || token.type === 'string') {
        this.advance();
        key = { kind: 'literal', value: token.text, line: token.line };
      } else if (this.match('[')) {
        key = this.expression();
        this.expect(']', 'after the computed key');
      } else {
        throw this.error(`Expected a map key, found ${this.describe(token)}`);
      }
      this.expect(':', 'after the map key');
      entries.push({ key, value: this.expression() });
      if (!this.match(',')) break;
    }
    this.expect('}', 'after the map entries');
    return { kind: 'map', entries, line };
  }
}

export function parse(source: string): Stmt[] {
  return new Parser(tokenize(source)).parseProgram();
}
