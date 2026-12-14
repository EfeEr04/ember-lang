import { compile, disassemble, EmberError, parse, runSource } from '../core/index.ts';
import { highlight } from './highlight.ts';

const MAX_STEPS = 50_000_000;
const DEFAULT_EXAMPLE = 'mandelbrot';

const examples = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../../examples/*.ember', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).map(([path, source]) => [path.split('/').at(-1)!.replace('.ember', ''), source]),
);

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const source = element<HTMLTextAreaElement>('source');
const highlighted = element<HTMLPreElement>('highlight');
const gutter = element<HTMLPreElement>('gutter');
const panel = element<HTMLPreElement>('panel');
const status = element<HTMLSpanElement>('status');
const picker = element<HTMLSelectElement>('examples');
const tabs = { output: element('tab-output'), bytecode: element('tab-bytecode') };

type Tab = keyof typeof tabs;
let activeTab: Tab = 'output';
let outputText = '';
let failed = false;

function bytecode(): string {
  try {
    return disassemble(compile(parse(source.value)));
  } catch (error) {
    if (error instanceof EmberError) return error.format(source.value);
    throw error;
  }
}

function renderPanel(): void {
  for (const [name, tab] of Object.entries(tabs)) {
    tab.setAttribute('aria-selected', String(name === activeTab));
  }
  panel.textContent = activeTab === 'output' ? outputText : bytecode();
  panel.classList.toggle('failed', activeTab === 'output' && failed);
}

function renderEditor(): void {
  highlighted.innerHTML = `${highlight(source.value)}\n`;
  const lines = source.value.split('\n').length;
  gutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
}

function run(): void {
  const start = performance.now();
  const { output, error, steps } = runSource(source.value, { maxSteps: MAX_STEPS });
  const elapsed = performance.now() - start;
  failed = error !== null;
  outputText = [...output, ...(error ? [error.format(source.value)] : [])].join('\n');
  status.textContent = `${steps.toLocaleString('en')} instructions in ${elapsed.toFixed(1)} ms`;
  activeTab = 'output';
  renderPanel();
}

function load(text: string): void {
  source.value = text;
  source.scrollTop = 0;
  renderEditor();
  run();
}

const encode = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/=+$/, '');

function decode(hash: string): string | null {
  try {
    const bytes = Uint8Array.from(atob(hash), (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

for (const name of Object.keys(examples)) picker.add(new Option(name.replaceAll('_', ' '), name));
picker.addEventListener('change', () => load(examples[picker.value]!));

source.addEventListener('input', () => {
  renderEditor();
  if (activeTab === 'bytecode') renderPanel();
});
source.addEventListener('scroll', () => {
  highlighted.style.transform = `translate(${-source.scrollLeft}px, ${-source.scrollTop}px)`;
  gutter.style.transform = `translateY(${-source.scrollTop}px)`;
});
source.addEventListener('keydown', (event) => {
  if (event.key === 'Tab' && !event.shiftKey) {
    event.preventDefault();
    source.setRangeText('  ', source.selectionStart, source.selectionEnd, 'end');
    renderEditor();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    run();
  }
});

element('run').addEventListener('click', run);
element('share').addEventListener('click', async () => {
  location.hash = encode(source.value);
  await navigator.clipboard.writeText(location.href);
  status.textContent = 'Link copied';
});
for (const name of Object.keys(tabs) as Tab[]) {
  tabs[name].addEventListener('click', () => {
    activeTab = name;
    renderPanel();
  });
}

const shared = location.hash.length > 1 ? decode(location.hash.slice(1)) : null;
picker.value = DEFAULT_EXAMPLE;
load(shared ?? examples[DEFAULT_EXAMPLE]!);
