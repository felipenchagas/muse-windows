param([ValidatePattern('^\d{1,8}\.\d{1,8}\.\d{1,8}$')][string]$Version = '1.0.0')
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$out=Join-Path $root 'dist'
[void][IO.Directory]::CreateDirectory($out)
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$flags=@('/nologo','/codepage:65001','/optimize+','/platform:x64','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll','/r:System.Web.Extensions.dll','/r:Microsoft.CSharp.dll','/r:System.Windows.Forms.dll','/r:System.Drawing.dll')
$flags+='/resource:launcher\land.bin,land.bin'
$flags+='/resource:launcher\empresarial-web.png,brand.png'
& $compiler @flags /target:winexe /win32icon:app\muse-icon.ico /out:dist\MuseLauncher.exe launcher\MuseLauncher.cs launcher\Backdrop.cs launcher\ExeIdentity.cs
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar o launcher.' }
& $compiler /nologo /codepage:65001 /optimize+ /platform:x64 /target:winexe /out:dist\MuseWindowStyle.exe launcher\MuseWindowStyle.cs
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar a barra de título.' }

$runtime=Get-Content -LiteralPath runtime.json -Raw | ConvertFrom-Json
$pkg=Get-Content -LiteralPath app/package.json -Raw | ConvertFrom-Json
$pkg.version=$Version
$files=@('main.cjs','muse-auth.cjs','service-window.cjs','voice-note.cjs','revive-note.cjs','revive-inbox.cjs','ogg-opus.cjs','muse-chat.cjs','share-controller.cjs','share-target.cjs','muse-mcp-server.cjs','muse-icon.ico','muse-theme.css','muse-globe.cjs','muse-land.bin','muse-updater.cjs','update-preload.cjs')
foreach ($file in $files) {
    if ($file.EndsWith('.cjs')) {
        node --check (Join-Path 'app' $file)
        if ($LASTEXITCODE -ne 0) { throw "Erro de sintaxe em $file." }
    }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dest=Join-Path $out 'MuseWindows.zip'
$zip=[IO.Compression.ZipArchive]::new([IO.File]::Create($dest),[IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in $files) {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path "$root/app" $file),$file)
    }
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $out 'MuseWindowStyle.exe'),'MuseWindowStyle.exe')
    $entry=$zip.CreateEntry('package.json')
    $writer=[IO.StreamWriter]::new($entry.Open())
    try { $writer.Write(($pkg | ConvertTo-Json)) } finally { $writer.Dispose() }
} finally { $zip.Dispose() }
$manifest=[ordered]@{
    version=$Version
    launcherSha256=(Get-FileHash -LiteralPath (Join-Path $out 'MuseLauncher.exe') -Algorithm SHA256).Hash.ToLowerInvariant()
    appSha256=(Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant()
    electron=$runtime.version
    electronSha256=$runtime.sha256
}
$manifest | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $out 'manifest.json') -Encoding ascii
& $compiler @flags /target:exe /main:LauncherTests /out:dist\LauncherTests.exe launcher\MuseLauncher.cs launcher\Backdrop.cs launcher\ExeIdentity.cs tests\LauncherTests.cs
if ($LASTEXITCODE -ne 0) {throw 'Falha ao compilar os testes.'}
& "$out\LauncherTests.exe"
if ($LASTEXITCODE -ne 0) {throw 'Falha nos testes do launcher.'}
node --test tests/chat.cjs tests/updater.cjs tests/inbox.cjs
if ($LASTEXITCODE -ne 0) {throw 'Falha nos testes do chat.'}
Get-ChildItem -LiteralPath $out | Select-Object Name,Length
