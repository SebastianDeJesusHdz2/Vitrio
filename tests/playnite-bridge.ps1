$ErrorActionPreference = 'Stop'

Add-Type @'
namespace Playnite.SDK.Plugins {
    public class LibraryPlugin {}
    public class ScriptMainMenuItem {
        public string Description { get; set; }
        public string FunctionName { get; set; }
        public string MenuSection { get; set; }
    }
}
'@

$temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$fixture = Join-Path $temp ('vitrio-bridge-test-' + [guid]::NewGuid().ToString('N'))
$modulePath = Join-Path $PSScriptRoot '../integrations/playnite/VitrioBridge/VitrioBridge.psm1'
$game = [pscustomobject]@{
    Id = [guid]::NewGuid()
    Name = 'Fixture game'
    Source = @{Name = 'Steam'}
    GameId = '123'
    IsInstalled = $true
}
$global:PlayniteApi = @{
    Addons = @{Plugins = @()}
    Database = @{Games = @($game)}
}

try {
    $module = Import-Module $modulePath -Force -PassThru
    $menu = VitrioBridge\GetMainMenuItems
    foreach ($name in @($menu.FunctionName, 'Write-VitrioLibrary', 'Get-VitrioCover', 'OnGameInstalled', 'OnGameUninstalled', 'OnLibraryUpdated')) {
        if (-not $module.ExportedCommands.ContainsKey($name)) { throw ('Missing Playnite command: ' + $name) }
    }
    $invokeExport = [scriptblock]::Create('VitrioBridge\Write-VitrioLibrary -Folder $fixture')
    $file = & $invokeExport
    $before = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    $game.IsInstalled = $false
    $null = & $invokeExport
    $after = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    if (!$before.complete -or !$after.complete -or !$before.games[0].installed -or $after.games[0].installed -or
        $after.games[0].steamId -ne '123' -or $before.libraryId -ne $after.libraryId) {
        throw 'Export did not preserve the game and library ID while refreshing install status.'
    }
    Write-Output 'Playnite bridge exported and refreshed its isolated fixture.'
}
finally {
    if ((Test-Path -LiteralPath $fixture) -and [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($fixture)) -eq $temp.TrimEnd('\')) {
        Remove-Item -LiteralPath $fixture -Recurse -Force
    }
}
