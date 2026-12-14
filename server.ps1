param([int]$Port=18741,[switch]$NoBrowser)
$ErrorActionPreference='Stop'

$url="http://127.0.0.1:$Port/"
$server=New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Loopback,$Port)
try{$server.Start()}catch{if(!$NoBrowser -and (Invoke-WebRequest -UseBasicParsing $url).Content.Contains("소방 법규 복습")){Start-Process $url;exit 0};throw}
Write-Host "소방 법규 복습  $url  종료하려면 창을 닫으세요."
try {
 if(!$NoBrowser){Start-Process $url}
 while($true){
  $client=$server.AcceptTcpClient()
  try{
   $client.ReceiveTimeout=2000
   $stream=$client.GetStream()
   $reader=New-Object IO.StreamReader($stream)
   $request=$reader.ReadLine()
   $valid=$false
   while($line=$reader.ReadLine()){
    if($line -eq "Host: 127.0.0.1:$Port"){$valid=$true}
    if($line -match '^Sec-Fetch-Site: cross-site'){$valid=$false;break}
   }
   if(!$valid -or $request -notmatch '^GET /([^ ]*) HTTP/1\.[01]$'){continue}
   $path=$Matches[1]
   $status='200 OK'
   $mime='application/octet-stream'
   $data=[byte[]]@()
   if($path -in @('','index.html','quiz.js','bank.js')){
    if(!$path){$path='index.html'}
    $mime=if($path.EndsWith('.js')){'application/javascript'}else{'text/html; charset=utf-8'}
    $data=[IO.File]::ReadAllBytes((Join-Path $PSScriptRoot $path))
   }else{$status='404 Not Found'}
   $head=[Text.Encoding]::ASCII.GetBytes("HTTP/1.1 $status`r`nContent-Type: $mime`r`nContent-Length: $($data.Length)`r`nCache-Control: no-store`r`nX-Frame-Options: DENY`r`nConnection: close`r`n`r`n")
   $stream.Write($head,0,$head.Length)
   $stream.Write($data,0,$data.Length)
  }catch{Write-Verbose $_}finally{$client.Close()}
 }
}finally{$server.Stop()}



