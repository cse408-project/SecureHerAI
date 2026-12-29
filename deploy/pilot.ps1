[CmdletBinding()]
param(
    [ValidateSet('status', 'start', 'stop')]
    [string]$Action = 'status'
)

$ErrorActionPreference = 'Stop'
if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
    $env:Path = "${env:ProgramFiles}\Microsoft SDKs\Azure\CLI2\wbin;$env:Path"
}
function Invoke-PilotCli {
    $result = & az @args --only-show-errors --output json
    if ($LASTEXITCODE -ne 0) { throw 'Azure command failed. Check az login and the selected subscription.' }
    if ($result) { $result | ConvertFrom-Json }
}

$group = 'rg-secureher-pilot'
$vm = 'secureher-pilot'
$account = Invoke-PilotCli account show
if ($account.name -ne 'Azure for Students' -or $account.state -ne 'Enabled') {
    throw 'Select the enabled Azure for Students subscription.'
}
$id = "/subscriptions/$($account.id)/resourceGroups/$group/providers/Microsoft.Compute/virtualMachines/$vm"
function Get-PilotState {
    $view = Invoke-PilotCli vm get-instance-view --ids $id
    ($view.instanceView.statuses | Where-Object { $_.code -like 'PowerState/*' }).code
}

$state = Get-PilotState
if ($Action -eq 'stop') {
    if ($state -ne 'PowerState/deallocated') {
        Write-Output 'Deallocating the pilot VM...'
        Invoke-PilotCli vm deallocate --ids $id | Out-Null
        $state = Get-PilotState
    }
    if ($state -ne 'PowerState/deallocated') { throw "Deallocation unconfirmed. Azure returned $state." }
} else {
    $workflow = Invoke-PilotCli resource show -g $group --resource-type Microsoft.Logic/workflows --name secureher-nightly-stop --api-version 2019-05-01
    $definition = $workflow.properties.definition
    $timer = $definition.triggers.MidnightDhaka.recurrence
    $request = $definition.actions.DeallocatePilot.inputs
    if ($workflow.properties.state -ne 'Enabled' -or $timer.frequency -ne 'Day' -or $timer.interval -ne 1 -or
        ($timer.timeZone -and $timer.timeZone -ne 'UTC') -or ($timer.schedule.hours -join ',') -ne '18' -or
        ($timer.schedule.minutes -join ',') -ne '0' -or $request.method -ne 'POST' -or
        $request.uri -ne "https://management.azure.com$id/deallocate?api-version=2024-11-01" -or
        $request.authentication.type -ne 'ManagedServiceIdentity') {
        throw "VM state is $state. Midnight shutdown is unconfirmed. Use pilot.cmd stop if needed."
    }
    Write-Output 'Daily shutdown at midnight in Bangladesh.'
    if ([DateTime]::UtcNow -lt [DateTimeOffset]::Parse('2027-01-12T14:00:00Z').UtcDateTime) {
        Write-Output 'Evening preview scheduled for 7-8 pm Bangladesh time through January 12, 2027.'
    }
    if ($Action -eq 'start' -and $state -ne 'PowerState/running') {
        if ($state -notin 'PowerState/deallocated','PowerState/stopped') { throw "Wait for $state to finish." }
        $localTime = [DateTime]::UtcNow.AddHours(6)
        if ($localTime.Hour -eq 23 -and $localTime.Minute -ge 30) {
            throw 'Too close to the shutdown window. Start again after midnight Bangladesh time.'
        }
        Write-Output 'Starting the pilot VM...'
        Invoke-PilotCli vm start --ids $id | Out-Null
        $state = Get-PilotState
        if ($state -ne 'PowerState/running') { throw "Startup unconfirmed. Azure returned $state." }
    }
}
Write-Output "Azure VM status is $state."
