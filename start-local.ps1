param([int]$Port = 8765)
Set-Location -LiteralPath $PSScriptRoot
python -m market.server --port $Port
