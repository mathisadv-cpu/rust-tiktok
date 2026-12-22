# Compile l'app et son installateur dans dist\.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# Remplace les flags de .cargo\config.toml : on y ajoute le masquage du dossier
# personnel, qui sinon se retrouve écrit dans l'exe.
$env:RUSTFLAGS = "-C target-feature=+crt-static --remap-path-prefix=$env:USERPROFILE=~"
cargo build --release --locked
if ($LASTEXITCODE) { exit $LASTEXITCODE }

$iscc = "$env:LOCALAPPDATA\Programs\Inno Setup 6", "${env:ProgramFiles(x86)}\Inno Setup 6" |
    ForEach-Object { "$_\ISCC.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 est introuvable.' }
& $iscc /Qp installer\tiktok.iss
exit $LASTEXITCODE
