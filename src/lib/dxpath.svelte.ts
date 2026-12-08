/** Distância e rumo da estação até o indicativo que está sendo digitado (usado no painel e no rotor). */
import { app } from './app.svelte';
import { bearing, distanceKm, gridToLatLon, isGrid } from './geo';
import { lookup } from './net.svelte';

class DxPath {
  call = $derived(app.draft.call.length >= 2 ? app.draft.call : '');
  info = $derived(this.call ? app.lookup(this.call) : undefined);
  qd = $derived(lookup.data && lookup.data.call === this.call ? lookup.data : undefined);
  myPos = $derived(isGrid(app.station.grid) ? gridToLatLon(app.station.grid) : undefined);
  dxPos = $derived(
    isGrid(app.draft.grid)
      ? gridToLatLon(app.draft.grid)
      : this.qd?.lat !== undefined && this.qd?.lon !== undefined
        ? { lat: this.qd.lat, lon: this.qd.lon }
        : this.info
          ? { lat: this.info.lat, lon: this.info.lon }
          : undefined,
  );
  path = $derived(this.myPos && this.dxPos ? { km: distanceKm(this.myPos, this.dxPos), az: bearing(this.myPos, this.dxPos) } : undefined);
}

export const dx = new DxPath();
