$ErrorActionPreference = 'Stop'

function Get-VitrioCover {
    param($Game, [string]$Directory, [string]$Source)
    if (-not $source -or $source -match '^https?://') { return $null }
    $original = $null
    $thumb = $null
    $drawing = $null
    $temp = $null
    try {
        if (-not [IO.Path]::IsPathRooted($source)) { $source = $PlayniteApi.Database.GetFullFilePath($source) }
        if (-not $source -or -not [IO.File]::Exists($source)) { return $null }
        $file = Get-Item -LiteralPath $source
        if ($file.Length -gt 32MB) { return $null }
        $name = '{0}-{1}-{2}.jpg' -f $Game.Id.ToString('N'), $file.LastWriteTimeUtc.Ticks, $file.Length
        $destination = Join-Path $Directory $name
        if ([IO.File]::Exists($destination) -and (Get-Item -LiteralPath $destination).Length -gt 1024) { return $name }
        $original = [Drawing.Image]::FromFile($file.FullName)
        if ($original.Width -lt 32 -or $original.Height -lt 32) { return $null }
        if ([IO.File]::Exists($destination)) { return $name }
        $scale = [Math]::Min(1, [Math]::Min(320.0 / $original.Width, 480.0 / $original.Height))
        $thumb = New-Object Drawing.Bitmap ([Math]::Max(1,[int]($original.Width*$scale))),([Math]::Max(1,[int]($original.Height*$scale)))
        $drawing = [Drawing.Graphics]::FromImage($thumb)
        $drawing.Clear([Drawing.Color]::FromArgb(25,35,31))
        $drawing.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $drawing.DrawImage($original, 0, 0, $thumb.Width, $thumb.Height)
        $temp = $destination + '.tmp'
        $thumb.Save($temp, [Drawing.Imaging.ImageFormat]::Jpeg)
        [IO.File]::Move($temp, $destination)
        return $name
    } catch {
        return $null
    } finally {
        if ($drawing) { $drawing.Dispose() }
        if ($thumb) { $thumb.Dispose() }
        if ($original) { $original.Dispose() }
        if ($temp -and [IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
}

function Write-VitrioLibrary {
    param([string]$Folder = (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'VitrioBridge'))
    [IO.Directory]::CreateDirectory($folder) | Out-Null
    $covers = Join-Path $folder 'covers'
    [IO.Directory]::CreateDirectory($covers) | Out-Null
    Add-Type -AssemblyName System.Drawing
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
            $cover = VitrioBridge\Get-VitrioCover -Game $game -Directory $covers -Source $game.CoverImage
            if (-not $cover) {
                $cover = VitrioBridge\Get-VitrioCover -Game $game -Directory $covers -Source $game.BackgroundImage
            }
            [ordered]@{
                id = $game.Id.ToString()
                title = $game.Name
                source = $source
                platforms = @($game.Platforms | ForEach-Object { $_.Name })
                installed = [bool]$game.IsInstalled
                favorite = [bool]$game.Favorite
                cover = $cover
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
    try { VitrioBridge\Write-VitrioLibrary | Out-Null }
    catch { [Playnite.SDK.LogManager]::GetLogger().Error($_.Exception, 'Vitrio export failed') }
}
function OnApplicationStarted {
    param($eventArgs)
    VitrioBridge\OnLibraryUpdated $eventArgs
}
function OnGameInstalled {
    param($eventArgs)
    VitrioBridge\OnLibraryUpdated $eventArgs
}
function OnGameUninstalled {
    param($eventArgs)
    VitrioBridge\OnLibraryUpdated $eventArgs
}
function ExportVitrioNow {
    param($actionArgs)
    try {
        $path = VitrioBridge\Write-VitrioLibrary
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
Export-ModuleMember -Function OnApplicationStarted, OnLibraryUpdated, OnGameInstalled, OnGameUninstalled, GetMainMenuItems, ExportVitrioNow, Write-VitrioLibrary, Get-VitrioCover
