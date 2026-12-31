/**
 * Ajuda do Papa Yankee Logger: um texto curto por assunto, para achar depressa pela busca.
 * O corpo é HTML simples (escrito aqui, nada vindo de fora).
 * Em inglês e espanhol os textos estão em help.en.ts e help.es.ts, pelo mesmo id: assunto novo entra nos três.
 */
import { GROUPS_EN, HELP_EN } from './help.en';
import { GROUPS_ES, HELP_ES } from './help.es';
import { lang, type Lang } from './i18n';

export interface HelpText {
  title: string;
  body: string;
}
export interface HelpTopic extends HelpText {
  id: string;
  group: string;
}

const k = (s: string) => `<kbd>${s}</kbd>`;

export const HELP_PT: HelpTopic[] = [
  // ---------- começo
  {
    id: 'inicio',
    group: 'Começando',
    title: 'Primeiros passos',
    body: `<p>Na primeira vez o assistente pede o seu <b>indicativo</b> e o <b>grid</b> (locator). Depois dá para configurar o rádio, o DX Cluster e a consulta no QRZ.com — tudo opcional e tudo pode ser feito depois em <b>Configurações</b> (engrenagem no topo).</p>
<ol><li>Importe o seu log antigo em <b>Importar log</b> (seta para baixo no topo). QSOs repetidos são ignorados.</li>
<li>Configure o rádio em <b>Configurações → Rádio</b> para a frequência e o modo virem sozinhos.</li>
<li>Digite um indicativo e aperte ${k('Enter')} para gravar o QSO.</li></ol>
<p>O log fica no arquivo <code>zululog.db</code> e é copiado todo dia para <code>Documentos\\Papa Yankee Logger\\backup</code>.</p>`,
  },
  {
    id: 'telas',
    group: 'Começando',
    title: 'Tela clássica e tela moderna',
    body: `<p>A <b>tela clássica</b> tem o mostrador do rádio no topo, a entrada do QSO à esquerda, os painéis de estatística à direita (${k('F1')}–${k('F5')}) e as abas de baixo (${k('F6')}–${k('F12')}).</p>
<p>A <b>tela moderna</b> é mais simples: entrada do QSO, ficha do indicativo, cluster e o log embaixo. Troque pelo ícone de janela no topo (na clássica) ou pelo botão <b>Tela clássica</b> (na moderna).</p>
<p><b>Aparência:</b> o botão de meia-lua no topo da tela clássica troca as cores: <b>Clássica</b>, <b>Espectro</b>, <b>Dia</b> (clara, para sala com sol) e <b>Noite DX</b> (tons quentes e escuros, para a madrugada). Também dá para escolher em <b>Configurações → Estação</b>. O mostrador do rádio fica preto em todas.</p>`,
  },
  {
    id: 'atalhos',
    group: 'Começando',
    title: 'Atalhos de teclado',
    body: `<table>
<tr><td>${k('Enter')}</td><td>grava o QSO</td></tr>
<tr><td>${k('Esc')}</td><td>limpa o QSO que está sendo digitado / fecha janelas</td></tr>
<tr><td>${k('F1')}–${k('F5')}</td><td>painéis de cima (Estatística, Info, Diplomas, Minha estação, Extra)</td></tr>
<tr><td>${k('F6')}–${k('F12')}</td><td>abas de baixo (Principal, Recentes, Cluster, Propagação, Já trabalhado, Tempo, Alertas FT8)</td></tr>
<tr><td>${k('Alt')}+${k('G')}</td><td>põe o QSO na espera; com a entrada vazia, traz o último de volta</td></tr>
<tr><td>${k('Ctrl')}+${k('R')}</td><td>vira o rotor para o rumo curto do indicativo</td></tr>
<tr><td>${k('Ctrl')}+${k('Shift')}+${k('R')}</td><td>rumo longo</td></tr>
<tr><td>${k('Ctrl')}+${k('F1')}…${k('F8')}</td><td>memórias do CW (Esc para; Ctrl+PgUp/PgDn velocidade)</td></tr>
<tr><td>${k('Alt')}+${k('N')}</td><td>abre ou fecha o bloco de notas</td></tr>
<tr><td>${k('Alt')}+${k('H')}</td><td>esta ajuda</td></tr></table>`,
  },
  // ---------- QSO
  {
    id: 'qso',
    group: 'Log',
    title: 'Digitar e gravar um QSO',
    body: `<p>Digite o indicativo: o Papa Yankee Logger mostra o país, as zonas, o rumo e se é <b>país novo</b>, <b>banda nova</b> ou <b>modo novo</b>. Com o QRZ.com/HamQTH ligado, nome, QTH e grid vêm sozinhos.</p>
<p>Data e hora ficam em branco = <b>agora (UTC)</b>. Para lançar um QSO antigo, preencha data (AAAA-MM-DD) e hora (HHMM).</p>
<p>Com o rádio ligado pelo CAT, banda, frequência e modo acompanham o rádio. Sem rádio, escolha à mão.</p>
<p>Para corrigir um QSO, dê dois cliques nele na lista. Em <b>Colunas</b>, no alto da lista, escolha o que aparece no log e em que ordem. Enquanto você digita o indicativo, aparecem os <b>parecidos</b> que estão no seu log (✓) ou no cluster: clique para usar.</p>
<p><b>Cadeado</b> 🔒 ao lado do campo: o valor fica para o próximo QSO (ex.: comentário "POTA"), e Banda/Modo/Freq travados não seguem o rádio. <b>Fim</b> vazio = hora de gravar. <b>RX Freq</b> = frequência de recepção (split e satélite; em split vem sozinha). O botão <b>Compacta</b> deixa só o essencial.</p>
<p><b>Espera</b>: outra estação chamou no meio do QSO? <b>Espera</b> (${k('Alt')}+${k('G')}) guarda o que já foi digitado, com a hora de início, e limpa a entrada. Clique no indicativo guardado para voltar; o que estiver sendo digitado vai para o lugar dele. Cabem 6, e eles somem ao fechar o programa.</p>`,
  },
  {
    id: 'adif',
    group: 'Log',
    title: 'Importar e exportar ADIF',
    body: `<p><b>Importar log</b> junta o arquivo ao log, sem duplicar (mesmo indicativo, data/hora até o minuto, banda e modo). As confirmações (LoTW, eQSL, cartão) que vierem no arquivo são mantidas.</p>
<p>Aceita <b>ADIF</b>, <b>CSV</b> (planilha do Excel: a primeira linha diz as colunas — Indicativo/Call, Data, Hora, Frequência ou Banda, Modo, RST, Nome… em português ou inglês, com vírgula ou ponto e vírgula; data como 10/12/2026 ou 2026-12-10; hora em UTC, ou com o fuso junto, como 19:00-03:00, que o Papa Yankee Logger passa para UTC) e <b>Cabrillo</b> (log de concurso: a troca vai em STX/SRX e o nome do concurso em CONTEST_ID). Colunas que o Papa Yankee Logger não reconhece são avisadas no fim.</p>
<p><b>Exportar ADIF</b> grava o log inteiro. Para exportar só uma parte, use <b>Utilitários → Gerenciador de QSOs</b>, filtre e clique em <b>Exportar ADIF</b>.</p>`,
  },
  {
    id: 'backup',
    group: 'Log',
    title: 'Backup, lixeira e histórico',
    body: `<p>Todo dia, ao abrir, o Papa Yankee Logger copia o banco para <code>Documentos\\Papa Yankee Logger\\backup</code> (guarda os 10 mais novos). Em <b>Configurações → Banco de dados</b> há o botão para fazer uma cópia agora.</p>
<p><b>Backup na nuvem</b>: se o PC tem o OneDrive, o Google Drive para computador ou o Dropbox, a aba mostra o botão <b>☁ Usar o OneDrive</b> (ou Google Drive/Dropbox). Um clique cria a pasta <code>Papa Yankee Logger\\backup</code> lá dentro, faz um backup e daí em diante cada backup vai também para a nuvem, enviado pelo próprio programa da nuvem.</p>
<p><b>Cópia extra</b>: também dá para escolher à mão uma pasta do Google Drive, do OneDrive ou de um pendrive e cada backup vai também para lá. Se o disco do PC estragar, o log continua salvo. Se a pasta não estiver disponível (pendrive fora), o backup normal é feito do mesmo jeito e aparece um aviso.</p>
<p><b>Lixeira</b>: QSO excluído não some. Ele vai para a lixeira, na mesma aba, e fica lá por 365 dias, com o botão <b>Restaurar</b>. Antes de excluir QSOs em lote (Gerenciador de QSOs) também é feito um backup; se ele falhar, nada é apagado.</p>
<p><b>Histórico</b>: cada alteração de um QSO guarda como ele estava antes. Na janela <b>Editar QSO</b>, o botão <b>Histórico</b> mostra o que mudou e <b>Voltar a esta</b> põe a versão antiga no formulário (grava ao Salvar). As confirmações automáticas do LoTW/eQSL/ClubLog/QRZ não entram no histórico.</p>
<p>Para voltar um backup inteiro, use <b>Voltar este</b> na lista de backups (ou <b>Voltar um backup…</b> para escolher o arquivo). O log de agora não é apagado: fica guardado na mesma pasta, com outro nome. Não copie o arquivo por cima à mão.</p>`,
  },
  {
    id: 'atualizar',
    group: 'Log',
    title: 'Atualizar o Papa Yankee Logger',
    body: `<p>Uma vez por dia o Papa Yankee Logger procura versão nova. Quando há, aparece no rodapé <b>Versão X disponível</b> com o botão <b>Atualizar agora</b> (também em <b>Configurações → Base de países e versão</b> ou na janela <b>ⓘ Sobre</b>).</p>
<p>Ao clicar, ele faz um backup do log, baixa a versão nova, confere a assinatura digital do Papa Yankee Logger (um arquivo adulterado é recusado) e instala. O programa fecha e abre de novo já atualizado. O log não é mexido.</p>
<p><b>Agora não</b> esconde o aviso daquela versão; <b>Procurar atualização</b> mostra de novo.</p>`,
  },
  // ---------- rádio
  {
    id: 'perfis',
    group: 'Começando',
    title: 'Perfis de estação e outro arquivo de log',
    body: `<p><b>Perfis</b>: em <b>Configurações → Estação</b>, <b>+ Novo perfil</b> copia a estação atual; dê um nome (Casa, Portátil, POTA, outro indicativo) e mude o que for diferente — indicativo, grid, local, equipamento, POTA/SOTA/IOTA. Com mais de um perfil aparece um seletor na barra de cima para trocar com um clique. Cada perfil lembra o <b>Station Location</b> do TQSL usado no LoTW; num perfil novo, escolha o dele no QSL Manager antes de enviar. Os QSOs novos levam os dados do perfil ativo; os já gravados não mudam. O <b>dono da estação</b> só se preenche quando ela é de outra pessoa ou clube; <b>atividade especial</b> é para o que não tem campo próprio, como IOTA, SOTA, POTA e WWFF têm. A região da IARU sai do país.</p>
<p><b>Outro arquivo de log</b>: em <b>Configurações → Banco de dados</b>, <b>Novo log…</b> cria um arquivo separado (expedição, concurso, outro indicativo) e <b>Abrir outro log…</b> abre um existente. O Papa Yankee Logger recarrega com ele; o nome aparece no rodapé, e o backup dele vai numa subpasta só dele (o nome do log e um código do caminho, para dois logs de mesmo nome não se misturarem). <b>Voltar ao log principal</b> volta ao <code>zululog.db</code>. Banco de outro programa (como o do Log4OM) não é aberto: exporte um ADIF nele e importe aqui.</p>`,
  },
  {
    id: 'radio',
    group: 'Rádio e programas',
    title: 'Ligar o rádio (CAT)',
    body: `<p>Em <b>Configurações → Rádio</b>, escolha o modelo na lista (agrupada por fabricante): o protocolo, a velocidade e o endereço CI-V vêm preenchidos. Escolha a <b>porta COM</b> e clique em <b>Testar</b>.</p>
<ul><li><b>Yaesu com USB</b> (FT-710, FT-991, FTDX10/101, FT-891…): use a porta <b>Enhanced COM</b>; a Standard COM é do PTT.</li>
<li><b>FT-817/857/897</b>: cabo na tomada CAT/LINEAR, 8 bits e 2 de parada.</li>
<li><b>Icom e Xiegu</b>: confira o endereço CI-V no menu do rádio.</li>
<li><b>Flex</b>: crie uma porta no SmartSDR CAT e escolha aqui a porta par dela.</li>
<li>Rádio fora da lista: use <b>Hamlib (rigctld)</b>.</li></ul>
<p>Com <b>split</b> ligado no rádio aparece um segundo mostrador (TX, em vermelho) com a frequência de transmissão.</p>
<p>A porta COM só pode ser usada por um programa de cada vez. Com o WSJT-X aberto e o CAT sem resposta, o Papa Yankee Logger <b>segue sozinho a frequência do WSJT-X</b> e para de tentar abrir a porta; ao fechar o WSJT-X, volta ao CAT em uns 10 segundos. Para isso, ligue o UDP do WSJT-X (aba WSJT-X).</p>
<p>Se o Papa Yankee Logger já estava com o rádio quando você abriu o WSJT-X, clique em <b>Soltar o CAT para o WSJT-X</b>, no rodapé, e depois em Retry no WSJT-X. Enquanto a frequência vem do WSJT-X, clicar num spot não muda o rádio.</p>
<p><b>Compartilhar o rádio</b> evita essa troca: marque <b>Compartilhar o rádio com o WSJT-X e outros programas</b> e salve. O Papa Yankee Logger fica com a porta COM e o WSJT-X usa o rádio por ele, os dois ao mesmo tempo. No WSJT-X ou JTDX, em <b>Settings → Radio</b>:</p>
<ul><li><b>Rig</b>: Hamlib NET rigctl · <b>Network Server</b>: <code>127.0.0.1:4532</code></li>
<li><b>PTT Method</b>: CAT · <b>Mode</b>: Data/Pkt · <b>Split Operation</b>: Fake It</li></ul>
<p>Clique em <b>Test CAT</b>: tem de ficar verde. Abra o Papa Yankee Logger antes do WSJT-X; se fechar o Papa Yankee Logger, o WSJT-X fica sem o rádio. O rodapé mostra <b>Rádio compartilhado</b> e quantos programas estão ligados. O split "Rig" do WSJT-X não funciona assim, e com o rádio em split ele acusa erro: desligue o split no rádio. Só programas deste computador conseguem se ligar.</p>
<p><b>Painel do rádio (FT-710)</b>: com o rádio ligado aparece uma barra com potência, largura do filtro, NB, DNR, DNF (tira apitos), atenuador, IPO/AMP, AGC e o sintonizador (ATU). Mudou no rádio, muda na tela, e o contrário também. No <b>＋</b> você cria botões seus: deixe o rádio como quer, dê um nome e escolha o que o botão guarda.</p>
<p>Nenhum botão do painel põe o rádio em transmissão: o ATU só liga e desliga, e a sintonia continua sendo feita no rádio. Durante a transmissão o painel não muda nada. Quem usa linear pode limitar a <b>Potência máxima pelo painel (W)</b> em <b>Configurações → Rádio</b>, onde também se mostra ou esconde a barra.</p>
<p><b>Medidores</b> (o botão na mesma barra mostra e esconde): <b>S</b> em recepção; <b>PO</b> (potência, o pico do último segundo), <b>SWR</b> e <b>ALC</b> em transmissão, quem quer que transmita: microfone, manipulador ou WSJT-X. Em recepção os três ficam apagados, com a última marcação. O <b>Alarme de SWR</b> toca e avisa na tela quando o SWR chega no valor escolhido por meio segundo; ele só avisa, não desliga a transmissão, e só funciona com os medidores na tela. Os números são aproximados, como os do medidor do rádio.</p>
<p>Quem só usa o WSJT-X pode escolher o rádio <b>Pela frequência do WSJT-X / JTDX</b>.</p>`,
  },
  {
    id: 'wsjtx',
    group: 'Rádio e programas',
    title: 'WSJT-X / JTDX e Alertas FT8',
    body: `<p>No WSJT-X: <b>Settings → Reporting → UDP Server</b> = <code>127.0.0.1</code>, porta <code>2237</code>, e marque <b>Accept UDP requests</b>. No Papa Yankee Logger ligue em <b>Configurações → WSJT-X</b>.</p>
<p>Com <b>Gravar sozinho</b> marcado, cada QSO que o WSJT-X logar entra no Papa Yankee Logger (com nome e QTH do QRZ, se ligado).</p>
<p>A aba <b>Alertas FT8</b> (${k('F12')}) mostra as estações decodificadas com cor: país novo, banda nova, grid novo, já trabalhado. Clicar numa linha responde a estação no WSJT-X. Nas opções (a engrenagem) dá para <b>esconder</b> o seu país ou continentes inteiros: eles saem da lista, não tocam e não são pintados no WSJT-X. País novo e quem está chamando você aparecem sempre.</p>
<p>Usa JTAlert ou GridTracker junto? Ponha <code>224.0.0.1</code> (multicast) nos dois lados.</p>
<p>Por segurança, o Papa Yankee Logger só aceita dados deste PC. Se o WSJT-X roda em outro micro da rede, marque <b>Aceitar também de outro micro da rede</b> em <b>Configurações → WSJT-X</b> (para N1MM, FLDigi e JS8Call a opção fica em <b>Programas</b>).</p>`,
  },
  {
    id: 'rotor',
    group: 'Rádio e programas',
    title: 'Rotor de antena',
    body: `<p>Em <b>Configurações → Rotor</b>: GS-232 (Yaesu), SPID Rot2Prog/MD, rotctld (Hamlib) ou PstRotator. O azimute aparece no topo; clique nele para a rosa dos ventos.</p>
<p>${k('Ctrl')}+${k('R')} vira para o rumo curto do indicativo digitado; ${k('Ctrl')}+${k('Shift')}+${k('R')} para o longo. No mapa azimutal, clique no ponto para virar a antena.</p>
<p><b>Satélite</b>: marque <i>O rotor também tem elevação</i> para rotor az/el (a elevação aparece na rosa dos ventos). Marcando <i>Deixar o Gpredict apontar a antena</i>, o Papa Yankee Logger abre um servidor rotctld (porta 4535): no Gpredict cadastre um rotor em localhost e essa porta, tipo AZ/EL. O Papa Yankee Logger repassa ao rotor de verdade; o Doppler do rádio continua com o Gpredict.</p>
<p><b>Direções prontas</b>: a rosa dos ventos tem botões como Europa e Japão, calculados pelo seu grid. Em <b>Configurações → Rotor</b> dá para mudar a lista, marcar uma <b>posição de descanso</b> e pôr a <b>correção do indicador</b>, em graus, quando ele não bate com o rumo de verdade.</p>`,
  },
  {
    id: 'programas',
    group: 'Rádio e programas',
    title: 'N1MM, FLDigi, JS8Call e outros programas',
    body: `<p>Em <b>Configurações → Programas</b>:</p>
<p><b>Receber QSOs</b>: marque <i>N1MM Logger+ e FLDigi</i> (porta UDP 12060) e/ou <i>JS8Call</i> (porta 2242). No N1MM, em Config → Configure Ports → Broadcast Data, marque Contact para 127.0.0.1:12060. No FLDigi, em Configure → Logging → N1MM, ligue o UDP na mesma porta. No JS8Call, em Settings → Reporting, ligue o UDP Server API na 2242. Cada QSO gravado nesses programas entra no Papa Yankee Logger na hora, com nome/QTH do QRZ; o QSO repetido não entra de novo.</p>
<p><b>Seguir o FLDigi</b>: o indicativo que você clica no FLDigi aparece no QSO do Papa Yankee Logger. Sem rádio ligado no Papa Yankee Logger, a frequência e o modo também vêm do FLDigi.</p>
<p><b>Repassar QSOs</b>: cada QSO gravado no Papa Yankee Logger vai para outro programa (GridTracker, JTAlert…) no formato do WSJT-X, pela porta escolhida (2238 por padrão).</p>
<p><b>Abrir programas junto</b>: cadastre WSJT-X, JS8Call, FLDigi, PstRotator… Os marcados abrem quando o Papa Yankee Logger abre; o que já estiver aberto não abre de novo.</p>`,
  },
  {
    id: 'clubes',
    group: 'Log',
    title: 'Clubes, tempo do QTH e senha',
    body: `<p><b>Clubes</b> (Configurações → Clubes): adicione SKCC, CWops, FOC, FISTS, 10-10, LABRE ou um clube seu e carregue a lista de sócios (arquivo de texto/CSV ou colando os indicativos). Quando você digitar o indicativo de um sócio, aparece o selo do clube com o número. SKCC, FISTS e 10-10 têm campo no ADIF: o número vai junto no QSO (também nos QSOs do WSJT-X, N1MM etc.).</p>
<p><b>Tempo do seu QTH</b>: na aba <b>Tempo (F11)</b>, abaixo do tempo do DX, e em <b>Minha estação (F4)</b>. Vem do open-meteo.com pelo grid da estação.</p>
<p><b>Senha para abrir</b> (Configurações → Banco de dados): o Papa Yankee Logger pede a senha antes de abrir o log, ligar o rádio ou mandar QSOs. Ao criar a senha, anote o <b>código de recuperação</b> (XXXX-XXXX-XXXX): ele abre o Papa Yankee Logger se a senha for esquecida. A senha não cifra o arquivo do log. As senhas dos serviços (LoTW, eQSL, QRZ, Club Log…) ficam cifradas no Gerenciador de Credenciais do Windows, só na sua conta deste PC.</p>`,
  },
  {
    id: 'voz',
    group: 'Rádio e programas',
    title: 'Mensagens de voz, spot e PSK Reporter',
    body: `<p><b>Mensagens de voz</b> (Configurações → Voz): grave pelo microfone ou carregue um arquivo (WAV, MP3…) em F1 a F8. Em SSB, AM e FM, ${k('Ctrl')}+${k('F1')}…${k('F8')} tocam a mensagem na placa de som do rádio e apertam o PTT (pelo CAT, pela linha DTR/RTS ou deixando o VOX do rádio agir). ${k('Esc')} para e solta o PTT. Em CW as mesmas teclas continuam mandando o CW.</p>
<p>No rádio, escolha a entrada de áudio da USB/ACC para fonia (IC-7300: DATA OFF MOD = USB; FT-991: SSB MOD SOURCE = REAR; TS-590: menu de áudio da USB no SEND).</p>
<p><b>Mandar spot</b>: no painel do DX Cluster (ligado), o botão 📣 abre o indicativo e a frequência do QSO de agora (ou do último gravado) e um comentário de até 30 letras.</p>
<p><b>Quem me ouve</b> (Utilitários → Quem me ouve): consulta o PSK Reporter e mostra no mapa e na lista as estações que ouviram o seu indicativo, por banda, com a distância e o SNR. O site pede no máximo uma consulta a cada 5 minutos.</p>`,
  },
  {
    id: 'previsao',
    group: 'Rádio e programas',
    title: 'Previsão de propagação e satélite no QSO',
    body: `<p>Na aba <b>Propagação (F9)</b>, com um indicativo digitado, a tabela mostra hora UTC × banda: verde forte = provável, verde = possível, amarelo = difícil. Embaixo vai a MUF estimada e, à direita, as melhores horas de cada banda. A coluna com contorno é a hora de agora; a banda do QSO fica destacada.</p>
<p><b>Previsão até um país</b>: sem indicativo nenhum, escreva o país na caixa <b>ou escolha um país…</b> (à direita do título) e a tabela mostra a previsão até ele. O ✕ volta para o indicativo digitado.</p>
<p>É uma estimativa simplificada feita no próprio Papa Yankee Logger, pelo fluxo solar e pelo índice K do dia, pela distância e pelo Sol em cada ponta do caminho — não é o VOACAP. Serve para saber qual banda e a que hora.</p>
<p><b>Satélite no QSO</b>: em <b>Propagação</b> escolha o modo (SAT, EME, Es, Tropo…) e em <b>Satélite</b> o nome (SO-50, RS-44, QO-100…) e o modo do satélite (V/U, U/V…). Isso vai no ADIF (PROP_MODE, SAT_NAME, SAT_MODE) e no LoTW, que conta para o diploma de satélite. Trave com o cadeado para a sessão inteira.</p>`,
  },
  {
    id: 'manipulador',
    group: 'Rádio e programas',
    title: 'Manipulador de CW (memórias F1–F8)',
    body: `<p>Em <b>Configurações → CW</b> escolha como o CW sai:</p>
<ul><li><b>WinKeyer</b> (K1EL) numa porta COM própria.</li>
<li><b>Linha DTR/RTS de outra porta COM</b> — FT-710/FTDX10/FT-991: porta <i>Standard COM</i> e menu <b>PC KEYING</b> em DTR ou RTS.</li>
<li><b>Pelo rádio (CAT)</b> — Kenwood/Elecraft, Icom e Hamlib rigctld (o manipulador do rádio toca o texto). A Yaesu não aceita texto livre pelo CAT.</li>
<li><b>Linha DTR/RTS da porta do CAT</b> — quando o cabo do CAT também chaveia (FT-897 com interface).</li></ul>
<p>A barra de CW aparece acima das abas de baixo: ${k('Ctrl')}+${k('F1')}…${k('F8')} mandam as memórias, ${k('Esc')} para o CW, ${k('Ctrl')}+${k('PgUp')}/${k('PgDn')} muda a velocidade. Macros: {MYCALL} {CALL} {RST} {NAME} {MYNAME} {MYQTH} {MYGRID} {NR} e {LOG} (grava o QSO quando termina de mandar). Prossinais entre &lt; &gt;: &lt;SK&gt; &lt;AR&gt; &lt;BK&gt;.</p>`,
  },
  {
    id: 'cluster',
    group: 'Rádio e programas',
    title: 'DX Cluster e banda-mapa',
    body: `<p>Em <b>Configurações → DX Cluster</b> escolha um nó da lista (ou digite endereço e porta). O login é o seu indicativo.</p>
<p>Os spots aparecem em cores conforme o seu log: <b>país novo</b>, <b>banda nova</b>, <b>modo novo</b> ou já confirmado. Clique num spot para pôr indicativo, banda e modo no QSO; com CAT, o rádio vai para a frequência e troca o modo (SSB vira LSB abaixo de 10 MHz e USB acima; CW vira CW; FT8, FT4, RTTY e outros digitais viram DATA-U). Dá para desligar a troca de modo em <b>Configurações → Rádio</b>.</p>
<p><b>Filtros:</b> o botão <b>Filtros</b> esconde CW, fonia ou digital, tira o FT8/FT4, esconde quem já está no seu log nessa banda e nesse tipo de modo, procura por parte do indicativo (ou com * e ?) e mostra só os spots de uma <b>direção</b>, 30° para cada lado. Com o rotor ligado, escolha <i>Para onde a antena aponta</i>. A direção é a do país do spot e precisa do grid da estação. Os filtros valem para a lista e para a régua da banda; os alertas continuam vendo tudo.</p>
<p><b>Mapas de banda:</b> a aba <b>Mapas de banda</b> mostra até 6 bandas lado a lado, para ver de uma vez qual abriu. Clique nas bandas em cima para pôr ou tirar; <i>Só os que preciso</i> deixa só o que falta no seu log, e <i>Sem FT8/FT4</i> (já vem marcado) tira o digital, que fica todo na mesma frequência. O spot clicado leva o rádio para aquela banda. Os botões do painel do cluster (Filtros) não valem aqui.</p>
<p><b>Super Cluster:</b> na mesma tela marque outras fontes (por exemplo o <b>RBN</b>) para ligar junto. O mesmo spot de duas fontes vira um só, e a fonte aparece numa etiqueta. Como o RBN manda muitos spots, deixe marcado <i>só guardar spots que interessam</i>.</p>
<p><b>Alertas:</b> em <b>Configurações → Alertas</b> ficam as regras (país novo, banda/modo novo, indicativos vigiados com * e ?, palavras no comentário do spot, bandas e modos). Para ser avisado de toda atividade IOTA ou POTA, crie uma regra com as palavras <code>IOTA, POTA</code> e, em Vale, <b>Qualquer</b>: vale a palavra inteira, a vírgula separa e o * completa (<code>SA-*</code>). Para saber só do que <b>falta</b>, use a regra <b>Referência nova</b> (vem desligada): ela lê a referência IOTA, POTA, SOTA ou WWFF do comentário e avisa se ela não está no seu log. No cluster, a referência nova aparece em fundo verde, e a trabalhada sem confirmação, só com o contorno. Clicar no spot põe a referência no campo <b>Ref.</b> do QSO, ao lado do grid, e é por ele que o Papa Yankee Logger sabe que ela foi trabalhada. Quando um spot bate, toca um bipe, o Papa Yankee Logger pisca na barra de tarefas e o spot entra na lista 🔔 do painel do cluster. Cada regra pode mandar também para o Telegram (token do bot e id do chat; há um botão de teste). No <b>horário de silêncio</b> os alertas não tocam, não piscam e não vão ao Telegram: ficam só na lista.</p>`,
  },
  {
    id: 'notas',
    group: 'Rádio e programas',
    title: 'Bloco de notas',
    body: `<p><b>Utilitários → Bloco de notas</b> (${k('Alt')}+${k('N')}) abre uma janelinha por cima da tela, sem travar o resto: anote pedaços de indicativo, frequências e combinados. O texto se guarda sozinho. Arraste pelo título para mudar de lugar; ${k('Esc')} fecha.</p>
<p><b>+ Hora e frequência</b> escreve a hora UTC, a frequência e o modo de agora. Os indicativos que você anotar viram botões embaixo do texto: clique para levar ao QSO.</p>`,
  },
  {
    id: 'agenda',
    group: 'Rádio e programas',
    title: 'Agenda de expedições',
    body: `<p><b>Utilitários → Agenda de expedições</b> mostra quem está em expedição agora e quem vai chegar, com as datas, o indicativo, a via de QSL e o que cada uma <b>vale para o seu log</b>: país novo ou país que falta confirmar.</p>
<p>Clique no <b>sino</b> para o Papa Yankee Logger avisar, com som, quando ela aparecer no cluster. Se o Telegram estiver configurado nos alertas, o aviso vai para lá também. Depois de trabalhar a estação numa banda e num tipo de modo, ela não avisa mais ali. O cluster precisa estar ligado. <b>Avisar todas as que faltam</b> liga o sino de todas as que valem país novo ou falta confirmar, de uma vez. As que entrarem na lista depois não são ligadas sozinhas.</p>
<p><b>+ Incluir à mão</b> põe na agenda uma expedição que não está na lista, já com o sino ligado.</p>
<p>Se ela já estiver no cluster, a frequência aparece ao lado do indicativo: clique para sintonizar. Quando a lista só traz o prefixo (VK9, por exemplo), o sino fica apagado até o indicativo ser anunciado.</p>
<p>A lista é a <b>Announced DX Operations</b>, de Bill Feidt, NG3K (ng3k.com). O Papa Yankee Logger a baixa quando você abre a janela, no máximo a cada 12 horas.</p>`,
  },
  {
    id: 'farois',
    group: 'Rádio e programas',
    title: 'Faróis NCDXF',
    body: `<p><b>Utilitários → Faróis NCDXF</b> mostra qual dos 18 faróis está transmitindo agora em 20, 17, 15, 12 e 10 m, com rumo e distância. Clique na banda para o rádio ir até ela em CW e escute: ouviu o farol, a banda está aberta para lá.</p>
<p>Cada farol fica 10 segundos em cada banda e volta a cada 3 minutos. Ele manda o indicativo e quatro traços, com 100 W, 10 W, 1 W e 0,1 W: quantos traços você ouve diz como está o caminho. A tabela conta quanto falta para cada um entrar em cada banda.</p>
<p>O <b>relógio do PC</b> precisa estar certo, senão o nome mostrado é o do farol errado. Alguns passam um tempo fora do ar.</p>`,
  },
  {
    id: 'memorias',
    group: 'Rádio e programas',
    title: 'Memórias de frequência',
    body: `<p><b>Utilitários → Memórias de frequência</b> guarda as frequências das suas rodadas, balizas e redes, em pastas. O botão <b>Frequência de agora</b> pega a do rádio.</p>
<p>Clique numa memória: o rádio vai para a frequência e troca o modo, e a banda, a frequência e o modo entram no QSO. O indicativo que você já tinha digitado fica. Sem CAT, só o QSO muda. Frequência fora das bandas de radioamador só muda o rádio.</p>`,
  },
  {
    id: 'qrz',
    group: 'Rádio e programas',
    title: 'Consulta no QRZ.com / HamQTH',
    body: `<p>Em <b>Configurações → QRZ / HamQTH</b> informe o usuário e a senha. O QRZ.com precisa de assinatura XML para trazer todos os dados; o HamQTH é grátis.</p>
<p>A ficha (foto, nome, endereço, grid, distância, rumo, zonas, LoTW/eQSL, QSL via) aparece ao digitar o indicativo e se ajusta ao tamanho do painel.</p>`,
  },
  // ---------- QSL
  {
    id: 'lotw',
    group: 'QSL e diplomas',
    title: 'LoTW, eQSL, ClubLog, QRZ, Wavelog e envio automático',
    body: `<p>Em <b>QSL Manager → LoTW · eQSL · ClubLog · QRZ</b>:</p>
<ul><li><b>LoTW</b>: o envio usa o <b>TQSL</b> instalado, com o seu certificado e o Station Location. A senha pedida é a do <i>site</i> do LoTW, para baixar as confirmações. Só fica marcado como enviado o QSO que o TQSL aceitou; os recusados aparecem em Atividade, com o motivo. <b>Reenviar sem confirmação</b> manda de novo os marcados como enviados que não confirmaram: o TQSL separa os que o LoTW já tem. A primeira busca pode demorar alguns minutos (o site monta o arquivo na hora); dá para cancelar.</li>
<li><b>eQSL</b>: usuário e senha do eQSL.cc.</li>
<li><b>ClubLog</b>: o <b>token</b> pessoal (começa com <code>cl_</code>), criado no site do Club Log em Settings → API → Create token. Ele aparece uma vez só: copie na hora. Até 500 QSOs vão em lotes de 100; mais que isso vai num arquivo ADIF que o Club Log processa na fila. Se o Club Log recusar o token ou o indicativo, o Papa Yankee Logger para de mandar até você trocar; no limite de pedidos, espera o tempo que ele pedir.</li>
<li><b>QRZ.com logbook</b>: a chave de API do seu logbook (Settings do logbook no site).</li>
<li><b>Wavelog / Cloudlog</b>: o endereço do seu servidor, a chave de API (leitura e escrita) e o número da estação (Station Locations).</li>
<li><b>Ham365</b> (antigo HRDlog.net, mesma conta e mesmo log): indicativo e o código de envio que chega por e-mail.</li></ul>
<p>Cada um tem <b>Enviar</b> (só o que falta) e <b>Baixar confirmações</b>.</p>
<p>Depois de baixar, abre a janela <b>Confirmações recebidas</b> com os QSOs que confirmaram agora. No LoTW e no QRZ, cada linha mostra se trouxe <b>país novo</b>, <b>banda nova</b> ou <b>modo novo</b> confirmado para o DXCC. Embaixo ficam as confirmações que não acharam QSO no log. Duplo clique numa linha abre o QSO. Fechou sem querer? O botão <b>Ver os últimos confirmados</b>, ao lado de Atividade, abre de novo.</p>
<p><b>Envio automático e agenda</b> (no mesmo lugar): marque <b>Ao gravar</b> para mandar uns 20 segundos depois de cada QSO (vários QSOs seguidos vão juntos) e <b>Na agenda</b> para mandar o que estiver pendente a cada 15 min… 24 h. Também dá para buscar as confirmações do LoTW, eQSL e QRZ de tempos em tempos. O automático só manda QSOs a partir da data escolhida (ao ligar, fica a data de hoje), para não mandar o log antigo inteiro sozinho. Funciona com o Papa Yankee Logger aberto; um serviço por vez; o resultado aparece em Atividade.</p>`,
  },
  {
    id: 'papel',
    group: 'QSL e diplomas',
    title: 'Cartão QSL de papel e etiquetas',
    body: `<p>Em <b>QSL Manager → Cartões e etiquetas</b> escolha os QSOs (por padrão, os cartões recebidos e não respondidos), a folha de etiquetas ou o cartão, e clique em <b>Imprimir / PDF</b>. Para PDF, escolha a impressora <b>Microsoft Print to PDF</b>.</p>
<p>Depois de imprimir, clique em <b>Marcar como cartão enviado</b>.</p>
<p><b>Designer de etiquetas</b>: <b>Nova folha…</b> cria uma folha com as medidas da caixa (colunas, linhas, tamanho, margens e passo em mm). <b>Designer de cartão</b>: fonte, tamanhos e posição de cada bloco; a prévia mostra na hora.</p>
<p>Etiqueta desalinhada? Imprima com <b>Desenhar a borda</b> numa folha comum e corrija com os ajustes → e ↓.</p>`,
  },
  {
    id: 'diplomas',
    group: 'QSL e diplomas',
    title: 'Diplomas e relatório',
    body: `<p>A aba <b>Diplomas</b> mostra DXCC, DXCC Satélite (QSOs por satélite contam só nele), WAZ, WAS, WAC, WPX, IOTA, POTA, SOTA, WWFF, USA-CA (condados dos EUA) e VUCC por banda: <b>W</b> = trabalhado, <b>C</b> = confirmado. Escolha o que vale como confirmação (LoTW, cartão, eQSL; no POTA/SOTA/WWFF basta o QSO, porque vale o log do ativador).</p>
<p><b>POTA, SOTA e WWFF</b>: a referência vem dos campos POTA_REF, SOTA_REF e WWFF_REF (ou SIG + SIG_INFO); parque duplo ("US-0001,US-0002") conta os dois. O botão <b>Baixar lista</b> traz a lista oficial (pota.app, sota.org.uk, wwff.co) com os nomes e os que faltam; ela fica guardada no computador. Sem a lista aparecem só os trabalhados.</p>
<p><b>IOTA</b>: o grupo vem do campo IOTA do QSO (ex.: SA-016). A lista oficial do iota-world.org, pelo mesmo botão, traz o nome de cada grupo e os que faltam.</p>
<p><b>VUCC</b>: grids de 4 letras em 6 m para cima, com a coluna <b>SAT</b> para satélite (PROP_MODE = SAT). A meta é de cada banda (100 em 6 m, 2 m e satélite; 50 em 1,25 m e 70 cm…), como a ARRL pede. <b>Mapa de grids</b> pinta os quadrados no mapa (azul trabalhado, verde confirmado); dá para ver também HF ou uma banda só. Roda do mouse aproxima, duplo clique volta para a sua região.</p>
<p><b>Diplomas seus</b>: o <b>＋</b> depois das abas cria um diploma (da LABRE, de um clube, de um estado…): escolha o campo do QSO que conta (STATE, CNTY, SIG_INFO, indicativo, grid, comentário ou outro campo ADIF), como compara (igual, começa com, contém), filtros (SIG, país, data) e cole a lista "CÓDIGO;Nome". Há modelos prontos (Estados do Brasil, Áreas de prefixo do Brasil). <b>Exportar</b> salva um .json para mandar a outros colegas, que abrem pelo <b>＋</b>.</p>
<p><b>Utilitários → Relatório de diplomas</b> lista, para cada item, o QSO que comprova (preferindo o LoTW), por banda e modo, para imprimir em PDF ou salvar em CSV (abre no Excel).</p>`,
  },
  // ---------- utilitários
  {
    id: 'qsomgr',
    group: 'Utilitários',
    title: 'Gerenciador de QSOs',
    body: `<p>Filtre por indicativo (aceita <code>*</code>: <code>PY2*</code>), período, banda, modo, país, confirmação, repetidos ou QSOs sem país/grid/nome. As ações valem para os escolhidos (todos do filtro, se não desmarcar nenhum):</p>
<ul><li><b>Aplicar</b>: troca um campo em todos (operador, meu grid, potência, QSL via, concurso…). Vazio apaga o campo.</li>
<li><b>Recalcular país</b>: refaz país, continente e zonas pela base de países.</li>
<li><b>Completar pela ficha</b>: consulta cada indicativo no QRZ.com/HamQTH (uma vez por indicativo, sem pressa) e preenche só o que está <b>vazio</b>: nome, QTH, grid, estado, condado dos EUA (CNTY), QSL via e IOTA. Bom para os QSOs importados contarem no WAS, USA-CA e VUCC. Dá para parar no meio; o que já foi completado fica gravado.</li>
<li><b>Exportar ADIF</b> só dos escolhidos.</li>
<li><b>Excluir</b>: pede confirmação e faz backup antes.</li></ul>
<p>Em <b>Confirmação</b> há também "DX usa o LoTW (esperar)" e "DX não usa o LoTW (cartão)", depois de baixar a lista do LoTW no QSL Manager.</p>
<p><b>Envio aos serviços</b>: em <b>Campo</b>, escolha <b>Envio ao LoTW</b>, <b>eQSL</b>, <b>QRZ.com</b> ou <b>ClubLog</b> e o valor <b>A enviar</b>, <b>Enviado</b> ou <b>Não enviar</b>. Use <b>Não enviar</b> no contato que o serviço recusa: ele continua no log e sai da fila.</p>`,
  },
  {
    id: 'estatisticas',
    group: 'Utilitários',
    title: 'Estatísticas em gráficos',
    body: `<p><b>Utilitários → Estatísticas em gráficos</b> mostra o log em números e barras: QSOs, indicativos diferentes, países, dias com QSO e o melhor dia; QSOs por ano (ou por mês, ao escolher um ano ou os últimos 12 meses), por banda, por hora UTC, por modo (e fonia/CW/digital), por continente e os 20 países com mais QSOs.</p>
<p>Passe o mouse numa barra para ver o número e a porcentagem. <b>Ver como tabela</b> troca os gráficos por tabelas.</p>`,
  },
  {
    id: 'preferencias',
    group: 'Rádio e programas',
    title: 'Preferências, transverter e PTT pelo teclado',
    body: `<p><b>Configurações → Preferências</b>:</p>
<ul><li><b>Bandas e modos preferidos</b>: marque só os que você usa e as listas do QSO ficam curtas. Nenhum marcado = todos. O que vier do rádio ou de um spot aparece sempre. Dá para mostrar no DX Cluster só as bandas preferidas.</li>
<li><b>Limpar ao girar o VFO</b>: com o rádio ligado pelo CAT, se o indicativo digitado e não gravado ficar para trás (o rádio andou mais que o limite, 10 kHz por padrão), o QSO limpa sozinho. Spot clicado e WSJT-X não contam.</li>
<li><b>PTT pelo teclado</b>: escolha uma tecla (ex.: <code>\\</code>, Pause, F12). Segurar transmite; ou marque para apertar uma vez e outra para parar. Usa a mesma linha das mensagens de voz (CAT, DTR ou RTS). Um <b>TX</b> vermelho aparece no alto; clique nele para parar. Corta sozinho em 3 minutos ou se o Papa Yankee Logger perder o foco.</li></ul>
<p><b>Transverter</b>: em Configurações → Rádio, no rádio, preencha <b>somar à frequência do rádio (kHz)</b>. Ex.: 2 m com o rádio em 10 m = 116000. O log grava 144 MHz e, ao clicar num spot de 144 MHz, o rádio vai para 28 MHz.</p>
<p><b>Grid pelo mapa</b>: em Configurações → Estação, botão <b>Mapa…</b> ao lado do grid. Aproxime com a roda do mouse e clique no seu local.</p>
<p><b>Google Earth</b>: Utilitários → Exportar para o Google Earth (KML) salva um mapa com cada estação do log (verde = confirmada, azul = só trabalhada) e a linha até ela, saindo do grid de onde você fez o QSO (casa, portátil, POTA).</p>`,
  },
  {
    id: 'manutencao',
    group: 'Utilitários',
    title: 'Manutenção e listas',
    body: `<p><b>Utilitários → Manutenção e listas</b> junta num lugar o que se atualiza pela internet e o cuidado com o log.</p>
<ul><li><b>Listas da internet</b>: Big CTY (países e zonas), usuários do LoTW, POTA, SOTA, WWFF, IOTA e dados solares, com a quantidade e a data da última atualização. <b>Atualizar tudo</b> baixa uma de cada vez.</li>
<li><b>Conferir e compactar o banco</b>: faz um backup, confere se o arquivo do log está inteiro (integrity check do SQLite) e, se estiver, compacta e otimiza. Se achar defeito, não mexe em nada e avisa.</li>
<li><b>Limpar o cache das consultas</b>: esquece as fichas do QRZ.com/HamQTH já buscadas, para pegar dados novos.</li>
<li><b>Recalcular país</b> e <b>Conferir o log</b> abrem as ferramentas de sempre.</li></ul>
<p>Estatísticas e diplomas não precisam ser reconstruídos: são calculados na hora, a partir do log.</p>`,
  },
  {
    id: 'falta',
    group: 'QSL e diplomas',
    title: 'O que falta (DXCC)',
    body: `<p>Na tela clássica, a aba <b>O que falta</b> (também em <b>Utilitários → O que falta</b>) lista as entidades do DXCC que você ainda <b>não trabalhou</b> ou que trabalhou <b>sem confirmação</b> (LoTW ou papel), no geral ou numa banda, com filtro de continente.</p>
<p>Em cima, <b>No cluster agora</b> mostra quem está no ar nos últimos 30 minutos valendo <b>país novo</b> (vermelho) ou <b>banda nova</b> (amarelo); clique para pegar o spot. Na tabela, cada entidade traz distância e rumo, a chance <b>agora</b> na melhor banda, a <b>melhor banda e as horas UTC</b> (a banda mais alta que abre pelo menos 2 horas) e o spot mais recente dela no cluster.</p>
<p>Clique numa linha para ver a previsão hora a hora até aquela entidade. A previsão é simplificada (pelo SFI e K do dia), não o VOACAP.</p>`,
  },
  {
    id: 'conferir',
    group: 'Utilitários',
    title: 'Conferir o log (repetidos e erros)',
    body: `<p><b>Utilitários → Conferir o log</b> procura: <b>repetidos</b> (mesmo indicativo, banda e modo a poucos minutos; fica o mais confirmado de cada grupo, o botão apaga os outros e, na dúvida, não apaga), <b>frequência fora da banda</b> (botão corrige a banda pela frequência), <b>data no futuro</b> ou impossível, <b>indicativo estranho</b>, <b>grid inválido</b>, <b>fim antes do início</b> e <b>sem país</b> (botão recalcula). Cada linha tem Editar e Excluir. O que é apagado vai para a lixeira, com backup antes.</p>`,
  },
  {
    id: 'lotwatividade',
    group: 'QSL e diplomas',
    title: 'Quem usa o LoTW',
    body: `<p>Em <b>QSL Manager → Resumo</b>, <b>Baixar a lista da ARRL</b> traz a data do último envio de cada indicativo ao LoTW (cerca de 240 mil). Depois disso a lista se atualiza sozinha a cada 7 dias.</p>
<p>Com a lista baixada, um <b>L</b> verde aparece no cluster, no mapa de banda e nos Alertas FT8 ao lado de quem enviou o log nos últimos 3 meses (amarelo: de 3 a 12 meses).</p>
<p>A ficha do indicativo mostra um selo: <b>verde</b> = enviou nos últimos 3 meses (vale esperar a confirmação), <b>amarelo</b> = 3 a 12 meses, <b>vermelho</b> = parado há mais de 1 ano, <b>cinza</b> = não usa o LoTW (mande cartão ou eQSL). O resumo conta quantos QSOs sem confirmação estão em cada caso.</p>`,
  },
  {
    id: 'lazylog',
    group: 'Utilitários',
    title: 'LazyLog (log de papel)',
    body: `<p>Uma linha por QSO. Banda, modo, frequência, data e hora valem até mudar:</p>
<pre>date 2026-12-08
40m cw
1305 py2abc 579 559 @João #GG66 &lt;boa conversa&gt;
07 pu8xyz          (só os minutos: 13:07)
7.074 ft8 1320 lu1aaa -10 -12
day +              (dia seguinte)</pre>
<p>Depois do indicativo: RST enviado e recebido. <code>@nome</code>, <code>#grid</code>, <code>&lt;comentário&gt;</code>. A tabela à direita mostra como vai ficar e aponta as linhas com erro; nada é gravado até clicar em <b>Gravar</b>.</p>`,
  },
  {
    id: 'logprint',
    group: 'Utilitários',
    title: 'Imprimir o logbook',
    body: `<p>Escolha o período, a banda ou um indicativo, o papel (A4 deitada mostra nome, QTH e observação) e clique em <b>Imprimir / PDF</b>. A coluna QSL mostra <b>Q</b> = cartão, <b>L</b> = LoTW, <b>E</b> = eQSL.</p>`,
  },
  {
    id: 'net',
    group: 'Utilitários',
    title: 'NET Control (rodada)',
    body: `<p>Dê nome à rodada, frequência e modo. Digite o indicativo de quem entra e aperte ${k('Enter')}: nome e QTH vêm do log ou do QRZ.</p>
<p><b>Próximo ▶</b> passa a palavra para o seguinte da fila. A ordem muda com ▲▼. No fim, <b>Gravar no log</b> cria um QSO para cada participante. Nada se perde se fechar o programa no meio.</p>`,
  },
  {
    id: 'web',
    group: 'Utilitários',
    title: 'Gerar página web',
    body: `<p>Gera um <code>index.html</code> único com seus números, QSOs por banda e modo, os últimos QSOs e a busca <b>"fizemos QSO?"</b>. Envie o arquivo para o seu site pelo painel da hospedagem ou FTP.</p>`,
  },
  {
    id: 'cw',
    group: 'Utilitários',
    title: 'Treino de CW',
    body: `<p><b>Método Koch</b>: comece com 2 letras na velocidade final (ex. 20 PPM) e espaço maior entre letras (efetiva 10–12 PPM). Acertou 90%? Passe para a próxima lição.</p>
<p>Também há treino com <b>indicativos</b> (inclusive do seu log), <b>trechos de QSO/concurso</b> e <b>texto livre</b>. ${k('▶ Tocar novo')}, escreva o que ouvir e clique em <b>Conferir</b>.</p>`,
  },
  {
    id: 'relogio',
    group: 'Utilitários',
    title: 'Relógio UTC',
    body: `<p>Abre uma janelinha com a hora UTC grande, sempre por cima das outras janelas. Pode arrastar para o canto da tela e mudar o tamanho.</p>`,
  },
  // ---------- dúvidas
  {
    id: 'faq',
    group: 'Dúvidas',
    title: 'Perguntas frequentes',
    body: `<p><b>O rádio não responde.</b> Confira a porta COM (Yaesu USB: Enhanced), a velocidade igual à do menu do rádio e se outro programa não está com a porta aberta.</p>
<p><b>A frequência aparece mas não muda o rádio pelo cluster.</b> Alguns rádios pedem CAT TOT/RTS no menu; deixe RTS ligado nas Yaesu.</p>
<p><b>O LoTW não envia.</b> O TQSL precisa estar instalado, com o certificado e um Station Location. O nome do local pode ter acento.</p>
<p><b>País errado num QSO antigo.</b> A base de países se atualiza sozinha uma vez por mês; para atualizar na hora, vá em <b>Configurações → Base de países e versão</b>. Depois use <b>Recalcular país</b> no Gerenciador de QSOs.</p>
<p><b>Versão nova.</b> Quando sai uma versão, o rodapé avisa e o botão <b>Atualizar agora</b> instala.</p>`,
  },
];

/** Os assuntos no idioma pedido (o que faltar traduzir sai em português). */
export function helpFor(l: Lang): HelpTopic[] {
  if (l === 'pt') return HELP_PT;
  const [texts, groups] = l === 'es' ? [HELP_ES, GROUPS_ES] : [HELP_EN, GROUPS_EN];
  return HELP_PT.map((h) => ({ ...h, ...texts[h.id], group: groups[h.group] ?? h.group }));
}

export const HELP: HelpTopic[] = helpFor(lang);

/** Busca sem acento e sem maiúsculas, no título e no texto do idioma da tela. */
export function searchHelp(q: string, topics: HelpTopic[] = HELP): HelpTopic[] {
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return topics;
  return topics.filter((h) => {
    const text = norm(h.title + ' ' + h.body.replace(/<[^>]+>/g, ' '));
    return words.every((w) => text.includes(w));
  });
}
