# updateVersion.ps1 - stamp the version from version-*.txt (generateVersion) into package.json, which the app shows.
# Usage: pwsh scripts/version/updateVersion.ps1 (from anywhere). Changes package.json; without a version-*.txt it leaves it alone.
$ErrorActionPreference = 'Stop'
$repo = git -C $PSScriptRoot rev-parse --show-toplevel
Push-Location $repo
try {
    $file = Get-ChildItem -Path . -Filter 'version-*.txt' | Select-Object -First 1
    if (-not $file) {
        Write-Warning 'No version-*.txt; run scripts/version/generateVersion.ps1 first. package.json left as is.'
        return
    }
    $version = (Select-String -Path $file -Pattern '^version=(.*)$' | Select-Object -First 1).Matches[0].Groups[1].Value
    npm pkg set "version=$version"
    Write-Host "Stamped package.json with $version"
}
finally { Pop-Location }
