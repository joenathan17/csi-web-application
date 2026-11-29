param(
    [ValidateSet('start', 'stop', 'status')]
    [string]$Action = 'status'
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$pgCtl = Join-Path $projectRoot '.tools/pgsql/bin/pg_ctl.exe'
$pgIsReady = Join-Path $projectRoot '.tools/pgsql/bin/pg_isready.exe'
$dataDirectory = Join-Path $projectRoot '.local/pgdata'
$logFile = Join-Path $projectRoot '.local/postgres.log'
if (-not (Test-Path -LiteralPath (Join-Path $dataDirectory 'PG_VERSION'))) {
    throw 'Development database has not been initialized.'
}
switch ($Action) {
    'start' {
        & $pgIsReady -h 127.0.0.1 -p 5432 -t 3
        if ($LASTEXITCODE -eq 0) { exit 0 }
        & $pgCtl start -D $dataDirectory -l $logFile -w -t 30
    }
    'stop' {
        if (-not (Test-Path -LiteralPath (Join-Path $dataDirectory 'postmaster.pid'))) {
            Write-Output 'Project PostgreSQL is already stopped.'
            exit 0
        }
        & $pgCtl stop -D $dataDirectory -m fast -w -t 30
    }
    'status' { & $pgIsReady -h 127.0.0.1 -p 5432 -t 3 }
}
exit $LASTEXITCODE
