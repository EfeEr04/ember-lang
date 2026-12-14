import type { BinaryOperator, Expr, FunctionExpr, Stmt } from './ast.ts';
import { type Constant, createProto, type FunctionProto, Op } from './bytecode.ts';
import { EmberError } from './errors.ts';
import { fold } from './optimizer.ts';

interface Local {
  name: string;
  depth: number;
  captured: boolean;
}

interface Loop {
  start: number;
  depth: number;
  breaks: number[];
}

const BINARY_OPS: Record<BinaryOperator, number> = {
  '+': Op.Add,
  '-': Op.Subtract,
  '*': Op.Multiply,
  '/': Op.Divide,
  '%': Op.Modulo,
  '==': Op.Equal,
  '!=': Op.NotEqual,
  '<': Op.Less,
  '<=': Op.LessEqual,
  '>': Op.Greater,
  '>=': Op.GreaterEqual,
};

const HIDDEN_LOCAL = '';

class FunctionCompiler {
  readonly proto: FunctionProto;
  private readonly parent: FunctionCompiler | null;
  private readonly locals: Local[] = [];
  private readonly loops: Loop[] = [];
  private depth: number;

  constructor(parent: FunctionCompiler | null, name: string, params: string[]) {
    this.parent = parent;
    this.proto = createProto(name, params.length);
    this.depth = parent ? 1 : 0;
    this.locals.push({ name: HIDDEN_LOCAL, depth: this.depth, captured: false });
    for (const param of params) {
      this.locals.push({ name: param, depth: this.depth, captured: false });
    }
  }

  finish(body: Stmt[], lastLine: number): FunctionProto {
    this.hoistCheck(body);
    for (const stmt of body) this.statement(stmt);
    this.emit(Op.Nil, lastLine);
    this.emit(Op.Return, lastLine);
    return this.proto;
  }

  private hoistCheck(body: Stmt[]): void {
    if (this.depth === 0) return;
    const seen = new Set(this.locals.filter((l) => l.depth === this.depth).map((l) => l.name));
    for (const stmt of body) {
      if (stmt.kind !== 'let' && stmt.kind !== 'fn') continue;
      if (seen.has(stmt.name)) {
        throw new EmberError(
          'compile',
          `'${stmt.name}' is already declared in this scope`,
          stmt.line,
        );
      }
      seen.add(stmt.name);
    }
  }

  private emit(op: number, line: number): void {
    this.proto.code.push(op);
    this.proto.lines.push(line);
  }

  private emitWith(op: number, operand: number, line: number): number {
    this.emit(op, line);
    this.emit(operand, line);
    return this.proto.code.length - 1;
  }

  private emitJump(op: number, line: number): number {
    return this.emitWith(op, -1, line);
  }

  private patch(operandIndex: number): void {
    this.proto.code[operandIndex] = this.proto.code.length;
  }

  private constant(value: Constant): number {
    const existing = this.proto.constants.findIndex((c) => Object.is(c, value));
    if (existing !== -1) return existing;
    return this.proto.constants.push(value) - 1;
  }

  private beginScope(): void {
    this.depth++;
  }

  private endScope(line: number): void {
    this.depth--;
    while (this.locals.length > 0 && this.locals.at(-1)!.depth > this.depth) {
      this.emit(this.locals.pop()!.captured ? Op.CloseUpvalue : Op.Pop, line);
    }
  }

  private unwindTo(depth: number, line: number): void {
    for (let i = this.locals.length - 1; i >= 0 && this.locals[i]!.depth > depth; i--) {
      this.emit(this.locals[i]!.captured ? Op.CloseUpvalue : Op.Pop, line);
    }
  }

  private addLocal(name: string): void {
    this.locals.push({ name, depth: this.depth, captured: false });
  }

  private resolveLocal(name: string): number {
    return this.locals.findLastIndex((local) => local.name === name);
  }

  private resolveUpvalue(name: string): number {
    if (!this.parent) return -1;
    const local = this.parent.resolveLocal(name);
    if (local !== -1) {
      this.parent.locals[local]!.captured = true;
      return this.addUpvalue(true, local);
    }
    const upvalue = this.parent.resolveUpvalue(name);
    return upvalue === -1 ? -1 : this.addUpvalue(false, upvalue);
  }

  private addUpvalue(isLocal: boolean, index: number): number {
    const { upvalues } = this.proto;
    const existing = upvalues.findIndex((u) => u.isLocal === isLocal && u.index === index);
    return existing !== -1 ? existing : upvalues.push({ isLocal, index }) - 1;
  }

  private block(body: Stmt[], line: number): void {
    this.beginScope();
    this.hoistCheck(body);
    for (const stmt of body) this.statement(stmt);
    this.endScope(line);
  }

  private statement(stmt: Stmt): void {
    const { line } = stmt;
    switch (stmt.kind) {
      case 'let':
        if (stmt.value) this.expression(stmt.value);
        else this.emit(Op.Nil, line);
        this.declareVariable(stmt.name, line);
        break;
      case 'fn':
        if (this.depth > 0) {
          this.addLocal(stmt.name);
          this.function(stmt.fn, line);
        } else {
          this.function(stmt.fn, line);
          this.declareVariable(stmt.name, line);
        }
        break;
      case 'expression':
        this.expression(stmt.expr);
        this.emit(Op.Pop, line);
        break;
      case 'block':
        this.block(stmt.body, line);
        break;
      case 'if': {
        this.expression(stmt.condition);
        const toElse = this.emitJump(Op.JumpIfFalse, line);
        this.block(stmt.then, line);
        if (stmt.otherwise) {
          const toEnd = this.emitJump(Op.Jump, line);
          this.patch(toElse);
          this.block(stmt.otherwise, line);
          this.patch(toEnd);
        } else {
          this.patch(toElse);
        }
        break;
      }
      case 'while': {
        const start = this.proto.code.length;
        this.expression(stmt.condition);
        const exit = this.emitJump(Op.JumpIfFalse, line);
        this.loopBody(start, stmt.body, line);
        this.patch(exit);
        this.finishLoop();
        break;
      }
      case 'for': {
        this.beginScope();
        this.expression(stmt.iterable);
        this.emit(Op.Iterate, line);
        this.addLocal(HIDDEN_LOCAL);
        const start = this.proto.code.length;
        const exit = this.emitJump(Op.Next, line);
        this.loopBody(start, stmt.body, line, stmt.name);
        this.patch(exit);
        this.finishLoop();
        this.endScope(line);
        break;
      }
      case 'return':
        if (!this.parent) {
          throw new EmberError('compile', "'return' is only allowed inside a function", line);
        }
        if (stmt.value) this.expression(stmt.value);
        else this.emit(Op.Nil, line);
        this.emit(Op.Return, line);
        break;
      case 'break': {
        const loop = this.currentLoop('break', line);
        this.unwindTo(loop.depth, line);
        loop.breaks.push(this.emitJump(Op.Jump, line));
        break;
      }
      case 'continue': {
        const loop = this.currentLoop('continue', line);
        this.unwindTo(loop.depth, line);
        this.emitWith(Op.Jump, loop.start, line);
        break;
      }
    }
  }

  private currentLoop(keyword: string, line: number): Loop {
    const loop = this.loops.at(-1);
    if (!loop) throw new EmberError('compile', `'${keyword}' is only allowed inside a loop`, line);
    return loop;
  }

  private loopBody(start: number, body: Stmt[], line: number, variable?: string): void {
    this.loops.push({ start, depth: this.depth, breaks: [] });
    this.beginScope();
    if (variable !== undefined) this.addLocal(variable);
    this.block(body, line);
    this.endScope(line);
    this.emitWith(Op.Jump, start, line);
  }

  private finishLoop(): void {
    for (const jump of this.loops.pop()!.breaks) this.patch(jump);
  }

  private declareVariable(name: string, line: number): void {
    if (this.depth > 0) this.addLocal(name);
    else this.emitWith(Op.DefineGlobal, this.constant(name), line);
  }

  private function(fn: FunctionExpr, line: number): void {
    const compiler = new FunctionCompiler(this, fn.name, fn.params);
    const proto = compiler.finish(fn.body, fn.body.at(-1)?.line ?? line);
    this.emitWith(Op.Closure, this.constant(proto), line);
  }

  private variable(name: string, line: number, access: 'get' | 'set'): void {
    const get = access === 'get';
    const local = this.resolveLocal(name);
    if (local !== -1) {
      this.emitWith(get ? Op.GetLocal : Op.SetLocal, local, line);
      return;
    }
    const upvalue = this.resolveUpvalue(name);
    if (upvalue !== -1) {
      this.emitWith(get ? Op.GetUpvalue : Op.SetUpvalue, upvalue, line);
      return;
    }
    this.emitWith(get ? Op.GetGlobal : Op.SetGlobal, this.constant(name), line);
  }

  private expression(expr: Expr): void {
    this.foldedExpression(fold(expr));
  }

  private foldedExpression(expr: Expr): void {
    const { line } = expr;
    switch (expr.kind) {
      case 'literal':
        if (expr.value === null) this.emit(Op.Nil, line);
        else if (expr.value === true) this.emit(Op.True, line);
        else if (expr.value === false) this.emit(Op.False, line);
        else this.emitWith(Op.Constant, this.constant(expr.value), line);
        break;
      case 'variable':
        this.variable(expr.name, line, 'get');
        break;
      case 'array':
        for (const item of expr.items) this.expression(item);
        this.emitWith(Op.Array, expr.items.length, line);
        break;
      case 'map':
        for (const { key, value } of expr.entries) {
          this.expression(key);
          this.expression(value);
        }
        this.emitWith(Op.Map, expr.entries.length, line);
        break;
      case 'unary':
        this.foldedExpression(expr.operand);
        this.emit(expr.operator === '-' ? Op.Negate : Op.Not, line);
        break;
      case 'binary':
        this.foldedExpression(expr.left);
        this.foldedExpression(expr.right);
        this.emit(BINARY_OPS[expr.operator], line);
        break;
      case 'logical': {
        this.expression(expr.left);
        const op = expr.operator === 'and' ? Op.JumpIfFalseKeep : Op.JumpIfTrueKeep;
        const end = this.emitJump(op, line);
        this.emit(Op.Pop, line);
        this.expression(expr.right);
        this.patch(end);
        break;
      }
      case 'assign':
        if (expr.target.kind === 'variable') {
          this.expression(expr.value);
          this.variable(expr.target.name, line, 'set');
        } else {
          this.expression(expr.target.object);
          this.expression(expr.target.index);
          this.expression(expr.value);
          this.emit(Op.SetIndex, line);
        }
        break;
      case 'update':
        if (expr.target.kind === 'variable') {
          this.variable(expr.target.name, line, 'get');
          this.expression(expr.value);
          this.emit(BINARY_OPS[expr.operator], line);
          this.variable(expr.target.name, line, 'set');
        } else {
          this.expression(expr.target.object);
          this.expression(expr.target.index);
          this.emit(Op.Dup2, line);
          this.emit(Op.GetIndex, line);
          this.expression(expr.value);
          this.emit(BINARY_OPS[expr.operator], line);
          this.emit(Op.SetIndex, line);
        }
        break;
      case 'call':
        this.expression(expr.callee);
        for (const arg of expr.args) this.expression(arg);
        this.emitWith(Op.Call, expr.args.length, line);
        break;
      case 'index':
        this.expression(expr.object);
        this.expression(expr.index);
        this.emit(Op.GetIndex, line);
        break;
      case 'function':
        this.function(expr, line);
        break;
    }
  }
}

export function compile(program: Stmt[]): FunctionProto {
  return new FunctionCompiler(null, '<script>', []).finish(program, program.at(-1)?.line ?? 1);
}
