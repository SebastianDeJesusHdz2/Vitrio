$ErrorActionPreference = 'Stop'

function Write-VitrioLibrary {
    $folder = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'VitrioBridge'
    [IO.Directory]::CreateDirectory($folder) | Out-Null
    $identity = Join-Path $folder 'library-id.txt'
    if (-not [IO.File]::Exists($identity)) {
        [IO.File]::WriteAllText($identity, [Guid]::NewGuid().ToString('D'))
    }
    $names = @{}
    foreach ($plugin in $PlayniteApi.Addons.Plugins) {
        if ($plugin -is [Playnite.SDK.Plugins.LibraryPlugin]) {
            $names[$plugin.Id.ToString()] = $plugin.Name
        }
    }
    $games = @(
        foreach ($game in $PlayniteApi.Database.Games) {
            if (-not $game.Name) { continue }
            $source = $game.Source.Name
            if (-not $source) { $source = $names[$game.PluginId.ToString()] }
            if (-not $source) { $source = 'Playnite' }
            if ($source -match '^Itch(\.io)?$') { $source = 'itch.io' }
            if ($source -match '^Epic(?: Games)?(?: Store)?$') { $source = 'Epic Games' }
            $steamId = ''
            if ($source -eq 'Steam' -and $game.GameId -match '^\d+$') {
                $steamId = [string]$game.GameId
            } else {
                foreach ($link in $game.Links) {
                    if ($link.Url -match '^https://store\.steampowered\.com/app/(\d+)(?:/|$)') {
                        $steamId = $Matches[1]
                        break
                    }
                }
            }
            [ordered]@{
                id = $game.Id.ToString()
                title = $game.Name
                source = $source
                platforms = @($game.Platforms | ForEach-Object { $_.Name })
                installed = [bool]$game.IsInstalled
                steamId = $steamId
                year = if ($null -ne $game.ReleaseDate) { $game.ReleaseDate.Year } else { 0 }
            }
        }
    )
    $destination = Join-Path $folder 'playnite-export.json'
    $data = [ordered]@{
        schema = 1
        libraryId = [IO.File]::ReadAllText($identity).Trim()
        generatedAt = [DateTime]::UtcNow.ToString('o')
        complete = $true
        games = $games
    } | ConvertTo-Json -Depth 6 -Compress
    $temp = $destination + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    $previous = $temp + '.previous'
    try {
        [IO.File]::WriteAllText($temp, $data, (New-Object System.Text.UTF8Encoding($false)))
        if ([IO.File]::Exists($destination)) {
            [IO.File]::Replace($temp, $destination, $previous)
        } else {
            [IO.File]::Move($temp, $destination)
        }
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
        if ([IO.File]::Exists($previous)) { [IO.File]::Delete($previous) }
    }
    return $destination
}

function OnLibraryUpdated {
    param($eventArgs)
    try { Write-VitrioLibrary | Out-Null }
    catch { [Playnite.SDK.LogManager]::GetLogger().Error($_.Exception, 'Vitrio export failed') }
}
function OnApplicationStarted {
    param($eventArgs)
    OnLibraryUpdated $eventArgs
}
function ExportVitrioNow {
    param($actionArgs)
    try {
        $path = Write-VitrioLibrary
        $PlayniteApi.Dialogs.ShowMessage("Importa el archivo en Vitrio: $path", 'Exportar para Vitrio')
    } catch {
        $PlayniteApi.Dialogs.ShowMessage($_.Exception.Message, 'Vitrio')
    }
}
function GetMainMenuItems {
    param($menuArgs)
    $item = New-Object Playnite.SDK.Plugins.ScriptMainMenuItem
    $item.Description = 'Exportar biblioteca'
    $item.FunctionName = 'ExportVitrioNow'
    $item.MenuSection = '@Vitrio'
    return $item
}
Export-ModuleMember -Function OnApplicationStarted, OnLibraryUpdated, GetMainMenuItems, ExportVitrioNow
