$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$chrome='C:\Program Files\Google\Chrome\Application\chrome.exe'
if(!(Test-Path $chrome)){$chrome='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'}
$old=@{}
if(Test-Path bank.js){
 $json=(Get-Content bank.js -Raw -Encoding utf8).Trim()
 $data=ConvertFrom-Json $json.Substring(9,$json.Length-11)
 foreach($file in $data.files){$old[$file.name]=$file}
}
$version=(Get-FileHash quiz.js).Hash+(Get-FileHash build-scan.js).Hash+(Get-FileHash priority.js).Hash
$files=@(Get-ChildItem -LiteralPath 자료 -File | Where-Object { $_.Name -notlike '~[$]*' -and !($_.Attributes -band [IO.FileAttributes]::ReparsePoint) })
$changed=@()
foreach($f in $files){
 $key=(Get-FileHash -LiteralPath $f.FullName).Hash+$version
 if($old[$f.Name].hash -eq $key -and $old[$f.Name].rows.Count -gt 0){continue}
 $changed+=@{name=$f.Name;hash=$key;bytes=[Convert]::ToBase64String([IO.File]::ReadAllBytes($f.FullName))}
}
if($changed.Count){
 $html=(Get-Content index.html -Raw -Encoding utf8).Split(@('<script src="quiz.js">'),[StringSplitOptions]::None)[0]
 $html+=Get-Content compiler.html -Raw -Encoding utf8
 $inputData=ConvertTo-Json -InputObject $changed -Compress
 $html=$html.Replace('/*INPUT*/',$inputData.Replace('<','\u003c'))
 $tmp=Join-Path $PSScriptRoot ('build-'+[guid]::NewGuid()+'.html')
 try{
  Set-Content -LiteralPath $tmp -Value $html -Encoding utf8
  $url=([URI]$tmp).AbsoluteUri
  $dump=& $chrome --headless=new --no-first-run --disable-gpu --disable-background-networking "--user-data-dir=$env:TEMP\fire-quiz-compiler" --virtual-time-budget=90000 --dump-dom $url | Out-String
  $match=[regex]::Match(($dump -join ''),'BANKDATA:([A-Za-z0-9+/=]+):END')
  if(!$match.Success){Write-Output $url;Write-Output $dump.Length;Write-Output $dump.Substring(0,[math]::Min(140,$dump.Length));throw '분석 결과가 없어 기존 문제은행을 보존합니다.'}
  $result=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($match.Groups[1].Value)))
  foreach($item in $result.files){
   if($item.msg.StartsWith('읽기 실패')){throw ($item.name+' '+$item.msg)}
   $old[$item.name]=$item
  }
 }finally{if(Test-Path -LiteralPath $tmp){Remove-Item -LiteralPath $tmp}}
}
$bank=@{updated=(Get-Date -Format 'yyyy-MM-dd HH:mm');files=@(foreach($f in $files){if(!$old[$f.Name]){throw $f.Name};$old[$f.Name]})}
$json=ConvertTo-Json -InputObject $bank -Depth 15 -Compress
$stage=Join-Path $PSScriptRoot 'bank-stage.js'
Set-Content -LiteralPath $stage -Value ('loadBank('+$json+');') -Encoding utf8
python -X utf8 enrich.py bank-stage.js
if($LASTEXITCODE -ne 0){throw '확장 검증 실패. 기존 bank.js 유지'}
[IO.File]::Replace($stage,(Join-Path $PSScriptRoot 'bank.js'),(Join-Path $PSScriptRoot 'bank-previous.js'))
Write-Output "갱신 $($changed.Count) / 전체 $($files.Count)"
$built=Get-Content bank.js -Raw -Encoding utf8
$built=$built.Trim()
(ConvertFrom-Json $built.Substring(9,$built.Length-11)).files | Select-Object name,msg

