!macro customInstall
  WriteRegStr SHCTX "Software\Classes\Directory\shell\MaherAppRBook" "" "Book"
  WriteRegStr SHCTX "Software\Classes\Directory\shell\MaherAppRBook" "Icon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr SHCTX "Software\Classes\Directory\shell\MaherAppRBook" "MultiSelectModel" "Single"
  WriteRegStr SHCTX "Software\Classes\Directory\shell\MaherAppRBook\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --book-folder -- "%1"'
  ${If} $installMode == "all"
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --install-fast-print-machine --fast-print-quiet' $0
  ${Else}
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --install-fast-print --fast-print-quiet' $0
  ${EndIf}
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "Fast Print R registration failed (code $0). Please report this code." /SD IDOK
  ${EndIf}
!macroend

!macro customUnInstall
  ReadRegStr $0 SHCTX "Software\Classes\Directory\shell\MaherAppRBook\command" ""
  ${If} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --book-folder -- "%1"'
    DeleteRegKey SHCTX "Software\Classes\Directory\shell\MaherAppRBook"
  ${EndIf}
  ${If} $installMode == "all"
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --remove-fast-print-machine --fast-print-quiet' $0
  ${Else}
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --remove-fast-print --fast-print-quiet' $0
  ${EndIf}
!macroend
