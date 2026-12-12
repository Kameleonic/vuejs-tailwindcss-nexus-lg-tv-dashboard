param(
  [Parameter(Mandatory = $true)]
  [string]$TaskFile
)

$ErrorActionPreference = 'Stop'
$workspaceRoot = (Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
$taskPath = (Resolve-Path -LiteralPath (Join-Path $workspaceRoot $TaskFile)).Path
if (-not $taskPath.StartsWith($workspaceRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'Task prompt must be inside the Nexus TV workspace.'
}

$prompt = Get-Content -LiteralPath $taskPath -Raw
$claude = (Get-Command claude -ErrorAction Stop).Source
Set-Location $workspaceRoot
$prompt | & $claude --print --input-format text --model haiku --permission-mode acceptEdits --tools Read,Edit,Write
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
