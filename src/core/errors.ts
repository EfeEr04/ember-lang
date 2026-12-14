export type ErrorKind = 'syntax' | 'compile' | 'runtime';

export interface TraceFrame {
  name: string;
  line: number;
}

export class EmberError extends Error {
  readonly kind: ErrorKind;
  readonly line: number;
  readonly column: number | undefined;
  readonly trace: TraceFrame[];

  constructor(
    kind: ErrorKind,
    message: string,
    line: number,
    column?: number,
    trace: TraceFrame[] = [],
  ) {
    super(message);
    this.name = 'EmberError';
    this.kind = kind;
    this.line = line;
    this.column = column;
    this.trace = trace;
  }

  format(source?: string): string {
    const position = this.column === undefined ? `${this.line}` : `${this.line}:${this.column}`;
    const parts = [`${this.kind} error at ${position}: ${this.message}`];
    const text = source?.split('\n')[this.line - 1];
    if (text !== undefined) {
      const gutter = `${this.line} | `;
      parts.push(gutter + text);
      if (this.column !== undefined) {
        parts.push(`${' '.repeat(gutter.length + this.column - 1)}^`);
      }
    }
    for (const frame of this.trace) parts.push(`  in ${frame.name} (line ${frame.line})`);
    return parts.join('\n');
  }
}
