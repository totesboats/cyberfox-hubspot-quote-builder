<#
.SYNOPSIS
  Puts the 2027 AutoElevate SKUs and the Timus SASE Endpoint Plans live in the Quote Builder and retires the
  CyberFOX Bundles and Password Boss User Packs (Jan 1 2027 switch).

.DESCRIPTION
  The Quote Builder only offers products that are Active and tagged, so the switch is just product status changes in
  HubSpot. No code push and no tag-products run are needed. Steps, in this order:
    1. AutoElevate - Standard 2026 / Advanced 2026: every Active product -> Inactive   (expected 210)
    2. AutoElevate - Standard / Advanced (2027, no year): every Inactive product -> Active (expected 208)
    3. Timus - Advanced 2026: SATGAT, SATGAT II, SATGAT III -> Inactive (expected 3; Monthly Minimum stays Active for co-terms)
    4. Timus: the SASE Endpoint Plans (Timus-SASE-* SKUs) -> Active (expected 54)
    5. Bundles - 2026: the CyberFOX Bundle SKUs -> Inactive (expected 8; Bundles are sunset)
    6. Password Boss - 2026: the User Packs -> Inactive (expected 9). The builder still co-terms companies whose
       PM Current Plan is a pack plan on these, so push the Dec 30 2026 builder change before running this.
    7. Password Boss 6: the legacy 500 User Packs (PB-500-User-Pack, -ENT, -Annual-Pack-ENT) -> Inactive (expected 3)
  Old products go off just before new ones go on, so the builder never offers two prices for the same plan.
  Every change is written to switch-2027-skus-log.csv (next to the repo root; *.csv is never pushed) for -Rollback.
  Afterwards: update the Timus quote templates by hand and smoke-test (NEW-PRICE-BOOK.md).

  Token: paste a HubSpot private app token with crm.objects.products read + write when asked. It is only kept in
  memory for this run and never saved or printed.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\switch-2027-skus.ps1
  Preview only: finds the products and shows the counts. Changes nothing.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\switch-2027-skus.ps1 -Apply
  Makes the switch (asks you to type GO first).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\switch-2027-skus.ps1 -Rollback
  Puts every product in the log back to the status it had before.
#>
param(
  [switch]$Apply,
  [switch]$Rollback,
  [switch]$Force  # run even if a count differs from what was expected on Dec 30 2026
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Base = 'https://api.hubapi.com'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$LogPath = Join-Path $RepoRoot 'switch-2027-skus-log.csv'

# HubSpot folder values (the 2027 AutoElevate folders carry HubSpot's auto-generated suffix).
$AE27Folders = @(
  'AutoElevate - Standard (auto_generated_8491b6c7-8d8c-427c-9579-2ce007b006d2)',
  'AutoElevate - Advanced (auto_generated_568a5cc0-750b-4e3e-a0a3-406064f01090)'
)
$AE26Folders = @('AutoElevate - Standard 2026', 'AutoElevate - Advanced 2026')

$Steps = @(
  @{ Name = 'AutoElevate 2026 -> Inactive'; To = 'inactive'; Expected = 210
     Filters = @(@{ propertyName = 'hs_folder'; operator = 'IN'; values = $AE26Folders },
                 @{ propertyName = 'hs_status'; operator = 'EQ'; value = 'active' }) },
  @{ Name = 'AutoElevate 2027 -> Active'; To = 'active'; Expected = 208
     Filters = @(@{ propertyName = 'hs_folder'; operator = 'IN'; values = $AE27Folders },
                 @{ propertyName = 'hs_status'; operator = 'EQ'; value = 'inactive' }) },
  @{ Name = 'Timus SATGAT, SATGAT II, SATGAT III -> Inactive'; To = 'inactive'; Expected = 3
     Filters = @(@{ propertyName = 'hs_folder'; operator = 'EQ'; value = 'Timus - Advanced 2026' },
                 @{ propertyName = 'qb_component'; operator = 'EQ'; value = 'satgat' },
                 @{ propertyName = 'hs_status'; operator = 'EQ'; value = 'active' }) },
  @{ Name = 'Timus SASE Endpoint Plans -> Active'; To = 'active'; Expected = 54; SkuLike = 'Timus-SASE-*'
     Filters = @(@{ propertyName = 'hs_folder'; operator = 'EQ'; value = 'Timus' },
                 @{ propertyName = 'hs_status'; operator = 'EQ'; value = 'inactive' }) },
  @{ Name = 'CyberFOX Bundles 2026 -> Inactive'; To = 'inactive'; Expected = 8
     Filters = @(@{ propertyName = 'hs_folder'; operator = 'EQ'; value = 'Bundles - 2026' },
                 @{ propertyName = 'hs_status'; operator = 'EQ'; value = 'active' }) },
  # The Quote Builder still co-terms companies on a pack plan with these (it loads them even when inactive).
  @{ Name = 'Password Boss 2026 User Packs -> Inactive'; To = 'inactive'; Expected = 9
     Filters = @(@{ propertyName = 'hs_folder'; operator = 'EQ'; value = 'Password Boss - 2026' },
                 @{ propertyName = 'hs_status'; operator = 'EQ'; value = 'active' }) },
  @{ Name = 'Password Boss legacy 500 User Packs -> Inactive'; To = 'inactive'; Expected = 3
     SkuIn = @('PB-500-User-Pack', 'PB-500-User-Pack-ENT', 'PB-500-User-Annual-Pack-ENT')
     Filters = @(@{ propertyName = 'hs_folder'; operator = 'EQ'; value = 'Password Boss 6 (auto_generated_f09f610d)' },
                 @{ propertyName = 'hs_status'; operator = 'EQ'; value = 'active' }) }
)

function Get-Token {
  $secure = Read-Host 'Paste a HubSpot private app token (products read + write). Input is hidden' -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

function Invoke-HS([string]$Method, [string]$Path, $Body) {
  for ($attempt = 1; $attempt -le 5; $attempt++) {
    try {
      $params = @{ Method = $Method; Uri = "$Base$Path"; Headers = @{ Authorization = "Bearer $script:Token" }; ContentType = 'application/json' }
      if ($Body) { $params.Body = ($Body | ConvertTo-Json -Depth 10 -Compress) }
      return Invoke-RestMethod @params
    } catch {
      $code = $null
      if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
      if ($code -eq 429 -or $code -ge 500) { Start-Sleep -Seconds (2 * $attempt); continue }
      $detail = if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $_.ErrorDetails.Message } else { $_.Exception.Message }
      throw "HubSpot $Method $Path failed ($code): $detail"
    }
  }
  throw "HubSpot $Method $Path kept failing after 5 tries."
}

function Find-Products($Step) {
  $found = @()
  $after = $null
  do {
    $body = @{ filterGroups = @(@{ filters = $Step.Filters }); properties = @('name', 'hs_sku', 'hs_status', 'hs_folder'); limit = 100 }
    if ($after) { $body.after = $after }
    $res = Invoke-HS 'POST' '/crm/v3/objects/products/search' $body
    $found += @($res.results)
    $after = if ($res.paging -and $res.paging.next) { $res.paging.next.after } else { $null }
  } while ($after)
  if ($Step.SkuLike) { $found = @($found | Where-Object { $_.properties.hs_sku -like $Step.SkuLike }) }
  if ($Step.SkuIn) { $found = @($found | Where-Object { $Step.SkuIn -contains $_.properties.hs_sku }) }
  return $found
}

function Set-Status([array]$Ids, [string]$To) {
  for ($i = 0; $i -lt $Ids.Count; $i += 100) {
    $chunk = @($Ids[$i..([Math]::Min($i + 99, $Ids.Count - 1))])
    $inputs = @($chunk | ForEach-Object { @{ id = "$_"; properties = @{ hs_status = $To } } })
    Invoke-HS 'POST' '/crm/v3/objects/products/batch/update' @{ inputs = $inputs } | Out-Null
  }
}

$script:Token = Get-Token
if (-not $script:Token) { Write-Host 'No token entered. Nothing was changed.' -ForegroundColor Yellow; exit 1 }

# ------------------------------------------------------------------------------------------------ rollback
if ($Rollback) {
  if (-not (Test-Path $LogPath)) { Write-Host "No log at $LogPath, so there is nothing to roll back." -ForegroundColor Yellow; exit 1 }
  $rows = @(Import-Csv $LogPath)
  Write-Host "Rolling back $($rows.Count) products from $LogPath" -ForegroundColor Cyan
  # Reverse order: new products off first, then the old ones back on.
  foreach ($group in @($rows | Group-Object Step | Sort-Object { [int]($_.Group[0].Order) } -Descending)) {
    $from = $group.Group[0].From
    Set-Status @($group.Group | ForEach-Object { $_.Id }) $from
    Write-Host ("  {0}: {1} products set back to {2}" -f $group.Name, $group.Count, $from)
  }
  Rename-Item $LogPath ("switch-2027-skus-log.rolled-back-{0:yyyyMMdd-HHmmss}.csv" -f (Get-Date))
  Write-Host 'Rollback done. Switch the Timus quote templates back too if you changed them.' -ForegroundColor Green
  exit 0
}

# ------------------------------------------------------------------------------------------------ preview
Write-Host ''
Write-Host 'Finding products...' -ForegroundColor Cyan
$plan = @()
$mismatch = $false
$order = 0
foreach ($step in $Steps) {
  $order++
  $products = @(Find-Products $step)
  $plan += @{ Step = $step; Products = $products; Order = $order }
  $ok = $products.Count -eq $step.Expected
  if (-not $ok) { $mismatch = $true }
  $color = if ($ok) { 'Green' } else { 'Yellow' }
  Write-Host ("  {0}. {1}: {2} found (expected {3})" -f $order, $step.Name, $products.Count, $step.Expected) -ForegroundColor $color
}
Write-Host ''

if ($mismatch) {
  Write-Host 'A count differs from what was expected on Dec 30 2026 (or part of the switch is already done).' -ForegroundColor Yellow
  if (-not $Force) { Write-Host 'Nothing was changed. Check the products in HubSpot, then re-run, or add -Force to switch what was found.' -ForegroundColor Yellow; exit 1 }
}
if (-not $Apply) { Write-Host 'Preview only. Nothing was changed. Re-run with -Apply to make the switch.' -ForegroundColor Cyan; exit 0 }

$answer = Read-Host 'Type GO to switch the Quote Builder to the 2027 SKUs now'
if ($answer -cne 'GO') { Write-Host 'Cancelled. Nothing was changed.' -ForegroundColor Yellow; exit 1 }

# ------------------------------------------------------------------------------------------------ apply
$stamp = (Get-Date).ToString('s')
foreach ($item in $plan) {
  $step = $item.Step
  if ($item.Products.Count -eq 0) { Write-Host "  $($step.Name): nothing to do"; continue }
  $from = if ($step.To -eq 'active') { 'inactive' } else { 'active' }
  # Log first, so a failure part-way through can still be rolled back.
  $item.Products | ForEach-Object {
    [pscustomobject]@{ Order = $item.Order; Step = $step.Name; Id = $_.id; Sku = $_.properties.hs_sku; Name = $_.properties.name; From = $from; To = $step.To; At = $stamp }
  } | Export-Csv $LogPath -NoTypeInformation -Append
  Set-Status @($item.Products | ForEach-Object { $_.id }) $step.To
  Write-Host ("  {0}: {1} products set to {2}" -f $step.Name, $item.Products.Count, $step.To) -ForegroundColor Green
}

# ------------------------------------------------------------------------------------------------ verify
Write-Host ''
Write-Host 'Checking...' -ForegroundColor Cyan
$left = 0
foreach ($step in $Steps) { $n = @(Find-Products $step).Count; $left += $n; Write-Host ("  {0}: {1} still to change" -f $step.Name, $n) }
Write-Host ''
if ($left -eq 0) {
  Write-Host 'Done. The Quote Builder now offers the 2027 AutoElevate SKUs and the Timus SASE Endpoint Plans; Bundles and User Packs are off.' -ForegroundColor Green
  Write-Host 'Next: update the Timus quote templates, then smoke-test on the test deal (NEW-PRICE-BOOK.md).' -ForegroundColor Green
} else {
  Write-Host "$left products did not change (HubSpot search can lag a few seconds). Re-run the preview in a minute to check." -ForegroundColor Yellow
}
Write-Host "Log: $LogPath"
