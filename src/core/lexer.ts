import { EmberError } from './errors.ts';

export type TokenType =
  'number' | 'string' | 'identifier' | 'keyword' | 'operator' | 'punctuation' | 'eof';

export interface Token {
  type: TokenType;
  text: string;
  line: number;
  column: number;
}

export const KEYWORDS = new Set([
  'let',
  'fn',
  'return',
  'if',
  'else',
  'while',
  'for',
  'in',
  'break',
  'continue',
  'true',
  'false',
  'nil',
  'and',
  'or',
]);

const TWO_CHAR_OPERATORS = new Set(['==', '!=', '<=', '>=', '+=', '-=', '*=', '/=']);
const ONE_CHAR_OPERATORS = new Set(['+', '-', '*', '/', '%', '<', '>', '=', '!']);
const PUNCTUATION = new Set(['(', ')', '{', '}', '[', ']', ',', ';', ':', '.']);
const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' };

const isDigit = (c: string) => c >= '0' && c <= '9';
const isWordStart = (c: string) => /[A-Za-z_]/.test(c);
const isWord = (c: string) => /[A-Za-z0-9_]/.test(c);

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let pos = 0;
  let line = 1;
  let lineStart = 0;

  const peek = (ahead = 0) => source[pos + ahead] ?? '';

  while (pos < source.length) {
    const c = peek();

    if (c === '\n') {
      pos++;
      line++;
      lineStart = pos;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      pos++;
      continue;
    }
    if (c === '#') {
      while (pos < source.length && peek() !== '\n') pos++;
      continue;
    }

    const start = pos;
    const startLine = line;
    const column = pos - lineStart + 1;
    const push = (type: TokenType, text: string) =>
      tokens.push({ type, text, line: startLine, column });

    if (isDigit(c)) {
      while (isDigit(peek())) pos++;
      if (peek() === '.' && isDigit(peek(1))) {
        pos++;
        while (isDigit(peek())) pos++;
      }
      if (isWordStart(peek())) {
        throw new EmberError('syntax', `Invalid number literal`, line, column);
      }
      push('number', source.slice(start, pos));
      continue;
    }

    if (isWordStart(c)) {
      while (isWord(peek())) pos++;
      const text = source.slice(start, pos);
      push(KEYWORDS.has(text) ? 'keyword' : 'identifier', text);
      continue;
    }

    if (c === '"') {
      pos++;
      let value = '';
      while (peek() !== '"') {
        if (pos >= source.length || peek() === '\n') {
          throw new EmberError('syntax', 'Unterminated string', startLine, column);
        }
        if (peek() === '\\') {
          const escaped = ESCAPES[peek(1)];
          if (escaped === undefined) {
            throw new EmberError(
              'syntax',
              `Unknown escape sequence \\${peek(1)}`,
              line,
              pos - lineStart + 1,
            );
          }
          value += escaped;
          pos += 2;
        } else {
          value += peek();
          pos++;
        }
      }
      pos++;
      push('string', value);
      continue;
    }

    const pair = c + peek(1);
    if (TWO_CHAR_OPERATORS.has(pair)) {
      pos += 2;
      push('operator', pair);
      continue;
    }
    if (ONE_CHAR_OPERATORS.has(c)) {
      pos++;
      push('operator', c);
      continue;
    }
    if (PUNCTUATION.has(c)) {
      pos++;
      push('punctuation', c);
      continue;
    }

    throw new EmberError('syntax', `Unexpected character '${c}'`, line, column);
  }

  tokens.push({ type: 'eof', text: '', line, column: pos - lineStart + 1 });
  return tokens;
}
