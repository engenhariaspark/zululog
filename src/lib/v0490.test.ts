import { describe, expect, it } from 'vitest';
import { avisarNome } from './nomenovo';
import rust from '../../src-tauri/src/wsjtx.rs?raw';
import conf from '../../src-tauri/tauri.conf.json';

describe('0.49.0: ZuluLog virou Papa Yankee Logger', () => {
  it('avisa uma vez quem já usava, e não quem está começando', () => {
    expect(avisarNome(null, 'PR8EP')).toBe(true);
    expect(avisarNome('1', 'PR8EP')).toBe(false);
    expect(avisarNome(null, ' ')).toBe(false);
  });
  it('a identificação interna não muda: é ela que acha o log, as senhas e as configurações', () => {
    expect(conf.identifier).toBe('org.zululog.app');
    expect(conf.productName).toBe('Papa Yankee Logger');
    expect(conf.bundle.windows.wix.upgradeCode).toBe('21bddd7d-0d80-5eb4-b826-dcbe890f2591');
  });
  it('o tamanho do PROGRAMID confere com o nome novo', () => {
    const m = /<PROGRAMID:(\d+)>([^\\]+)\\n/.exec(rust)!;
    expect(Number(m[1])).toBe(m[2].length);
  });
});
