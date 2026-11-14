$ErrorActionPreference = 'Stop'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

$nativeSource = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../Antigravity-Cat-Widget/src/native/ForegroundHost.cs')).Path
$nativeOutput = [IO.Path]::ChangeExtension($nativeSource, '.exe')
& $csc '/nologo' '/target:exe' '/optimize+' ('/out:' + $nativeOutput) $nativeSource
if ($LASTEXITCODE -ne 0) { throw 'Native helper compilation failed' }

$watcherSource = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'HostLinkWatcher.cs')).Path
$watcherOutput = [IO.Path]::ChangeExtension($watcherSource, '.exe')
& $csc '/nologo' '/target:winexe' '/optimize+' ('/out:' + $watcherOutput) $watcherSource
if ($LASTEXITCODE -ne 0) { throw 'HostLinkWatcher compilation failed' }
