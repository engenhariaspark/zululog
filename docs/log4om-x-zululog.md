# Log4OM 2 × Papa Yankee Logger — o que falta trazer

Levantado em 10/12/2026 no Log4OM 2.42.1.0 aberto no PC (janela principal + árvore de Configuração).
Os menus suspensos (File, Connect, Contest, View, Utilities…) não foram abertos um a um; o conteúdo
deles vem do que o Log4OM 2 oferece. Itens marcados com (conferir) precisam ser vistos na tela dele.

## Já temos no Papa Yankee Logger

| Log4OM | Papa Yankee Logger |
|---|---|
| Log, importar/exportar ADIF, país pela Big CTY | ✅ |
| CAT (Yaesu, Kenwood, Icom, Hamlib) | ✅ — 0.13.0: VFO A e VFO B separados |
| WSJT-X/JTDX por UDP + alertas tipo JTAlert | ✅ (aba F12) |
| DX Cluster (telnet, RBN) e mapa de banda | ✅ |
| QRZ.com e HamQTH (ficha do indicativo) | ✅ |
| LoTW (TQSL), eQSL, ClubLog, logbook do QRZ | ✅ |
| QSL Manager, etiquetas e cartão | ✅ |
| Diplomas DXCC/WAZ/WAS/WAC/WPX/IOTA | ✅ |
| Estatística F1–F5 (país/banda/modo/grid novo) | ✅ |
| Abas F6–F11 (Principal, Recentes, Cluster, Propagação, Trabalhados antes, Tempo) | ✅ |
| Mapa com linha cinza, mapa azimutal, rumo curto/longo | ✅ |
| Rotor (azimute) | ✅ |
| Utilitários: Gerenciador de QSOs, LazyLog, NET Control, página web, treino de CW, relógio UTC, impressão | ✅ |
| Backup automático, Minha estação (MY_*) | ✅ |
| Propagação (SFI, K, A, nascer/pôr do sol) | ✅ |

## O que falta (sugestão de ordem)

### 1. Entrada do QSO — ✅ feito na 0.14.0
- **Cadeado nos campos** (banda, modo, comentário, nota, potência): o valor fica preso entre QSOs.
- **Início e Fim** do QSO separados (TIME_ON / TIME_OFF) com botão de travar.
- **RX Freq / RX Band** (FREQ_RX, BAND_RX): grava o split e a frequência de recepção do satélite.
- Campo **Nota** separado do Comentário (NOTES).
- **Entrada compacta** (só a linha do QSO, para concurso e expedição).

### 2. Concurso — NÃO vai ter (decisão do PR8EP, 10/12/2026)
- Para concurso o operador usa o **N1MM Logger+**. No Papa Yankee Logger fica só receber os QSOs do N1MM (ver item 8, UDP) e importar o ADIF dele.

### 3. Manipulador de CW — ✅ feito na 0.15.0 (falta o voice keyer)
- **WinKeyer** (porta COM) e CW pelo CAT (KY; do Yaesu/Kenwood) com **memórias F1–F8** (CQ, 5NN, TU…) e macros (indicativo, série, nome).
- **Voice keyer**: tocar WAV gravado pela placa de som com PTT pelo CAT.

### 4. Cluster mais forte — ✅ feito na 0.16.0 (Super Cluster com RBN, alertas por regra, Telegram; falta PSK Reporter e e-mail)
- **Super Cluster**: vários clusters + RBN + PSK Reporter juntos, sem repetição.
- **Cluster Alert**: regras de alerta (país/banda/modo novo, indicativo vigiado) com som, janela e e-mail/Telegram.
- Spot enviado pelo próprio Papa Yankee Logger (DX de PR8EP) (conferir se já existe).

### 5. Envio automático e agenda — ✅ feito na 0.17.0 (ao gravar e na agenda; Wavelog/Cloudlog e HRDlog novos)
- **Agendador** (Program Scheduler): mandar ao LoTW/eQSL/ClubLog/QRZ sozinho de tempos em tempos e baixar confirmações.
- **Envio na hora** do QSO (ClubLog em tempo real, QRZ, HRDlog, Cloudlog/Wavelog).

### 6. Vários perfis de estação — ✅ feito na 0.18.0 (perfis + outro arquivo de log)
- **My References / várias configurações**: casa, portátil, POTA/SOTA, outro indicativo — trocar com um clique (o Log4OM mostra "Profile: New config" no título).
- Abrir **outro arquivo de log** (o Log4OM mostra o .SQLite em uso no rodapé).

### 7. Propagação e satélite — ✅ feito na 0.19.0 (previsão simplificada, não o VOACAP; satélite no QSO; rotor az/el e servidor para o Gpredict)
- **VOACAP**: previsão por hora e banda para o país do DX.
- **Elevação do rotor** (rotor az/el) e satélites: SAT_NAME, PROP_MODE, integração com SatPC32/Gpredict (Doppler).

### 8. Outros programas — ✅ feito na 0.20.0 (N1MM, FLDigi, JS8Call, repasse de QSOs, abrir programas junto; sem servidor web e sem chat ON4KST)
- **FLDigi** (modos digitais por XML-RPC) e **JS8Call**.
- **Conexões UDP** de entrada/saída (receber QSO de N1MM, mandar ADIF para outro programa) e servidor web/remoto.
- **Iniciar programas junto** (Auto Start: WSJT-X, TQSL, rotor…).
- **Chat ON4KST** (VHF/UHF) (conferir no menu View).

### 9. Detalhes — ✅ feito na 0.21.0 (clubes, CSV e Cabrillo, tempo do QTH, senha para abrir; e-mail ficou de fora: os avisos vão pelo Telegram)
- **Club membership**: marcar membros de SKCC, FOC, CWops, 10-10 e listas próprias (LABRE, clubes locais).
- Importar **CSV** e **Cabrillo**.
- Tempo local da estação (Local weather) — já temos o do DX.
- Configurações de e-mail e de segurança (senha para abrir o log).

### 10. Extras — ✅ feito na 0.22.0
- Mensagens de voz gravadas (F1–F8 em fonia, PTT por CAT, DTR/RTS ou VOX).
- PSK Reporter: quem ouve o meu sinal, em mapa e lista.
- Mandar spot para o cluster pelo Papa Yankee Logger.

### 11. Além da lista — ✅ feito na 0.23.0
- **Decodificador de CW** com vários sinais ao mesmo tempo (cascata do áudio, uma linha por estação, PPM e dB), indicativos achados indo para a lista do cluster e para os alertas. Ouve a faixa do filtro do rádio (~3 kHz), não a banda inteira (isso exigiria um SDR).
- Cluster "Neste computador" (127.0.0.1:7300) na lista, para ligar em outro programa que sirva spots pela porta telnet.

### 12. Diplomas por referência — ✅ feito na 0.28.0
- **POTA, SOTA, WWFF** pelos campos POTA_REF/SOTA_REF/WWFF_REF (ou SIG + SIG_INFO), com a lista oficial baixável (pota.app, sota.org.uk, wwff.co) para nomes e os que faltam.
- **USA-CA** (condados dos EUA, campo CNTY) e **VUCC** (grids de 6 m para cima + satélite) com **mapa de grids**.
- **Diplomas do usuário** (como o Award Manager do Log4OM): campo, lista de referências, filtros, confirmações; modelos Estados do Brasil e Áreas de prefixo; exportar/abrir .json.

### 13. Manutenção do log e LoTW — ✅ feito na 0.29.0
- **Completar pela ficha** (Gerenciador de QSOs): QRZ.com/HamQTH preenche nome, QTH, grid, estado, condado, QSL via e IOTA vazios; "Recalcular país" pela Big CTY já existia.
- **Quem usa o LoTW**: lista de atividade da ARRL (último envio de cada indicativo), selo na ficha, resumo no QSL Manager e filtro no Gerenciador.
- **Conferir o log**: repetidos, frequência fora da banda, datas, indicativo e grid inválidos, fim antes do início, sem país.

### 14. Estatísticas em gráficos — ✅ feito na 0.30.0
- Utilitários → Estatísticas em gráficos: resumo, por ano/mês, banda, hora UTC, modo, continente e 20 países; ver como tabela.

### 15. Além do Log4OM — ✅ feito na 0.31.0
- O que falta (DXCC) com spots ao vivo e previsão por entidade.
- Previsão até um país escolhido (sem indicativo).
- Backup na nuvem: acha OneDrive/Google Drive/Dropbox do PC e liga a cópia extra com um clique.

### 16. Segunda olhada no Log4OM 2.42.1 (17/12/2026)
- ✅ feito na 0.33.0: filtros do cluster (modo, sem FT8/FT4, já trabalhados, indicativo e direção da antena), memórias de frequência e horário de silêncio dos alertas.
- Falta: **mapa de propagação** (mapa-múndi colorido por banda), alerta para quem ainda não foi trabalhado no ano, desfazer no LazyLog, sol e lua no mapa.
- Fora: concurso (N1MM), banco em rede, rádio por TCI.

### 17. Vindo do Logger32 (22/12/2026, olhado na 4.0.307)
- ✅ feito na 0.36.0: rádio compartilhado com o WSJT-X (o "slave port" dele), QSO na espera (o "scratchpad"), alerta por palavra no comentário do spot e o L de quem usa o LoTW nas listas.
- Pode vir depois: esconder o próprio país/continente no FT8, escolher as colunas do log, direções prontas e correção de graus no rotor, seletor de antena por banda (com hardware), bloco de notas.
- Fora: chamada automática no FT8, PSK/RTTY próprios (FLDigi), dois rádios.

### Fora (de propósito)
- Log em rede (MySQL) — só se houver mais de uma estação.
- App de celular — o usuário não tem interesse (12/12/2026).
