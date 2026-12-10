import { describe, expect, it } from 'vitest';
import { satExtra } from './sat';
import { emptyDraft, nextDraft } from './qsoentry';

describe('satélite no QSO', () => {
  it('campos ADIF', () => {
    expect(satExtra('', '', '')).toEqual({});
    expect(satExtra('', 'so-50', '')).toEqual({ PROP_MODE: 'SAT', SAT_NAME: 'SO-50' });
    expect(satExtra('SAT', 'RS-44', 'v/u')).toEqual({ PROP_MODE: 'SAT', SAT_NAME: 'RS-44', SAT_MODE: 'V/U' });
    expect(satExtra('ES', 'SO-50', 'V/U')).toEqual({ PROP_MODE: 'ES' });
  });
  it('cadeado do satélite mantém os três campos', () => {
    const d = { ...emptyDraft(), call: 'PY2X', propMode: 'SAT', satName: 'SO-50', satMode: 'V/U' };
    expect(nextDraft(d, {}).satName).toBe('');
    const n = nextDraft(d, { sat: true });
    expect([n.propMode, n.satName, n.satMode, n.call]).toEqual(['SAT', 'SO-50', 'V/U', '']);
  });
});
