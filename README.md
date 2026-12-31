<p align="center"><img src="marca/papa-yankee-marca-social.png" alt="Papa Yankee Logger" width="760"></p>

<p align="center">
<b>Free, open-source, lightweight ham radio logbook for Windows</b><br>
<b>Log de radioamador grátis, de código aberto e leve para Windows</b>
</p>

<p align="center"><a href="https://github.com/engenhariaspark/zululog/releases/latest/download/PapaYankeeLogger-setup.exe"><b>⬇ Download / Baixar PapaYankeeLogger-setup.exe</b></a> · <a href="download/">pasta download</a></p>

<p align="center"><sub>Windows may show “Windows protected your PC”: click <b>More info → Run anyway</b>. · O Windows pode mostrar “O Windows protegeu o computador”: clique em <b>Mais informações → Executar assim mesmo</b>.</sub></p>

<p align="center"><img src="docs/img/zululog-tela.jpg" alt="Papa Yankee Logger main screen" width="900"></p>

> **Papa Yankee Logger is the new name of ZuluLog** (up to version 0.48). Same program, same author; the name changed because another, unrelated product was already called ZuluLog. Your log and settings are kept.
>
> **Papa Yankee Logger é o novo nome do ZuluLog** (até a versão 0.48). Mesmo programa, mesmo autor; o nome mudou porque já existia outro produto chamado ZuluLog, sem relação com este. Seu log e suas configurações são mantidos.

---

## 🇧🇷 Português

O **Papa Yankee Logger** nasceu da vontade de ter um log rápido, no estilo dos logs clássicos para DX (como o
Logger32), mas com uma interface moderna. Abre em menos de um segundo, pesa poucos MB e é grátis para
sempre (GPL).

### O que ele faz

- **Tela clássica** (padrão desde a 0.8.0): mostrador de frequência em LED, quadro de QSO e de estatísticas
  (país/banda/modo/grid novo, QSL/eQSL/LoTW/QRZ por país, banda e modo), mapa da linha cinza, mapa azimutal
  centrado na estação, banda-mapa, propagação (hamqsl.com) e tempo no lugar do DX (open-meteo.com);
  abas nas teclas F1–F11. A tela moderna continua a um clique
- **Alertas FT8 (como o JTAlert)**: cada linha decodificada pelo WSJT-X/JTDX colorida pelo que vale para o seu log
  (chamando você, país/banda/modo/grid/indicativo novo, já trabalhado), som e janela piscando, indicativos pintados
  na janela Band Activity do WSJT-X e dois cliques para o WSJT-X chamar a estação (F12)
- **Entrada de QSO** com relógio UTC, banda pela frequência e RST padrão por modo (Enter grava, Esc limpa)
- **País, zonas, hora local, distância e rumo** pelo indicativo (Big CTY do AD1C embutida e atualizável)
- **Quadro de trabalhado/confirmado** por banda e modo, com aviso de *país novo*, *banda nova* e *modo novo*
- **QRZ.com (XML) ou HamQTH (grátis)**: ficha completa da estação com foto, endereço, grid, licença,
  LoTW/eQSL e QSL via; preenche nome, QTH e grid sozinho
- **Controle do rádio (CAT)**: Yaesu novo (FT-710, FT-991, FTDX10…), Yaesu antigo (FT-817/857/897),
  Icom CI-V, Kenwood/Elecraft, Hamlib rigctld ou frequência vinda do WSJT-X; porta COM, baud, bits,
  paridade, handshake, DTR/RTS e botão *Testar conexão*
- **WSJT-X / JTDX** por UDP: QSOs de FT8/FT4 gravados sozinhos, sem duplicar
- **DX Cluster** (telnet) com lista mundial de clusters testados e o RBN; spots coloridos pelo que valem
  para o *seu* log; clique e o rádio vai para a frequência; **banda-mapa** com a régua da banda
- **Mapa-múndi** com linha cinza ao vivo, sua estação, caminho até o indicativo, QSOs e spots
- **Diplomas**: DXCC, WAZ, WAS, WAC, WPX e IOTA por banda e modo, com o que falta
- **LoTW** (envio pelo TQSL e download das confirmações), **eQSL** (envio e cartões recebidos),
  **ClubLog** (envio) e **logbook do QRZ.com** (envio e confirmações)
- **Controle do rotor**: Yaesu GS-232 (e compatíveis: ERC, K3NG...), SPID Rot2Prog/MD-01/02, Hamlib rotctld e
  PstRotator; rosa dos ventos, botões *Curto*/*Longo* no rumo do indicativo e atalho Ctrl+R
- **QSL Manager**: tudo de QSL num lugar — resumo (enviados, faltando e confirmados em cartão, LoTW, eQSL,
  ClubLog e QRZ), envio e download online, etiquetas (Pimaco e Avery, A4 e Carta) e cartão QSL com a sua foto,
  impressos numa janela de prévia (ou PDF), e marcação de cartões enviados, pedidos e recebidos pelo correio
- **Português, English e Español** (Configurações → Estação → Idioma)
- **Aviso de versão nova** pelo GitHub
- **Importa e exporta ADIF** (traz o log do Log4OM e de outros com todos os campos)
- **Banco SQLite** com backup automático diário e botão *Fazer backup agora*
- **Assistente de configuração** na primeira vez

### Instalar

1. Baixe o **[PapaYankeeLogger-setup.exe](download/PapaYankeeLogger-setup.exe)** da pasta [download](download/) (ou em [Releases](../../releases/latest)) e instale.
2. O assistente abre sozinho: indicativo, grid, rádio, WSJT-X e internet (cluster e QRZ).
3. Para trazer o log antigo: no Log4OM (ou outro), exporte em ADIF e use **Importar ADIF**.

Configurações comuns de rádio:

| Rádio | Porta | Velocidade | Observação |
|---|---|---|---|
| FT-710 / FT-991A / FTDX10 | COM *Enhanced* do USB | 38400 | menu CAT RTS ligado |
| FT-817 / FT-857 / FT-897 | interface CAT | 4800 (menu 019 no 897) | 8N2, já vem pronto |
| Icom (CI-V) | USB | 19200 | endereço CI-V do modelo |

A porta COM só abre em um programa de cada vez. Para usar o Papa Yankee Logger e o WSJT-X juntos, marque *Compartilhar o rádio*
em Configurações → Rádio e, no WSJT-X, escolha *Hamlib NET rigctl* em `127.0.0.1:4532`.

---

## 🇺🇸 English

**Papa Yankee Logger** is a fast logbook in the spirit of the classic DX loggers, with a modern interface. It starts
in under a second, the installer is a few MB, and it is free forever (GPL).

### Features

- **Classic screen** (default since 0.8.0): LED frequency display, QSO and stats panels (new one/band/mode/grid,
  QSL/eQSL/LoTW/QRZ by country, band and mode), grey-line map, azimuthal map centred on your station, band map,
  propagation (hamqsl.com) and weather at the DX (open-meteo.com); tabs on F1–F11. The modern screen is one click away
- **FT8 alerts (JTAlert-style)**: every WSJT-X/JTDX decode coloured by what it is worth to your log (calling you,
  new country/band/mode/grid/call, worked before), sound and taskbar flash, callsigns highlighted in the WSJT-X
  Band Activity window and double-click to make WSJT-X call the station (F12)
- QSO entry with UTC clock, band from frequency, default RST per mode (Enter saves, Esc clears)
- Country, zones, local time, distance and bearing from the callsign (AD1C Big CTY, bundled and updatable)
- Worked/confirmed matrix per band and mode with *new one*, *new band* and *new mode* alerts
- **QRZ.com (XML) or HamQTH (free)** lookup: full station card with photo, address, grid, licence,
  LoTW/eQSL and QSL route; fills name, QTH and grid
- **Rig control (CAT)**: Yaesu new and old CAT, Icom CI-V, Kenwood/Elecraft, Hamlib rigctld or the
  frequency from WSJT-X; full serial settings and a *Test connection* button
- **WSJT-X / JTDX** over UDP: FT8/FT4 QSOs logged automatically, no duplicates
- **DX Cluster** (telnet) with a worldwide list of tested nodes and the RBN; spots coloured by what they
  mean for *your* log; click to QSY; **band map**
- **World map** with live grey line, your station, path to the call, QSOs and spots
- **Awards**: DXCC, WAZ, WAS, WAC, WPX and IOTA by band and mode
- **LoTW** (upload through TQSL, download confirmations), **eQSL** (upload and inbox), **Club Log** (upload)
  and **QRZ.com logbook** (upload and confirmations)
- **Rotator control**: Yaesu GS-232 and compatibles, SPID Rot2Prog/MD-01/02, Hamlib rotctld and PstRotator;
  compass, *Short*/*Long* path buttons and Ctrl+R
- ADIF import/export, SQLite log with daily automatic backup, first-run setup wizard

Download the installer from **[Releases](../../releases/latest)**. Interface in **English, Português and Español**
(Settings → Station → Language); new translations are welcome in `src/i18n/`.

---

## Build

Requires Node 20+, Rust (rustup) and, on Windows, the Visual Studio C++ Build Tools.

```
npm install
npm run tauri dev      # app in development mode
npm run tauri build    # installer (.exe/.msi) in src-tauri/target/release/bundle
npm test               # interface tests
cd src-tauri && cargo test   # core tests (CAT, WSJT-X, cluster, TQSL, backup)
```

`npm run dev` opens only the interface in a browser (log kept in localStorage) for UI work.

## Credits / Créditos

- **By Edimilson Pereira de Lucena, PR8EP**
- Country data: Jim Reisert AD1C, <https://www.country-files.com>
- Map: Natural Earth (public domain), via world-atlas
- Built with Tauri, Svelte and SQLite

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
