import { describe, expect, it } from 'vitest';
import { presets } from '../../src/schema/presets';
import { linkInput } from '../../src/schema/url';

const rule = presets.full.marks.link!;

describe('linkInput', () => {
  it.each([
    ['https://example.com/x', 'https://example.com/x'],
    ['  /path ', '/path'],
    ['a@b.co', 'mailto:a@b.co'],
    ['example.com', 'https://example.com'],
    ['example.com/a?b=1', 'https://example.com/a?b=1'],
    ['example.com:8080/x', 'https://example.com:8080/x'],
  ])('%j becomes %j', (v, out) => expect(linkInput(v, rule)).toBe(out));

  it.each(['1.2.3.4', '1.2.3.4/x', '10.0.0.1:8080', '10.0.0.1:8080/x', 'a@10.0.0.1', 'localhost', 'a@b', 'a@localhost', 'a b.co', '', '   ', null, 5, 'javascript:alert(1)', 'javascript:x@a.b', 'a:b@example.com'])('%j is rejected', (v) => {
    expect(linkInput(v, rule)).toBeNull();
  });

  it('a mailto link is rejected where the preset has no mailto', () => {
    expect(linkInput('a@b.co', presets.post.marks.link!)).toBeNull();
  });

  it('a long dotted input stays linear', () => {
    const start = performance.now();
    expect(linkInput(`a@${'.'.repeat(64_000)}@`, rule)).toBeNull();
    expect(performance.now() - start).toBeLessThan(500);
  });
});
