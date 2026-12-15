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
# Kept programmes for matched channels; programmes for other channels count only towards the scan limit.
$script:MaxProgrammes = 100000
$script:MaxProgrammesScanned = 2000000
$script:MaxGuideChannels = 100000
$script:MaxProgrammesPerChannel = 1000
$script:MaxOutputBytes = 32MB

# Repeated exact tvg-id values merge into the first playlist entry.
# Guide matching and programme details mirror apps/gateway/src/iptv-source.mjs (ADR 0010).

function Get-SafeLabel([string]$Value, [int]$Limit = 180) {
  if ($null -eq $Value) { return '' }
  $clean = [regex]::Replace($Value, '[\p{Cc}\p{Cf}]', '')
  $clean = [regex]::Replace($clean, '(?i)\b(username|user|password|pass|token|secret|api[_-]?key|access[_-]?token)=([^\s&]+)', '$1=[redacted]')
  $clean = [regex]::Replace($clean, '(?i)\b[a-z][a-z0-9+.-]*://[^\s<>"'']+', '[link removed]').Trim()
  if ($clean.Length -gt $Limit) {
    $cut = if ([char]::IsHighSurrogate($clean[$Limit - 1])) { $Limit - 1 } else { $Limit }
    $clean = $clean.Substring(0, $cut).Trim()
  }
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

function Get-ElementText([string]$Value, [int]$Limit) {
  if ($null -eq $Value) { return '' }
  return Get-SafeLabel ([regex]::Replace($Value, '\s+', ' ')) $Limit
}

function Get-NormalisedName([string]$Name) {
  $text = ([string]$Name).ToLowerInvariant()
  $text = [regex]::Replace($text, '\([^)]*\)|\[[^\]]*\]', ' ')
  $text = [regex]::Replace($text, '(?<![a-z0-9_])(?:hd|fhd|uhd|sd|4k|hevc)(?![a-z0-9_])', ' ')
  $text = $text.Replace('&', ' and ')
  return [regex]::Replace($text, '[^\p{L}\p{N}+]+', '')
}

function Get-FeedBase([string]$Id) { return $Id.Split('@')[0].ToLowerInvariant() }

function Get-CountryCode([string]$Id) {
  $match = [regex]::Match([string]$Id, '(?i)\.([a-z]{2})(?:@|$)')
  if ($match.Success) { return $match.Groups[1].Value.ToLowerInvariant() }
  return $null
}

function Get-EpisodeLabel([object[]]$Numbers) {
  foreach ($number in $Numbers) {
    if ($number.system -eq 'onscreen' -and $number.text) {
      $text = $number.text
      if ($text.Length -gt 40) { $text = $text.Substring(0, 40) }
      return $text.Trim()
    }
  }
  foreach ($number in $Numbers) {
    if ($number.system -ne 'xmltv_ns') { continue }
    $parts = ([regex]::Replace($number.text, '\s+', '')).Split('.')
    $label = @()
    for ($index = 0; $index -lt 2 -and $index -lt $parts.Count; $index++) {
      $match = [regex]::Match($parts[$index], '^(\d{1,4})(?:/\d{1,4})?$')
      if ($match.Success) { $label += ('{0}{1}' -f @('S', 'E')[$index], ([int]$match.Groups[1].Value + 1)) }
    }
    return ($label -join ' ')
  }
  return ''
}

function New-NameSet { return ,[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal) }

function Add-ToIndex($Index, [string]$Key, [string]$Value) {
  if (-not $Key) { return }
  if (-not $Index.ContainsKey($Key)) { $Index[$Key] = New-NameSet }
  [void]$Index[$Key].Add($Value)
}

function Get-UniqueCandidate($Ids) {
  if ($null -eq $Ids -or $Ids.Count -eq 0) { return $null }
  if ($Ids.Count -eq 1) { return @($Ids)[0] }
  # The feed-less ID wins only among feeds of one channel; different channels are ambiguous.
  $bases = New-NameSet
  foreach ($id in $Ids) { [void]$bases.Add((Get-FeedBase $id)) }
  if ($bases.Count -ne 1) { return $null }
  $plain = @($Ids | Where-Object { -not $_.Contains('@') })
  if ($plain.Count -eq 1) { return $plain[0] }
  return $null
}

function New-GuideReader([byte[]]$Bytes) {
  $settings = [System.Xml.XmlReaderSettings]::new()
  $settings.DtdProcessing = [System.Xml.DtdProcessing]::Prohibit
  $settings.XmlResolver = $null
  $settings.MaxCharactersInDocument = $script:MaxGuideExpandedBytes
  $settings.MaxCharactersFromEntities = 0
  $settings.IgnoreComments = $true
  return [System.Xml.XmlReader]::Create([IO.MemoryStream]::new($Bytes, $false), $settings)
}

# Reads the text of the current element's direct children named in $Names; other children are skipped,
# so nested XMLTV elements such as <credits> do not fail the import.
function Read-ChildElements([System.Xml.XmlReader]$Reader, [string[]]$Names) {
  $children = [Collections.Generic.List[object]]::new()
  $subtree = $Reader.ReadSubtree()
  try {
    [void]$subtree.Read()
    [void]$subtree.Read()
    while (-not $subtree.EOF) {
      if ($subtree.NodeType -eq [System.Xml.XmlNodeType]::Element -and $subtree.Depth -eq 1) {
        $name = $subtree.LocalName
        if ($Names -notcontains $name) { $subtree.Skip(); continue }
        $system = $subtree.GetAttribute('system')
        # Text and CDATA of the element and anything nested in it, like the gateway's tag stripping.
        $buffer = [Text.StringBuilder]::new()
        $inner = $subtree.ReadSubtree()
        try {
          while ($inner.Read()) {
            if ($inner.NodeType -in @([System.Xml.XmlNodeType]::Text, [System.Xml.XmlNodeType]::CDATA,
                [System.Xml.XmlNodeType]::Whitespace, [System.Xml.XmlNodeType]::SignificantWhitespace)) { [void]$buffer.Append($inner.Value) }
          }
        } finally { $inner.Dispose() }
        [void]$subtree.Read()
        $text = $buffer.ToString()
        $children.Add([pscustomobject]@{ name = $name; system = $system; text = $text })
        continue
      }
      [void]$subtree.Read()
    }
  } finally { $subtree.Dispose() }
  return ,$children
}

# Returns the declared channels and the channel IDs that programmes use.
function Read-GuideChannels([byte[]]$Bytes) {
  $declared = [Collections.Generic.List[object]]::new()
  $programmeIds = New-NameSet
  $scanned = 0
  $reader = New-GuideReader $Bytes
  try {
    while ($reader.Read()) {
      if ($reader.NodeType -ne [System.Xml.XmlNodeType]::Element) { continue }
      if ($reader.LocalName -eq 'programme') {
        if (++$scanned -gt $script:MaxProgrammesScanned) { throw 'XMLTV exceeds the programme scan limit.' }
        $programmeChannel = $reader.GetAttribute('channel')
        if ($programmeChannel) { [void]$programmeIds.Add($programmeChannel) }
        continue
      }
      if ($reader.LocalName -ne 'channel') { continue }
      if ($declared.Count -ge $script:MaxGuideChannels) { throw 'XMLTV exceeds the guide channel limit.' }
      $id = $reader.GetAttribute('id')
      $names = @()
      if (-not $reader.IsEmptyElement) {
        foreach ($child in (Read-ChildElements $reader @('display-name'))) {
          $text = Get-ElementText $child.text 180
          if ($text) { $names += $text }
        }
      }
      if ($id) { $declared.Add([pscustomobject]@{ id = $id; names = $names }) }
    }
  } finally { $reader.Dispose() }
  return [pscustomobject]@{ declared = $declared; programmeIds = $programmeIds }
}

# Same order as the gateway: exact, case-insensitive, feed suffix dropped, then display name.
# Fallbacks need exactly one guide channel, and a name match never crosses iptv-org countries.
function Resolve-GuideTargets([object[]]$Channels, $Declared, $ProgrammeIds) {
  $targets = [Collections.Generic.Dictionary[string, object]]::new([StringComparer]::Ordinal)
  $declaredIds = New-NameSet
  $displayName = [Collections.Generic.Dictionary[string, string]]::new([StringComparer]::Ordinal)
  $byLower = [hashtable]::new([StringComparer]::Ordinal)
  $byBase = [hashtable]::new([StringComparer]::Ordinal)
  $byName = [hashtable]::new([StringComparer]::Ordinal)
  foreach ($item in $Declared) {
    [void]$declaredIds.Add($item.id)
    if (-not $displayName.ContainsKey($item.id)) { $displayName[$item.id] = if (@($item.names).Count) { @($item.names)[0] } else { '' } }
    Add-ToIndex $byLower $item.id.ToLowerInvariant() $item.id
    Add-ToIndex $byBase (Get-FeedBase $item.id) $item.id
    foreach ($name in @($item.names)) { Add-ToIndex $byName (Get-NormalisedName $name) $item.id }
  }
  foreach ($channel in $Channels) {
    $source = $channel.sourceId
    $target = $null; $method = 'none'
    # A tvg-id with its own programmes keeps them even when the guide does not declare it.
    if ($source -and ($declaredIds.Contains($source) -or $ProgrammeIds.Contains($source) -or $declaredIds.Count -eq 0)) { $target = $source; $method = 'exact' }
    if (-not $target -and $source) {
      $target = Get-UniqueCandidate $byLower[$source.ToLowerInvariant()]
      if ($target) { $method = 'caseless' }
    }
    if (-not $target -and $source) {
      $target = Get-UniqueCandidate $byBase[(Get-FeedBase $source)]
      if ($target) { $method = 'feed' }
    }
    if (-not $target) {
      $sourceCountry = Get-CountryCode $source
      $named = New-NameSet
      $candidates = $byName[(Get-NormalisedName $channel.name)]
      if ($candidates) {
        foreach ($candidate in $candidates) {
          $guideCountry = Get-CountryCode $candidate
          if (-not $sourceCountry -or -not $guideCountry -or $sourceCountry -eq $guideCountry) { [void]$named.Add($candidate) }
        }
      }
      $target = Get-UniqueCandidate $named
      if ($target) { $method = 'name' }
    }
    if (-not $target -and $source) { $target = $source }
    if ($target) {
      if (-not $targets.ContainsKey($target)) { $targets[$target] = [Collections.Generic.List[object]]::new() }
      $targets[$target].Add($channel)
    }
    if ($method -in @('feed', 'name')) {
      $channel | Add-Member -NotePropertyName guideMatch -NotePropertyValue $method -Force
      $channel | Add-Member -NotePropertyName guideName -NotePropertyValue $displayName[$target] -Force
    }
  }
  return ,$targets
}

function Get-ProgrammeFromReader([System.Xml.XmlReader]$Reader) {
  $startText = $Reader.GetAttribute('start')
  $stopText = $Reader.GetAttribute('stop')
  if ($Reader.IsEmptyElement) { return $null }
  $titleText = $null; $subTitleText = $null; $descText = $null
  $numbers = [Collections.Generic.List[object]]::new()
  $categories = [Collections.Generic.List[string]]::new()
  foreach ($child in (Read-ChildElements $Reader @('title', 'sub-title', 'desc', 'category', 'episode-num'))) {
    switch ($child.name) {
      'title' { if ($null -eq $titleText) { $titleText = $child.text } }
      'sub-title' { if ($null -eq $subTitleText) { $subTitleText = $child.text } }
      'desc' { if ($null -eq $descText) { $descText = $child.text } }
      'episode-num' { $numbers.Add([pscustomobject]@{ system = $child.system; text = (Get-ElementText $child.text 60) }) }
      'category' {
        $label = Get-ElementText $child.text 60
        if ($label -and $categories.Count -lt 4 -and -not $categories.Contains($label)) { $categories.Add($label) }
      }
    }
  }
  $title = Get-ElementText $titleText 180
  if (-not $title) { return $null }
  try {
    $start = Convert-XmlTvTime $startText
    $stop = Convert-XmlTvTime $stopText
  } catch { return $null }
  if ($null -eq $start -or $null -eq $stop -or $start -lt 0 -or $stop -le $start) { return $null }
  $programme = [ordered]@{ start = [long]$start; end = [long]$stop; title = $title }
  $value = Get-ElementText $subTitleText 180
  if ($value) { $programme.subTitle = $value }
  $value = Get-ElementText $descText 500
  if ($value) { $programme.desc = $value }
  $episode = Get-EpisodeLabel $numbers.ToArray()
  if ($episode) { $programme.episode = $episode }
  if ($categories.Count) { $programme.categories = [string[]]$categories.ToArray() }
  return [pscustomobject]$programme
}

function Add-GuideProgrammes([string]$Path, [object[]]$Channels) {
  $bytes = Read-GuideBytes $Path
  $reader = $null
  $scanned = 0
  $kept = 0
  try {
    $guideChannels = Read-GuideChannels $bytes
    $targets = Resolve-GuideTargets $Channels $guideChannels.declared $guideChannels.programmeIds
    if ($targets.Count -eq 0) { return }
    $reader = New-GuideReader $bytes
    while ($reader.Read()) {
      if ($reader.NodeType -ne [System.Xml.XmlNodeType]::Element -or $reader.LocalName -ne 'programme') { continue }
      if (++$scanned -gt $script:MaxProgrammesScanned) { throw 'XMLTV exceeds the programme scan limit.' }
      $channelId = $reader.GetAttribute('channel')
      if (-not $channelId -or -not $targets.ContainsKey($channelId)) { continue }
      $receivers = [Collections.Generic.List[object]]::new()
      foreach ($candidate in $targets[$channelId]) {
        if ($candidate.programmes.Count -lt $script:MaxProgrammesPerChannel) { $receivers.Add($candidate) }
      }
      if ($receivers.Count -eq 0) { continue }
      $programme = Get-ProgrammeFromReader $reader
      if ($null -eq $programme) { continue }
      foreach ($channel in $receivers) {
        if (++$kept -gt $script:MaxProgrammes) { throw 'XMLTV exceeds the 100,000 programme limit.' }
        $channel.programmes.Add($programme)
      }
    }
  } catch { throw 'XMLTV is invalid, unsafe, or exceeds its parsing limits.' }
  finally { if ($reader) { $reader.Dispose() } }
}

function Write-AtomicJson([string]$Path, [object]$Value) {
  $directory = [IO.Path]::GetDirectoryName($Path)
  [void][IO.Directory]::CreateDirectory($directory)
  $temporary = $Path + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
  $backup = $Path + '.' + [Guid]::NewGuid().ToString('N') + '.bak'
  $json = ConvertTo-Json -InputObject $Value -Depth 8 -Compress
  if ([Text.Encoding]::UTF8.GetByteCount($json) -gt $script:MaxOutputBytes) {
    # Same as the gateway: drop programme descriptions before refusing an oversized snapshot.
    foreach ($channel in $Value.channels) {
      foreach ($programme in $channel.programmes) { $programme.PSObject.Properties.Remove('desc') }
    }
    $json = ConvertTo-Json -InputObject $Value -Depth 8 -Compress
  }
  if ([Text.Encoding]::UTF8.GetByteCount($json) -gt $script:MaxOutputBytes) { throw 'Output exceeds the 32 MiB limit.' }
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
    if ($channel.PSObject.Properties['guideMatch'] -and $programmes.Count) {
      $entry.guideMatch = $channel.guideMatch
      if ($channel.guideName) { $entry.guideName = $channel.guideName }
    }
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
