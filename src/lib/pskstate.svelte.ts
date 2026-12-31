/** Última consulta ao PSK Reporter (fica guardada enquanto o Papa Yankee Logger está aberto). */
import type { Reception } from './pskreporter';

class PskState {
  list = $state<Reception[]>([]);
  call = $state('');
  minutes = $state(60);
  /** hora da última consulta (ms) */
  last = $state(0);
  busy = $state(false);
  error = $state('');
}

export const psk = new PskState();
