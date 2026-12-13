Write-Host "Fetching Hadith list from myhuda.com..."
$pageUrl = "https://myhuda.com/ar/main-menue/audio/hadeeth/hadethmasmooa/5names/"

# Fetch the page HTML content
$webContent = Invoke-WebRequest -Uri $pageUrl -UseBasicParsing

# Extract all direct MP3 links from the page
$mp3Links = $webContent.Links | Where-Object { $_.href -like "*.mp3*" } | Select-Object -ExpandProperty href

if ($mp3Links) {
    # Pick a random Hadith MP3
    $chosenLink = $mp3Links | Get-Random
    
    if (-not ($chosenLink.StartsWith("http"))) {
        $audioUrl = "https://myhuda.com" + $chosenLink
    } else {
        $audioUrl = $chosenLink
    }

    Write-Host "====================================="
    Write-Host "Playing Hadith from myhuda.com:"
    Write-Host "URL: $audioUrl"
    Write-Host "====================================="

    # Initialize Player
    $player = New-Object -ComObject WMPlayer.OCX
    $player.URL = $audioUrl

    # Give Windows Media Player time to connect and start buffering
    Start-Sleep -Seconds 3

    # Wait until playback is actively playing or buffering (States 3, 6, 9)
    while ($player.playState -eq 3 -or $player.playState -eq 6 -or $player.playState -eq 9) {
        Start-Sleep -Milliseconds 500
    }
} else {
    Write-Host "No Hadith MP3 files found on the page."
}
