# Windows PowerShell. Hold deny-write/delete across compare, write, flush and recovery.
$ErrorActionPreference='Stop'
$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;
public static class LedgerHandle {
 [DllImport("kernel32.dll",SetLastError=true)]
 static extern bool GetFileInformationByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle h, [Out] uint[] info);
 public static void Check(FileStream s,ulong ino,uint count){
  var info=new uint[13];
  if(!GetFileInformationByHandle(s.SafeFileHandle,info)||info[10]!=count||
    (((ulong)info[11]<<32)|info[12])!=ino||(info[0]&1024)!=0)throw new IOException();
 }
 public static string Read(FileStream s){
  if(s.Length>1048576)throw new IOException();
  s.Position=0;
  byte[] b=new byte[s.Length];
  for(int i=0;i<b.Length;){int n=s.Read(b,i,b.Length-i);if(n==0)throw new IOException();i+=n;}
  return Convert.ToBase64String(b);
 }
}
"@
function Confirm-Ledger {
 [LedgerHandle]::Check($stream,$p.ino,$p.links)
 if($p.links -eq 2){
  $peer=[IO.File]::Open($p.alias,'Open','Read','ReadWrite')
  try{[LedgerHandle]::Check($peer,$p.ino,2)}finally{$peer.Dispose()}
 }
}
$old=[Convert]::FromBase64String($p.old)
$data=[Convert]::FromBase64String($p.next)
$state='CONFLICT'
try{
 $stream=[IO.FileStream]::new($p.main,'Open','ReadWrite','Read',1,'WriteThrough')
 try{
  Confirm-Ledger
  if([LedgerHandle]::Read($stream) -cne $p.old){throw 'conflict'}
  $state='UNKNOWN'
  try{
   $stream.Position=0
   $stream.Write($data,0,$data.Length)
   $stream.SetLength($data.Length)
   $stream.Flush($true)
   Confirm-Ledger
   if([LedgerHandle]::Read($stream) -cne $p.next){throw 'verify'}
   $state='APPLIED'
  }catch{
   Confirm-Ledger
   $seen=[LedgerHandle]::Read($stream)
   if($seen -ceq $p.next){
    $stream.Flush($true)
    $state='VERIFIED'
   }else{
    if($seen -cne $p.old){
     $stream.Position=0
     $stream.Write($old,0,$old.Length)
     $stream.SetLength($old.Length)
    }
    $stream.Flush($true)
    if([LedgerHandle]::Read($stream) -ceq $p.old){$state='RESTORED'}
   }
  }
 }finally{$stream.Dispose()}
}catch{}
[Console]::WriteLine($state)
