# One-time setup for the Deploy workflow, run by the owner on the own PC. Load the deploy key first (ssh-add).
# It creates a separate SSH key for GitHub, allows it on the server, stores it and the settings as secrets of the
# private repository and makes dev that repository's default branch. The new private key is deleted locally afterwards.
# To withdraw the access, remove the line ending in "smtw-github-deploy" from ~/.ssh/authorized_keys on the server.
$ErrorActionPreference = 'Stop'
$repo = 'Mewrilah-Momiji/smt_watcher_beta'
$root = Split-Path $PSScriptRoot -Parent
$ssh = "$env:SystemRoot\System32\OpenSSH\ssh.exe"
$keygen = "$env:SystemRoot\System32\OpenSSH\ssh-keygen.exe"

function Read-Settings($file) {
    $values = @{}
    foreach ($line in Get-Content -Encoding UTF8 (Join-Path $root $file)) {
        if ($line -match '^([A-Z_]+)=(.*)$') { $values[$Matches[1]] = $Matches[2].Trim() }
    }
    $values
}
function Assert-Success($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed." } }
function Write-Plain($path, $lines) { [IO.File]::WriteAllText($path, (($lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false)) }
function Set-Secret($name, $file) {
    cmd /c "gh secret set $name -R $repo < `"$file`""
    Assert-Success "Storing $name"
}

gh auth status | Out-Null
Assert-Success 'GitHub login'
$deploy = Read-Settings '.deploy.env'
$target = "$($deploy.SSH_USER)@$($deploy.SSH_HOST)"
$work = Join-Path $env:TEMP ("smtw-setup-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $work | Out-Null
try {
    $key = Join-Path $work 'key'
    & $keygen -q -t ed25519 -N '""' -C 'smtw-github-deploy' -f $key
    Assert-Success 'Creating the key'

    # "restrict" forbids forwarding and terminals. Older lines of an earlier run are replaced.
    $line = 'restrict ' + (Get-Content "$key.pub")
    $line | & $ssh -o BatchMode=yes $target "umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; cp ~/.ssh/authorized_keys ~/.ssh/authorized_keys.bak; { grep -v 'smtw-github-deploy' ~/.ssh/authorized_keys.bak; tr -d '\r'; } > ~/.ssh/authorized_keys"
    Assert-Success 'Adding the key on the server (is the deploy key loaded with ssh-add?)'

    & $ssh -i $key -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes $target true
    if ($LASTEXITCODE -ne 0) {
        throw "The server does not accept the new key. Add this public key in KAS, then run the script again: $line"
    }

    $known = & $keygen -F $deploy.SSH_HOST | Where-Object { $_ -notmatch '^#' }
    if (-not $known) { throw "$($deploy.SSH_HOST) is not in known_hosts." }
    Write-Plain "$work\known" $known
    # Only what the SSH deploy needs: the FTP password stays on this PC.
    Write-Plain "$work\deploy" (@('SSH_HOST', 'SSH_USER', 'SSH_ROOT', 'FTP_DIR', 'PRIVATE_DIR') | ForEach-Object { "$_=$($deploy[$_])" })
    Write-Plain "$work\site" (Get-Content -Encoding UTF8 (Join-Path $root '.env.local'))

    Set-Secret 'DEPLOY_SSH_KEY' $key
    Set-Secret 'DEPLOY_KNOWN_HOSTS' "$work\known"
    Set-Secret 'DEPLOY_ENV' "$work\deploy"
    Set-Secret 'SITE_ENV' "$work\site"

    gh repo edit $repo --default-branch dev
    Assert-Success 'Changing the default branch'
    gh workflow run deploy.yml -R $repo -f mode=check -f ref=dev
    Assert-Success 'Starting the check run'
    Write-Host "Done. The check run (no upload) is starting: https://github.com/$repo/actions/workflows/deploy.yml"
}
finally {
    Remove-Item -Recurse -Force $work
}
