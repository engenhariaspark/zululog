/**
 * Rádios prontos (HF e HF+VHF/UHF), por fabricante, como na lista do Hamlib.
 * Escolher um preenche o protocolo, a velocidade e o endereço CI-V; tudo pode ser trocado depois.
 *
 * Protocolos do Papa Yankee Logger:
 * - yaesu:     CAT de texto (FA; MD0;) — da FT-450/FT-950 em diante (8 ou 9 dígitos, aprende sozinho)
 * - yaesu-old: CAT binário de 5 bytes das FT-817/818/857/897
 * - kenwood:   CAT de texto Kenwood (também Elecraft, Flex, Lab599, QRP Labs e programas SDR)
 * - icom:      CI-V (também Xiegu)
 * - rigctld:   qualquer outro rádio do Hamlib, pelo rigctld
 */
import { t } from './i18n';
import type { Preset, RigKind } from './rig.svelte';

export type Maker = 'Yaesu' | 'Icom' | 'Kenwood' | 'Elecraft' | 'FlexRadio' | 'Xiegu' | 'Outros' | 'Hamlib';

export interface Model extends Preset {
  maker: Maker;
}

const m = (maker: Maker, label: string, kind: RigKind, baud: number, hint: string, extra: Partial<Preset> = {}): Model => ({
  maker,
  label,
  kind,
  baud,
  hint,
  ...extra,
});

// ---------- Yaesu
const Y_USB = t('Porta "Enhanced COM" do cabo USB (a "Standard COM" é a do PTT). RTS ligado atende o CAT RTS do rádio.');
const Y_232 = t('Cabo RS-232 na porta CAT. Confira CAT RATE e CAT RTS no menu (padrão de fábrica 4800).');
const yaesu = [
  m('Yaesu', 'Yaesu FT-710', 'yaesu', 38400, t('Porta "Enhanced COM" do cabo USB (a "Standard COM" é a do PTT). No rádio: OPERATION SETTING → GENERAL → CAT-1 RATE = 38400. RTS ligado atende o CAT-1 RTS do rádio.'), { rts: true }),
  m('Yaesu', 'Yaesu FTDX101D / FTDX101MP', 'yaesu', 38400, Y_USB, { rts: true }),
  m('Yaesu', 'Yaesu FTDX10', 'yaesu', 38400, Y_USB, { rts: true }),
  m('Yaesu', 'Yaesu FT-991 / FT-991A', 'yaesu', 38400, t('Porta "Enhanced COM". Menu 031 CAT RATE.'), { rts: true }),
  m('Yaesu', 'Yaesu FT-891', 'yaesu', 38400, t('Porta "Enhanced COM". Menu 05-06 CAT RATE.'), { rts: true }),
  m('Yaesu', 'Yaesu FTDX-3000', 'yaesu', 38400, t('USB: porta "Enhanced COM". Menu 038 CAT RATE e 039 CAT TOT.'), { rts: true }),
  m('Yaesu', 'Yaesu FTDX-1200', 'yaesu', 38400, t('USB: porta "Enhanced COM". Menu 031 CAT RATE.'), { rts: true }),
  m('Yaesu', 'Yaesu FTDX-5000', 'yaesu', 4800, Y_232, { rts: true }),
  m('Yaesu', 'Yaesu FTDX-9000', 'yaesu', 4800, Y_232, { rts: true }),
  m('Yaesu', 'Yaesu FT-2000 / FT-2000D', 'yaesu', 4800, Y_232, { rts: true }),
  m('Yaesu', 'Yaesu FT-950', 'yaesu', 4800, Y_232, { rts: true }),
  m('Yaesu', 'Yaesu FT-450 / FT-450D', 'yaesu', 4800, t('Cabo CT-62/USB. Menu CAT RATE (padrão 4800).')),
  m('Yaesu', 'Yaesu FT-897 / FT-897D', 'yaesu-old', 4800, t('Cabo CAT na tomada CAT/LINEAR (não na DATA). Menu 019 CAT RATE: 4800, 9600 ou 38400 (padrão 4800). 8 bits, 2 de parada.'), { stopBits: 2 }),
  m('Yaesu', 'Yaesu FT-857 / FT-857D', 'yaesu-old', 4800, t('Menu 020 CAT RATE (padrão 4800).'), { stopBits: 2 }),
  m('Yaesu', 'Yaesu FT-817 / FT-818', 'yaesu-old', 4800, t('Menu 14 CAT RATE (padrão 4800).'), { stopBits: 2 }),
];
/** Yaesu de CAT binário que não é o das 817/857/897: vão pelo Hamlib. */
const yaesuHamlib = ['FT-1000MP / MARK-V', 'FT-1000D', 'FT-990', 'FT-920', 'FT-900', 'FT-890', 'FT-847', 'FT-840', 'FT-100', 'FT-757GX II', 'FT-747GX'].map((n) =>
  m('Yaesu', `Yaesu ${n} (Hamlib)`, 'rigctld', 0, t('CAT binário próprio deste modelo: rode o rigctld escolhendo "{0}" (rigctl -l mostra a lista) e informe endereço e porta (padrão 4532).', n)),
);

// ---------- Icom (endereço CI-V de fábrica)
const I_USB = t('Cabo USB: no menu CI-V confira o endereço e a "USB CI-V Baud Rate"; CI-V Transceive ligado ajuda.');
const I_OLD = t('CI-V pela interface CT-17 (ou cabo compatível). Confira a velocidade e o endereço no rádio.');
const icom: Model[] = (
  [
    ['IC-7760', 0xb2, 115200, I_USB],
    ['IC-7851 / IC-7850', 0x8e, 115200, I_USB],
    ['IC-7610', 0x98, 115200, I_USB],
    ['IC-7300', 0x94, 115200, t('Menu CI-V: endereço 94h, USB CI-V Baud Rate.')],
    ['IC-705', 0xa4, 115200, I_USB],
    ['IC-905', 0xac, 115200, I_USB],
    ['IC-9700', 0xa2, 115200, I_USB],
    ['IC-7100', 0x88, 19200, I_USB],
    ['IC-7600', 0x7a, 19200, I_USB],
    ['IC-7410', 0x80, 19200, I_USB],
    ['IC-9100', 0x7c, 19200, I_USB],
    ['IC-7200', 0x76, 19200, I_USB],
    ['IC-7800', 0x6a, 19200, I_OLD],
    ['IC-7700', 0x74, 19200, I_OLD],
    ['IC-7000', 0x70, 19200, I_OLD],
    ['IC-756PROIII', 0x6e, 19200, I_OLD],
    ['IC-756PROII', 0x64, 19200, I_OLD],
    ['IC-756PRO', 0x5c, 19200, I_OLD],
    ['IC-756', 0x50, 19200, I_OLD],
    ['IC-746PRO / IC-7400', 0x66, 19200, I_OLD],
    ['IC-746', 0x56, 19200, I_OLD],
    ['IC-910H', 0x60, 19200, I_OLD],
    ['IC-718', 0x5e, 9600, I_OLD],
    ['IC-706MKIIG', 0x58, 19200, I_OLD],
    ['IC-706MKII', 0x4e, 9600, I_OLD],
    ['IC-706', 0x48, 9600, I_OLD],
    ['IC-703', 0x68, 9600, I_OLD],
    ['IC-78', 0x62, 9600, I_OLD],
    ['IC-775', 0x46, 9600, I_OLD],
    ['IC-781', 0x26, 9600, I_OLD],
    ['IC-765', 0x2c, 9600, I_OLD],
    ['IC-761', 0x1e, 9600, I_OLD],
    ['IC-751A', 0x1c, 9600, I_OLD],
    ['IC-738', 0x44, 9600, I_OLD],
    ['IC-737', 0x3c, 9600, I_OLD],
    ['IC-736', 0x40, 9600, I_OLD],
    ['IC-735', 0x04, 1200, t('IC-735: CI-V a 1200 bauds.')],
    ['IC-729', 0x3a, 9600, I_OLD],
    ['IC-728', 0x38, 9600, I_OLD],
    ['IC-726', 0x30, 9600, I_OLD],
    ['IC-725', 0x28, 9600, I_OLD],
    ['IC-707', 0x3e, 9600, I_OLD],
  ] as [string, number, number, string][]
).map(([n, addr, baud, hint]) => m('Icom', `Icom ${n}`, 'icom', baud, hint, { civAddr: addr }));

// ---------- Kenwood
const K_USB = t('Cabo USB do rádio (driver Silicon Labs). Confira a velocidade no menu de comunicação.');
const K_OLD = t('Interface IF-232C. 4800 bauds, 8 bits, 2 de parada.');
const kenwood = [
  m('Kenwood', 'Kenwood TS-890S', 'kenwood', 115200, K_USB),
  m('Kenwood', 'Kenwood TS-990S', 'kenwood', 115200, K_USB),
  m('Kenwood', 'Kenwood TS-590SG', 'kenwood', 115200, K_USB),
  m('Kenwood', 'Kenwood TS-590S', 'kenwood', 115200, K_USB),
  m('Kenwood', 'Kenwood TS-480SAT / TS-480HX', 'kenwood', 57600, t('Porta COM do rádio. Menu 56 velocidade (padrão 9600 em alguns).')),
  m('Kenwood', 'Kenwood TS-2000', 'kenwood', 9600, t('Porta COM traseira. Menu 56 velocidade (padrão 9600).')),
  m('Kenwood', 'Kenwood TS-870S', 'kenwood', 9600, t('Porta COM. 8 bits, 1 de parada; a velocidade é escolhida no menu.')),
  m('Kenwood', 'Kenwood TS-570S / TS-570D', 'kenwood', 9600, t('Porta COM. Menu 36 velocidade.')),
  m('Kenwood', 'Kenwood TS-950SDX', 'kenwood', 4800, K_OLD, { stopBits: 2 }),
  m('Kenwood', 'Kenwood TS-850S', 'kenwood', 4800, K_OLD, { stopBits: 2 }),
  m('Kenwood', 'Kenwood TS-690S / TS-450S', 'kenwood', 4800, K_OLD, { stopBits: 2 }),
  m('Kenwood', 'Kenwood TS-50S', 'kenwood', 4800, K_OLD, { stopBits: 2 }),
];

// ---------- Elecraft (protocolo Kenwood)
const elecraft = [
  m('Elecraft', 'Elecraft K4 / K4D / K4HD', 'kenwood', 38400, t('Porta USB do K4 (ou a porta RS-232). Protocolo Kenwood.')),
  m('Elecraft', 'Elecraft K3 / K3S', 'kenwood', 38400, t('CONFIG: RS232 = 38400. Protocolo Kenwood.')),
  m('Elecraft', 'Elecraft KX3', 'kenwood', 38400, t('MENU: RS232 = 38400. Protocolo Kenwood.')),
  m('Elecraft', 'Elecraft KX2', 'kenwood', 38400, t('MENU: RS232 = 38400. Protocolo Kenwood.')),
  m('Elecraft', 'Elecraft K2', 'kenwood', 4800, t('Opção KIO2. 4800 bauds. Protocolo Kenwood.')),
];

// ---------- FlexRadio
const flex = [
  m('FlexRadio', 'FlexRadio 6000 / 8000 / Aurora (SmartSDR CAT)', 'kenwood', 9600, t('No SmartSDR CAT crie uma porta "CAT" e escolha aqui a porta par dela (a velocidade não importa). Protocolo Kenwood TS-2000.')),
  m('FlexRadio', t('FlexRadio (pelo Hamlib)'), 'rigctld', 0, t('Também dá pelo rigctld com o modelo FlexRadio/SmartSDR.')),
];

// ---------- Xiegu (CI-V)
const X_HINT = t('CI-V pelo cabo USB (X6100/X6200) ou pela interface CE-19/DE-19. Confira o endereço CI-V e a velocidade no menu do rádio.');
const xiegu = [
  m('Xiegu', 'Xiegu X6200', 'icom', 19200, X_HINT, { civAddr: 0xa4 }),
  m('Xiegu', 'Xiegu X6100', 'icom', 19200, X_HINT, { civAddr: 0xa4 }),
  m('Xiegu', 'Xiegu G90', 'icom', 19200, X_HINT, { civAddr: 0xa4 }),
  m('Xiegu', 'Xiegu G106', 'icom', 19200, X_HINT, { civAddr: 0x88 }),
  m('Xiegu', 'Xiegu X5105', 'icom', 19200, X_HINT, { civAddr: 0x70 }),
  m('Xiegu', 'Xiegu X108G', 'icom', 19200, X_HINT, { civAddr: 0x70 }),
];

// ---------- outros
const others = [
  m('Outros', 'Lab599 Discovery TX-500', 'kenwood', 9600, t('Emula o Kenwood TS-2000.')),
  m('Outros', 'QRP Labs QMX / QDX', 'kenwood', 9600, t('Porta serial virtual do USB; emula o Kenwood TS-480.')),
  m('Outros', '(tr)uSDX', 'kenwood', 38400, t('Emula o Kenwood TS-480. Confira a velocidade no menu CAT.')),
  m('Outros', 'Elad FDM-DUO', 'kenwood', 38400, t('Protocolo Kenwood. Confira a velocidade no menu.')),
  m('Outros', 'SDR: Thetis / ExpertSDR / SDR Console (CAT TS-2000)', 'kenwood', 9600, t('Ligue o CAT do programa SDR como Kenwood TS-2000 numa porta virtual (com0com/VSPE) e escolha aqui a porta par.')),
  m('Outros', 'Ten-Tec Orion / Omni VII / Eagle (Hamlib)', 'rigctld', 0, t('Pelo rigctld com o modelo Ten-Tec certo.')),
  m('Outros', 'Alinco DX-SR8 / DX-SR9 (Hamlib)', 'rigctld', 0, t('Pelo rigctld com o modelo Alinco certo.')),
];

const hamlib = [
  m('Hamlib', t('Hamlib (rigctld) — qualquer rádio'), 'rigctld', 0, t('Qualquer rádio do Hamlib: rode o rigctld e informe endereço e porta (padrão 4532).')),
  m('Hamlib', t('Pela frequência do WSJT-X / JTDX'), 'wsjtx', 0, t('Quando o WSJT-X controla o rádio: o Papa Yankee Logger lê a frequência dele, sem usar a porta COM.')),
];

export const MODELS: Model[] = [...yaesu, ...yaesuHamlib, ...icom, ...kenwood, ...elecraft, ...flex, ...xiegu, ...others, ...hamlib];

export const MAKERS: Maker[] = ['Yaesu', 'Icom', 'Kenwood', 'Elecraft', 'FlexRadio', 'Xiegu', 'Outros', 'Hamlib'];

/** Para os <optgroup>: [fabricante, [índice em MODELS, modelo][]]. */
export function modelGroups(): [Maker, [number, Model][]][] {
  return MAKERS.map((mk) => [mk, MODELS.map((x, i) => [i, x] as [number, Model]).filter(([, x]) => x.maker === mk)]);
}
