$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$chrome='C:\Program Files\Google\Chrome\Application\chrome.exe'
if(!(Test-Path $chrome)){$chrome='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'}
$profile=Join-Path $env:TEMP ('law-check-'+[guid]::NewGuid())
try {
 & .\verify.ps1
 $url=([uri](Join-Path $PSScriptRoot 'law-check.html')).AbsoluteUri
 $dump=& $chrome --headless=new --no-first-run --disable-gpu --disable-background-networking "--user-data-dir=$profile" --virtual-time-budget=90000 --dump-dom $url | Out-String
 if($dump -match '(?s)<body[^>]*>(TEST |FAIL )(.{1,1500})'){Write-Output ($Matches[1]+$Matches[2]);if($Matches[1] -eq 'FAIL '){throw 'FAIL'}}else{throw 'No result'}
}finally{
 if(Test-Path -LiteralPath .\law-check.html){Remove-Item -LiteralPath .\law-check.html}
}
