/**
 * Ordens de PTT ao rádio, uma depois da outra: cada invoke corre por conta própria no Rust, e sem a fila um
 * "soltar" dado logo depois do "apertar" podia chegar antes dele e deixar o rádio transmitindo.
 */
import { invoke } from './native';

let chain: Promise<unknown> = Promise.resolve();

/** `who`: a mensagem de voz ou a tecla. Uma não solta o PTT que a outra apertou (0.36.2). */
export function sendPtt(on: boolean, line: string, who: 'voz' | 'tecla' = 'voz'): Promise<void> {
  const run = () => invoke<void>('rig_ptt', { on, line, key: who === 'tecla' });
  const p = chain.then(run);
  chain = p.catch(() => undefined);
  return p;
}
