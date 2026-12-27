# Read-only preflight for the SecureHerAI student pilot.
[CmdletBinding()]
param(
    [ValidateRange(0, 730)]
    [int]$MonthlyHours = 120
)

$ErrorActionPreference = 'Stop'
$region = 'indonesiacentral'
$size = 'Standard_B2als_v2'

function Get-AzureJson {
    $result = & az @args --only-show-errors --output json
    if ($LASTEXITCODE -ne 0) { throw 'Azure CLI request failed. Check your login and subscription.' }
    $result | ConvertFrom-Json
}

$account = Get-AzureJson account show
if ($account.name -ne 'Azure for Students' -or $account.state -ne 'Enabled') {
    throw 'Select the enabled Azure for Students subscription before running this check.'
}

Write-Output "Azure for Students is enabled. Checking $region / $size."
$issues = @()
foreach ($namespace in 'Microsoft.Compute', 'Microsoft.Network', 'Microsoft.Logic') {
    $provider = Get-AzureJson provider show --namespace $namespace --query registrationState
    if ($provider -ne 'Registered') { $issues += "$namespace is $provider." }
}

$sku = Get-AzureJson vm list-skus --location $region --resource-type virtualMachines --size $size |
    Where-Object { $_.name -eq $size }
if (-not $sku) {
    $issues += "Azure did not list $size for this subscription in $region."
} else {
    $usage = Get-AzureJson vm list-usage --location $region
    foreach ($family in 'cores', $sku.family) {
        $row = $usage | Where-Object { $_.name.value -eq $family }
        if (-not $row) {
            $issues += "Azure returned no quota for $family."
        } elseif (($row.limit - $row.currentValue) -lt 2) {
            $issues += "Fewer than two available vCPUs for $family."
        }
    }
}

$filter = "armRegionName eq '$region' and priceType eq 'Consumption' and " +
    "(armSkuName eq '$size' or meterName eq 'E4 LRS Disk' or meterName eq 'Standard IPv4 Static Public IP')"
$url = 'https://prices.azure.com/api/retail/prices?$filter=' + [Uri]::EscapeDataString($filter)
$prices = (Invoke-RestMethod -Uri $url -TimeoutSec 30).Items
function Get-PilotRate($product, $meter, $unit) {
    $rows = @($prices | Where-Object {
        $_.productName -eq $product -and $_.meterName -eq $meter -and
        $_.currencyCode -eq 'USD' -and $_.unitOfMeasure -eq $unit
    })
    if ($rows.Count -ne 1 -or $rows[0].retailPrice -le 0) {
        throw "Could not establish a unique USD retail rate for $meter."
    }
    [decimal]$rows[0].retailPrice
}

$compute = Get-PilotRate 'Virtual Machines Basv2 Series' 'B2als v2' '1 Hour'
$disk = Get-PilotRate 'Standard SSD Managed Disks' 'E4 LRS Disk' '1/Month'
$ip = Get-PilotRate 'IP Addresses' 'Standard IPv4 Static Public IP' '1 Hour'
$fixedCost = $disk + 730 * $ip
Write-Output "USD rates for Linux compute per hour $compute, 32 GiB SSD per month $disk, IPv4 per hour $ip."
foreach ($hours in @($MonthlyHours, 730) | Select-Object -Unique) {
    Write-Output ('{0} VM hours per month with disk and IP retained costs about USD {1:F2}.' -f $hours, ($fixedCost + $compute * $hours))
}
Write-Output 'Excludes traffic, operations, taxes and credits. Check your remaining credit separately.'
if ($issues.Count) {
    foreach ($issue in $issues) { Write-Warning $issue }
    exit 1
}
Write-Output 'Provider and quota checks passed. Regional capacity is subject to availability.'
