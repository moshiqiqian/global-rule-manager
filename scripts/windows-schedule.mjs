import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {get,skill} from './core.mjs';

export const taskName='全局规则管理-每日零点记忆巩固';
export function taskSpec(){
  const ps=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const quote=s=>"'"+s.replaceAll("'","''")+"'";
  const command='& '+quote(process.execPath)+' '+quote(path.join(skill,'scripts','daily-memory.mjs'))+'; exit $LASTEXITCODE';
  return {name:taskName,executable:ps,workingDirectory:skill,
    args:'-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command "'+command+'"'};
}

// 只查系统实时登记。单有日期配置或历史回执不能证明 Windows 任务仍然有效。
const query=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
$service=New-Object -ComObject Schedule.Service
$service.Connect()
try { $task=$service.GetFolder('\').GetTask($env:GRM_TASK_NAME) }
catch {
  if ($_.Exception.HResult -eq -2147024894) { Write-Output '{"registered":false}'; exit 0 }
  throw
}
$def=$task.Definition
$a=$def.Actions.Item(1)
$t=$def.Triggers.Item(1)
$who=[Security.Principal.WindowsIdentity]::GetCurrent()
$next=$task.NextRunTime
[pscustomobject]@{
  registered=$true
  enabled=[bool]($task.Enabled -and $t.Enabled)
  account=($def.Principal.UserId -in @($who.Name,$who.User.Value,$env:USERNAME))
  level=$def.Principal.RunLevel
  logon=$def.Principal.LogonType
  actions=$def.Actions.Count
  triggers=$def.Triggers.Count
  kind=$t.Type
  interval=$t.DaysInterval
  delay=$t.RandomDelay
  start=$t.StartBoundary
  end=$t.EndBoundary
  repeat=$t.Repetition.Interval
  exe=$a.Path
  args=$a.Arguments
  cwd=$a.WorkingDirectory
  missed=[bool]$def.Settings.StartWhenAvailable
  concurrent=$def.Settings.MultipleInstances
  attempts=$def.Settings.RestartCount
  retry=$def.Settings.RestartInterval
  lastCode=$task.LastTaskResult
  next=if($next.Year -gt 2000){ $next.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') }else{ $null }
} | ConvertTo-Json -Compress
`;

const beijing=ms=>new Date(ms+8*3600000).toISOString().slice(0,19)+'+08:00';
export function summarizeTask(spec,data){
  if(data?.registered===false)return {status:'absent'};
  if(data?.registered!==true)return {status:'unavailable'};
  const start=Date.parse(data.start),next=Date.parse(data.next);
  const nextRun=Number.isFinite(next)?beijing(next):null;
  const correct=data.actions===1&&data.triggers===1&&data.kind===2&&data.interval===1&&
    data.exe===spec.executable&&data.args===spec.args&&data.cwd===spec.workingDirectory&&
    data.account===true&&data.logon===3&&data.level===0&&!data.end&&!data.repeat&&(!data.delay||data.delay==='PT0S')&&
    Number.isFinite(start)&&beijing(start).endsWith('T00:00:00+08:00')&&
    data.missed===true&&data.concurrent===2&&data.attempts===3&&data.retry==='PT15M';
  const status=!data.enabled?'disabled':correct&&nextRun?.endsWith('T00:00:00+08:00')?'active':'changed';
  return {name:spec.name,status,nextRun,catchUp:!!data.missed,lastCode:data.lastCode};
}
export function withSchedule(ctx,period){
  if(ctx.self===false||ctx.server||process.platform!=='win32')return period;
  const spec=taskSpec();
  let task;
  try{
    const result=spawnSync(spec.executable,['-NoLogo','-NoProfile','-NonInteractive','-Command',query],{
      encoding:'utf8',windowsHide:true,timeout:8000,maxBuffer:65536,env:{...process.env,GRM_TASK_NAME:spec.name}
    });
    task=summarizeTask(spec,result.status===0?JSON.parse(result.stdout.replace(/^\uFEFF/,'')):null);
  }catch{task={status:'unavailable'};}
  const last=get(ctx,'state/daily-run.json',null);
  const outcome=['completed','skipped','retry'].includes(last?.outcome)?last.outcome:null;
  if(outcome&&Number.isFinite(Date.parse(last.finishedAt)))
    task.lastAttempt={outcome,at:beijing(Date.parse(last.finishedAt))};
  return {...period,trigger:task.status==='active'?'windows-task':task.status==='absent'||task.status==='disabled'?'explicit-call':'unverified',task};
}
