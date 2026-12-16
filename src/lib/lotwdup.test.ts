import { describe, expect, it } from 'vitest';
import { lotwSettle } from './lotw';
import type { Qso } from './types';

const Q = (call: string): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'FT8', extra: {} });
const part = [Q('K1ABC'), Q('W1AW')];
const out = (call: string, why: string) => `${why}\nCALL: ${call}\nQSO_DATE: 20261210\nTIME_ON: 120000\nBAND: 20m\nMODE: FT8\n`;

/** "Duplicate QSO detected" e "Previously Signed QSO detected" como estão nas traduções do TQSL 2.8.8. */
const PHRASES = [
  ['en', 'Duplicate QSO detected', 'Previously Signed QSO detected'],
  ['pt', 'QSO duplicado detectado', 'QSO previamente assinado detectado'],
  ['es', 'Detectado QSO duplicado', 'Se han detectado QSO firmados anteriomente'],
  ['ca', "S'ha detectat un QSO duplicat", "S'ha detectat un QSO signat prèviament"],
  ['fr', 'Des QSO dupliqués ont été détectés', 'Des QSO précédemment signés ont été détectés'],
  ['it', 'Rilevato QSO duplicato', 'Rilevato QSO precedentemente firmato'],
  ['de', 'Doppelte QSOs erkannt', 'Bereits hochgeladene QSO gefunden'],
  ['fi', 'Duplikaatti-QSO:ja havaittu', 'Aiemmin allekirjoitettu QSO havaittiin'],
  ['sv', 'Duplicerad QSO har identifierats', 'Tidigare signerat QSO har identifierats'],
  ['pl', 'Wykryto duplikat QSO', 'Wykryto wcześniej podpisane QSO'],
  ['ru', 'Обнаружены повторные QSO', 'Обнаружено ранее подписанное QSO'],
  ['tr', 'Yinelenen QSO tespit edildi', 'Daha önce İmzalanmış QSO tespit edildi'],
  ['hi', 'डुप्लिकेट QSO का पता चला', 'पहले से हस्ताक्षरित QSO का पता चला'],
  ['ja', '重複QSOを検出', '以前に署名されたQSOを検出'],
  ['zh_CN', '检测到重复的QSO', '检测到先前签名的QSO'],
  ['zh_TW', '檢測到重複的通聯', '檢測到以前簽名的通聯'],
];

describe('repetido no TQSL conta como enviado, em qualquer idioma', () => {
  it.each(PHRASES)('%s', (_lang, dup, signed) => {
    for (const why of [dup, signed]) {
      const r = lotwSettle(part, 8, part.map((q) => out(q.call, why)).join('') + 'Final Status: No QSOs(8)\n');
      expect(r).toEqual({ sent: part, rejected: [], unsure: [] });
    }
  });

  it('repetido e recusado no mesmo envio: só o recusado volta a pendente', () => {
    const r = lotwSettle(part, 9, out('K1ABC', 'QSO previamente assinado detectado na linha 4') + out('W1AW', 'Station Location mismatch on line 5') + 'Final Status: x(9)\n');
    expect(r.sent.map((q) => q.call)).toEqual(['K1ABC']);
    expect(r.rejected).toEqual([{ q: part[1], why: 'Station Location mismatch on line 5' }]);
  });
});
