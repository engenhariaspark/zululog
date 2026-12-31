/** Um QSO como o Papa Yankee Logger guarda. Campos ADIF que não usamos ficam em `extra`. */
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
  /** Operador, quando não é o dono do indicativo (OPERATOR no ADIF). */
  operator: string;
  /** Dono da estação, quando não é o do indicativo (OWNER_CALLSIGN). */
  owner: string;
  /** Endereço (MY_STREET, MY_CITY, MY_STATE, MY_POSTAL_CODE, MY_CNTY). */
  street: string;
  city: string;
  state: string;
  zip: string;
  county: string;
  /** País e zonas da estação (MY_COUNTRY, MY_DXCC, MY_CQ_ZONE, MY_ITU_ZONE); texto para o formulário. */
  country: string;
  dxcc: string;
  cqz: string;
  ituz: string;
  cont: string;
  /** Referências de atividade (MY_IOTA, MY_SOTA_REF, MY_POTA_REF, MY_WWFF_REF). */
  iota: string;
  sota: string;
  pota: string;
  wwff: string;
  /** Outra atividade ou grupo especial (MY_SIG) e a referência nele (MY_SIG_INFO). */
  sig: string;
  sigInfo: string;
  /** Equipamento (MY_RIG, MY_ANTENNA). */
  rig: string;
  antenna: string;
  email: string;
}
