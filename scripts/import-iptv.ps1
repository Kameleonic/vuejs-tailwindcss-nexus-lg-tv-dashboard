param(
  [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$Playlist,
  [string]$Guide,
  [switch]$EnablePlayback,
  [string]$Output = (Join-Path $HOME '.nexus-tv/iptv.json')
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:MaxPlaylistBytes = 16MB
$script:MaxGuideFileBytes = 64MB
$script:MaxGuideExpandedBytes = 250MB
$script:MaxChannels = 10000
$script:MaxProgrammes = 100000
$script:MaxProgrammesPerChannel = 1000
$script:MaxOutputBytes = 32MB

# Repeated exact tvg-id values merge into the first playlist entry.

function Get-SafeLabel([string]$Value, [int]$Limit = 180) {
  if ($null -eq $Value) { return '' }
  $clean = [regex]::Replace($Value, '[\p{Cc}\p{Cf}]', '')
  $clean = [regex]::Replace($clean, '(?i)\b(username|user|password|pass|token|secret|api[_-]?key|access[_-]?token)=([^\s&]+)', '$1=[redacted]')
  $clean = [regex]::Replace($clean, '(?i)\b[a-z][a-z0-9+.-]*://[^\s<>"'']+', '[link removed]').Trim()
  if ($clean.Length -gt $Limit) { $clean = $clean.Substring(0, $Limit).Trim() }
  return $clean
}

function Get-ExtInfAttribute([string]$Text, [string]$Name) {
  $pattern = '(?:^|\s)' + [regex]::Escape($Name) + '=(?:"([^"]*)"|''([^'']*)''|([^,\s]*))'
  $match = [regex]::Match($Text, $pattern, [Text.RegularExpressions.RegexOptions]::IgnoreCase)
  if (-not $match.Success) { return '' }
  for ($index = 1; $index -le 3; $index++) {
    if ($match.Groups[$index].Success) { return $match.Groups[$index].Value }
  }
  return ''
}

function Get-ExtInfName([string]$Text) {
  $quote = [char]0
  for ($index = 0; $index -lt $Text.Length; $index++) {
    $character = $Text[$index]
    if ($quote -ne [char]0) {
      if ($character -eq '\' -and $index + 1 -lt $Text.Length) { $index++; continue }
      if ($character -eq $quote) { $quote = [char]0 }
      continue
    }
    if ($character -eq '"' -or $character -eq "'") { $quote = $character; continue }
    if ($character -eq ',') { return (Get-SafeLabel $Text.Substring($index + 1) 180) }
  }
  return ''
}

function Assert-LocalPath([string]$Path) {
  if ($Path -match '^[a-z][a-z0-9+.-]*://' -or $Path.StartsWith('\\') -or $Path.StartsWith('//')) {
    throw 'Only local filesystem paths are accepted; URL and UNC paths are not allowed.'
  }
}

function Get-OpaqueId([string]$Source) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($Source)
    return ([BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '').Substring(0, 24).ToLowerInvariant())
  } finally { $sha.Dispose() }
}

function Read-PlaylistChannels([string]$Path) {
  $info = Get-Item -LiteralPath $Path -ErrorAction Stop
  if ($info.Length -gt $script:MaxPlaylistBytes) { throw 'Playlist exceeds the 16 MiB limit.' }
  if ($info.Extension.ToLowerInvariant() -notin @('.m3u', '.m3u8')) { throw 'Playlist must use .m3u or .m3u8.' }
  $reader = [IO.StreamReader]::new($Path, [Text.Encoding]::UTF8, $true)
  $channels = [Collections.Generic.List[object]]::new()
  $byId = [Collections.Generic.Dictionary[string, object]]::new([StringComparer]::Ordinal)
  $pending = $null
  try {
    while ($null -ne ($line = $reader.ReadLine())) {
      $line = $line.Trim()
      if ($line.StartsWith('#EXT-X-', [StringComparison]::OrdinalIgnoreCase)) { throw 'HLS playlists are not supported; provide a channel M3U playlist.' }
      if ($line.StartsWith('#EXTINF:', [StringComparison]::OrdinalIgnoreCase)) {
        $pending = [pscustomobject]@{ tvgId = (Get-ExtInfAttribute $line 'tvg-id').Trim(); group = (Get-SafeLabel (Get-ExtInfAttribute $line 'group-title') 100); name = (Get-ExtInfName $line) }
        continue
      }
      if (-not $pending -or -not $line -or $line.StartsWith('#')) { continue }
      $candidate = $null
      if ([Uri]::TryCreate($line, [UriKind]::Absolute, [ref]$candidate) -and $candidate.Scheme -in @('http', 'https') -and $pending.name) {
        if ($pending.tvgId) { $identity = 'tvg:' + $pending.tvgId }
        else { $identity = 'fallback:' + $pending.name + '|' + $pending.group + '|' + $line }
        $id = Get-OpaqueId $identity
        if (-not $byId.ContainsKey($id)) {
          if ($channels.Count -ge $script:MaxChannels) { throw 'Playlist exceeds the 10,000 channel limit.' }
          $channel = [pscustomobject]@{ id = $id; sourceId = $pending.tvgId; name = $pending.name; group = $pending.group; programmes = [Collections.Generic.List[object]]::new() }
          if ($EnablePlayback -and $candidate.IsDefaultPort -and !$candidate.UserInfo -and
              $candidate.AbsolutePath.EndsWith('.m3u8', [StringComparison]::OrdinalIgnoreCase) -and $line.Length -le 8192) {
            $channel | Add-Member -NotePropertyName hls -NotePropertyValue $line
          }
          $byId.Add($id, $channel)
          $channels.Add($channel)
        }
      }
      $pending = $null
    }
  } finally { $reader.Dispose() }
  return $channels.ToArray()
}

function Convert-XmlTvTime([string]$Value) {
  if ($Value -notmatch '^\s*(\d{14})(?:\s*(Z|[+-]\d{4}))?\s*$') { return $null }
  $date = [DateTime]::ParseExact($Matches[1], 'yyyyMMddHHmmss', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None)
  $zone = $Matches[2]
  if (-not $zone -or $zone -eq 'Z') { $offset = [TimeSpan]::Zero }
  else {
    $sign = if ($zone[0] -eq '-') { -1 } else { 1 }
    $hours = [int]$zone.Substring(1, 2)
    $minutes = [int]$zone.Substring(3, 2)
    if ($hours -gt 14 -or $minutes -gt 59 -or ($hours -eq 14 -and $minutes -ne 0)) { return $null }
    $offset = [TimeSpan]::FromMinutes($sign * ($hours * 60 + $minutes))
  }
  return [DateTimeOffset]::new([DateTime]::SpecifyKind($date, [DateTimeKind]::Unspecified), $offset).ToUnixTimeMilliseconds()
}

function Read-GuideBytes([string]$Path) {
  $info = Get-Item -LiteralPath $Path -ErrorAction Stop
  if ($info.Length -gt $script:MaxGuideFileBytes) { throw 'Guide exceeds the 64 MiB compressed/file limit.' }
  $compressed = $info.Extension -ieq '.gz'
  if (-not $compressed -and $info.Extension.ToLowerInvariant() -notin @('.xml', '.xmltv')) { throw 'Guide must be XMLTV or gzip-compressed XMLTV.' }
  $file = [IO.File]::OpenRead($Path)
  $stream = $file
  $memory = [IO.MemoryStream]::new()
  try {
    if ($compressed) { $stream = [IO.Compression.GzipStream]::new($file, [IO.Compression.CompressionMode]::Decompress, $true) }
    $buffer = [byte[]]::new(65536)
    while (($read = $stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
      if ($memory.Length + $read -gt $script:MaxGuideExpandedBytes) { throw 'Expanded XMLTV exceeds the 250 MiB limit.' }
      $memory.Write($buffer, 0, $read)
    }
    return ,$memory.ToArray()
  } finally {
    if ($compressed) { $stream.Dispose() }
    $memory.Dispose()
    $file.Dispose()
  }
}

function Add-OneProgramme([System.Xml.XmlReader]$Reader, [object]$Channel) {
  if ($Channel.programmes.Count -ge $script:MaxProgrammesPerChannel) { return }
  $startText = $Reader.GetAttribute('start')
  $stopText = $Reader.GetAttribute('stop')
  $title = ''
  $subtree = $Reader.ReadSubtree()
  try {
    while ($subtree.Read()) {
      if ($subtree.NodeType -eq [System.Xml.XmlNodeType]::Element -and $subtree.LocalName -eq 'title') {
        $title = Get-SafeLabel $subtree.ReadElementContentAsString() 180
        break
      }
    }
  } finally { $subtree.Dispose() }
  if (-not $title) { return }
  try {
    $start = Convert-XmlTvTime $startText
    $stop = Convert-XmlTvTime $stopText
  } catch { return }
  if ($null -eq $start -or $null -eq $stop -or $start -lt 0 -or $stop -le $start) { return }
  $Channel.programmes.Add([pscustomobject]@{ start = [long]$start; end = [long]$stop; title = $title })
}

function Add-GuideProgrammes([string]$Path, [object[]]$Channels) {
  $bySource = [Collections.Generic.Dictionary[string, object]]::new([StringComparer]::Ordinal)
  foreach ($channel in $Channels) {
    if ($channel.sourceId -and -not $bySource.ContainsKey($channel.sourceId)) { $bySource.Add($channel.sourceId, $channel) }
  }
  if ($bySource.Count -eq 0) { return }
  $bytes = Read-GuideBytes $Path
  $stream = [IO.MemoryStream]::new($bytes, $false)
  $settings = [System.Xml.XmlReaderSettings]::new()
  $settings.DtdProcessing = [System.Xml.DtdProcessing]::Prohibit
  $settings.XmlResolver = $null
  $settings.MaxCharactersInDocument = $script:MaxGuideExpandedBytes
  $settings.MaxCharactersFromEntities = 0
  $settings.IgnoreComments = $true
  $reader = $null
  $total = 0
  try {
    $reader = [System.Xml.XmlReader]::Create($stream, $settings)
    while ($reader.Read()) {
      if ($reader.NodeType -ne [System.Xml.XmlNodeType]::Element -or $reader.LocalName -ne 'programme') { continue }
      if (++$total -gt $script:MaxProgrammes) { throw 'XMLTV exceeds the 100,000 programme limit.' }
      $channelId = $reader.GetAttribute('channel')
      if (-not $channelId -or -not $bySource.ContainsKey($channelId)) { continue }
      Add-OneProgramme $reader ($bySource[$channelId])
    }
  } catch { throw 'XMLTV is invalid, unsafe, or exceeds its parsing limits.' }
  finally { if ($reader) { $reader.Dispose() }; $stream.Dispose() }
}

function Write-AtomicJson([string]$Path, [object]$Value) {
  $directory = [IO.Path]::GetDirectoryName($Path)
  [void][IO.Directory]::CreateDirectory($directory)
  $temporary = $Path + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
  $backup = $Path + '.' + [Guid]::NewGuid().ToString('N') + '.bak'
  $json = ConvertTo-Json -InputObject $Value -Depth 8 -Compress
  $encodingByteCount = [Text.Encoding]::UTF8.GetByteCount($json)
  if ($encodingByteCount -gt $script:MaxOutputBytes) { throw 'Output exceeds the 32 MiB limit.' }
  $encoding = [Text.UTF8Encoding]::new($false)
  try {
    [IO.File]::WriteAllText($temporary, $json, $encoding)
    if ([IO.File]::Exists($Path)) { [IO.File]::Replace($temporary, $Path, $backup) }
    else { [IO.File]::Move($temporary, $Path) }
  } finally {
    if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
    if ([IO.File]::Exists($backup)) { [IO.File]::Delete($backup) }
  }
}

Assert-LocalPath $Playlist
Assert-LocalPath $Output
if ($Guide) { Assert-LocalPath $Guide }
$playlistPath = (Resolve-Path -LiteralPath $Playlist -ErrorAction Stop).Path
$outputPath = [IO.Path]::GetFullPath($Output)
$guidePath = $null
if ($Guide) { $guidePath = (Resolve-Path -LiteralPath $Guide -ErrorAction Stop).Path }
if ([string]::Equals($playlistPath, $outputPath, [StringComparison]::OrdinalIgnoreCase) -or ($guidePath -and [string]::Equals($guidePath, $outputPath, [StringComparison]::OrdinalIgnoreCase))) {
  throw 'Output path must not overwrite an input file.'
}

$channels = @(Read-PlaylistChannels $playlistPath)
if ($channels.Count -eq 0) { throw 'No supported channels found. The previous import has been preserved.' }
if ($guidePath) { Add-GuideProgrammes $guidePath $channels }
$outputChannels = @(
  foreach ($channel in $channels) {
    $programmes = @($channel.programmes | Sort-Object -Property start, end, title)
    $entry = [ordered]@{ id = $channel.id; name = $channel.name; group = $channel.group; programmes = $programmes }
    if ($EnablePlayback -and $channel.PSObject.Properties['hls']) { $entry.hls = $channel.hls }
    [pscustomobject]$entry
  }
)
$payload = [ordered]@{
  version = if ($EnablePlayback) { 2 } else { 1 }
  importedAt = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', [Globalization.CultureInfo]::InvariantCulture)
  channels = $outputChannels
}
Write-AtomicJson $outputPath $payload
Write-Output ("Imported {0} channels." -f $channels.Count)
