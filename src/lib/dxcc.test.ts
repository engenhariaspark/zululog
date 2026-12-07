import { describe, expect, it } from 'vitest';
import { CtyDb } from './dxcc';

// Trecho no formato do cty.dat (dados de exemplo para teste)
const DAT = `Brazil:                   11:  15:  SA:  -10.00:    53.00:     3.0:  PY:
    PP,PQ,PR,PS,PT,PU,PV,PW,PX,PY,ZV,ZW,ZX,ZY,ZZ,
    PR8(13),=PY0XX(13)[16];
United States:            05:  08:  NA:   37.53:    91.67:     5.0:  K:
    AA,K,N,W,=W1AW/KH6(31)[61];
Hawaii:                   31:  61:  OC:   21.12:   157.48:    10.0:  KH6:
    AH6,KH6,NH6,WH6;
England:                  14:  27:  EU:   52.77:     1.47:     0.0:  G:
    2E,G,M;
Fernando de Noronha:      11:  13:  SA:   -3.85:    32.43:     2.0:  PY0F:
    PP0F,PY0F;
Shetland Islands:         14:  27:  EU:   60.50:     1.50:     0.0:  *GM/s:
    GM6,=GM3ZET;
`;

const CSV = `PY,Brazil,108,SA,11,15,-10.00,53.00,3.0,PP PQ PR PS PT PU PV PW PX PY ZV ZW ZX ZY ZZ;
K,United States,291,NA,5,8,37.53,91.67,5.0,AA K N W;
`;

describe('cty.dat', () => {
  const db = CtyDb.parse(DAT);
  it('lê as entidades', () => {
    expect(db.size).toBe(6);
  });
  it('acha o país pelo prefixo mais longo', () => {
    expect(db.lookup('pr8ep')?.name).toBe('Brazil');
    expect(db.lookup('PY0FA')?.name).toBe('Fernando de Noronha');
    expect(db.lookup('KH6ABC')?.name).toBe('Hawaii');
    expect(db.lookup('W1AW')?.name).toBe('United States');
  });
  it('usa a zona da exceção do prefixo', () => {
    expect(db.lookup('PR8EP')?.cqz).toBe(13);
    expect(db.lookup('PY2XX')?.cqz).toBe(11);
  });
  it('indicativo exato com zonas próprias', () => {
    const i = db.lookup('PY0XX');
    expect(i?.cqz).toBe(13);
    expect(i?.ituz).toBe(16);
  });
  it('longitude vira leste positivo e oeste negativo', () => {
    expect(db.lookup('PY1AA')?.lon).toBe(-53);
  });
  it('indicativo com barra', () => {
    expect(db.lookup('KH6/PR8EP')?.name).toBe('Hawaii');
    expect(db.lookup('PR8EP/KH6')?.name).toBe('Hawaii');
    expect(db.lookup('G/PR8EP')?.name).toBe('England');
    expect(db.lookup('PR8EP/P')?.name).toBe('Brazil');
    expect(db.lookup('PR8EP/QRP')?.name).toBe('Brazil');
    expect(db.lookup('W1ABC/KH6')?.name).toBe('Hawaii');
  });
  it('marítimo móvel não tem país', () => {
    expect(db.lookup('PR8EP/MM')).toBeUndefined();
  });
  it('entidade só do WAE', () => {
    const i = db.lookup('GM3ZET');
    expect(i?.name).toBe('Shetland Islands');
    expect(i?.waeOnly).toBe(true);
  });
  it('desconhecido', () => {
    expect(db.lookup('XX9ZZZ')).toBeUndefined();
  });
});

describe('cty.csv', () => {
  const db = CtyDb.parse(CSV);
  it('traz o número DXCC', () => {
    expect(db.lookup('PR8EP')?.dxcc).toBe(108);
    expect(db.lookup('N0CALL')?.dxcc).toBe(291);
  });
});

describe('parte do indicativo que define o país', () => {
  it('área por número', () => {
    expect(CtyDb.basePart('W1ABC/4')).toBe('W4ABC');
  });
});
