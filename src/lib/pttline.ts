/**
 * Ordens de PTT ao rádio, uma depois da outra: cada invoke corre por conta própria no Rust, e sem a fila um
 * "soltar" dado logo depois do "apertar" podia chegar antes dele e deixar o rádio transmitindo.
 */
import { invoke } from './native';

let chain: Promise<unknown> = Promise.resolve();

export function sendPtt(on: boolean, line: string): Promise<void> {
  const run = () => invoke<void>('rig_ptt', { on, line });
  const p = chain.then(run);
  chain = p.catch(() => undefined);
  return p;
}
