/** Ajuda em espanhol: mesmos ids, mesmas marcas HTML e mesmos nomes de botão da tela (ver help.ts e help.test.ts). */
import type { HelpText } from './help';

const k = (s: string) => `<kbd>${s}</kbd>`;

export const GROUPS_ES: Record<string, string> = {
  Começando: 'Para empezar',
  Log: 'Log',
  'Rádio e programas': 'Radio y programas',
  'QSL e diplomas': 'QSL y diplomas',
  Utilitários: 'Utilidades',
  Dúvidas: 'Dudas',
};

export const HELP_ES: Record<string, HelpText> = {
  inicio: {
    title: 'Primeros pasos',
    body: `<p>La primera vez, el asistente pide su <b>indicativo</b> y su <b>grid</b> (locator). Después puede configurar la radio, el DX Cluster y la consulta en QRZ.com. Todo es opcional y puede hacerse más tarde en <b>Configuración</b> (el engranaje de arriba).</p>
<ol><li>Importe su log antiguo con <b>Importar log</b> (la flecha hacia abajo, arriba). Los QSOs repetidos se ignoran.</li>
<li>Configure la radio en <b>Configuración → Radio</b> para que la frecuencia y el modo lleguen solos.</li>
<li>Escriba un indicativo y pulse ${k('Enter')} para guardar el QSO.</li></ol>
<p>El log queda en el archivo <code>zululog.db</code> y se copia todos los días en <code>Documentos\\Papa Yankee Logger\\backup</code>.</p>`,
  },
  telas: {
    title: 'Pantalla clásica y pantalla moderna',
    body: `<p>La <b>pantalla clásica</b> tiene el visor de la radio arriba, la entrada del QSO a la izquierda, los paneles de estadística a la derecha (${k('F1')}–${k('F5')}) y las pestañas de abajo (${k('F6')}–${k('F12')}).</p>
<p>La <b>pantalla moderna</b> es más simple: entrada del QSO, ficha del indicativo, cluster y el log debajo. Cambie con el icono de ventana de arriba (en la clásica) o con el botón <b>Pantalla clásica</b> (en la moderna).</p>
<p><b>Apariencia:</b> el botón de medio círculo en la parte superior de la pantalla clásica cambia los colores: <b>Clásica</b>, <b>Espectro</b>, <b>Día</b> (clara, para un cuarto con sol) y <b>Noche DX</b> (tonos cálidos y oscuros, para la madrugada). También se elige en <b>Configuración → Estación</b>. La pantalla del radio queda negra en todas.</p>`,
  },
  atalhos: {
    title: 'Atajos de teclado',
    body: `<table>
<tr><td>${k('Enter')}</td><td>guarda el QSO</td></tr>
<tr><td>${k('Esc')}</td><td>borra el QSO que se está escribiendo / cierra ventanas</td></tr>
<tr><td>${k('F1')}–${k('F5')}</td><td>paneles de arriba (Estadística, Info, Diplomas, Mi estación, Extra)</td></tr>
<tr><td>${k('F6')}–${k('F12')}</td><td>pestañas de abajo (Principal, Recientes, Cluster, Propagación, Ya trabajado, Tiempo, Alertas FT8)</td></tr>
<tr><td>${k('Alt')}+${k('G')}</td><td>pone el QSO en espera; con la entrada vacía, trae de vuelta el último</td></tr>
<tr><td>${k('Ctrl')}+${k('R')}</td><td>gira el rotor hacia el rumbo corto del indicativo</td></tr>
<tr><td>${k('Ctrl')}+${k('Shift')}+${k('R')}</td><td>rumbo largo</td></tr>
<tr><td>${k('Ctrl')}+${k('F1')}…${k('F8')}</td><td>memorias de CW (Esc detiene; Ctrl+PgUp/PgDn cambia la velocidad)</td></tr>
<tr><td>${k('Alt')}+${k('N')}</td><td>abre o cierra el bloc de notas</td></tr>
<tr><td>${k('Alt')}+${k('H')}</td><td>esta ayuda</td></tr></table>`,
  },
  qso: {
    title: 'Escribir y guardar un QSO',
    body: `<p>Escriba el indicativo: Papa Yankee Logger muestra el país, las zonas, el rumbo y si es <b>país nuevo</b>, <b>banda nueva</b> o <b>modo nuevo</b>. Con QRZ.com/HamQTH activado, el nombre, el QTH y el grid llegan solos.</p>
<p>Fecha y hora en blanco = <b>ahora (UTC)</b>. Para cargar un QSO antiguo, complete la fecha (AAAA-MM-DD) y la hora (HHMM).</p>
<p>Con la radio conectada por CAT, la banda, la frecuencia y el modo siguen a la radio. Sin radio, elíjalos a mano.</p>
<p>Para corregir un QSO, haga doble clic en él en la lista. En <b>Columnas</b>, arriba de la lista, elija qué muestra el log y en qué orden. Mientras escribe el indicativo, aparecen los <b>parecidos</b> que están en su log (✓) o en el cluster: haga clic para usar uno.</p>
<p><b>Candado</b> 🔒 al lado del campo: el valor queda para el próximo QSO (ej.: comentario "POTA"), y Banda/Modo/Frec. bloqueados no siguen a la radio. <b>Fin</b> vacío = hora de guardar. <b>RX Freq</b> = frecuencia de recepción (split y satélite; en split llega sola). El botón <b>Compacta</b> deja solo lo esencial.</p>
<p><b>Espera</b>: ¿otra estación llamó en medio del QSO? <b>Espera</b> (${k('Alt')}+${k('G')}) guarda lo ya escrito, con la hora de inicio, y limpia la entrada. Haga clic en el indicativo guardado para volver; lo que se esté escribiendo pasa a su lugar. Caben 6, y desaparecen al cerrar el programa.</p>`,
  },
  adif: {
    title: 'Importar y exportar ADIF',
    body: `<p><b>Importar log</b> une el archivo a su log sin duplicar (mismo indicativo, fecha/hora hasta el minuto, banda y modo). Las confirmaciones (LoTW, eQSL, tarjeta) que vengan en el archivo se conservan.</p>
<p>Acepta <b>ADIF</b>, <b>CSV</b> (hoja de Excel: la primera línea indica las columnas, como Call, Date, Time, Frequency o Band, Mode, RST, Name, en portugués o inglés, con coma o punto y coma; fecha como 10/12/2026 o 2026-12-10; hora en UTC, o con el huso incluido, como 19:00-03:00, que Papa Yankee Logger pasa a UTC) y <b>Cabrillo</b> (log de concurso: el intercambio va en STX/SRX y el nombre del concurso en CONTEST_ID). Al final se avisa de las columnas que Papa Yankee Logger no reconoce.</p>
<p><b>Exportar ADIF</b> guarda el log entero. Para exportar solo una parte, use <b>Utilidades → Gestor de QSOs</b>, filtre y haga clic en <b>Exportar ADIF</b>.</p>`,
  },
  backup: {
    title: 'Copia de seguridad, papelera e historial',
    body: `<p>Todos los días, al abrir, Papa Yankee Logger copia la base de datos en <code>Documentos\\Papa Yankee Logger\\backup</code> (conserva las 10 más nuevas). En <b>Configuración → Base de datos</b> está el botón para hacer una copia ahora.</p>
<p><b>Copia en la nube</b>: si la PC tiene OneDrive, Google Drive para ordenadores o Dropbox, la pestaña muestra el botón <b>☁ Usar OneDrive</b> (o Google Drive/Dropbox). Un clic crea allí la carpeta <code>Papa Yankee Logger\\backup</code> y hace una copia; desde entonces cada copia va también a la nube, enviada por el propio programa de la nube.</p>
<p><b>Copia extra</b>: también puede elegir a mano una carpeta de Google Drive, de OneDrive o de un pendrive, y cada copia irá también allí. Si el disco de la PC falla, el log sigue a salvo. Si la carpeta no está disponible (pendrive desconectado), la copia normal se hace igual y aparece un aviso.</p>
<p><b>Papelera</b>: un QSO borrado no desaparece. Va a la papelera, en la misma pestaña, y queda allí 365 días, con el botón <b>Restaurar</b>. Antes de borrar QSOs en lote (Gestor de QSOs) también se hace una copia de seguridad; si falla, no se borra nada.</p>
<p><b>Historial</b>: cada cambio de un QSO guarda cómo estaba antes. En la ventana <b>Editar QSO</b>, el botón <b>Historial</b> muestra lo que cambió y <b>Volver a esta</b> pone la versión anterior en el formulario (se graba al pulsar Guardar). Las confirmaciones automáticas de LoTW/eQSL/ClubLog/QRZ no entran en el historial.</p>
<p>Para volver a una copia entera, use <b>Restaurar esta</b> en la lista de copias (o <b>Restaurar una copia…</b> para elegir el archivo). El log actual no se borra: queda en la misma carpeta con otro nombre. No copie el archivo encima a mano.</p>`,
  },
  atualizar: {
    title: 'Actualizar Papa Yankee Logger',
    body: `<p>Una vez al día Papa Yankee Logger busca una versión nueva. Cuando la hay, aparece abajo <b>Versión X disponible</b> con el botón <b>Actualizar ahora</b> (también en <b>Configuración → Base de países y versión</b> o en la ventana <b>ⓘ Acerca de</b>).</p>
<p>Al hacer clic, hace una copia de seguridad del log, descarga la versión nueva, comprueba la firma digital de Papa Yankee Logger (un archivo adulterado se rechaza) e instala. El programa se cierra y se abre de nuevo ya actualizado. El log no se toca.</p>
<p><b>Ahora no</b> oculta el aviso de esa versión; <b>Buscar actualización</b> lo muestra de nuevo.</p>`,
  },
  perfis: {
    title: 'Perfiles de estación y otro archivo de log',
    body: `<p><b>Perfiles</b>: en <b>Configuración → Estación</b>, <b>+ Nuevo perfil</b> copia la estación actual; póngale un nombre (Casa, Portátil, POTA, otro indicativo) y cambie lo que sea diferente: indicativo, grid, lugar, equipo, POTA/SOTA/IOTA. Con más de un perfil aparece un selector en la barra de arriba para cambiar con un clic. Cada perfil recuerda el <b>Station Location</b> de TQSL usado en LoTW; en un perfil nuevo, elija el suyo en el QSL Manager antes de enviar. Los QSOs nuevos llevan los datos del perfil activo; los ya guardados no cambian. El <b>dueño de la estación</b> solo se llena cuando es de otra persona o club; <b>actividad especial</b> es para lo que no tiene campo propio, como sí tienen IOTA, SOTA, POTA y WWFF. La región IARU sale del país.</p>
<p><b>Otro archivo de log</b>: en <b>Configuración → Base de datos</b>, <b>Nuevo log…</b> crea un archivo separado (expedición, concurso, otro indicativo) y <b>Abrir otro log…</b> abre uno existente. Papa Yankee Logger se recarga con él; el nombre aparece abajo, y su copia de seguridad va a una subcarpeta propia (el nombre del log y un código de la ruta, para que dos logs del mismo nombre no se mezclen). <b>Volver al log principal</b> vuelve a <code>zululog.db</code>. La base de otro programa (como la de Log4OM) no se abre: exporte un ADIF allí e impórtelo aquí.</p>`,
  },
  radio: {
    title: 'Conectar la radio (CAT)',
    body: `<p>En <b>Configuración → Radio</b>, elija el modelo en la lista (agrupada por fabricante): el protocolo, la velocidad y la dirección CI-V vienen completos. Elija el <b>puerto COM</b> y haga clic en <b>Probar conexión</b>.</p>
<ul><li><b>Yaesu con USB</b> (FT-710, FT-991, FTDX10/101, FT-891…): use el puerto <b>Enhanced COM</b>; el Standard COM es del PTT.</li>
<li><b>FT-817/857/897</b>: cable en la toma CAT/LINEAR, 8 bits y 2 de parada.</li>
<li><b>Icom y Xiegu</b>: revise la dirección CI-V en el menú de la radio.</li>
<li><b>Flex</b>: cree un puerto en SmartSDR CAT y elija aquí el puerto par de ese.</li>
<li>Radio fuera de la lista: use <b>Hamlib (rigctld)</b>.</li></ul>
<p>Con <b>split</b> activado en la radio aparece un segundo visor (TX, en rojo) con la frecuencia de transmisión.</p>
<p>El puerto COM solo puede usarlo un programa a la vez. Con WSJT-X abierto y el CAT sin respuesta, Papa Yankee Logger <b>sigue por sí mismo la frecuencia de WSJT-X</b> y deja de intentar abrir el puerto; al cerrar WSJT-X, vuelve al CAT en unos 10 segundos. Para eso, active el UDP de WSJT-X (pestaña WSJT-X).</p>
<p>Si Papa Yankee Logger ya tenía la radio cuando usted abrió WSJT-X, haga clic en <b>Liberar el CAT para WSJT-X</b>, abajo, y después en Retry en WSJT-X. Mientras la frecuencia viene de WSJT-X, hacer clic en un spot no cambia la radio.</p>
<p><b>Compartir la radio</b> evita ese cambio: marque <b>Compartir la radio con WSJT-X y otros programas</b> y guarde. Papa Yankee Logger se queda con el puerto COM y WSJT-X usa la radio a través de él, los dos al mismo tiempo. En WSJT-X o JTDX, en <b>Settings → Radio</b>:</p>
<ul><li><b>Rig</b>: Hamlib NET rigctl · <b>Network Server</b>: <code>127.0.0.1:4532</code></li>
<li><b>PTT Method</b>: CAT · <b>Mode</b>: Data/Pkt · <b>Split Operation</b>: Fake It</li></ul>
<p>Haga clic en <b>Test CAT</b>: tiene que ponerse verde. Abra Papa Yankee Logger antes que WSJT-X; si cierra Papa Yankee Logger, WSJT-X se queda sin la radio. El pie muestra <b>Radio compartida</b> y cuántos programas están conectados. El split "Rig" de WSJT-X no funciona así, y con la radio en split da error: apague el split en la radio. Solo pueden conectarse programas de este equipo.</p>
<p><b>Panel de la radio (FT-710)</b>: con la radio conectada aparece una barra con potencia, ancho del filtro, NB, DNR, DNF (quita silbidos), atenuador, IPO/AMP, AGC y el sintonizador (ATU). Si cambia en la radio, cambia en la pantalla, y al revés también. Con <b>＋</b> usted crea sus botones: deje la radio como quiere, póngale un nombre y elija qué guarda el botón.</p>
<p>Ningún botón del panel pone la radio en transmisión: el ATU solo enciende y apaga, y la sintonía se sigue haciendo en la radio. Durante la transmisión el panel no cambia nada. Quien usa lineal puede limitar la <b>Potencia máxima desde el panel (W)</b> en <b>Configuración → Radio</b>, donde también se muestra u oculta la barra.</p>
<p><b>Medidores</b> (el botón de la misma barra los muestra y oculta): <b>S</b> en recepción; <b>PO</b> (potencia, el pico del último segundo), <b>SWR</b> y <b>ALC</b> en transmisión, transmita quien transmita: micrófono, manipulador o WSJT-X. En recepción los tres quedan apagados, con la última marca. La <b>Alarma de SWR</b> suena y avisa en la pantalla cuando el SWR llega al valor elegido durante medio segundo; solo avisa, no corta la transmisión, y solo funciona con los medidores en pantalla. Los números son aproximados, como los del medidor de la radio.</p>
<p>Quien solo usa WSJT-X puede elegir la radio <b>Por la frecuencia de WSJT-X / JTDX</b>.</p>`,
  },
  wsjtx: {
    title: 'WSJT-X / JTDX y Alertas FT8',
    body: `<p>En WSJT-X: <b>Settings → Reporting → UDP Server</b> = <code>127.0.0.1</code>, puerto <code>2237</code>, y marque <b>Accept UDP requests</b>. En Papa Yankee Logger actívelo en <b>Configuración → WSJT-X</b>.</p>
<p>Con <b>Guardar automáticamente cada QSO</b> marcado, cada QSO que WSJT-X registre entra en Papa Yankee Logger (con nombre y QTH de QRZ, si está activado).</p>
<p>La pestaña <b>Alertas FT8</b> (${k('F12')}) muestra las estaciones decodificadas con color: país nuevo, banda nueva, grid nuevo, ya trabajado. Hacer clic en una línea responde a la estación en WSJT-X. En las opciones (el engranaje) puede <b>ocultar</b> su país o continentes enteros: salen de la lista, no suenan y no se pintan en WSJT-X. Un país nuevo y quien lo está llamando aparecen siempre.</p>
<p>¿Usa también JTAlert o GridTracker? Ponga <code>224.0.0.1</code> (multicast) en los dos lados.</p>
<p>Por seguridad, Papa Yankee Logger solo acepta datos de esta PC. Si WSJT-X funciona en otra computadora de la red, marque <b>Aceptar también de otra computadora de la red</b> en <b>Configuración → WSJT-X</b> (para N1MM, FLDigi y JS8Call la opción está en <b>Programas</b>).</p>`,
  },
  rotor: {
    title: 'Rotor de antena',
    body: `<p>En <b>Configuración → Rotor</b>: GS-232 (Yaesu), SPID Rot2Prog/MD, rotctld (Hamlib) o PstRotator. El azimut aparece arriba; haga clic en él para ver la rosa de los vientos.</p>
<p>${k('Ctrl')}+${k('R')} gira hacia el rumbo corto del indicativo escrito; ${k('Ctrl')}+${k('Shift')}+${k('R')} hacia el largo. En el mapa azimutal, haga clic en el punto para girar la antena.</p>
<p><b>Satélite</b>: marque <i>El rotor también tiene elevación</i> para un rotor az/el (la elevación aparece en la rosa de los vientos). Con <i>Dejar que Gpredict apunte la antena</i>, Papa Yankee Logger abre un servidor rotctld (puerto 4535): en Gpredict registre un rotor en localhost y ese puerto, tipo AZ/EL. Papa Yankee Logger lo pasa al rotor real; el Doppler de la radio sigue a cargo de Gpredict.</p>
<p><b>Direcciones listas</b>: la rosa de los vientos tiene botones como Europa y Japón, calculados con su grid. En <b>Configuración → Rotor</b> puede cambiar la lista, marcar una <b>posición de descanso</b> y poner la <b>corrección del indicador</b>, en grados, cuando no coincide con el rumbo real.</p>`,
  },
  programas: {
    title: 'N1MM, FLDigi, JS8Call y otros programas',
    body: `<p>En <b>Configuración → Programas</b>:</p>
<p><b>Recibir QSOs</b>: marque <i>N1MM Logger+ y FLDigi</i> (puerto UDP 12060) y/o <i>JS8Call</i> (puerto 2242). En N1MM, en Config → Configure Ports → Broadcast Data, marque Contact para 127.0.0.1:12060. En FLDigi, en Configure → Logging → N1MM, active el UDP en el mismo puerto. En JS8Call, en Settings → Reporting, active el UDP Server API en 2242. Cada QSO guardado en esos programas entra en Papa Yankee Logger al momento, con nombre/QTH de QRZ; el QSO repetido no entra otra vez.</p>
<p><b>Seguir a FLDigi</b>: el indicativo en el que hace clic en FLDigi aparece en el QSO de Papa Yankee Logger. Sin radio conectada a Papa Yankee Logger, la frecuencia y el modo también vienen de FLDigi.</p>
<p><b>Reenviar QSOs</b>: cada QSO guardado en Papa Yankee Logger va a otro programa (GridTracker, JTAlert…) en el formato de WSJT-X, por el puerto elegido (2238 por defecto).</p>
<p><b>Abrir programas junto</b>: registre WSJT-X, JS8Call, FLDigi, PstRotator… Los marcados se abren cuando se abre Papa Yankee Logger; lo que ya esté abierto no se abre de nuevo.</p>`,
  },
  clubes: {
    title: 'Clubes, tiempo en su QTH y contraseña',
    body: `<p><b>Clubes</b> (Configuración → Clubes): agregue SKCC, CWops, FOC, FISTS, 10-10, LABRE o un club suyo y cargue la lista de socios (archivo de texto/CSV o pegando los indicativos). Cuando escriba el indicativo de un socio, aparece el sello del club con el número. SKCC, FISTS y 10-10 tienen campo en el ADIF: el número va con el QSO (también en los QSOs de WSJT-X, N1MM, etc.).</p>
<p><b>Tiempo en su QTH</b>: en la pestaña <b>Tiempo (F11)</b>, debajo del tiempo del DX, y en <b>Mi estación (F4)</b>. Viene de open-meteo.com por el grid de la estación.</p>
<p><b>Contraseña para abrir</b> (Configuración → Base de datos): Papa Yankee Logger pide la contraseña antes de abrir el log, conectar la radio o enviar QSOs. Al crear la contraseña, anote el <b>código de recuperación</b> (XXXX-XXXX-XXXX): abre Papa Yankee Logger si olvida la contraseña. La contraseña no cifra el archivo del log. Las contraseñas de los servicios (LoTW, eQSL, QRZ, Club Log…) quedan cifradas en el Administrador de credenciales de Windows, solo en su cuenta de esta PC.</p>`,
  },
  voz: {
    title: 'Mensajes de voz, spots y PSK Reporter',
    body: `<p><b>Mensajes de voz</b> (Configuración → Voz): grabe con el micrófono o cargue un archivo (WAV, MP3…) en F1 a F8. En SSB, AM y FM, ${k('Ctrl')}+${k('F1')}…${k('F8')} reproducen el mensaje en la placa de sonido de la radio y activan el PTT (por el CAT, por la línea DTR/RTS o dejando actuar al VOX de la radio). ${k('Esc')} detiene y suelta el PTT. En CW las mismas teclas siguen enviando el CW.</p>
<p>En la radio, elija la entrada de audio USB/ACC para fonía (IC-7300: DATA OFF MOD = USB; FT-991: SSB MOD SOURCE = REAR; TS-590: menú de audio USB en SEND).</p>
<p><b>Enviar spot</b>: en el panel del DX Cluster (conectado), el botón 📣 abre con el indicativo y la frecuencia del QSO actual (o del último guardado) y un comentario de hasta 30 letras.</p>
<p><b>Quién me escucha</b> (Utilidades → Quién me escucha): consulta PSK Reporter y muestra en el mapa y en la lista las estaciones que oyeron su indicativo, por banda, con la distancia y el SNR. El sitio pide como máximo una consulta cada 5 minutos.</p>`,
  },
  previsao: {
    title: 'Previsión de propagación y satélite en el QSO',
    body: `<p>En la pestaña <b>Propagación (F9)</b>, con un indicativo escrito, la tabla muestra hora UTC × banda: verde fuerte = probable, verde = posible, amarillo = difícil. Debajo va la MUF estimada y, a la derecha, las mejores horas de cada banda. La columna con contorno es la hora actual; la banda del QSO queda destacada.</p>
<p><b>Previsión hasta un país</b>: sin ningún indicativo, escriba el país en la casilla <b>o elija un país…</b> (a la derecha del título) y la tabla muestra la previsión hasta él. La ✕ vuelve al indicativo escrito.</p>
<p>Es una estimación simplificada que hace el propio Papa Yankee Logger con el flujo solar y el índice K del día, la distancia y el Sol en cada extremo del camino; no es VOACAP. Sirve para saber qué banda usar y a qué hora.</p>
<p><b>Satélite en el QSO</b>: en <b>Propagación</b> elija el modo (SAT, EME, Es, Tropo…) y en <b>Satélite</b> el nombre (SO-50, RS-44, QO-100…) y el modo del satélite (V/U, U/V…). Eso va en el ADIF (PROP_MODE, SAT_NAME, SAT_MODE) y a LoTW, que lo cuenta para el diploma de satélite. Bloquéelo con el candado para toda la sesión.</p>`,
  },
  manipulador: {
    title: 'Manipulador de CW (memorias F1–F8)',
    body: `<p>En <b>Configuración → CW</b> elija cómo sale el CW:</p>
<ul><li><b>WinKeyer</b> (K1EL) en un puerto COM propio.</li>
<li><b>Línea DTR/RTS de otro puerto COM</b> — FT-710/FTDX10/FT-991: puerto <i>Standard COM</i> y menú <b>PC KEYING</b> en DTR o RTS.</li>
<li><b>Por la radio (CAT)</b> — Kenwood/Elecraft, Icom y Hamlib rigctld (el manipulador de la radio toca el texto). Yaesu no acepta texto libre por el CAT.</li>
<li><b>Línea DTR/RTS del puerto del CAT</b> — cuando el cable del CAT también manipula (FT-897 con interfaz).</li></ul>
<p>La barra de CW aparece encima de las pestañas de abajo: ${k('Ctrl')}+${k('F1')}…${k('F8')} envían las memorias, ${k('Esc')} detiene el CW, ${k('Ctrl')}+${k('PgUp')}/${k('PgDn')} cambia la velocidad. Macros: {MYCALL} {CALL} {RST} {NAME} {MYNAME} {MYQTH} {MYGRID} {NR} y {LOG} (guarda el QSO cuando termina de enviar). Prosignos entre &lt; &gt;: &lt;SK&gt; &lt;AR&gt; &lt;BK&gt;.</p>`,
  },
  cluster: {
    title: 'DX Cluster y mapa de banda',
    body: `<p>En <b>Configuración → DX Cluster</b> elija un nodo de la lista (o escriba dirección y puerto). El login es su indicativo.</p>
<p>Los spots aparecen en colores según su log: <b>país nuevo</b>, <b>banda nueva</b>, <b>modo nuevo</b> o ya confirmado. Haga clic en un spot para poner el indicativo, la banda y el modo en el QSO; con CAT, la radio va a la frecuencia y cambia el modo (SSB pasa a LSB por debajo de 10 MHz y a USB por encima; CW pasa a CW; FT8, FT4, RTTY y otros digitales pasan a DATA-U). Puede desactivar el cambio de modo en <b>Configuración → Radio</b>.</p>
<p><b>Filtros:</b> el botón <b>Filtros</b> oculta CW, fonía o digital, quita el FT8/FT4, oculta a quien ya está en su log en esa banda y en ese tipo de modo, busca por parte del indicativo (o con * y ?) y muestra solo los spots de una <b>dirección</b>, 30° a cada lado. Con el rotor conectado, elija <i>Hacia donde apunta la antena</i>. La dirección es la del país del spot y necesita el grid de la estación. Los filtros valen para la lista y para la regla de la banda; las alertas siguen viendo todo.</p>
<p><b>Mapas de banda:</b> la pestaña <b>Mapas de banda</b> muestra hasta 6 bandas lado a lado, para ver de una vez cuál se abrió. Haga clic en las bandas de arriba para añadirlas o quitarlas; <i>Solo los que necesito</i> deja solo lo que falta en su log, y <i>Sin FT8/FT4</i> (viene marcado) quita el digital, que está todo en la misma frecuencia. Al hacer clic en un spot la radio va a esa banda. Los Filtros del panel del cluster no se aplican aquí.</p>
<p><b>Super Cluster:</b> en la misma pantalla marque otras fuentes (por ejemplo la <b>RBN</b>) para conectarlas a la vez. El mismo spot de dos fuentes queda en uno solo, y la fuente aparece en una etiqueta. Como la RBN envía muchos spots, deje marcado <i>guardar solo los spots que interesan</i>.</p>
<p><b>Alertas:</b> en <b>Configuración → Alertas</b> están las reglas (país nuevo, banda/modo nuevo, indicativos vigilados con * y ?, palabras en el comentario del spot, bandas y modos). Para recibir aviso de toda actividad IOTA o POTA, cree una regla con las palabras <code>IOTA, POTA</code> y, en Vale, <b>Cualquiera</b>: cuenta la palabra entera, la coma separa y el * completa (<code>SA-*</code>). Para saber solo de lo que <b>falta</b>, use la regla <b>Referencia nueva</b> (viene apagada): lee la referencia IOTA, POTA, SOTA o WWFF del comentario y avisa si no está en su log. En el cluster, la referencia nueva aparece con fondo verde, y la trabajada sin confirmar, solo con el contorno. Al hacer clic en el spot, la referencia va al campo <b>Ref.</b> del QSO, al lado del grid, y así Papa Yankee Logger sabe que fue trabajada. Cuando un spot coincide, suena un pitido, Papa Yankee Logger parpadea en la barra de tareas y el spot entra en la lista 🔔 del panel del cluster. Cada regla puede enviar también a Telegram (token del bot e id del chat; hay un botón de prueba). En el <b>horario de silencio</b> las alertas no suenan, no parpadean y no van a Telegram: quedan solo en la lista.</p>`,
  },
  notas: {
    title: 'Bloc de notas',
    body: `<p><b>Utilidades → Bloc de notas</b> (${k('Alt')}+${k('N')}) abre una ventanita sobre la pantalla, sin bloquear el resto: anote pedazos de indicativos, frecuencias y citas. El texto se guarda solo. Arrástrela por el título; ${k('Esc')} la cierra.</p>
<p><b>+ Hora y frecuencia</b> escribe la hora UTC, la frecuencia y el modo de ahora. Los indicativos que anote se vuelven botones debajo del texto: haga clic para llevarlos al QSO.</p>`,
  },
  agenda: {
    title: 'Agenda de expediciones',
    body: `<p><b>Utilidades → Agenda de expediciones</b> muestra quién está de expedición ahora y quién va a llegar, con las fechas, el indicativo, la vía de QSL y lo que cada una <b>vale para su log</b>: país nuevo o país que falta confirmar.</p>
<p>Haga clic en la <b>campana</b> para que Papa Yankee Logger avise, con sonido, cuando aparezca en el cluster. Si Telegram está configurado en las alertas, el aviso va también allí. Después de trabajar la estación en una banda y un tipo de modo, no avisa más ahí. El cluster tiene que estar conectado. <b>Avisar todas las que faltan</b> enciende la campana de todas las que valen país nuevo o falta confirmar, de una vez. Las que entren después en la lista no se encienden solas.</p>
<p><b>+ Incluir a mano</b> pone en la agenda una expedición que no está en la lista, ya con la campana encendida.</p>
<p>Si ya está en el cluster, la frecuencia aparece al lado del indicativo: haga clic para sintonizar. Cuando la lista solo trae el prefijo (VK9, por ejemplo), la campana queda apagada hasta que se anuncie el indicativo.</p>
<p>La lista es <b>Announced DX Operations</b>, de Bill Feidt, NG3K (ng3k.com). Papa Yankee Logger la baja cuando usted abre la ventana, como máximo cada 12 horas.</p>`,
  },
  farois: {
    title: 'Balizas NCDXF',
    body: `<p><b>Utilidades → Balizas NCDXF</b> muestra cuál de las 18 balizas está transmitiendo ahora en 20, 17, 15, 12 y 10 m, con rumbo y distancia. Haga clic en la banda para llevar la radio hasta ella en CW y escuche: si oye la baliza, la banda está abierta hacia allí.</p>
<p>Cada baliza queda 10 segundos en cada banda y vuelve cada 3 minutos. Envía el indicativo y cuatro rayas, con 100 W, 10 W, 1 W y 0,1 W: cuántas rayas oye dice cómo está el camino. La tabla cuenta cuánto falta para que cada una entre en cada banda.</p>
<p>El <b>reloj de la PC</b> tiene que estar bien, si no el nombre mostrado es el de otra baliza. Algunas pasan un tiempo fuera del aire.</p>`,
  },
  memorias: {
    title: 'Memorias de frecuencia',
    body: `<p><b>Utilidades → Memorias de frecuencia</b> guarda las frecuencias de sus ruedas, balizas y redes, en carpetas. El botón <b>Frecuencia actual</b> toma la de la radio.</p>
<p>Haga clic en una memoria: la radio va a la frecuencia y cambia el modo, y la banda, la frecuencia y el modo entran en el QSO. El indicativo que ya había escrito queda. Sin CAT, solo cambia el QSO. Una frecuencia fuera de las bandas de radioaficionado solo cambia la radio.</p>`,
  },
  qrz: {
    title: 'Consulta en QRZ.com / HamQTH',
    body: `<p>En <b>Configuración → QRZ / HamQTH</b> indique el usuario y la contraseña. QRZ.com necesita una suscripción XML para traer todos los datos; HamQTH es gratis.</p>
<p>La ficha (foto, nombre, dirección, grid, distancia, rumbo, zonas, LoTW/eQSL, QSL vía) aparece al escribir el indicativo y se ajusta al tamaño del panel.</p>`,
  },
  lotw: {
    title: 'LoTW, eQSL, ClubLog, QRZ, Wavelog y envío automático',
    body: `<p>En <b>QSL Manager → LoTW · eQSL · ClubLog · QRZ</b>:</p>
<ul><li><b>LoTW</b>: el envío usa el <b>TQSL</b> instalado, con su certificado y el Station Location. La contraseña que pide es la del <i>sitio</i> de LoTW, para descargar las confirmaciones. Solo queda marcado como enviado el QSO que TQSL aceptó; los rechazados aparecen en Actividad, con el motivo. <b>Reenviar sin confirmación</b> envía de nuevo los marcados como enviados que no confirmaron: TQSL separa los que LoTW ya tiene. La primera búsqueda puede tardar algunos minutos (el sitio arma el archivo en el momento); se puede cancelar.</li>
<li><b>eQSL</b>: usuario y contraseña de eQSL.cc.</li>
<li><b>ClubLog</b>: el <b>token</b> personal (empieza con <code>cl_</code>), creado en el sitio de Club Log en Settings → API → Create token. Aparece una sola vez: cópielo en el momento. Hasta 500 QSOs van en lotes de 100; más que eso va en un archivo ADIF que Club Log procesa en su cola. Si Club Log rechaza el token o el indicativo, Papa Yankee Logger deja de enviar hasta que lo cambie; en el límite de pedidos, espera el tiempo que Club Log pida.</li>
<li><b>QRZ.com logbook</b>: la clave de API de su logbook (Settings del logbook en el sitio).</li>
<li><b>Wavelog / Cloudlog</b>: la dirección de su servidor, la clave de API (lectura y escritura) y el número de la estación (Station Locations).</li>
<li><b>Ham365</b> (antes HRDlog.net, misma cuenta y mismo log): indicativo y el código de envío que llega por correo electrónico.</li></ul>
<p>Cada uno tiene <b>Enviar</b> (solo lo que falta) y <b>Descargar confirmaciones</b>.</p>
<p>Después de descargar, se abre la ventana <b>Confirmaciones recibidas</b> con los QSOs que se confirmaron ahora. En LoTW y QRZ, cada línea muestra si trajo <b>país nuevo</b>, <b>banda nueva</b> o <b>modo nuevo</b> confirmado para el DXCC. Debajo quedan las confirmaciones que no encontraron QSO en el log. Un doble clic en una línea abre el QSO. ¿La cerró sin querer? El botón <b>Ver los últimos confirmados</b>, al lado de Actividad, la abre de nuevo.</p>
<p><b>Envío automático y agenda</b> (en el mismo lugar): marque <b>Al guardar</b> para enviar unos 20 segundos después de cada QSO (varios QSOs seguidos van juntos) y <b>En la agenda</b> para enviar lo pendiente cada 15 min… 24 h. También puede buscar las confirmaciones de LoTW, eQSL y QRZ de vez en cuando. El automático solo envía QSOs a partir de la fecha elegida (al activarlo, queda la fecha de hoy), para no enviar por su cuenta todo el log antiguo. Funciona con Papa Yankee Logger abierto; un servicio a la vez; el resultado aparece en Actividad.</p>`,
  },
  papel: {
    title: 'Tarjeta QSL de papel y etiquetas',
    body: `<p>En <b>QSL Manager → Tarjetas y etiquetas</b> elija los QSOs (por defecto, las tarjetas recibidas y no respondidas), la hoja de etiquetas o la tarjeta, y haga clic en <b>Imprimir / PDF</b>. Para PDF, elija la impresora <b>Microsoft Print to PDF</b>.</p>
<p>Después de imprimir, haga clic en <b>Marcar como tarjeta enviada</b>.</p>
<p><b>Diseñador de etiquetas</b>: <b>Hoja nueva…</b> crea una hoja con las medidas de la caja (columnas, filas, tamaño, márgenes y paso en mm). <b>Diseñador de tarjeta</b>: fuente, tamaños y posición de cada bloque; la vista previa lo muestra al momento.</p>
<p>¿Etiqueta desalineada? Imprima con <b>Dibujar el borde</b> en una hoja común y corrija con los ajustes → y ↓.</p>`,
  },
  diplomas: {
    title: 'Diplomas e informe',
    body: `<p>La pestaña <b>Diplomas</b> muestra DXCC, DXCC Satélite (los QSOs por satélite cuentan solo en él), WAZ, WAS, WAC, WPX, IOTA, POTA, SOTA, WWFF, USA-CA (condados de EE. UU.) y VUCC por banda: <b>W</b> = trabajado, <b>C</b> = confirmado. Elija qué vale como confirmación (LoTW, tarjeta, eQSL; en POTA/SOTA/WWFF basta el QSO, porque vale el log del activador).</p>
<p><b>POTA, SOTA y WWFF</b>: la referencia viene de los campos POTA_REF, SOTA_REF y WWFF_REF (o SIG + SIG_INFO); un parque doble ("US-0001,US-0002") cuenta los dos. El botón <b>Descargar lista</b> trae la lista oficial (pota.app, sota.org.uk, wwff.co) con los nombres y los que faltan; queda guardada en la computadora. Sin la lista aparecen solo los trabajados.</p>
<p><b>IOTA</b>: el grupo viene del campo IOTA del QSO (ej.: SA-016). La lista oficial de iota-world.org, con el mismo botón, trae el nombre de cada grupo y los que faltan.</p>
<p><b>VUCC</b>: grids de 4 caracteres en 6 m y más arriba, con la columna <b>SAT</b> para satélite (PROP_MODE = SAT). La meta es por banda (100 en 6 m, 2 m y satélite; 50 en 1,25 m y 70 cm…), como pide la ARRL. <b>Mapa de grids</b> pinta los cuadros en el mapa (azul trabajado, verde confirmado); también puede ver HF o una sola banda. La rueda del ratón acerca, un doble clic vuelve a su región.</p>
<p><b>Diplomas propios</b>: el <b>＋</b> después de las pestañas crea un diploma (de la LABRE, de un club, de un estado…): elija el campo del QSO que cuenta (STATE, CNTY, SIG_INFO, indicativo, grid, comentario u otro campo ADIF), cómo compara (igual, empieza con, contiene), filtros (SIG, país, fecha) y pegue la lista "CÓDIGO;Nombre". Hay modelos listos (Estados de Brasil, Áreas de prefijo de Brasil). <b>Exportar</b> guarda un .json para enviarlo a otros colegas, que lo abren con el <b>＋</b>.</p>
<p><b>Utilidades → Informe de diplomas</b> lista, para cada ítem, el QSO que lo comprueba (con preferencia por LoTW), por banda y modo, para imprimir en PDF o guardar en CSV (se abre en Excel).</p>`,
  },
  qsomgr: {
    title: 'Gestor de QSOs',
    body: `<p>Filtre por indicativo (acepta <code>*</code>: <code>PY2*</code>), período, banda, modo, país, confirmación, repetidos o QSOs sin país/grid/nombre. Las acciones valen para los elegidos (todos los del filtro, si no desmarca ninguno):</p>
<ul><li><b>Aplicar</b>: cambia un campo en todos (operador, mi grid, potencia, QSL vía, concurso…). Vacío borra el campo.</li>
<li><b>Recalcular país</b>: rehace país, continente y zonas con la base de países.</li>
<li><b>Completar por la ficha</b>: consulta cada indicativo en QRZ.com/HamQTH (una vez por indicativo, sin prisa) y completa solo lo que está <b>vacío</b>: nombre, QTH, grid, estado, condado de EE. UU. (CNTY), QSL vía e IOTA. Bueno para que los QSOs importados cuenten en el WAS, USA-CA y VUCC. Se puede detener a la mitad; lo ya completado queda guardado.</li>
<li><b>Exportar ADIF</b> solo de los elegidos.</li>
<li><b>Borrar</b>: pide confirmación y antes hace una copia de seguridad.</li></ul>
<p>En <b>Confirmación</b> están también "el DX usa LoTW (esperar)" y "el DX no usa LoTW (enviar tarjeta)", después de descargar la lista de LoTW en el QSL Manager.</p>
<p><b>Envío a los servicios</b>: en <b>Campo</b>, elija <b>Envío a LoTW</b>, <b>eQSL</b>, <b>QRZ.com</b> o <b>ClubLog</b> y el valor <b>Por enviar</b>, <b>Enviada</b> o <b>No enviar</b>. Use <b>No enviar</b> en el contacto que el servicio rechaza: sigue en el log y sale de la cola.</p>`,
  },
  estatisticas: {
    title: 'Estadísticas en gráficos',
    body: `<p><b>Utilidades → Estadísticas en gráficos</b> muestra el log en números y barras: QSOs, indicativos diferentes, países, días con QSO y el mejor día; QSOs por año (o por mes, al elegir un año o los últimos 12 meses), por banda, por hora UTC, por modo (y fonía/CW/digital), por continente y los 20 países con más QSOs.</p>
<p>Pase el ratón sobre una barra para ver el número y el porcentaje. <b>Ver como tabla</b> cambia los gráficos por tablas.</p>`,
  },
  preferencias: {
    title: 'Preferencias, transverter y PTT por teclado',
    body: `<p><b>Configuración → Preferencias</b>:</p>
<ul><li><b>Bandas y modos preferidos</b>: marque solo los que usa y las listas del QSO quedan cortas. Ninguno marcado = todos. Lo que venga de la radio o de un spot aparece siempre. También puede mostrar en el DX Cluster solo las bandas preferidas.</li>
<li><b>Borrar al girar el VFO</b>: con la radio conectada por CAT, si el indicativo escrito y no guardado queda atrás (la radio se movió más que el límite, 10 kHz por defecto), el QSO se borra solo. El spot elegido y WSJT-X no cuentan.</li>
<li><b>PTT por teclado</b>: elija una tecla (ej.: <code>\\</code>, Pause, F12). Mantenerla pulsada transmite; o marque la opción de pulsar una vez y otra para detener. Usa la misma línea de los mensajes de voz (CAT, DTR o RTS). Un <b>TX</b> rojo aparece arriba; haga clic en él para detener. Corta solo a los 3 minutos o si Papa Yankee Logger pierde el foco.</li></ul>
<p><b>Transverter</b>: en Configuración → Radio, en la radio, complete <b>sumar a la frecuencia de la radio (kHz)</b>. Ej.: 2 m con la radio en 10 m = 116000. El log guarda 144 MHz y, al hacer clic en un spot de 144 MHz, la radio va a 28 MHz.</p>
<p><b>Grid por el mapa</b>: en Configuración → Estación, botón <b>Mapa…</b> al lado del grid. Acerque con la rueda del ratón y haga clic en su lugar.</p>
<p><b>Google Earth</b>: Utilidades → Exportar a Google Earth (KML) guarda un mapa con cada estación del log (verde = confirmada, azul = solo trabajada) y la línea hasta ella, desde el grid donde hizo el QSO (casa, portátil, POTA).</p>`,
  },
  manutencao: {
    title: 'Mantenimiento y listas',
    body: `<p><b>Utilidades → Mantenimiento y listas</b> reúne en un lugar lo que se actualiza por internet y el cuidado del log.</p>
<ul><li><b>Listas de internet</b>: Big CTY (países y zonas), usuarios de LoTW, POTA, SOTA, WWFF, IOTA y datos solares, con la cantidad y la fecha de la última actualización. <b>Actualizar todo</b> descarga una a la vez.</li>
<li><b>Verificar y compactar la base de datos</b>: hace una copia de seguridad, comprueba si el archivo del log está íntegro (integrity check de SQLite) y, si lo está, lo compacta y optimiza. Si encuentra un defecto, no toca nada y avisa.</li>
<li><b>Vaciar la caché de consultas</b>: olvida las fichas de QRZ.com/HamQTH ya consultadas, para traer datos nuevos.</li>
<li><b>Recalcular país</b> y <b>Revisar el log</b> abren las herramientas de siempre.</li></ul>
<p>Las estadísticas y los diplomas no necesitan reconstruirse: se calculan en el momento, a partir del log.</p>`,
  },
  falta: {
    title: 'Lo que falta (DXCC)',
    body: `<p>En la pantalla clásica, la pestaña <b>Lo que falta</b> (también en <b>Utilidades → Lo que falta</b>) lista las entidades del DXCC que usted todavía <b>no trabajó</b> o que trabajó <b>sin confirmación</b> (LoTW o papel), en general o en una banda, con filtro de continente.</p>
<p>Arriba, <b>En el cluster ahora</b> muestra quién estuvo en el aire en los últimos 30 minutos y vale <b>país nuevo</b> (rojo) o <b>banda nueva</b> (amarillo); haga clic para tomar el spot. En la tabla, cada entidad trae distancia y rumbo, la probabilidad <b>ahora</b> en la mejor banda, la <b>mejor banda y las horas UTC</b> (la banda más alta que abre al menos 2 horas) y su spot más reciente en el cluster.</p>
<p>Haga clic en una línea para ver la previsión hora a hora hasta esa entidad. La previsión es simplificada (por el SFI y el K del día), no es VOACAP.</p>`,
  },
  conferir: {
    title: 'Revisar el log (repetidos y errores)',
    body: `<p><b>Utilidades → Revisar el log</b> busca: <b>repetidos</b> (mismo indicativo, banda y modo con pocos minutos de diferencia; queda el más confirmado de cada grupo, el botón borra los otros y, en la duda, no borra), <b>frecuencia fuera de la banda</b> (un botón corrige la banda por la frecuencia), <b>fecha en el futuro</b> o imposible, <b>indicativo extraño</b>, <b>grid inválido</b>, <b>fin antes del inicio</b> y <b>sin país</b> (un botón lo recalcula). Cada línea tiene Editar y Borrar. Lo que se borra va a la papelera, con copia de seguridad antes.</p>`,
  },
  lotwatividade: {
    title: 'Quién usa LoTW',
    body: `<p>En <b>QSL Manager → Resumen</b>, <b>Descargar la lista de la ARRL</b> trae la fecha del último envío de cada indicativo a LoTW (cerca de 240 mil). Después la lista se actualiza sola cada 7 días.</p>
<p>Con la lista descargada, una <b>L</b> verde aparece en el cluster, en el mapa de banda y en las Alertas FT8 junto a quien envió el log en los últimos 3 meses (amarilla: de 3 a 12 meses).</p>
<p>La ficha del indicativo muestra un sello: <b>verde</b> = envió en los últimos 3 meses (vale la pena esperar la confirmación), <b>amarillo</b> = 3 a 12 meses, <b>rojo</b> = parado hace más de 1 año, <b>gris</b> = no usa LoTW (envíe tarjeta o eQSL). El resumen cuenta cuántos QSOs sin confirmar hay en cada caso.</p>`,
  },
  lazylog: {
    title: 'LazyLog (log de papel)',
    body: `<p>Una línea por QSO. Banda, modo, frecuencia, fecha y hora valen hasta que cambien:</p>
<pre>date 2026-12-08
40m cw
1305 py2abc 579 559 @Juan #GG66 &lt;buena charla&gt;
07 pu8xyz          (solo los minutos: 13:07)
7.074 ft8 1320 lu1aaa -10 -12
day +              (día siguiente)</pre>
<p>Después del indicativo: RST enviado y recibido. <code>@nombre</code>, <code>#grid</code>, <code>&lt;comentario&gt;</code>. La tabla de la derecha muestra cómo va a quedar y señala las líneas con error; no se guarda nada hasta hacer clic en <b>Guardar</b>.</p>`,
  },
  logprint: {
    title: 'Imprimir el logbook',
    body: `<p>Elija el período, la banda o un indicativo, el papel (A4 horizontal muestra nombre, QTH y observaciones) y haga clic en <b>Imprimir / PDF</b>. La columna QSL muestra <b>Q</b> = tarjeta, <b>L</b> = LoTW, <b>E</b> = eQSL.</p>`,
  },
  net: {
    title: 'Control de rueda (NET)',
    body: `<p>Dé un nombre a la rueda, frecuencia y modo. Escriba el indicativo de quien entra y pulse ${k('Enter')}: el nombre y el QTH vienen del log o de QRZ.</p>
<p><b>Siguiente ▶</b> pasa la palabra al siguiente de la fila. El orden cambia con ▲▼. Al final, <b>Guardar en el log</b> crea un QSO para cada participante. No se pierde nada si cierra el programa a la mitad.</p>`,
  },
  web: {
    title: 'Generar página web',
    body: `<p>Genera un <code>index.html</code> único con sus números, QSOs por banda y modo, los últimos QSOs y la búsqueda <b>"¿Hicimos QSO?"</b>. Suba el archivo a su sitio por el panel del alojamiento o por FTP.</p>`,
  },
  cw: {
    title: 'Entrenador de CW',
    body: `<p><b>Método Koch</b>: empiece con 2 letras a la velocidad final (ej. 20 PPM) y más espacio entre letras (efectiva 10–12 PPM). ¿Acertó el 90 %? Pase a la próxima lección.</p>
<p>También puede entrenar con <b>indicativos</b> (incluso los de su log), <b>fragmentos de QSO/concurso</b> y <b>texto libre</b>. ${k('▶ Tocar nuevo')}, escriba lo que oiga y haga clic en <b>Corregir</b>.</p>`,
  },
  relogio: {
    title: 'Reloj UTC',
    body: `<p>Abre una ventanita con la hora UTC en grande, siempre por encima de las otras ventanas. Puede arrastrarla a una esquina de la pantalla y cambiarle el tamaño.</p>`,
  },
  faq: {
    title: 'Preguntas frecuentes',
    body: `<p><b>La radio no responde.</b> Revise el puerto COM (Yaesu USB: Enhanced), que la velocidad sea la misma del menú de la radio y que ningún otro programa tenga el puerto abierto.</p>
<p><b>La frecuencia aparece, pero el cluster no cambia la radio.</b> Algunas radios piden CAT TOT/RTS en el menú; deje RTS activado en las Yaesu.</p>
<p><b>LoTW no envía.</b> TQSL tiene que estar instalado, con el certificado y un Station Location. El nombre del lugar puede tener acento.</p>
<p><b>País equivocado en un QSO antiguo.</b> La base de países se actualiza sola una vez al mes; para actualizarla ahora, vaya a <b>Configuración → Base de países y versión</b>. Después use <b>Recalcular país</b> en el Gestor de QSOs.</p>
<p><b>Versión nueva.</b> Cuando sale una versión, aparece un aviso abajo y el botón <b>Actualizar ahora</b> la instala.</p>`,
  },
};
