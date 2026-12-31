; O programa se chamava ZuluLog ate a 0.48. Com o nome novo, o Windows trataria este como outro programa
; e deixaria os dois instalados: aqui o antigo sai, sem tocar no log, nas senhas nem nas configuracoes.
!macro NSIS_HOOK_PREINSTALL
  zl_aberto:
  FindWindow $R0 "" "ZuluLog Ham Radio Logger"
  ${If} $R0 <> 0
    IfSilent zl_segue
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Feche o ZuluLog para continuar. / Close ZuluLog to continue." /SD IDCANCEL IDRETRY zl_aberto
    Abort
  ${EndIf}
  zl_segue:
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZuluLog" "UninstallString"
  ${If} $R1 != ""
    ; na atualizacao automatica o instalador nao cria atalhos (supoe que ja existem), e os do nome antigo
    ; saem com ele: cria os novos aqui. O da Area de Trabalho, so para quem tinha.
    CreateShortcut "$SMPROGRAMS\Papa Yankee Logger.lnk" "$INSTDIR\PapaYankeeLogger.exe"
    ${If} ${FileExists} "$DESKTOP\ZuluLog.lnk"
      CreateShortcut "$DESKTOP\Papa Yankee Logger.lnk" "$INSTDIR\PapaYankeeLogger.exe"
    ${EndIf}
    ; /S = sem perguntas: nesse modo o desinstalador NAO apaga os dados do programa
    ExecWait '$R1 /S'
  ${EndIf}
!macroend
