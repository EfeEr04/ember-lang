import { KEYWORDS } from '../core/index.ts';

const TOKEN = /(#.*)|("(?:\\.|[^"\\\n])*"?)|(\d+(?:\.\d+)?)|([A-Za-z_]\w*)(?=(\s*\()?)/g;

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function highlight(source: string): string {
  let html = '';
  let last = 0;
  for (const match of source.matchAll(TOKEN)) {
    const [text, comment, string, number, word, call] = match;
    let kind = '';
    if (comment) kind = 'comment';
    else if (string) kind = 'string';
    else if (number) kind = 'number';
    else if (word && KEYWORDS.has(word)) kind = 'keyword';
    else if (call) kind = 'call';
    html += escapeHtml(source.slice(last, match.index));
    html += kind ? `<span class="${kind}">${escapeHtml(text)}</span>` : escapeHtml(text);
    last = match.index + text.length;
  }
  return html + escapeHtml(source.slice(last));
}
