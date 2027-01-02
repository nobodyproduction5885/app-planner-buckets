param([Parameter(Mandatory)][ValidateSet('dev','verify:source')][string]$Task)
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    $node = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
    $npm = (Get-Command npm.cmd -CommandType Application -ErrorAction Stop).Source
    $versionText = & $node -p 'process.versions.node'
    if ($LASTEXITCODE -ne 0) { throw 'Cannot determine Node.js version.' }
    $version = [Version]$versionText
    if (!(($version.Major -eq 22 -and $version.Minor -ge 13) -or $version.Major -eq 24)) {
        throw "Unsupported Node.js $version. Use Node 22.13+ (22.x) or 24.x."
    }
    & $node scripts/security/privacy.mjs --environment
    if ($LASTEXITCODE -ne 0) { throw 'Environment check failed.' }
    if ($Task -eq 'verify:source' -or !(Test-Path -LiteralPath 'node_modules/.bin/vite.cmd')) {
        & $npm ci --ignore-scripts --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw 'Locked npm installation failed.' }
    }
    & $npm run $Task
    if ($LASTEXITCODE -ne 0) { throw "npm run $Task failed." }
} finally {
    Pop-Location
}
