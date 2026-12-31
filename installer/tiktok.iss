; Compilé par build.ps1, après l'app
#define AppExe "tiktok-rust.exe"
; Remplaçables avec /D pour un installateur de test, qui cohabite avec la vraie app.
#ifndef ExeDir
  #define ExeDir "..\target\release"
#endif
#ifndef AppGuid
  #define AppName "Rust TikTok"
  ; Nom jusqu'à la 1.9.0. Les identifiants ci-dessous le gardent : les changer ferait une seconde app.
  #define OldName "TikTok Rust"
  #define AppGuid "7D3B9A52-61C4-4E0B-9C27-5F1E8A64D0B3"
  #define Mutex "TikTokRustSingleInstance"
  #define RunValue "TikTokRust"
  #define Aumid "TikTokRust.Desktop"
#endif
#define AppVersion GetStringFileInfo(ExeDir + "\" + AppExe, "ProductVersion")

[Setup]
AppId={{{#AppGuid}}
AppName={#AppName}
AppVersion={#AppVersion}
DefaultDirName={autopf}\{#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
AppMutex={#Mutex}
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\{#AppExe}
OutputDir=..\dist
OutputBaseFilename=RustTikTok-Setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "french"; MessagesFile: "compiler:Languages\French.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"

[Files]
Source: "{#ExeDir}\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\assets\icon.png"; DestDir: "{app}"; Flags: ignoreversion

; Ancien nom de l'exécutable (versions 1.2 et antérieures)
[InstallDelete]
Type: files; Name: "{app}\tiktok.exe"
; Raccourcis à l'ancien nom
Type: files; Name: "{autoprograms}\{#OldName}.lnk"
Type: files; Name: "{autodesktop}\{#OldName}.lnk"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; AppUserModelID: "{#Aumid}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; AppUserModelID: "{#Aumid}"; Tasks: desktopicon

[Registry]
; Nom et icône des notifications Windows
Root: HKCU; Subkey: "Software\Classes\AppUserModelId\{#Aumid}"; ValueType: string; ValueName: "DisplayName"; ValueData: "{#AppName}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\AppUserModelId\{#Aumid}"; ValueType: string; ValueName: "IconUri"; ValueData: "{app}\icon.png"

; Écrit par l'app quand « Lancer au démarrage de Windows » est activé
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: none; ValueName: "{#RunValue}"; Flags: uninsdeletevalue dontcreatekey

[Run]
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent
; Mise à jour demandée depuis l'app : on la rouvre ensuite
Filename: "{app}\{#AppExe}"; Flags: nowait; Check: MustRelaunch

[Code]
const
  WebView2Key = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

function MustRelaunch: Boolean;
begin
  Result := ExpandConstant('{param:RELAUNCH|0}') = '1';
end;

function HasWebView2: Boolean;
var
  V: String;
begin
  Result :=
    (RegQueryStringValue(HKLM32, 'SOFTWARE\' + WebView2Key, 'pv', V) and (V <> '') and (V <> '0.0.0.0')) or
    (RegQueryStringValue(HKCU, 'Software\' + WebView2Key, 'pv', V) and (V <> '') and (V <> '0.0.0.0'));
end;

function InitializeSetup: Boolean;
var
  Code: Integer;
begin
  Result := HasWebView2;
  if not Result then
    if SuppressibleMsgBox('Le composant Microsoft WebView2 est nécessaire et n''est pas installé.' + #13#10 +
      'Ouvrir la page de téléchargement de Microsoft ? Relancez ensuite cette installation.',
      mbConfirmation, MB_YESNO, IDNO) = IDYES then
      ShellExec('open', 'https://developer.microsoft.com/microsoft-edge/webview2/', '', '', SW_SHOWNORMAL, ewNoWait, Code);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
    if DirExists(ExpandConstant('{localappdata}\TikTokRust')) then
      if SuppressibleMsgBox('Supprimer aussi la session TikTok et les réglages enregistrés sur ce PC ?',
        mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
        DelTree(ExpandConstant('{localappdata}\TikTokRust'), True, True, True);
end;
