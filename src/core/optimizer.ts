import type { BinaryOperator, Expr } from './ast.ts';

type Literal = number | string | boolean | null;

function foldBinary(operator: BinaryOperator, a: Literal, b: Literal): Literal | undefined {
  if (operator === '==') return a === b;
  if (operator === '!=') return a !== b;
  if (operator === '+' && typeof a === 'string' && typeof b === 'string') return a + b;
  if (typeof a !== 'number' || typeof b !== 'number') return undefined;
  switch (operator) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return b === 0 ? undefined : a / b;
    case '%':
      return b === 0 ? undefined : a - b * Math.floor(a / b);
    case '<':
      return a < b;
    case '<=':
      return a <= b;
    case '>':
      return a > b;
    case '>=':
      return a >= b;
  }
}

export function fold(expr: Expr): Expr {
  if (expr.kind === 'unary') {
    const operand = fold(expr.operand);
    if (operand.kind === 'literal') {
      if (expr.operator === '!') {
        const value = operand.value === null || operand.value === false;
        return { kind: 'literal', value, line: expr.line };
      }
      if (typeof operand.value === 'number') {
        return { kind: 'literal', value: -operand.value, line: expr.line };
      }
    }
    return { ...expr, operand };
  }
  if (expr.kind === 'binary') {
    const left = fold(expr.left);
    const right = fold(expr.right);
    if (left.kind === 'literal' && right.kind === 'literal') {
      const value = foldBinary(expr.operator, left.value, right.value);
      if (value !== undefined) return { kind: 'literal', value, line: expr.line };
    }
    return { ...expr, left, right };
  }
  return expr;
}
