param([string]$RepoPath)
$ErrorActionPreference = 'Stop'
if (-not $RepoPath) { throw 'Specify -RepoPath with the path to your existing Git clone.' }
$source = $PSScriptRoot
$target = (Resolve-Path $RepoPath).Path
if (-not (Test-Path (Join-Path $target '.git'))) { throw 'Target must be an existing Git clone.' }
if ($source -eq $target) { throw 'Extract the ZIP to a separate folder first.' }
foreach ($item in Get-ChildItem -LiteralPath $source -Force) {
  if ($item.Name -in @('.git','node_modules','data','workspaces','dist')) { continue }
  Copy-Item -LiteralPath $item.FullName -Destination $target -Recurse -Force
}
Push-Location $target
try {
  node scripts/check-source.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Source check failed.' }
  git add --all
  if ($LASTEXITCODE -ne 0) { throw 'git add failed.' }
  git status --short
  Write-Host 'Review staged files, then run git commit and git push manually.'
} finally { Pop-Location }
