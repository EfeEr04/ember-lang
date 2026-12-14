export type BinaryOperator = '+' | '-' | '*' | '/' | '%' | '==' | '!=' | '<' | '<=' | '>' | '>=';

export type Expr = { line: number } & (
  | { kind: 'literal'; value: number | string | boolean | null }
  | { kind: 'variable'; name: string }
  | { kind: 'array'; items: Expr[] }
  | { kind: 'map'; entries: { key: Expr; value: Expr }[] }
  | { kind: 'unary'; operator: '-' | '!'; operand: Expr }
  | { kind: 'binary'; operator: BinaryOperator; left: Expr; right: Expr }
  | { kind: 'logical'; operator: 'and' | 'or'; left: Expr; right: Expr }
  | { kind: 'assign'; target: AssignTarget; value: Expr }
  | { kind: 'update'; target: AssignTarget; operator: '+' | '-' | '*' | '/'; value: Expr }
  | { kind: 'call'; callee: Expr; args: Expr[] }
  | { kind: 'index'; object: Expr; index: Expr }
  | FunctionExpr
);

export type AssignTarget = Extract<Expr, { kind: 'variable' | 'index' }>;

export interface FunctionExpr {
  kind: 'function';
  name: string;
  params: string[];
  body: Stmt[];
}

export type Stmt = { line: number } & (
  | { kind: 'let'; name: string; value: Expr | null }
  | { kind: 'fn'; name: string; fn: FunctionExpr & { line: number } }
  | { kind: 'expression'; expr: Expr }
  | { kind: 'block'; body: Stmt[] }
  | { kind: 'if'; condition: Expr; then: Stmt[]; otherwise: Stmt[] | null }
  | { kind: 'while'; condition: Expr; body: Stmt[] }
  | { kind: 'for'; name: string; iterable: Expr; body: Stmt[] }
  | { kind: 'return'; value: Expr | null }
  | { kind: 'break' }
  | { kind: 'continue' }
);
