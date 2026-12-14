import { describe, expect, it } from 'vitest';
import { readRows } from './store';

describe('leitura do banco', () => {
  it('uma linha estragada fica de fora sem derrubar o log', () => {
    const skipped: number[] = [];
    const qs = readRows(
      [
        { id: 1, data: JSON.stringify({ call: 'PY8AA', start: '2026-12-01T12:00:00Z', band: '20m', mode: 'SSB' }) },
        { id: 2, data: '{"call": "PY8B' },
        { id: 3, data: 'null' },
        { id: 4, data: JSON.stringify({ call: 'PP5XX', start: '2026-12-02T12:00:00Z', band: '40m', mode: 'CW' }) },
      ],
      skipped,
    );
    expect(qs.map((q) => [q.id, q.call])).toEqual([
      [1, 'PY8AA'],
      [4, 'PP5XX'],
    ]);
    expect(skipped).toEqual([2, 3]);
    // a próxima leitura começa a lista do zero
    readRows([], skipped);
    expect(skipped).toEqual([]);
  });
});
