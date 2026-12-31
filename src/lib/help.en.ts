/** Ajuda em inglês: mesmos ids, mesmas marcas HTML e mesmos nomes de botão da tela (ver help.ts e help.test.ts). */
import type { HelpText } from './help';

const k = (s: string) => `<kbd>${s}</kbd>`;

export const GROUPS_EN: Record<string, string> = {
  Começando: 'Getting started',
  Log: 'Log',
  'Rádio e programas': 'Radio and programs',
  'QSL e diplomas': 'QSL and awards',
  Utilitários: 'Utilities',
  Dúvidas: 'Questions',
};

export const HELP_EN: Record<string, HelpText> = {
  inicio: {
    title: 'First steps',
    body: `<p>The first time you run it, the wizard asks for your <b>callsign</b> and <b>grid</b> (locator). You can then set up the radio, the DX Cluster and the QRZ.com lookup. All of that is optional and can be done later in <b>Settings</b> (the gear at the top).</p>
<ol><li>Import your old log with <b>Import log</b> (the down arrow at the top). Duplicate QSOs are skipped.</li>
<li>Set up the radio in <b>Settings → Radio</b> so that frequency and mode fill in by themselves.</li>
<li>Type a callsign and press ${k('Enter')} to log the QSO.</li></ol>
<p>The log is kept in the <code>zululog.db</code> file and is copied every day to <code>Documents\\Papa Yankee Logger\\backup</code>.</p>`,
  },
  telas: {
    title: 'Classic screen and modern screen',
    body: `<p>The <b>classic screen</b> has the radio display at the top, QSO entry on the left, the statistics panels on the right (${k('F1')}–${k('F5')}) and the bottom tabs (${k('F6')}–${k('F12')}).</p>
<p>The <b>modern screen</b> is simpler: QSO entry, callsign card, cluster, and the log below. Switch with the window icon at the top (classic) or the <b>Classic screen</b> button (modern).</p>
<p><b>Appearance:</b> the half-circle button at the top of the classic screen changes the colours: <b>Classic</b>, <b>Spectrum</b>, <b>Day</b> (light, for a sunny room) and <b>DX Night</b> (warm and dark, for late nights). You can also choose it in <b>Settings → Station</b>. The radio display stays black in all of them.</p>`,
  },
  atalhos: {
    title: 'Keyboard shortcuts',
    body: `<table>
<tr><td>${k('Enter')}</td><td>logs the QSO</td></tr>
<tr><td>${k('Esc')}</td><td>clears the QSO being typed / closes windows</td></tr>
<tr><td>${k('F1')}–${k('F5')}</td><td>top panels (Stats, Info, Awards, My station, Extended)</td></tr>
<tr><td>${k('F6')}–${k('F12')}</td><td>bottom tabs (Main, Recent, Cluster, Propagation, Worked before, Weather, FT8 Alerts)</td></tr>
<tr><td>${k('Alt')}+${k('G')}</td><td>puts the QSO on hold; with an empty entry, brings the last one back</td></tr>
<tr><td>${k('Ctrl')}+${k('R')}</td><td>turns the rotator to the callsign's short path</td></tr>
<tr><td>${k('Ctrl')}+${k('Shift')}+${k('R')}</td><td>long path</td></tr>
<tr><td>${k('Ctrl')}+${k('F1')}…${k('F8')}</td><td>CW memories (Esc stops; Ctrl+PgUp/PgDn changes the speed)</td></tr>
<tr><td>${k('Alt')}+${k('N')}</td><td>opens or closes the notepad</td></tr>
<tr><td>${k('Alt')}+${k('H')}</td><td>this help</td></tr></table>`,
  },
  qso: {
    title: 'Entering and logging a QSO',
    body: `<p>Type the callsign: Papa Yankee Logger shows the country, the zones, the bearing and whether it is a <b>new country</b>, <b>new band</b> or <b>new mode</b>. With QRZ.com/HamQTH enabled, name, QTH and grid fill in by themselves.</p>
<p>Date and time left blank = <b>now (UTC)</b>. To enter an old QSO, fill in the date (YYYY-MM-DD) and time (HHMM).</p>
<p>With the radio connected through CAT, band, frequency and mode follow the radio. Without a radio, choose them by hand.</p>
<p>To correct a QSO, double-click it in the list. With <b>Columns</b>, at the top of the list, you choose what the log shows and in which order. While you type the callsign, <b>similar</b> ones from your log (✓) or from the cluster appear: click to use one.</p>
<p><b>Padlock</b> 🔒 next to a field: the value stays for the next QSO (e.g. the comment "POTA"), and locked Band/Mode/Freq do not follow the radio. Empty <b>End</b> = the time you log it. <b>RX Freq</b> = receive frequency (split and satellite; in split it fills in by itself). The <b>Compact</b> button leaves only the essentials.</p>
<p><b>Hold</b>: did another station call in the middle of a QSO? <b>Hold</b> (${k('Alt')}+${k('G')}) keeps what you have typed, with the start time, and clears the entry. Click the stored callsign to go back; whatever is being typed takes its place. It holds up to 6, and they are gone when you close the program.</p>`,
  },
  adif: {
    title: 'Importing and exporting ADIF',
    body: `<p><b>Import log</b> merges the file into your log without duplicates (same callsign, date/time to the minute, band and mode). Confirmations in the file (LoTW, eQSL, card) are kept.</p>
<p>It accepts <b>ADIF</b>, <b>CSV</b> (an Excel spreadsheet: the first row names the columns, such as Call, Date, Time, Frequency or Band, Mode, RST, Name, in Portuguese or English, separated by commas or semicolons; dates like 10/12/2026 or 2026-12-10; times in UTC, or with the offset attached, like 19:00-03:00, which Papa Yankee Logger converts to UTC) and <b>Cabrillo</b> (contest log: the exchange goes to STX/SRX and the contest name to CONTEST_ID). Columns that Papa Yankee Logger does not recognize are reported at the end.</p>
<p><b>Export ADIF</b> writes the whole log. To export only part of it, open <b>Utilities → QSO Manager</b>, filter, and click <b>Export ADIF</b>.</p>`,
  },
  backup: {
    title: 'Backup, trash and history',
    body: `<p>Every day, when it opens, Papa Yankee Logger copies the database to <code>Documents\\Papa Yankee Logger\\backup</code> (it keeps the 10 newest). <b>Settings → Database</b> has a button to make a copy right now.</p>
<p><b>Cloud backup</b>: if the PC has OneDrive, Google Drive for desktop or Dropbox, the tab shows the <b>☁ Use OneDrive</b> button (or Google Drive/Dropbox). One click creates the <code>Papa Yankee Logger\\backup</code> folder there and makes a backup; from then on every backup also goes to the cloud, uploaded by the cloud program itself.</p>
<p><b>Extra copy</b>: you can also pick a Google Drive, OneDrive or USB stick folder yourself, and every backup goes there too. If the PC's disk fails, the log is still safe. If the folder is not available (USB stick unplugged), the normal backup is still made and a warning appears.</p>
<p><b>Trash</b>: a deleted QSO does not vanish. It goes to the trash, on the same tab, and stays there for 365 days, with a <b>Restore</b> button. A backup is also made before deleting QSOs in bulk (QSO Manager); if it fails, nothing is deleted.</p>
<p><b>History</b>: each change to a QSO keeps the way it was before. In the <b>Edit QSO</b> window, the <b>History</b> button shows what changed and <b>Go back to this</b> puts the old version in the form (it is written when you click Save). Automatic confirmations from LoTW/eQSL/ClubLog/QRZ are not part of the history.</p>
<p>To go back to a whole backup, use <b>Restore this one</b> in the backup list (or <b>Restore a backup…</b> to pick the file). The current log is not deleted: it is kept in the same folder under another name. Do not copy the file over it by hand.</p>`,
  },
  atualizar: {
    title: 'Updating Papa Yankee Logger',
    body: `<p>Once a day Papa Yankee Logger looks for a new version. When there is one, the footer shows <b>Version X available</b> with the <b>Update now</b> button (also in <b>Settings → Country data &amp; version</b> or in the <b>ⓘ About</b> window).</p>
<p>When you click it, Papa Yankee Logger backs up the log, downloads the new version, checks Papa Yankee Logger's digital signature (a tampered file is refused) and installs it. The program closes and opens again, already updated. The log is not touched.</p>
<p><b>Not now</b> hides the notice for that version; <b>Check for updates</b> shows it again.</p>`,
  },
  perfis: {
    title: 'Station profiles and another log file',
    body: `<p><b>Profiles</b>: in <b>Settings → Station</b>, <b>+ New profile</b> copies the current station; give it a name (Home, Portable, POTA, another callsign) and change whatever is different: callsign, grid, location, equipment, POTA/SOTA/IOTA. With more than one profile, a selector appears in the top bar to switch with one click. Each profile remembers the TQSL <b>Station Location</b> used for LoTW; in a new profile, choose its location in the QSL Manager before uploading. New QSOs carry the active profile's data; the ones already logged do not change. Fill in <b>Station owner</b> only when the station belongs to someone else or to a club; <b>Special activity</b> is for anything without a field of its own, unlike IOTA, SOTA, POTA and WWFF. The IARU region comes from the country.</p>
<p><b>Another log file</b>: in <b>Settings → Database</b>, <b>New log…</b> creates a separate file (expedition, contest, another callsign) and <b>Open another log…</b> opens an existing one. Papa Yankee Logger reloads with it; the name appears in the footer, and its backup goes to a subfolder of its own (the log name plus a code made from the path, so that two logs with the same name do not get mixed up). <b>Back to the main log</b> returns to <code>zululog.db</code>. A database from another program (such as Log4OM's) is not opened: export an ADIF there and import it here.</p>`,
  },
  radio: {
    title: 'Connecting the radio (CAT)',
    body: `<p>In <b>Settings → Radio</b>, pick the model from the list (grouped by manufacturer): protocol, speed and CI-V address come filled in. Choose the <b>COM port</b> and click <b>Test connection</b>.</p>
<ul><li><b>Yaesu with USB</b> (FT-710, FT-991, FTDX10/101, FT-891…): use the <b>Enhanced COM</b> port; the Standard COM is for PTT.</li>
<li><b>FT-817/857/897</b>: cable in the CAT/LINEAR jack, 8 data bits and 2 stop bits.</li>
<li><b>Icom and Xiegu</b>: check the CI-V address in the radio's menu.</li>
<li><b>Flex</b>: create a port in SmartSDR CAT and choose its paired port here.</li>
<li>Radio not on the list: use <b>Hamlib (rigctld)</b>.</li></ul>
<p>With <b>split</b> on at the radio, a second display (TX, in red) shows the transmit frequency.</p>
<p>A COM port can only be used by one program at a time. With WSJT-X open and CAT not answering, Papa Yankee Logger <b>follows the WSJT-X frequency by itself</b> and stops trying to open the port; when WSJT-X closes, it goes back to CAT in about 10 seconds. For that, turn on UDP in WSJT-X (WSJT-X tab).</p>
<p>If Papa Yankee Logger already had the radio when you opened WSJT-X, click <b>Release CAT for WSJT-X</b> in the footer and then Retry in WSJT-X. While the frequency comes from WSJT-X, clicking a spot does not tune the radio.</p>
<p><b>Sharing the radio</b> avoids that swap: check <b>Share the radio with WSJT-X and other programs</b> and save. Papa Yankee Logger keeps the COM port and WSJT-X uses the radio through it, both at the same time. In WSJT-X or JTDX, under <b>Settings → Radio</b>:</p>
<ul><li><b>Rig</b>: Hamlib NET rigctl · <b>Network Server</b>: <code>127.0.0.1:4532</code></li>
<li><b>PTT Method</b>: CAT · <b>Mode</b>: Data/Pkt · <b>Split Operation</b>: Fake It</li></ul>
<p>Click <b>Test CAT</b>: it must turn green. Open Papa Yankee Logger before WSJT-X; if you close Papa Yankee Logger, WSJT-X loses the radio. The footer shows <b>Shared radio</b> and how many programs are connected. The WSJT-X "Rig" split does not work this way, and with the radio in split it reports an error: turn split off on the radio. Only programs on this computer can connect.</p>
<p><b>Radio panel (FT-710)</b>: with the radio connected, a bar shows power, filter width, NB, DNR, DNF (removes whistles), attenuator, IPO/AMP, AGC and the tuner (ATU). Change it on the radio and the screen follows, and the other way round. With <b>＋</b> you create your own buttons: set the radio the way you want, give it a name and choose what the button stores.</p>
<p>No button on the panel makes the radio transmit: ATU only turns on and off, and tuning is still done at the radio. While transmitting, the panel changes nothing. If you use an amplifier you can limit the <b>Maximum power from the panel (W)</b> in <b>Settings → Radio</b>, where you also show or hide the bar.</p>
<p><b>Meters</b> (the button on the same bar shows and hides them): <b>S</b> on receive; <b>PO</b> (power, the peak of the last second), <b>SWR</b> and <b>ALC</b> on transmit, whoever transmits: microphone, key or WSJT-X. On receive those three are dimmed, with the last reading. The <b>SWR alarm</b> sounds and warns on screen when the SWR reaches the chosen value for half a second; it only warns, it does not stop the transmission, and it only works with the meters showing. The numbers are approximate, like the radio's own meter.</p>
<p>If you only use WSJT-X, you can choose the radio <b>From WSJT-X / JTDX frequency</b>.</p>`,
  },
  wsjtx: {
    title: 'WSJT-X / JTDX and FT8 Alerts',
    body: `<p>In WSJT-X: <b>Settings → Reporting → UDP Server</b> = <code>127.0.0.1</code>, port <code>2237</code>, and check <b>Accept UDP requests</b>. In Papa Yankee Logger, turn it on in <b>Settings → WSJT-X</b>.</p>
<p>With <b>Automatically save each QSO</b> checked, every QSO that WSJT-X logs goes into Papa Yankee Logger (with name and QTH from QRZ, if enabled).</p>
<p>The <b>FT8 Alerts</b> tab (${k('F12')}) shows the decoded stations in color: new country, new band, new grid, already worked. Clicking a row answers that station in WSJT-X. In the options (the gear) you can <b>hide</b> your own country or whole continents: they leave the list, make no sound and are not painted in WSJT-X. A new country and anyone calling you always show.</p>
<p>Also using JTAlert or GridTracker? Set <code>224.0.0.1</code> (multicast) on both sides.</p>
<p>For safety, Papa Yankee Logger only accepts data from this PC. If WSJT-X runs on another computer on the network, check <b>Also accept from another computer on the network</b> in <b>Settings → WSJT-X</b> (for N1MM, FLDigi and JS8Call the option is under <b>Programs</b>).</p>`,
  },
  rotor: {
    title: 'Antenna rotator',
    body: `<p>In <b>Settings → Rotator</b>: GS-232 (Yaesu), SPID Rot2Prog/MD, rotctld (Hamlib) or PstRotator. The azimuth appears at the top; click it to open the compass.</p>
<p>${k('Ctrl')}+${k('R')} turns to the short path of the typed callsign; ${k('Ctrl')}+${k('Shift')}+${k('R')} to the long path. On the azimuthal map, click a point to turn the antenna.</p>
<p><b>Satellite</b>: check <i>The rotor also has elevation</i> for an az/el rotator (the elevation appears on the compass). With <i>Let Gpredict point the antenna</i> checked, Papa Yankee Logger opens a rotctld server (port 4535): in Gpredict, add a rotator at localhost and that port, type AZ/EL. Papa Yankee Logger passes it on to the real rotator; Gpredict still handles the radio's Doppler.</p>
<p><b>Ready-made directions</b>: the compass has buttons such as Europe and Japan, worked out from your grid. In <b>Settings → Rotor</b> you can change the list, set a <b>park position</b> and enter the <b>indicator correction</b>, in degrees, when it does not match the true heading.</p>`,
  },
  programas: {
    title: 'N1MM, FLDigi, JS8Call and other programs',
    body: `<p>In <b>Settings → Programs</b>:</p>
<p><b>Receive QSOs</b>: check <i>N1MM Logger+ and FLDigi</i> (UDP port 12060) and/or <i>JS8Call</i> (port 2242). In N1MM, under Config → Configure Ports → Broadcast Data, check Contact for 127.0.0.1:12060. In FLDigi, under Configure → Logging → N1MM, turn on UDP on the same port. In JS8Call, under Settings → Reporting, turn on the UDP Server API on 2242. Each QSO logged in those programs goes into Papa Yankee Logger right away, with name/QTH from QRZ; a duplicate QSO is not added again.</p>
<p><b>Follow FLDigi</b>: the callsign you click in FLDigi appears in Papa Yankee Logger's QSO. With no radio connected to Papa Yankee Logger, frequency and mode also come from FLDigi.</p>
<p><b>Forward QSOs</b>: each QSO logged in Papa Yankee Logger goes to another program (GridTracker, JTAlert…) in the WSJT-X format, through the chosen port (2238 by default).</p>
<p><b>Open programs together</b>: add WSJT-X, JS8Call, FLDigi, PstRotator… The checked ones open when Papa Yankee Logger opens; anything already open is not opened again.</p>`,
  },
  clubes: {
    title: 'Clubs, weather at your QTH and password',
    body: `<p><b>Clubs</b> (Settings → Clubs): add SKCC, CWops, FOC, FISTS, 10-10, LABRE or a club of your own and load the member list (a text/CSV file, or paste the callsigns). When you type a member's callsign, the club badge appears with the number. SKCC, FISTS and 10-10 have an ADIF field: the number goes along with the QSO (also for QSOs from WSJT-X, N1MM etc.).</p>
<p><b>Weather at your QTH</b>: on the <b>Weather (F11)</b> tab, below the DX weather, and in <b>My station (F4)</b>. It comes from open-meteo.com, using the station grid.</p>
<p><b>Password to open</b> (Settings → Database): Papa Yankee Logger asks for the password before opening the log, connecting the radio or uploading QSOs. When you create the password, write down the <b>recovery code</b> (XXXX-XXXX-XXXX): it opens Papa Yankee Logger if you forget the password. The password does not encrypt the log file. The passwords of the services (LoTW, eQSL, QRZ, Club Log…) are kept encrypted in the Windows Credential Manager, only in your account on this PC.</p>`,
  },
  voz: {
    title: 'Voice messages, spots and PSK Reporter',
    body: `<p><b>Voice messages</b> (Settings → Voice): record with the microphone or load a file (WAV, MP3…) into F1 to F8. In SSB, AM and FM, ${k('Ctrl')}+${k('F1')}…${k('F8')} play the message on the radio's sound card and key the PTT (through CAT, through the DTR/RTS line, or leaving it to the radio's VOX). ${k('Esc')} stops and releases the PTT. In CW the same keys still send CW.</p>
<p>On the radio, select the USB/ACC audio input for phone (IC-7300: DATA OFF MOD = USB; FT-991: SSB MOD SOURCE = REAR; TS-590: the USB audio on SEND menu).</p>
<p><b>Send spot</b>: in the DX Cluster panel (connected), the 📣 button opens with the callsign and frequency of the current QSO (or the last one logged) and a comment of up to 30 characters.</p>
<p><b>Who hears me</b> (Utilities → Who hears me): queries PSK Reporter and shows on the map and in the list the stations that heard your callsign, by band, with distance and SNR. The site asks for no more than one query every 5 minutes.</p>`,
  },
  previsao: {
    title: 'Propagation forecast and satellite in the QSO',
    body: `<p>On the <b>Propagation (F9)</b> tab, with a callsign typed in, the table shows UTC hour × band: strong green = likely, green = possible, yellow = difficult. Below it is the estimated MUF and, on the right, the best hours for each band. The outlined column is the current hour; the QSO's band is highlighted.</p>
<p><b>Forecast to a country</b>: with no callsign, type the country in the box <b>or pick a country…</b> (to the right of the title) and the table shows the forecast to it. The ✕ goes back to the typed callsign.</p>
<p>It is a simplified estimate made by Papa Yankee Logger itself from the day's solar flux and K index, the distance, and the Sun at each end of the path; it is not VOACAP. It helps you see which band to use and at what time.</p>
<p><b>Satellite in the QSO</b>: under <b>Propagation</b> choose the mode (SAT, EME, Es, Tropo…) and under <b>Satellite</b> the name (SO-50, RS-44, QO-100…) and the satellite mode (V/U, U/V…). That goes into the ADIF (PROP_MODE, SAT_NAME, SAT_MODE) and to LoTW, which counts it for the satellite award. Lock it with the padlock for the whole session.</p>`,
  },
  manipulador: {
    title: 'CW keyer (memories F1–F8)',
    body: `<p>In <b>Settings → CW</b> choose how the CW goes out:</p>
<ul><li><b>WinKeyer</b> (K1EL) on its own COM port.</li>
<li><b>DTR/RTS line of another COM port</b> — FT-710/FTDX10/FT-991: the <i>Standard COM</i> port and the <b>PC KEYING</b> menu set to DTR or RTS.</li>
<li><b>By the radio (CAT)</b> — Kenwood/Elecraft, Icom and Hamlib rigctld (the radio's own keyer plays the text). Yaesu does not accept free text through CAT.</li>
<li><b>DTR/RTS line of the CAT port</b> — when the CAT cable also does the keying (FT-897 with an interface).</li></ul>
<p>The CW bar appears above the bottom tabs: ${k('Ctrl')}+${k('F1')}…${k('F8')} send the memories, ${k('Esc')} stops the CW, ${k('Ctrl')}+${k('PgUp')}/${k('PgDn')} changes the speed. Macros: {MYCALL} {CALL} {RST} {NAME} {MYNAME} {MYQTH} {MYGRID} {NR} and {LOG} (logs the QSO when sending ends). Prosigns between &lt; &gt;: &lt;SK&gt; &lt;AR&gt; &lt;BK&gt;.</p>`,
  },
  cluster: {
    title: 'DX Cluster and band map',
    body: `<p>In <b>Settings → DX Cluster</b> choose a node from the list (or type an address and port). The login is your callsign.</p>
<p>Spots are colored according to your log: <b>new country</b>, <b>new band</b>, <b>new mode</b> or already confirmed. Click a spot to put callsign, band and mode in the QSO; with CAT, the radio goes to the frequency and changes mode (SSB becomes LSB below 10 MHz and USB above; CW becomes CW; FT8, FT4, RTTY and other digital modes become DATA-U). You can turn off the mode change in <b>Settings → Radio</b>.</p>
<p><b>Filters:</b> the <b>Filters</b> button hides CW, phone or digital, removes FT8/FT4, hides stations already in your log on that band and in that type of mode, searches for part of a callsign (or with * and ?) and shows only spots from one <b>direction</b>, 30° to each side. With the rotator connected, choose <i>Where the antenna points</i>. The direction is that of the spot's country and needs the station grid. The filters apply to the list and to the band map; alerts still see everything.</p>
<p><b>Band maps:</b> the <b>Band maps</b> tab shows up to 6 bands side by side, so you can see at a glance which one is open. Click the bands at the top to add or remove them; <i>Only what I need</i> keeps just what is missing from your log, and <i>No FT8/FT4</i> (on by default) removes digital, which all sits on the same frequency. Clicking a spot takes the radio to that band. The cluster panel's Filters do not apply here.</p>
<p><b>Super Cluster:</b> on the same screen, check other sources (for example the <b>RBN</b>) to connect as well. The same spot from two sources becomes one, and the source appears on a tag. Since the RBN sends many spots, leave the option to <i>keep only spots that matter</i> checked.</p>
<p><b>Alerts:</b> the rules are in <b>Settings → Alerts</b> (new country, new band/mode, watched callsigns with * and ?, words in the spot comment, bands and modes). To be told about all IOTA or POTA activity, create a rule with the words <code>IOTA, POTA</code> and, under Worth, <b>Any</b>: whole words count, commas separate and * completes (<code>SA-*</code>). To hear only about what you <b>need</b>, use the <b>New reference</b> rule (it comes switched off): it reads the IOTA, POTA, SOTA or WWFF reference in the comment and alerts if it is not in your log. In the cluster, a new reference has a green background, and one worked but not confirmed has only the outline. Clicking the spot puts the reference in the QSO's <b>Ref.</b> field, next to the grid, and that is how Papa Yankee Logger knows it was worked. When a spot matches, it beeps, Papa Yankee Logger flashes on the taskbar and the spot goes into the 🔔 list in the cluster panel. Each rule can also send to Telegram (bot token and chat id; there is a test button). During <b>quiet hours</b> alerts do not sound, do not flash and do not go to Telegram: they only go into the list.</p>`,
  },
  notas: {
    title: 'Notepad',
    body: `<p><b>Utilities → Notepad</b> (${k('Alt')}+${k('N')}) opens a small window over the screen without blocking the rest: write down bits of callsigns, frequencies and skeds. The text saves itself. Drag it by the title; ${k('Esc')} closes it.</p>
<p><b>+ Time and frequency</b> writes the current UTC time, frequency and mode. The callsigns you write become buttons below the text: click to take one to the QSO.</p>`,
  },
  agenda: {
    title: 'DXpedition calendar',
    body: `<p><b>Utilities → DXpedition calendar</b> shows who is on a DXpedition now and who is coming, with dates, callsign, QSL route and what each one <b>is worth to your log</b>: a new country or a country still to be confirmed.</p>
<p>Click the <b>bell</b> and Papa Yankee Logger warns you, with sound, when it shows up on the cluster. If Telegram is set up in the alerts, the warning goes there too. Once you have worked the station on a band and type of mode, it stops warning there. The cluster must be connected. <b>Warn me about all I need</b> turns on the bell of all those worth a new country or a confirmation, at once. The ones added to the list later are not turned on by themselves.</p>
<p><b>+ Add by hand</b> puts a DXpedition that is not in the list on the calendar, with the bell already on.</p>
<p>If it is already on the cluster, the frequency shows next to the callsign: click to tune. When the list only gives the prefix (VK9, for example), the bell stays off until the callsign is announced.</p>
<p>The list is <b>Announced DX Operations</b>, by Bill Feidt, NG3K (ng3k.com). Papa Yankee Logger downloads it when you open the window, at most every 12 hours.</p>`,
  },
  farois: {
    title: 'NCDXF beacons',
    body: `<p><b>Utilities → NCDXF beacons</b> shows which of the 18 beacons is transmitting right now on 20, 17, 15, 12 and 10 m, with bearing and distance. Click a band to send the radio there in CW and listen: if you hear the beacon, the band is open to that place.</p>
<p>Each beacon spends 10 seconds on each band and comes back every 3 minutes. It sends its callsign and four dashes, at 100 W, 10 W, 1 W and 0.1 W: how many dashes you hear tells how good the path is. The table counts down to when each one reaches each band.</p>
<p>The <b>PC clock</b> must be right, otherwise the name shown is the wrong beacon. Some of them are off the air for a while.</p>`,
  },
  memorias: {
    title: 'Frequency memories',
    body: `<p><b>Utilities → Frequency memories</b> keeps the frequencies of your nets, beacons and networks in folders. The <b>Current frequency</b> button takes it from the radio.</p>
<p>Click a memory: the radio goes to the frequency and changes mode, and band, frequency and mode go into the QSO. A callsign you had already typed stays. Without CAT, only the QSO changes. A frequency outside the amateur bands only tunes the radio.</p>`,
  },
  qrz: {
    title: 'QRZ.com / HamQTH lookup',
    body: `<p>In <b>Settings → QRZ / HamQTH</b> enter your username and password. QRZ.com needs an XML subscription to return all the data; HamQTH is free.</p>
<p>The card (photo, name, address, grid, distance, bearing, zones, LoTW/eQSL, QSL via) appears as you type the callsign and adjusts to the size of the panel.</p>`,
  },
  lotw: {
    title: 'LoTW, eQSL, ClubLog, QRZ, Wavelog and automatic upload',
    body: `<p>In <b>QSL Manager → LoTW · eQSL · ClubLog · QRZ</b>:</p>
<ul><li><b>LoTW</b>: uploading uses the installed <b>TQSL</b>, with your certificate and Station Location. The password it asks for is the one for the LoTW <i>website</i>, to download confirmations. Only QSOs that TQSL accepted are marked as sent; refused ones appear under Activity, with the reason. <b>Resend unconfirmed</b> sends again the ones marked as sent that were not confirmed: TQSL sorts out those LoTW already has. The first download can take a few minutes (the site builds the file on the spot); you can cancel it.</li>
<li><b>eQSL</b>: your eQSL.cc username and password.</li>
<li><b>ClubLog</b>: your personal <b>token</b> (it starts with <code>cl_</code>), created on the Club Log site under Settings → API → Create token. It is shown only once: copy it right away. Up to 500 QSOs go in batches of 100; more than that goes in an ADIF file that Club Log processes in its queue. If Club Log refuses the token or the callsign, Papa Yankee Logger stops uploading until you change it; at the request limit, it waits as long as Club Log asks.</li>
<li><b>QRZ.com logbook</b>: your logbook's API key (the logbook's Settings on the site).</li>
<li><b>Wavelog / Cloudlog</b>: your server's address, the API key (read and write) and the station number (Station Locations).</li>
<li><b>Ham365</b> (formerly HRDlog.net, same account and same log): callsign and the upload code that arrives by e-mail.</li></ul>
<p>Each one has <b>Upload</b> (only what is missing) and <b>Download confirmations</b>.</p>
<p>After the download, the <b>Confirmations received</b> window opens with the QSOs that were just confirmed. For LoTW and QRZ, each row shows whether it brought a <b>new country</b>, <b>new band</b> or <b>new mode</b> confirmed for DXCC. Below are the confirmations that did not match any QSO in the log. Double-click a row to open the QSO. Closed it by accident? The <b>See the last confirmed</b> button, next to Activity, opens it again.</p>
<p><b>Automatic upload and schedule</b> (in the same place): check <b>On logging</b> to upload about 20 seconds after each QSO (several QSOs in a row go together) and <b>On schedule</b> to upload whatever is pending every 15 min… 24 h. You can also fetch confirmations from LoTW, eQSL and QRZ from time to time. The automatic upload only sends QSOs from the chosen date on (when you turn it on, today's date is set), so that it does not send your whole old log by itself. It works while Papa Yankee Logger is open, one service at a time; the result appears under Activity.</p>`,
  },
  papel: {
    title: 'Paper QSL cards and labels',
    body: `<p>In <b>QSL Manager → Cards and labels</b> choose the QSOs (by default, cards received and not answered), the label sheet or the card, and click <b>Print / PDF</b>. For a PDF, choose the <b>Microsoft Print to PDF</b> printer.</p>
<p>After printing, click <b>Mark as card sent</b>.</p>
<p><b>Label designer</b>: <b>New sheet…</b> creates a sheet with the measurements on the box (columns, rows, size, margins and pitch in mm). <b>Card designer</b>: font, sizes and position of each block; the preview updates right away.</p>
<p>Labels misaligned? Print with <b>Draw the border</b> on plain paper and correct it with the → and ↓ adjustments.</p>`,
  },
  diplomas: {
    title: 'Awards and report',
    body: `<p>The <b>Awards</b> tab shows DXCC, Satellite DXCC (satellite QSOs count only there), WAZ, WAS, WAC, WPX, IOTA, POTA, SOTA, WWFF, USA-CA (US counties) and VUCC by band: <b>W</b> = worked, <b>C</b> = confirmed. Choose what counts as a confirmation (LoTW, card, eQSL; for POTA/SOTA/WWFF the QSO is enough, because the activator's log is what counts).</p>
<p><b>POTA, SOTA and WWFF</b>: the reference comes from the POTA_REF, SOTA_REF and WWFF_REF fields (or SIG + SIG_INFO); a two-park contact ("US-0001,US-0002") counts both. The <b>Download list</b> button gets the official list (pota.app, sota.org.uk, wwff.co) with the names and what is missing; it is kept on the computer. Without the list, only the worked ones appear.</p>
<p><b>IOTA</b>: the group comes from the QSO's IOTA field (e.g. SA-016). The official iota-world.org list, from the same button, brings the name of each group and the ones missing.</p>
<p><b>VUCC</b>: 4-character grids on 6 m and up, with the <b>SAT</b> column for satellite (PROP_MODE = SAT). The goal is per band (100 on 6 m, 2 m and satellite; 50 on 1.25 m and 70 cm…), as the ARRL requires. <b>Grid map</b> paints the squares on the map (blue worked, green confirmed); you can also see HF or a single band. The mouse wheel zooms, a double-click goes back to your region.</p>
<p><b>Your own awards</b>: the <b>＋</b> after the tabs creates an award (from LABRE, a club, a state…): choose the QSO field that counts (STATE, CNTY, SIG_INFO, callsign, grid, comment or another ADIF field), how it is compared (equals, starts with, contains), filters (SIG, country, date) and paste the "CODE;Name" list. There are ready-made templates (States of Brazil, Brazilian prefix areas). <b>Export</b> saves a .json to send to other hams, who open it with the <b>＋</b>.</p>
<p><b>Utilities → Award reporting</b> lists, for each item, the QSO that proves it (preferring LoTW), by band and mode, to print to PDF or save as CSV (opens in Excel).</p>`,
  },
  qsomgr: {
    title: 'QSO Manager',
    body: `<p>Filter by callsign (accepts <code>*</code>: <code>PY2*</code>), period, band, mode, country, confirmation, duplicates, or QSOs without country/grid/name. Actions apply to the selected QSOs (all those in the filter, if you do not uncheck any):</p>
<ul><li><b>Apply</b>: changes one field in all of them (operator, my grid, power, QSL via, contest…). Empty clears the field.</li>
<li><b>Recalculate country</b>: redoes country, continent and zones from the country data.</li>
<li><b>Complete from lookup</b>: looks up each callsign on QRZ.com/HamQTH (once per callsign, unhurried) and fills in only what is <b>empty</b>: name, QTH, grid, state, US county (CNTY), QSL via and IOTA. Good for making imported QSOs count for WAS, USA-CA and VUCC. You can stop halfway; what has been completed stays saved.</li>
<li><b>Export ADIF</b> for the selected ones only.</li>
<li><b>Delete</b>: asks for confirmation and makes a backup first.</li></ul>
<p>Under <b>Confirmation</b> there are also "DX uses LoTW (wait)" and "DX does not use LoTW (send a card)", once you have downloaded the LoTW list in the QSL Manager.</p>
<p><b>Upload to services</b>: under <b>Field</b>, choose <b>LoTW upload</b>, <b>eQSL</b>, <b>QRZ.com</b> or <b>ClubLog</b> and the value <b>To send</b>, <b>Sent</b> or <b>Do not send</b>. Use <b>Do not send</b> on a contact that the service refuses: it stays in the log and leaves the queue.</p>`,
  },
  estatisticas: {
    title: 'Statistics charts',
    body: `<p><b>Utilities → Statistics charts</b> shows the log in numbers and bars: QSOs, unique callsigns, countries, days with QSOs and the best day; QSOs by year (or by month, when you choose a year or the last 12 months), by band, by UTC hour, by mode (and phone/CW/digital), by continent, and the 20 countries with the most QSOs.</p>
<p>Hover over a bar to see the number and the percentage. <b>Show as table</b> replaces the charts with tables.</p>`,
  },
  preferencias: {
    title: 'Preferences, transverter and keyboard PTT',
    body: `<p><b>Settings → Preferences</b>:</p>
<ul><li><b>Preferred bands and modes</b>: check only the ones you use and the QSO lists get shorter. None checked = all. Whatever comes from the radio or a spot always appears. You can also show only the preferred bands in the DX Cluster.</li>
<li><b>Clear when tuning the VFO</b>: with the radio connected through CAT, if a callsign typed but not logged is left behind (the radio moved more than the limit, 10 kHz by default), the QSO clears by itself. Clicked spots and WSJT-X do not count.</li>
<li><b>Keyboard PTT</b>: choose a key (e.g. <code>\\</code>, Pause, F12). Holding it transmits; or check the option to press once to start and again to stop. It uses the same line as the voice messages (CAT, DTR or RTS). A red <b>TX</b> appears at the top; click it to stop. It cuts off by itself after 3 minutes or if Papa Yankee Logger loses focus.</li></ul>
<p><b>Transverter</b>: in Settings → Radio, on the radio, fill in <b>add to the radio frequency (kHz)</b>. E.g. 2 m with the radio on 10 m = 116000. The log records 144 MHz and, when you click a 144 MHz spot, the radio goes to 28 MHz.</p>
<p><b>Grid from the map</b>: in Settings → Station, the <b>Map…</b> button next to the grid. Zoom with the mouse wheel and click your location.</p>
<p><b>Google Earth</b>: Utilities → Export to Google Earth (KML) saves a map with every station in the log (green = confirmed, blue = only worked) and the line to it, starting from the grid where you made the QSO (home, portable, POTA).</p>`,
  },
  manutencao: {
    title: 'Maintenance and lists',
    body: `<p><b>Utilities → Maintenance and lists</b> brings together what is updated from the internet and the care of the log.</p>
<ul><li><b>Online lists</b>: Big CTY (countries and zones), LoTW users, POTA, SOTA, WWFF, IOTA and solar data, with the count and the date of the last update. <b>Update all</b> downloads them one at a time.</li>
<li><b>Check and compact the database</b>: makes a backup, checks that the log file is intact (SQLite integrity check) and, if it is, compacts and optimizes it. If it finds damage, it changes nothing and warns you.</li>
<li><b>Clear the lookup cache</b>: forgets the QRZ.com/HamQTH cards already fetched, to get fresh data.</li>
<li><b>Recalculate country</b> and <b>Check the log</b> open the usual tools.</li></ul>
<p>Statistics and awards do not need rebuilding: they are calculated on the spot from the log.</p>`,
  },
  falta: {
    title: "What's missing (DXCC)",
    body: `<p>On the classic screen, the <b>What's missing</b> tab (also in <b>Utilities → What's missing</b>) lists the DXCC entities you have <b>not worked</b> yet or have worked <b>without confirmation</b> (LoTW or paper), overall or on one band, with a continent filter.</p>
<p>At the top, <b>On the cluster now</b> shows who has been on the air in the last 30 minutes and would give you a <b>new country</b> (red) or a <b>new band</b> (yellow); click to take the spot. In the table, each entity has its distance and bearing, the chance <b>now</b> on the best band, the <b>best band and UTC hours</b> (the highest band open for at least 2 hours) and its latest spot on the cluster.</p>
<p>Click a row to see the hour-by-hour forecast to that entity. The forecast is simplified (from the day's SFI and K), not VOACAP.</p>`,
  },
  conferir: {
    title: 'Check the log (duplicates and errors)',
    body: `<p><b>Utilities → Check the log</b> looks for: <b>duplicates</b> (same callsign, band and mode a few minutes apart; the most confirmed of each group stays, the button deletes the others and, when in doubt, does not delete), <b>frequency outside the band</b> (a button corrects the band from the frequency), <b>date in the future</b> or impossible, <b>odd callsign</b>, <b>invalid grid</b>, <b>end before start</b> and <b>no country</b> (a button recalculates it). Each row has Edit and Delete. Whatever is deleted goes to the trash, with a backup first.</p>`,
  },
  lotwatividade: {
    title: 'Who uses LoTW',
    body: `<p>In <b>QSL Manager → Summary</b>, <b>Download the ARRL list</b> gets the date of each callsign's last upload to LoTW (about 240 thousand). After that the list updates itself every 7 days.</p>
<p>With the list downloaded, a green <b>L</b> appears in the cluster, on the band map and in FT8 Alerts next to stations that uploaded their log in the last 3 months (yellow: 3 to 12 months).</p>
<p>The callsign card shows a badge: <b>green</b> = uploaded in the last 3 months (worth waiting for the confirmation), <b>yellow</b> = 3 to 12 months, <b>red</b> = inactive for more than 1 year, <b>gray</b> = does not use LoTW (send a card or eQSL). The summary counts how many unconfirmed QSOs fall into each case.</p>`,
  },
  lazylog: {
    title: 'LazyLog (paper log)',
    body: `<p>One line per QSO. Band, mode, frequency, date and time hold until they change:</p>
<pre>date 2026-12-08
40m cw
1305 py2abc 579 559 @John #GG66 &lt;nice chat&gt;
07 pu8xyz          (minutes only: 13:07)
7.074 ft8 1320 lu1aaa -10 -12
day +              (next day)</pre>
<p>After the callsign: RST sent and received. <code>@name</code>, <code>#grid</code>, <code>&lt;comment&gt;</code>. The table on the right shows how it will look and points out the lines with errors; nothing is logged until you click <b>Log</b>.</p>`,
  },
  logprint: {
    title: 'Printing the logbook',
    body: `<p>Choose the period, the band or a callsign, the paper (A4 landscape shows name, QTH and remarks) and click <b>Print / PDF</b>. The QSL column shows <b>Q</b> = card, <b>L</b> = LoTW, <b>E</b> = eQSL.</p>`,
  },
  net: {
    title: 'NET Control',
    body: `<p>Give the net a name, a frequency and a mode. Type the callsign of whoever checks in and press ${k('Enter')}: name and QTH come from the log or QRZ.</p>
<p><b>Next ▶</b> passes the turn to the next in the queue. Change the order with ▲▼. At the end, <b>Log QSOs</b> creates one QSO for each participant. Nothing is lost if you close the program halfway.</p>`,
  },
  web: {
    title: 'Generate web page',
    body: `<p>Generates a single <code>index.html</code> with your numbers, QSOs by band and mode, the latest QSOs and the <b>"Are you in my log?"</b> search. Upload the file to your site through the hosting panel or FTP.</p>`,
  },
  cw: {
    title: 'CW Trainer',
    body: `<p><b>Koch method</b>: start with 2 letters at the final speed (e.g. 20 WPM) and more space between letters (effective 10–12 WPM). Got 90% right? Move on to the next lesson.</p>
<p>You can also train with <b>callsigns</b> (including those in your log), <b>QSO/contest excerpts</b> and <b>free text</b>. ${k('▶ Play new')}, write what you hear and click <b>Check</b>.</p>`,
  },
  relogio: {
    title: 'UTC Clock',
    body: `<p>Opens a small window with the UTC time in large digits, always on top of the other windows. You can drag it to a corner of the screen and resize it.</p>`,
  },
  faq: {
    title: 'Frequently asked questions',
    body: `<p><b>The radio does not answer.</b> Check the COM port (Yaesu USB: Enhanced), that the speed matches the radio's menu, and that no other program has the port open.</p>
<p><b>The frequency shows, but the cluster does not tune the radio.</b> Some radios need CAT TOT/RTS set in the menu; leave RTS on for Yaesu radios.</p>
<p><b>LoTW does not upload.</b> TQSL must be installed, with the certificate and a Station Location. The location name may have accents.</p>
<p><b>Wrong country on an old QSO.</b> The country data updates itself once a month; to update right away, go to <b>Settings → Country data &amp; version</b>. Then use <b>Recalculate country</b> in the QSO Manager.</p>
<p><b>New version.</b> When a version comes out, the footer tells you and the <b>Update now</b> button installs it.</p>`,
  },
};
