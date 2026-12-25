import { describe, expect, it } from 'vitest';
import { closesFence, fenceScanner, openFence } from './fences';

describe('openFence', () => {
  it('opens on three or more backticks or tildes, with an info string', () => {
    expect(openFence('```js')).toBe('```');
    expect(openFence('   ~~~~ text')).toBe('~~~~');
    expect(openFence('````')).toBe('````');
  });

  it('is not a fence when the info string has a backtick, or indented 4+', () => {
    expect(openFence('```npm install```')).toBeNull();
    expect(openFence('    ```')).toBeNull();
    expect(openFence('``')).toBeNull();
  });
});

describe('closesFence', () => {
  it('needs the same character, at least as long, and nothing else', () => {
    expect(closesFence('```', '```')).toBe(true);
    expect(closesFence('`````  ', '```')).toBe(true);
    expect(closesFence('```js', '```')).toBe(false);
    expect(closesFence('~~~', '```')).toBe(false);
    expect(closesFence('```', '````')).toBe(false);
  });
});

describe('fenceScanner', () => {
  const read = (md: string) => md.split('\n').map(fenceScanner());

  it('follows a fence that opens on the line of a list marker', () => {
    const states = ['open', 'in', 'close', 'none'];
    expect(read('- ```js\n  x\n  ```\ntext')).toEqual(states);
    expect(read('  1. - ~~~\n       x\n       ~~~\ntext')).toEqual(states);
    expect(read('-\t```\n\tx\n\t```\ntext')).toEqual(states);
    expect(read('```\n- ```\n```\ntext')).toEqual(states);
  });

  it('ends the code with its list item', () => {
    expect(read('- ```\n\n  x\ntext\n```')).toEqual(['open', 'in', 'in', 'none', 'open']);
  });

  it('is not fooled by indented code or inline code behind a marker', () => {
    expect(read('-      ```\n- ```x```')).toEqual(['none', 'none']);
  });
});
