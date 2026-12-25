/**
 * Aparência (0.44.0). A Clássica é a de sempre: as outras só trocam as variáveis de cor (skins.css), e o que não tem
 * variável definida cai na cor original. O que é desenhado em canvas (mapas) pega a cor por `tint`.
 * O mostrador do rádio fica preto em todas, como num rádio de verdade.
 */
const KEY = 'zululog.skin';
export type SkinId = 'classica' | 'espectro' | 'dia' | 'noite';
/** Os nomes passam pelo t() na tela. */
export const SKINS: [SkinId, string][] = [
  ['classica', 'Clássica'],
  ['espectro', 'Espectro'],
  ['dia', 'Dia'],
  ['noite', 'Noite DX'],
];

/** Cor original do mapa → a da aparência. A que não está aqui fica como é. */
const MAPS: Record<SkinId, Record<string, string>> = {
  classica: {},
  espectro: {
    '#0b1d33': '#111a33', '#1f3b2c': '#35487f', '#5f8a6c': '#7f9be6', '#4b6b5588': '#7f9be688', '#1e3a5f66': '#2b3b6b88',
    '#5fb8d9': '#1c2a52', '#e9e4d4': '#5870b8', '#7a8a6a': '#9fb6f2',
    '#22c55e': '#74cbff', '#4ade80': '#74cbff', '#22c55ecc': '#74cbffcc', '#3b82f6': '#8f86f0', '#60a5fa': '#8f86f0', '#3b82f6bb': '#8f86f0bb',
    '#ef4444': '#ff7a9a', '#f59e0b': '#ffc65c', '#22d3ee': '#5fe0ce',
  },
  dia: {
    '#0b1d33': '#dce7f3', '#1f3b2c': '#b5c8e0', '#5f8a6c': '#4f6e9e', '#4b6b5588': '#4f6e9e88', '#1e3a5f66': '#a9bedb88', '#60a5fa44': '#4f6e9e44',
    '#5fb8d9': '#cfe3f3', '#e9e4d4': '#f3efe2', '#cbd5e1': '#33425e', '#94a3b8': '#66758f', '#ffffff55': '#33425e55', '#ffffff14': '#33425e22',
    '#93c5fd88': '#33425e99', '#ffffff': '#12203c', '#020617cc': '#ffffffe6', '#f9a8d4': '#a21560', '#f472b6': '#d01f7c',
    '#22d3ee': '#0a6580', '#4ade80': '#15803d', '#22c55e': '#15803d', '#60a5fa': '#1b66c9', '#3b82f6': '#1b66c9', '#ef4444': '#c81e3a', '#f59e0b': '#c2620a', '#facc15': '#d99a00',
  },
  noite: {
    '#0b1d33': '#1c0d0c', '#1f3b2c': '#5a2a22', '#5f8a6c': '#c9674e', '#4b6b5588': '#c9674e88', '#1e3a5f66': '#43201b88', '#60a5fa44': '#c9674e44',
    '#5fb8d9': '#2a1411', '#e9e4d4': '#7a3a2e', '#7a8a6a': '#c9674e', '#cbd5e1': '#ffd2c2', '#94a3b8': '#d08e7c', '#ffffff55': '#ffd2c244', '#ffffff14': '#ffd2c218',
    '#93c5fd88': '#ffd2c288', '#ffffff': '#ffd2c2', '#020617cc': '#130807dd', '#f9a8d4': '#ffd2c2', '#f472b6': '#fff0e8',
    '#22c55e': '#e07a62', '#4ade80': '#e07a62', '#22c55ecc': '#e07a62cc', '#3b82f6': '#9c5344', '#60a5fa': '#9c5344', '#3b82f6bb': '#9c5344bb',
    '#ef4444': '#ffe1a6', '#f59e0b': '#ffad70', '#22d3ee': '#ff8a5c', '#dc2626': '#ff8a5c', '#dc262699': '#ff8a5c99', '#f97316': '#ffad70',
  },
};

export const parseSkin = (v: unknown): SkinId => SKINS.find(([id]) => id === v)?.[0] ?? 'classica';

function saved(): SkinId {
  try {
    return parseSkin(localStorage.getItem(KEY));
  } catch {
    return 'classica';
  }
}

class Skin {
  id = $state<SkinId>(saved());
  get label(): string {
    return SKINS.find(([id]) => id === this.id)![1];
  }
  apply() {
    document.documentElement.dataset.skin = this.id;
  }
  set(v: string) {
    this.id = parseSkin(v);
    this.apply();
    try {
      localStorage.setItem(KEY, this.id);
    } catch {
      /* vale até fechar */
    }
  }
  next() {
    this.set(SKINS[(SKINS.findIndex(([id]) => id === this.id) + 1) % SKINS.length][0]);
  }
}
export const skin = new Skin();

/** A cor do mapa na aparência em uso. */
export const tint = (hex: string): string => MAPS[skin.id][hex] ?? hex;
