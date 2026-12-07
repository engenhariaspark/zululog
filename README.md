<p align="center"><img src="marca/zululog-logo-escuro.png" alt="ZuluLog" width="560"></p>

**ZuluLog** is a free, open-source, lightweight logbook for ham radio operators, inspired by the
classic DX-oriented loggers but with a modern interface. Windows first; Linux and macOS come for free
with Tauri.

**ZuluLog** é um log de radioamador grátis, de código aberto e leve, inspirado nos logs clássicos
para DX, com interface moderna.

## Status — 0.1.0 (fase 1)

- QSO entry with UTC clock, band from frequency, default RST per mode (Enter saves, Esc clears)
- Country, zones, local time, distance and bearing from the callsign (cty.csv / cty.dat by AD1C)
- Worked/confirmed matrix per band × mode group and alerts: new one, new band, new mode
- Previous QSOs with the station; name/QTH/grid filled from the last QSO
- ADIF import (Log4OM and others, all fields preserved, duplicates skipped) and export
- Edit and delete QSOs; LoTW / QSL / eQSL confirmation flags
- SQLite log file (`zululog.db`)

## Roadmap

| Fase | O quê |
|---|---|
| 1 | Log, ADIF, país pelo indicativo, quadro de trabalhado ✅ |
| 2 | Controle do rádio (CAT via Hamlib/OmniRig) e WSJT-X/JTDX por UDP |
| 3 | DX Cluster (telnet) com cores por país/banda novos |
| 4 | LoTW (TQSL), eQSL, Club Log, consulta QRZ/HamQTH |
| 5 | Mapa, linha cinza, etiquetas de QSL, backup automático, idiomas |

## Build

Requires Node 20+, Rust (rustup) and, on Windows, the Visual Studio C++ Build Tools.

```
npm install
npm run tauri dev      # programa em modo de desenvolvimento
npm run tauri build    # instalador .exe/.msi em src-tauri/target/release/bundle
npm test               # testes
```

`npm run dev` opens only the interface in a browser (log kept in localStorage) for UI work.

## Credits

- **By Edimilson Pereira de Lucena, PR8EP**

- Country data: Jim Reisert AD1C, <https://www.country-files.com>
- Built with Tauri, Svelte and SQLite

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
