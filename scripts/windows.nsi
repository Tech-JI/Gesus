Unicode true
RequestExecutionLevel user
SetCompressor /SOLID zlib
!include "MUI2.nsh"
!include "x64.nsh"

!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Gesus"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
Name "Gesus ${VERSION} (${ARCH})"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Gesus"
VIProductVersion "${BASE}.0"
VIAddVersionKey "ProductName" "Gesus"
VIAddVersionKey "FileDescription" "Gesus Setup (${ARCH})"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Gesus contributors"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\gesus.exe"
!define MUI_FINISHPAGE_RUN_TEXT "$(RunGesus)"
; MUI's second finish-page checkbox is checked by default.
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(DesktopShortcut)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateDesktopShortcut
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"
LangString WrongArch ${LANG_ENGLISH} "This installer requires ${ARCH} Windows."
LangString WrongArch ${LANG_SIMPCHINESE} "此安装包仅适用于 ${ARCH} 架构的 Windows。"
LangString RunGesus ${LANG_ENGLISH} "&Run Gesus"
LangString RunGesus ${LANG_SIMPCHINESE} "运行 Gesus(&R)"
LangString DesktopShortcut ${LANG_ENGLISH} "Create a desktop shortcut"
LangString DesktopShortcut ${LANG_SIMPCHINESE} "创建桌面快捷方式"

Function CreateDesktopShortcut
  IfFileExists "$DESKTOP\Gesus.lnk" done
  ClearErrors
  CreateShortcut "$DESKTOP\Gesus.lnk" "$INSTDIR\gesus.exe"
  IfErrors done
  WriteRegDWORD HKCU "${APPKEY}" "DesktopShortcut" 1
  done:
FunctionEnd

Function .onInit
  ${IfNot} ${IsNative${ARCH}}
    MessageBox MB_ICONSTOP|MB_OK "$(WrongArch)" /SD IDOK
    SetErrorLevel 1633
    Abort
  ${EndIf}
FunctionEnd

Section
  SetOutPath "$INSTDIR"
  File /r "${SOURCE}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Gesus.lnk" "$INSTDIR\gesus.exe"
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "Gesus"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\gesus.exe"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  !include "${REMOVE}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Gesus.lnk"
  ReadRegDWORD $0 HKCU "${APPKEY}" "DesktopShortcut"
  ${If} $0 == 1
    Delete "$DESKTOP\Gesus.lnk"
  ${EndIf}
  DeleteRegKey HKCU "${APPKEY}"
SectionEnd
