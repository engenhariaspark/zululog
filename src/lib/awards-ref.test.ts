import { describe, expect, it } from 'vitest';
import { awardTotals, computeAward, countyOf, gridsWorked, qsoGrids, qsoRefs } from './awards';
import { parseRefList } from './reflists';
import { CUSTOM_TEMPLATES, customDef, customItems, exportCustom, importCustom, newCustomAward, parseRefText } from './customawards';
import { awardReport } from './reports';
import type { Qso } from './types';

const q = (p: Partial<Qso>): Qso => ({ call: 'X', start: '2026-01-01T00:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...p });

describe('POTA, SOTA e WWFF', () => {
  it('lê POTA_REF com vários parques e @local, e SIG/SIG_INFO', () => {
    expect(qsoRefs(q({ extra: { POTA_REF: 'US-0001@US-ME, us-0002' } }), 'POTA')).toEqual(['US-0001', 'US-0002']);
    expect(qsoRefs(q({ extra: { SIG: 'pota', SIG_INFO: 'PY-0123' } }), 'POTA')).toEqual(['PY-0123']);
    expect(qsoRefs(q({ extra: { SOTA_REF: 'W7W/LC-001' } }), 'SOTA')).toEqual(['W7W/LC-001']);
    expect(qsoRefs(q({ extra: { WWFF_REF: 'PYFF-0001' } }), 'WWFF')).toEqual(['PYFF-0001']);
    expect(qsoRefs(q({ extra: { POTA_REF: 'lixo' } }), 'POTA')).toEqual([]);
  });

  it('parque duplo conta os dois; basta o QSO', () => {
    const log = [q({ extra: { POTA_REF: 'US-0001,US-0002' } }), q({ band: '40m', extra: { POTA_REF: 'US-0001' } })];
    const it = computeAward('pota', log, { lotw: false, qsl: false, eqsl: false, worked: true });
    expect(it.map((x) => [x.key, x.status, x.qsos])).toEqual([
      ['US-0001', 'C', 2],
      ['US-0002', 'C', 1],
    ]);
  });

  it('com a lista oficial: nome, os que faltam e K-0001 → US-0001', () => {
    const refs = new Map([
      ['US-0001', 'Acadia National Park (US-ME)'],
      ['US-0004', 'Arches National Park (US-UT)'],
    ]);
    const it = computeAward('pota', [q({ extra: { POTA_REF: 'K-0001' } })], { lotw: false, qsl: false, eqsl: false, worked: true }, [], refs);
    expect(it.map((x) => [x.key, x.label, x.status])).toEqual([
      ['US-0001', 'US-0001 · Acadia National Park (US-ME)', 'C'],
      ['US-0004', 'US-0004 · Arches National Park (US-UT)', 'none'],
    ]);
  });

  it('lê as listas oficiais', () => {
    const pota = '"reference","name","active","entityId","locationDesc","latitude","longitude","grid"\n"US-0001","Acadia National Park","1","291","US-ME","44.31","-68.2","FN54vh"\n"US-9999","Fechado","0","291","US-ME","0","0","AA00"\n';
    expect(parseRefList('pota', pota)).toEqual([['US-0001', 'Acadia National Park (US-ME)']]);
    const sota =
      'SOTA Summits List (Date=12/12/2026)\nSummitCode,AssociationName,RegionName,SummitName,AltM,AltFt,GridRef1,GridRef2,Longitude,Latitude,Points,BonusPoints,ValidFrom,ValidTo,ActivationCount,ActivationDate,ActivationCall\n' +
      '3B8/MU-001,Mauritius,Mauritius,"Piton, Black River",828,2716,1,2,1,2,10,0,01/08/2026,31/12/2099,0,,\n' +
      'XX/YY-001,A,B,Velho,1,1,1,1,1,1,1,0,01/01/2000,31/12/2010,0,,\n';
    expect(parseRefList('sota', sota, '2026-12-12')).toEqual([['3B8/MU-001', 'Piton, Black River (Mauritius)']]);
    const wwff = 'reference,status,name,program\nPYFF-0001,active,"Parque A",PYFF\nPYFF-0002,deleted,B,PYFF\n';
    expect(parseRefList('wwff', wwff)).toEqual([['PYFF-0001', 'Parque A']]);
  });
});

describe('USA-CA e VUCC', () => {
  it('condado do CNTY, só EUA', () => {
    expect(countyOf(q({ dxcc: 291, extra: { CNTY: 'ca,Los  Angeles' } }))).toEqual({ key: 'CA,LOS ANGELES', label: 'Los Angeles, CA' });
    expect(countyOf(q({ dxcc: 108, extra: { CNTY: 'MA,Bacabal' } }))).toBeUndefined();
  });

  it('grids do QSO: o do DX e VUCC_GRIDS', () => {
    expect(qsoGrids(q({ grid: 'gi75os', extra: { VUCC_GRIDS: 'FN20,FN21' } }))).toEqual(['GI75', 'FN20', 'FN21']);
  });

  it('VUCC só conta 6 m para cima e satélite (coluna SAT)', () => {
    const log = [
      q({ band: '20m', grid: 'GI75' }),
      q({ band: '6m', grid: 'GI74', lotwRcvd: 'Y' }),
      q({ band: '70cm', grid: 'GI73', extra: { PROP_MODE: 'SAT' } }),
    ];
    const it = computeAward('vucc', log, { lotw: true, qsl: true, eqsl: false });
    expect(it.map((x) => [x.key, x.status, Object.keys(x.bands)])).toEqual([
      ['GI73', 'W', ['SAT']],
      ['GI74', 'C', ['6m']],
    ]);
    const tt = awardTotals(it, ['6m', 'SAT']);
    expect(tt.perBand).toEqual({ '6m': { w: 1, c: 1 }, SAT: { w: 1, c: 0 } });
  });

  it('mapa de grids', () => {
    const m = gridsWorked([q({ call: 'A', grid: 'GI75' }), q({ call: 'B', grid: 'GI75aa', qslRcvd: 'Y' })], { lotw: true, qsl: true, eqsl: false });
    expect(m.get('GI75')).toEqual({ grid: 'GI75', status: 'C', qsos: 2, calls: ['A', 'B'] });
  });
});

describe('diplomas do usuário', () => {
  it('lista colada: separadores, cabeçalho, comentário e códigos alternativos', () => {
    expect(parseRefText('Código;Nome\n# comentário\nMA;Maranhão\nPI,Piauí\nCE|CEARA\tCeará\nMA;de novo\nSP')).toEqual([
      ['MA', 'Maranhão'],
      ['PI', 'Piauí'],
      ['CE|CEARA', 'Ceará'],
      ['SP', ''],
    ]);
  });

  it('Estados do Brasil: campo STATE, só DXCC 108, acento e caixa não importam', () => {
    const c = CUSTOM_TEMPLATES[0].make();
    const def = customDef(c);
    const log = [
      q({ dxcc: 108, extra: { STATE: 'ma' }, qslRcvd: 'Y' }),
      q({ dxcc: 108, extra: { STATE: 'MA' } }),
      q({ dxcc: 291, extra: { STATE: 'MA' } }),
    ];
    const it = computeAward(def, log, def.confirm);
    expect(it).toHaveLength(27);
    expect(it.find((x) => x.key === 'MA')).toMatchObject({ label: 'MA · Maranhão', status: 'C', qsos: 2 });
  });

  it('Áreas de prefixo: PR8 e PY8 são a mesma área', () => {
    const def = customDef(CUSTOM_TEMPLATES[1].make());
    const log = [q({ call: 'PR8EP', dxcc: 108 }), q({ call: 'PY8AA', dxcc: 108 }), q({ call: 'PY2XX', dxcc: 108 })];
    const it = computeAward(def, log, def.confirm);
    expect(it).toHaveLength(10);
    expect(it.filter((x) => x.status !== 'none').map((x) => [x.label, x.qsos])).toEqual([
      ['PP2 · Área 2', 1],
      ['PP8 · Área 8', 2],
    ]);
  });

  it('contém o código, lista aberta, SIG e data', () => {
    const c = { ...newCustomAward(), field: 'COMMENT', match: 'contains' as const, refs: parseRefText('DIB-12;Ilha\nDIB-123;Outra') };
    expect(customItems(c, q({ comment: 'ativ. dib-123 hoje' })).map((x) => x.key)).toEqual(['DIB-123']);
    const open = { ...newCustomAward(), field: 'SIG_INFO', sig: 'DME', from: '2026-06-01' };
    expect(customItems(open, q({ start: '2026-07-01T00:00:00Z', extra: { SIG: 'dme', SIG_INFO: '21001' } })).map((x) => x.key)).toEqual(['21001']);
    expect(customItems(open, q({ start: '2026-05-01T00:00:00Z', extra: { SIG: 'DME', SIG_INFO: '21001' } }))).toEqual([]);
    expect(customItems(open, q({ start: '2026-07-01T00:00:00Z', extra: { SIG: 'POTA', SIG_INFO: '21001' } }))).toEqual([]);
  });

  it('exporta e importa o arquivo do diploma', () => {
    const c = CUSTOM_TEMPLATES[0].make();
    const back = importCustom(exportCustom(c));
    expect(back.id).not.toBe(c.id);
    expect({ ...back, id: c.id }).toEqual(c);
    expect(() => importCustom('{"x":1}')).toThrow();
  });

  it('relatório usa o diploma do usuário', () => {
    const def = customDef(CUSTOM_TEMPLATES[0].make());
    const rows = awardReport(def, [q({ call: 'PR8EP', dxcc: 108, extra: { STATE: 'MA' }, lotwRcvd: 'Y' })], def.confirm, true);
    expect(rows.map((r) => [r.key, r.qso.call, r.via])).toEqual([['MA', 'PR8EP', 'LoTW']]);
  });
});
