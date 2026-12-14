; Zarpa installer hooks: let other devices on the private network reach the app.
; The rule covers the app's TCP server (uploads, downloads) and mDNS (UDP 5353), only on
; private networks. It is removed first so reinstalls and updates never duplicate it.

!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Allowing Zarpa through Windows Firewall on private networks..."
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Zarpa"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="Zarpa" dir=in action=allow program="$INSTDIR\${MAINBINARYNAME}.exe" enable=yes profile=private'
  Pop $0
  ${If} $0 != 0
    DetailPrint "Could not add the firewall rule (exit code $0). Zarpa will ask Windows when it starts."
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Zarpa"'
  Pop $0
!macroend
