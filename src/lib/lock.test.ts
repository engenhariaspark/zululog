import { describe, expect, it } from 'vitest';
import { checkLock, makeLock, newRecoveryCode } from './lock';

describe('senha para abrir', () => {
  it('abre com a senha ou com o código de recuperação', async () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const d = await makeLock('segredo 73', code);
    expect(d.hash).not.toContain('segredo');
    expect(await checkLock(d, 'segredo 73')).toBe(true);
    expect(await checkLock(d, 'Segredo 73')).toBe(false);
    expect(await checkLock(d, code.toLowerCase())).toBe(true);
    expect(await checkLock(d, code.replaceAll('-', ' '))).toBe(true);
    expect(await checkLock(d, '')).toBe(false);
  });
});
