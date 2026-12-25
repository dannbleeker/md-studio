import { describe, expect, it } from 'vitest';
import { mayLoadFromWeb } from './diagramSources';

describe('mayLoadFromWeb', () => {
  it('passes ordinary diagrams, links and addresses in labels included', () => {
    for (const source of [
      'flowchart TD\n  A[Start] --> B{Ok?}\n  B -->|yes| C',
      'flowchart TD\n  A["see https://x.dk/a.png"] --> B\n  click A "https://x.dk"',
      'flowchart TD\n  A@{ shape: rect, label: "x" }',
      'flowchart TD\n  A --> B\n  style A fill:#fff,stroke:#333\n  classDef c fill:url(#grad)',
      '%%{init: {"theme": "forest"}}%%\npie title Pets\n  "Dogs" : 3',
      'sequenceDiagram\n  A->>B: line one\\nline two<br/>three',
    ])
      expect(mayLoadFromWeb(source), source).toBe(false);
  });

  it('catches image shapes, CSS and HTML that fetch, however the address is written', () => {
    for (const source of [
      'flowchart TD\n  A@{ img: "https://x.dk/a.png" }',
      'flowchart TD\n  A@{ "img": "//x.dk/a.png" }',
      'flowchart TD\n  A@{ "\\x69mg": "//x.dk/a.png" }',
      '%%{init: {"themeCSS": "rect{mask-image:URL (//x.dk/a)}"}}%%\nflowchart TD\n  A',
      '%%{init: {"themeCSS": "@import \'//x.dk/a\'"}}%%\nflowchart TD\n  A',
      '%%{init: {"themeCSS": "rect{cursor:u\\\\72l(//x.dk/a)}"}}%%\nflowchart TD\n  A',
      '---\nconfig:\n  themeCSS: "rect{cursor:image-set(\'//x.dk/a\' 1x)}"\n---\nflowchart TD\n  A',
      'stateDiagram-v2\n  classDef m background-image:url("https://x.dk/a.png")',
      'flowchart TD\n  A["<img src=https://x.dk/a.png>"]',
      'flowchart TD\n  A["<b style=\'background:u#114;l(//x.dk/a)\'>x</b>"]',
    ])
      expect(mayLoadFromWeb(source), source).toBe(true);
  });

  it('reads long blank runs in linear time', { tags: ['stress'] }, () => {
    const time = (n: number) => {
      const source = `style url${' '.repeat(n)}x @${' '.repeat(n)}x${'\n'.repeat(n)}`;
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) mayLoadFromWeb(source);
      return performance.now() - t0;
    };
    time(5_000);
    expect(time(20_000)).toBeLessThan(time(10_000) * 3 + 20);
  });
});
