$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$pgBin = Join-Path $projectRoot '.tools/pgsql/bin'
$localDirectory = Join-Path $projectRoot '.local'
$dataDirectory = Join-Path $localDirectory 'pgdata'
$credentialFile = Join-Path $localDirectory 'postgres-admin.credential.xml'
New-Item -ItemType Directory -Path $localDirectory -Force | Out-Null
$credential = $null

# Admin credentials are protected by Windows DPAPI for the current Windows user.
if (Test-Path -LiteralPath $credentialFile) {
    try {
        $credential = Import-Clixml -LiteralPath $credentialFile
        if (-not ($credential -is [System.Management.Automation.PSCredential])) { throw 'Invalid credential file' }
    } catch {
        if (Test-Path -LiteralPath (Join-Path $dataDirectory 'PG_VERSION')) { throw }
        # Recover only a failed bootstrap file before any cluster has been created.
        Remove-Item -LiteralPath $credentialFile -Force
        $credential = $null
    }
}
if (-not $credential) {
    if (Test-Path -LiteralPath (Join-Path $dataDirectory 'PG_VERSION')) {
        throw 'An existing cluster without project credentials was found. No changes were made.'
    }
    $secretBytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($secretBytes) } finally { $rng.Dispose() }
    $secret = -join ($secretBytes | ForEach-Object { $_.ToString('x2') })
    $securePassword = ConvertTo-SecureString -String $secret -AsPlainText -Force
    $credential = New-Object System.Management.Automation.PSCredential('postgres', $securePassword)
    $temporaryCredentialFile = $credentialFile + '.tmp'
    try {
        $credential | Export-Clixml -LiteralPath $temporaryCredentialFile
        Move-Item -LiteralPath $temporaryCredentialFile -Destination $credentialFile
    } finally {
        if (Test-Path -LiteralPath $temporaryCredentialFile) { Remove-Item -LiteralPath $temporaryCredentialFile -Force }
    }
    $secret = $null
}

if (-not (Test-Path -LiteralPath (Join-Path $dataDirectory 'PG_VERSION'))) {
    $passwordFile = Join-Path $localDirectory 'initdb-password.tmp'
    try {
        [IO.File]::WriteAllText($passwordFile, $credential.GetNetworkCredential().Password, [Text.Encoding]::ASCII)
        & (Join-Path $pgBin 'initdb.exe') -D $dataDirectory -U postgres --encoding=UTF8 --locale=C --auth=scram-sha-256 "--pwfile=$passwordFile"
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL cluster initialization failed.' }
    } finally {
        if (Test-Path -LiteralPath $passwordFile) { Remove-Item -LiteralPath $passwordFile -Force }
    }
    $settings = @"

# CSI local development environment
listen_addresses = '127.0.0.1'
port = 5432
password_encryption = 'scram-sha-256'
timezone = 'UTC'
max_connections = 30
shared_buffers = '128MB'
"@
    Add-Content -LiteralPath (Join-Path $dataDirectory 'postgresql.conf') -Value $settings -Encoding ASCII
}

& (Join-Path $pgBin 'pg_ctl.exe') status -D $dataDirectory
if ($LASTEXITCODE -ne 0) {
    & (Join-Path $pgBin 'pg_ctl.exe') start -D $dataDirectory -l (Join-Path $localDirectory 'postgres.log') -w -t 30
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL startup failed. See .local/postgres.log.' }
}

$nodeDirectory = Get-ChildItem -LiteralPath (Join-Path $projectRoot '.tools') -Directory -Filter 'node-*-win-x64' |
    Sort-Object Name -Descending | Select-Object -First 1
try {
    $env:CSI_BOOTSTRAP_ADMIN_PASSWORD = $credential.GetNetworkCredential().Password
    Push-Location -LiteralPath $projectRoot
    try {
        & (Join-Path $nodeDirectory.FullName 'node.exe') scripts/provision-database.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Application database provisioning failed.' }
    } finally { Pop-Location }
} finally { Remove-Item Env:CSI_BOOTSTRAP_ADMIN_PASSWORD -ErrorAction SilentlyContinue }
