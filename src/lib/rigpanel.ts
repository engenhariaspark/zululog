/** Painel do rádio (FT-710): nomes, valores e botões do usuário. Quem fala com o rádio é o panel.rs, que só aceita estes ajustes. */

export type KnobId = 'power' | 'width' | 'nb' | 'nr' | 'nrLevel' | 'notch' | 'att' | 'preamp' | 'agc' | 'tuner';
export type PanelValues = Partial<Record<KnobId, number>>;

export const KNOB_IDS: KnobId[] = ['power', 'width', 'nb', 'nr', 'nrLevel', 'notch', 'att', 'preamp', 'agc', 'tuner'];

/** Potências da lista; a que o rádio disser entra também. */
export const POWERS = [5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100];

/** Larguras do manual CAT do FT-710, pelo código (1, 2, 3…), em Hz. O código 0 é a largura padrão do rádio. */
const SSB = [300, 400, 600, 850, 1100, 1200, 1500, 1650, 1800, 1950, 2100, 2250, 2400, 2450, 2500, 2600, 2700, 2800, 2900, 3000, 3200, 3500, 4000];
const CW = [50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 800, 1200, 1400, 1700, 2000, 2400, 3000, 3500, 4000];

/** As larguras do modo do rádio; vazio = o modo tem largura fixa (AM, FM). */
export function widthsFor(rigMode: string): number[] {
  if (rigMode === 'LSB' || rigMode === 'USB') return SSB;
  if (/^(CW|RTTY)(-R)?$/.test(rigMode) || rigMode === 'DATA-U' || rigMode === 'DATA-L') return CW;
  return [];
}
/** Código → Hz (0 = padrão do rádio); undefined = não existe neste modo. */
export const widthHz = (rigMode: string, code: number): number | undefined => (code === 0 ? 0 : widthsFor(rigMode)[code - 1]);
/** Hz → código, na largura mais próxima que o modo tem; undefined = largura fixa. */
export function widthCode(rigMode: string, hz: number): number | undefined {
  const w = widthsFor(rigMode);
  if (!w.length) return undefined;
  if (!hz) return 0;
  return 1 + w.reduce((best, x, i) => (Math.abs(x - hz) < Math.abs(w[best] - hz) ? i : best), 0);
}

/** Um botão do usuário: os ajustes que ele muda. A largura fica em Hz, porque o código muda com o modo. */
export interface PanelButton {
  id: string;
  name: string;
  set: PanelValues;
}

export const MAX_BUTTONS = 12;
const RANGE: Record<KnobId, [number, number]> = { power: [5, 100], width: [0, 4000], nb: [0, 1], nr: [0, 1], nrLevel: [1, 15], notch: [0, 1], att: [0, 3], preamp: [0, 2], agc: [0, 4], tuner: [0, 1] };

/** Botões guardados: o que não servir fica de fora. */
export function cleanButtons(v: unknown): PanelButton[] {
  if (!Array.isArray(v)) return [];
  const out: PanelButton[] = [];
  for (const b of v) {
    const set: PanelValues = {};
    for (const k of KNOB_IDS) {
      const n = b?.set?.[k];
      if (Number.isInteger(n) && n >= RANGE[k][0] && n <= RANGE[k][1]) set[k] = n;
    }
    if (typeof b?.name === 'string' && b.name.trim() && Object.keys(set).length)
      out.push({ id: String(b.id ?? out.length), name: b.name.trim().slice(0, 16), set });
  }
  return out.slice(0, MAX_BUTTONS);
}

/** Limite de potência do painel (para quem usa linear); vazio ou inválido = 100 W. */
export const maxPowerOf = (p: { panelMaxW?: number } | undefined): number => {
  const n = p?.panelMaxW;
  return typeof n === 'number' && Number.isInteger(n) && n >= 5 && n <= 100 ? n : 100;
};

/** O botão tem algum ajuste que exista neste modo? Só a largura, em FM, não tem nada a fazer (0.38.2). */
export const buttonApplies = (b: PanelButton, rigMode: string): boolean =>
  KNOB_IDS.some((k) => b.set[k] !== undefined && (k !== 'width' || widthCode(rigMode, b.set[k]!) !== undefined));

/**
 * O que mandar ao rádio para um botão, na ordem. Só o que muda: cada ajuste igual ao de agora fica de fora.
 * `over` = a potência do botão passa do limite, então o botão inteiro é recusado.
 */
export function planButton(b: PanelButton, now: PanelValues, rigMode: string, maxW: number): { steps: [KnobId, number][]; over: boolean } {
  const steps: [KnobId, number][] = [];
  for (const k of KNOB_IDS) {
    let v = b.set[k];
    if (v === undefined) continue;
    if (k === 'power' && v > maxW) return { steps: [], over: true };
    if (k === 'width') {
      v = widthCode(rigMode, v);
      if (v === undefined) continue;
    }
    if (now[k] !== v) steps.push([k, v]);
  }
  return { steps, over: false };
}
