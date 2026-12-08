import { describe, expect, it } from 'vitest';
import { compareVersions } from './version';

describe('versões', () => {
  it('compara números e não texto', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('v0.6.0', '0.6.0')).toBe(0);
    expect(compareVersions('0.5.1', '0.6.0')).toBeLessThan(0);
    expect(compareVersions('1.0', '0.99.99')).toBeGreaterThan(0);
  });
});
