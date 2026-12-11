import { describe, expect, it } from 'vitest';
import { emailOk, grid4, normCall, parseRegistro, registroPayload, REGISTRO_DEFAULT, shouldSend } from './registro';

describe('registro opcional', () => {
  it('lê a configuração salva e ignora lixo', () => {
    expect(parseRegistro(null)).toEqual(REGISTRO_DEFAULT);
    expect(parseRegistro('xx')).toEqual(REGISTRO_DEFAULT);
    expect(parseRegistro('{"choice":"talvez","email":3}')).toEqual(REGISTRO_DEFAULT);
    expect(parseRegistro('{"choice":"yes","email":"a@b.com","sentVersion":"0.27.0"}').choice).toBe('yes');
  });

  it('aceita só indicativo com número', () => {
    expect(normCall(' pr8ep ')).toBe('PR8EP');
    expect(normCall('VP8/G7VJR')).toBe('VP8/G7VJR');
    expect(normCall('ABCDE')).toBe('');
    expect(normCall('PR8EP<script>')).toBe('');
  });

  it('grid vai só com 4 letras', () => {
    expect(grid4('gi75su')).toBe('GI75');
    expect(grid4('xx')).toBe('');
  });

  it('e-mail é opcional mas, se vier, precisa ser válido', () => {
    expect(emailOk('')).toBe(true);
    expect(emailOk('pr8ep@hotmail.com')).toBe(true);
    expect(emailOk('sem arroba')).toBe(false);
  });

  it('só manda com permissão e uma vez por versão', () => {
    const yes = { ...REGISTRO_DEFAULT, choice: 'yes' as const };
    expect(shouldSend(REGISTRO_DEFAULT, '0.27.0', 'PR8EP')).toBe(false);
    expect(shouldSend({ ...yes, choice: 'no' }, '0.27.0', 'PR8EP')).toBe(false);
    expect(shouldSend(yes, '0.27.0', '')).toBe(false);
    expect(shouldSend(yes, '0.27.0', 'PR8EP')).toBe(true);
    const sent = { ...yes, sentVersion: '0.27.0', sentCall: 'PR8EP', sentEmail: '' };
    expect(shouldSend(sent, '0.27.0', 'pr8ep')).toBe(false);
    expect(shouldSend(sent, '0.28.0', 'PR8EP')).toBe(true);
    expect(shouldSend(sent, '0.27.0', 'PY8AZ')).toBe(true);
    expect(shouldSend({ ...sent, email: 'a@b.com' }, '0.27.0', 'PR8EP')).toBe(true);
    expect(shouldSend({ ...sent, email: 'ruim' }, '0.28.0', 'PR8EP')).toBe(false);
  });

  it('monta o que vai para o servidor sem o log', () => {
    expect(registroPayload('pr8ep', '0.27.0', 'en', 'GI75su', ' a@b.com ')).toEqual({ call: 'PR8EP', version: '0.27.0', lang: 'en', grid: 'GI75', email: 'a@b.com' });
  });
});
