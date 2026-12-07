/** Um QSO como o ZuluLog guarda. Campos ADIF que não usamos ficam em `extra`. */
export interface Qso {
  id?: number;
  call: string;
  /** Início em UTC, ISO "YYYY-MM-DDTHH:MM:SSZ". */
  start: string;
  end?: string;
  band: string;
  /** Modo como mostramos: SSB, CW, FT8, FT4, RTTY... */
  mode: string;
  /** Submodo ADIF quando existe (USB, LSB...). */
  submode?: string;
  /** Frequência em MHz. */
  freq?: number;
  rstSent?: string;
  rstRcvd?: string;
  name?: string;
  qth?: string;
  grid?: string;
  comment?: string;
  dxcc?: number;
  country?: string;
  cont?: string;
  cqz?: number;
  ituz?: number;
  qslSent?: string;
  qslRcvd?: string;
  lotwSent?: string;
  lotwRcvd?: string;
  eqslSent?: string;
  eqslRcvd?: string;
  stationCall?: string;
  myGrid?: string;
  txPwr?: number;
  extra: Record<string, string>;
}

/** Entidade (país) da base cty. */
export interface Entity {
  name: string;
  /** Número DXCC do ADIF (só quando a base é o cty.csv). */
  dxcc?: number;
  prefix: string;
  cont: string;
  cqz: number;
  ituz: number;
  lat: number;
  /** Longitude com leste positivo. */
  lon: number;
  /** Diferença de UTC em horas. */
  tz: number;
  /** Só conta no WAE, não no DXCC (prefixo com * no cty). */
  waeOnly?: boolean;
}

/** Resultado da busca de um indicativo: a entidade com as exceções do próprio indicativo. */
export interface CallInfo extends Entity {
  call: string;
}

export interface Station {
  call: string;
  name: string;
  qth: string;
  grid: string;
  txPwr: number;
}
