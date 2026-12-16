import { describe, expect, it } from 'vitest';
import { activeProfile, addProfile, loadProfiles, profileLabel, removeProfile, updateProfile } from './profiles';
import { backupSubdir, logName, pushRecent, sqliteUrl } from './logfile';
import { emptyStation } from './settings';

const st = { ...emptyStation, call: 'PR8EP', grid: 'GI85ra' };

describe('perfis', () => {
  it('primeira vez cria o Principal com a estação atual', () => {
    const s = loadProfiles(null, st, 'Casa');
    expect(s.list).toHaveLength(1);
    expect(activeProfile(s).name).toBe('Principal');
    expect(activeProfile(s).station.call).toBe('PR8EP');
    expect(activeProfile(s).lotwLocation).toBe('Casa');
  });
  it('lê o que foi salvo e conserta ativo inválido', () => {
    const s = loadProfiles(null, st);
    const two = addProfile(s, 'Portátil', { ...st, call: 'PR8EP/P' });
    const back = loadProfiles(JSON.stringify({ ...two, active: 'xxx' }), st);
    expect(back.list).toHaveLength(2);
    expect(back.active).toBe(two.list[0].id);
    expect(loadProfiles('{estragado', st).list).toHaveLength(1);
  });
  it('novo, nome repetido, apagar e renomear', () => {
    let s = loadProfiles(null, st);
    s = addProfile(s, 'Portátil', { ...st, call: 'PR8EP/P' });
    expect(activeProfile(s).station.call).toBe('PR8EP/P');
    s = addProfile(s, 'Portátil', st);
    expect(activeProfile(s).name).toBe('Portátil 2');
    s = addProfile(s, '  ', st);
    expect(activeProfile(s).name).toBe('Perfil 4');
    const id = s.active;
    s = removeProfile(s, id);
    expect(s.list).toHaveLength(3);
    expect(s.active).toBe(s.list[0].id);
    s = updateProfile(s, s.list[1].id, { name: 'POTA' });
    expect(s.list[1].name).toBe('POTA');
    s = updateProfile(s, s.list[1].id, { name: '  ' });
    expect(s.list[1].name).toBe('POTA');
    expect(profileLabel(s.list[1])).toBe('POTA · PR8EP/P');
    const one = loadProfiles(null, st);
    expect(removeProfile(one, one.active)).toBe(one);
  });
});

describe('arquivo de log', () => {
  it('endereço do banco e nome', () => {
    expect(sqliteUrl('')).toBe('sqlite:zululog.db');
    expect(sqliteUrl('D:\\Logs\\PY0F.db')).toBe('sqlite:D:\\Logs\\PY0F.db');
    expect(logName('D:\\Logs\\Expedição PY0F.db')).toBe('Expedição PY0F');
    expect(logName('/x/y/teste.sqlite')).toBe('teste');
    expect(backupSubdir('D:\\Logs\\Expedição PY0F.db')).toMatch(/^Expedi_o_PY0F-[0-9a-f]{8}$/);
    // mesmo nome em pastas diferentes: backups separados
    expect(backupSubdir('C:\\Logs\\Principal\\radio.db')).not.toBe(backupSubdir('D:\\Logs\\Viagem\\radio.db'));
    expect(backupSubdir('C:\\Logs\\radio.db')).toBe(backupSubdir('c:/logs/RADIO.db').replace('RADIO', 'radio'));
  });
  it('recentes', () => {
    expect(pushRecent(['a', 'B'], 'b')).toEqual(['b', 'a']);
    expect(pushRecent(['a'], '')).toEqual(['a']);
    expect(pushRecent(['1', '2', '3', '4', '5', '6'], '7')).toHaveLength(6);
  });
});
