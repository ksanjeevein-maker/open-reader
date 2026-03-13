param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('voices', 'synthesize')]
  [string]$Action,

  [string]$VoiceName,

  [string]$TextBase64,

  [string]$OutputPath
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Speech

if ($Action -eq 'voices') {
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer

  try {
    $voices = $synth.GetInstalledVoices() | ForEach-Object {
      [PSCustomObject]@{
        name = $_.VoiceInfo.Name
        culture = $_.VoiceInfo.Culture.Name
        gender = $_.VoiceInfo.Gender.ToString()
        age = $_.VoiceInfo.Age.ToString()
        description = $_.VoiceInfo.Description
      }
    }

    $voices | ConvertTo-Json -Depth 3 -Compress
  }
  finally {
    $synth.Dispose()
  }

  exit 0
}

if (-not $OutputPath) {
  throw 'OutputPath is required for synthesize.'
}

if (-not $TextBase64) {
  throw 'TextBase64 is required for synthesize.'
}

$text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($TextBase64))

if ([string]::IsNullOrWhiteSpace($text)) {
  throw 'Text cannot be empty.'
}

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer

try {
  if ($VoiceName) {
    $synth.SelectVoice($VoiceName)
  }

  $synth.SetOutputToWaveFile($OutputPath)
  $synth.Speak($text)
  Write-Output $OutputPath
}
finally {
  $synth.Dispose()
}
