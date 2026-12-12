; Nova Studio installer (built with NSIS)
Unicode true
!include "MUI2.nsh"

!define APPNAME "Nova Studio"
; the build passes /DVERSION= from package.json
!ifndef VERSION
  !define VERSION "1.1.3"
!endif
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\NovaStudio"

Name "${APPNAME}"
OutFile "dist\Nova Studio Setup ${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Nova Studio"
InstallDirRegKey HKCU "Software\NovaStudio" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Nova Studio ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "${APPNAME} Setup"
VIAddVersionKey "CompanyName" "Vakaris Jonas Jankauskas"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Vakaris Jonas Jankauskas"

!define MUI_ICON "assets\icon.ico"
!define MUI_UNICON "assets\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Welcome to Nova Studio"
!define MUI_WELCOMEPAGE_TEXT "Nova Studio builds apps for iPhone, Android, Windows, Linux, Mac and the web.$\r$\n$\r$\nPress Next to install it."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Nova Studio.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Nova Studio"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Install"
  nsExec::Exec 'taskkill /IM "Nova Studio.exe" /F'
  Sleep 800
  SetOutPath "$INSTDIR"
  File /r "out\NovaStudio\*.*"
  File "assets\icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall Nova Studio.exe"

  CreateShortCut "$DESKTOP\Nova Studio.lnk" "$INSTDIR\Nova Studio.exe" "" "$INSTDIR\icon.ico" 0
  CreateShortCut "$SMPROGRAMS\Nova Studio.lnk" "$INSTDIR\Nova Studio.exe" "" "$INSTDIR\icon.ico" 0

  WriteRegStr HKCU "Software\NovaStudio" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "Vakaris Jonas Jankauskas"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall Nova Studio.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM "Nova Studio.exe" /F'
  Sleep 800
  Delete "$DESKTOP\Nova Studio.lnk"
  Delete "$SMPROGRAMS\Nova Studio.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\NovaStudio"
SectionEnd
