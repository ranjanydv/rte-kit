import { describe, expect, it } from 'vitest';

describe('import in Node without a DOM (B16)', () => {
  it('has no window or document here, so the import below is a real test', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('importing src/index.ts and calling toExtensions(presets.article) does not throw', async () => {
    const m = await import('../../src/index');
    expect(typeof m.createEditor).toBe('function');
    const ext = m.toExtensions(m.presets.article);
    expect(ext.length).toBeGreaterThan(0);
    for (const p of Object.values(m.presets)) expect(() => m.toExtensions(p, { resolveSrc: (s) => s })).not.toThrow();
  });

  it('importing /html does not touch the DOM either', async () => {
    const m = await import('../../src/html/index');
    expect(typeof m.htmlToJson).toBe('function');
  });
});
