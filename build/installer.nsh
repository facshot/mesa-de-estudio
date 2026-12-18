; Personalización del instalador NSIS de Mesa de Estudio (lo incluye electron-builder vía nsis.include).

; Instalación siempre por usuario: se saltea la pantalla «¿Para quién se instalará?»
; (con una sola opción disponible solo agregaba un texto sin traducir).
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!ifndef BUILD_UNINSTALLER
  ; Casilla en la pantalla final para el acceso directo del escritorio (marcada por defecto).
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Crear un acceso directo en el escritorio"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION mesaCreateDesktopLink

  !macro customHeader
    Function mesaCreateDesktopLink
      CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    FunctionEnd
  !macroend

  ; En una instalación nueva con asistente, el acceso del escritorio lo crea la casilla final.
  ; En modo silencioso (/S) o en una actualización se mantiene el comportamiento estándar.
  !macro customInstall
    ${ifNot} ${Silent}
    ${andIfNot} ${isUpdated}
      WinShell::UninstShortcut "$newDesktopLink"
      Delete "$newDesktopLink"
    ${endIf}
  !macroend
!endif
