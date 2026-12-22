/** Perfis de estação (casa, portátil, POTA, outro indicativo…): cada um com a sua estação. */
import { factoryName, t } from './i18n';
import { emptyStation } from './settings';
import type { Station } from './types';

export interface Profile {
  id: string;
  name: string;
  /** O nome ainda é o de fábrica (acompanha o idioma). */
  std?: boolean;
  station: Station;
  /** Station Location do TQSL usado com este perfil (LoTW). */
  lotwLocation: string;
}

export interface ProfileSet {
  active: string;
  list: Profile[];
}

export const PROFILES_KEY = 'zululog.perfis';

const newId = () => Math.random().toString(36).slice(2, 9);

/**
 * Perfil gravado por versão antiga pode não ter todos os campos: o ativo completa com a estação atual (é ele
 * mesmo); os outros ficam em branco, sem herdar o endereço de outro perfil.
 *
 * Lê os perfis; na primeira vez cria o "Principal" com a estação que já existia. */
export function loadProfiles(raw: string | null, current: Station, lotwLocation = ''): ProfileSet {
  try {
    const v = JSON.parse(raw ?? 'null') as ProfileSet | null;
    if (v && Array.isArray(v.list) && v.list.length) {
      const active = v.list.some((p) => p.id === v.active) ? v.active : v.list[0].id;
      const named = v.list.map((p) => factoryName(p.name ?? '', 'Principal', p.std));
      // sem a marca, só o primeiro pode ser o de fábrica; e nome traduzido nunca fica igual ao de outro perfil
      const own = (i: number) => named[i].std && (v.list[i].std || i === 0) && !v.list.some((p, j) => j !== i && p.name === named[i].name);
      return { active, list: v.list.map((p, i) => ({ ...p, name: own(i) ? named[i].name : (p.name ?? ''), std: own(i) || (named[i].std && !!p.std) || undefined, station: { ...emptyStation, ...(p.id === active ? current : {}), ...p.station }, lotwLocation: p.lotwLocation ?? '' })) };
    }
  } catch {
    /* estragado: recomeça */
  }
  const id = newId();
  return { active: id, list: [{ id, name: t('Principal'), std: true, station: { ...current }, lotwLocation }] };
}

/**
 * A estação de um indicativo próprio, para página, impressão e relatório: a ativa, ou a dos perfis dele. Sem perfil,
 * ou com perfis que discordam, o campo sai vazio em vez de levar o QTH da estação ativa.
 */
export function stationFor(active: Station, call: string, stations: Station[]): Station {
  const up = (s: string) => s.trim().toUpperCase();
  if (!call || up(call) === up(active.call)) return active;
  const own = stations.filter((s) => up(s.call) === up(call));
  const same = (k: 'name' | 'qth' | 'grid') => (own.length && own.every((s) => s[k] === own[0][k]) ? own[0][k] : '');
  return { ...emptyStation, call, name: same('name'), qth: same('qth'), grid: same('grid') };
}

export function activeProfile(s: ProfileSet): Profile {
  return s.list.find((p) => p.id === s.active) ?? s.list[0];
}

/** Novo perfil copiando a estação dada; fica ativo. */
export function addProfile(s: ProfileSet, name: string, from: Station, lotwLocation = ''): ProfileSet {
  const id = newId();
  const base = name.trim() || t('Perfil {0}', s.list.length + 1);
  let n = base;
  for (let i = 2; s.list.some((p) => p.name === n); i++) n = `${base} ${i}`;
  return { active: id, list: [...s.list, { id, name: n, station: { ...from }, lotwLocation }] };
}

/** Apaga (nunca o último). Se era o ativo, o primeiro que sobrar fica ativo. */
export function removeProfile(s: ProfileSet, id: string): ProfileSet {
  if (s.list.length <= 1) return s;
  const list = s.list.filter((p) => p.id !== id);
  return { active: s.active === id ? list[0].id : s.active, list };
}

export function updateProfile(s: ProfileSet, id: string, ch: Partial<Omit<Profile, 'id'>>): ProfileSet {
  return { ...s, list: s.list.map((p) => (p.id === id ? { ...p, ...ch, name: (ch.name ?? p.name).trim() || p.name, std: (p.std && (!ch.name?.trim() || ch.name.trim() === p.name)) || undefined } : p)) };
}

/** Rótulo curto para a barra: "Portátil · PR8EP/P". */
export function profileLabel(p: Profile): string {
  return `${p.name} · ${p.station.call || '—'}`;
}
