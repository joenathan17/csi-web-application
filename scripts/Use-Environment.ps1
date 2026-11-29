# Dot-source this file in a PowerShell terminal: . ./scripts/Use-Environment.ps1
$projectRoot = Split-Path -Parent $PSScriptRoot
$nodeDirectory = Get-ChildItem -LiteralPath (Join-Path $projectRoot '.tools') -Directory -Filter 'node-*-win-x64' |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'node.exe') } |
    Sort-Object Name -Descending | Select-Object -First 1
if (-not $nodeDirectory) { throw 'Project Node.js installation was not found.' }
$postgresBin = Join-Path $projectRoot '.tools/pgsql/bin'
if (-not (Test-Path -LiteralPath (Join-Path $postgresBin 'psql.exe'))) { throw 'Project PostgreSQL installation was not found.' }
$env:PATH = "$($nodeDirectory.FullName);$postgresBin;$env:PATH"
$gitBin = Join-Path $projectRoot '.tools/git/cmd'
if (Test-Path -LiteralPath (Join-Path $gitBin 'git.exe')) { $env:PATH = "$gitBin;$env:PATH" }
Write-Host 'CSI environment activated: Node.js, npm, PostgreSQL, and project Git when installed.'
