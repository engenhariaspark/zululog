# Mostra quantas vezes o Papa Yankee Logger foi baixado (contagem do GitHub).
# Para rodar: dois cliques em "Downloads Papa Yankee Logger.cmd" na Área de Trabalho.
$ErrorActionPreference = 'Stop'
try {
  $rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/engenhariaspark/zululog/releases?per_page=100' -Headers @{ 'User-Agent' = 'zululog-downloads' }
} catch {
  Write-Host 'Não consegui falar com o GitHub agora:' $_.Exception.Message -ForegroundColor Red
  exit 1
}

$botao = 0; $exe = 0; $msi = 0
foreach ($r in $rel) {
  foreach ($a in $r.assets) {
    if ($a.name -eq 'PapaYankeeLogger-setup.exe') { $botao += $a.download_count }
    elseif ($a.name -like '*-setup.exe') { $exe += $a.download_count }
    elseif ($a.name -like '*.msi') { $msi += $a.download_count }
  }
}

Write-Host ''
Write-Host '  Papa Yankee Logger - downloads contados pelo GitHub' -ForegroundColor Cyan
Write-Host '  ----------------------------------------'
Write-Host ('  Botão Download da bio do QRZ : {0}' -f $botao) -ForegroundColor Yellow
Write-Host ('  Instaladores .exe das versões: {0}' -f $exe)
Write-Host ('  Instaladores .msi            : {0}' -f $msi)
Write-Host ('  Versões publicadas           : {0} (última: {1})' -f $rel.Count, $rel[0].tag_name)
Write-Host ''
Write-Host '  Por versão (as 10 mais novas):'
$rel | Select-Object -First 10 | ForEach-Object {
  $n = ($_.assets | Where-Object { $_.name -like '*_x64-setup.exe' } | Measure-Object download_count -Sum).Sum
  Write-Host ('    {0,-9} {1,4}' -f $_.tag_name, $n)
}
Write-Host ''
Write-Host '  (os .exe das versões incluem o atualizador automático de quem já usa)'
