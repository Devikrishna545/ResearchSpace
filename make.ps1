param([string]$Task = "test")
$Backend = Join-Path $PSScriptRoot "backend"
switch ($Task) {
  "install" { Set-Location $Backend; python -m pip install -e . }
  "run" { Set-Location $Backend; python -m uvicorn app.main:create_app --factory --reload --host 0.0.0.0 --port 8000 }
  "test" { Set-Location $Backend; python -m pytest }
  "lint" { Set-Location $Backend; python -m compileall app tests }
  default { Write-Error "Unknown task: $Task"; exit 1 }
}
