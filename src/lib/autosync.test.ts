import { describe, expect, it } from 'vitest';
import { dueDownloads, dueUploads, emptyAuto, inAutoScope, nextRun } from './autosync';
import { hrdlogReply, weblogApiUrl, weblogBody, weblogReply } from './online';

describe('agenda', () => {
  const c = { ...emptyAuto, every: ['qrz' as const, 'clublog' as const], everyMin: 30, down: ['lotw' as const], downHours: 12 };
  it('envio periódico', () => {
    expect(dueUploads(c, 0)).toEqual([]); // lastUp 0, now 0: ainda não
    expect(dueUploads(c, 30 * 60_000)).toEqual(['qrz', 'clublog']);
    expect(dueUploads({ ...c, lastUp: 1000 }, 30 * 60_000)).toEqual([]);
    expect(dueUploads({ ...c, everyMin: 0 }, 1e12)).toEqual([]);
    expect(dueUploads({ ...c, every: [] }, 1e12)).toEqual([]);
  });
  it('busca de confirmações', () => {
    expect(dueDownloads(c, 12 * 3_600_000)).toEqual(['lotw']);
    expect(dueDownloads(c, 11 * 3_600_000)).toEqual([]);
    expect(dueDownloads({ ...c, downHours: 0 }, 1e12)).toEqual([]);
  });
  it('só QSOs a partir da data', () => {
    expect(inAutoScope({ since: '' }, '2001-01-01T00:00:00Z')).toBe(true);
    expect(inAutoScope({ since: '2026-12-10' }, '2026-12-10T00:01:00Z')).toBe(true);
    expect(inAutoScope({ since: '2026-12-10' }, '2026-12-09T23:59:00Z')).toBe(false);
  });
  it('próxima vez', () => {
    expect(nextRun({ ...c, lastUp: 1000, lastDown: 0 })).toBe(1000 + 30 * 60_000);
    expect(nextRun(emptyAuto)).toBe(null);
  });
});

describe('Wavelog/Cloudlog e HRDlog', () => {
  it('endereço da API', () => {
    expect(weblogApiUrl('log.exemplo.com')).toBe('https://log.exemplo.com/index.php/api/qso');
    expect(weblogApiUrl('http://192.168.0.5/wavelog/index.php/dashboard')).toBe('http://192.168.0.5/wavelog/index.php/api/qso');
    expect(weblogApiUrl('https://x.net/cloudlog/')).toBe('https://x.net/cloudlog/index.php/api/qso');
    expect(weblogApiUrl(' ')).toBe('');
  });
  it('corpo', () => {
    expect(JSON.parse(weblogBody(' k ', '2', '<CALL:4>PY2X <EOR>'))).toEqual({ key: 'k', station_profile_id: '2', type: 'adif', string: '<CALL:4>PY2X <EOR>' });
  });
  it('respostas do Wavelog', () => {
    expect(weblogReply(201, '{"status":"created","type":"adif"}').res).toBe('ok');
    expect(weblogReply(200, '{"status":"abort","messages":["Duplicate for PY2X"]}').res).toBe('dup');
    expect(weblogReply(401, '{"status":"failed","reason":"missing api key"}').res).toBe('erro');
    expect(weblogReply(404, '<html>Not found</html>').message).toMatch(/endereço/);
  });
  it('respostas do HRDlog', () => {
    expect(hrdlogReply('<NewEntry><insert>1</insert></NewEntry>').res).toBe('ok');
    expect(hrdlogReply('<NewEntry><insert>0</insert></NewEntry>').res).toBe('dup');
    expect(hrdlogReply('<NewEntry><error>Invalid upload code</error></NewEntry>').res).toBe('erro');
    expect(hrdlogReply('xyz').res).toBe('erro');
    // resposta real do servidor com indicativo/código errado (10/12/2026): para o envio na hora
    const bad = hrdlogReply('<?xml version="1.0" ?> <HrdLog xmlns="http://xml.hrdlog.com"> <NewEntry> <error>Unknown user</error></NewEntry> </HrdLog>');
    expect(bad.res).toBe('erro');
    expect(bad.message).toMatch(/não aceitos/);
  });
});
