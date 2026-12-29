import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {hash} from '../engine/core.mjs';

// 只用已注册的 Windows PowerShell x64 通知标识。使用系统设置，不创建快捷方式或修改注册表。
// 标题与正文由独立的标准输入传递，始终写入 XML 文本节点，不参与脚本和标签解析。
const send=String.raw`
$ErrorActionPreference='Stop'
$reason='unavailable'
try {
  $tag=[Console]::In.ReadLine()
  $title=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))
  $body=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))
  [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]
  [void][Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType=WindowsRuntime]
  [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType=WindowsRuntime]
  $app='{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
  $notifier=[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app)
  $setting=$notifier.Setting.ToString()
  if ($setting -eq 'Enabled') {
    $reason='failed'
    $doc=[Windows.Data.Xml.Dom.XmlDocument]::new()
    $doc.LoadXml('<toast><visual><binding template="ToastGeneric"><text/><text/></binding></visual></toast>')
    $nodes=$doc.GetElementsByTagName('text')
    $nodes.Item(0).InnerText=$title
    $nodes.Item(1).InnerText=$body
    $toast=[Windows.UI.Notifications.ToastNotification]::new($doc)
    $toast.Tag=$tag
    $toast.Group='rule-manager'
    $notifier.Show($toast)
    $reason='accepted'
  } elseif ($setting -eq 'DisabledByGroupPolicy') {
    $reason='policy'
  } elseif ($setting -like 'Disabled*') {
    $reason='disabled'
  }
} catch { }
[Console]::Out.Write($reason)
`;

const result=reason=>({ok:reason==='accepted',reason});
const valid=(s,limit)=>typeof s==='string'&&s.length<=limit&&s.trim().length>0&&
  !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u.test(s);
const encode=s=>Buffer.from(s,'utf8').toString('base64');

// accepted 只表示系统 API 接受，专注模式等设置仍可能延后横幅或仅在通知中心显示。
export function notifyWindows(ctx,notice){
  const {title,body,tag}=notice||{};
  if(!valid(title,128)||!valid(body,1024)||!valid(tag,256))return result('invalid');
  if(!ctx||ctx.server)return result('unsupported');
  const simulated=ctx.self===false;
  if(!simulated&&process.platform!=='win32')return result('unsupported');
  const run=simulated?ctx.notifyWindowsTransport:spawnSync;
  if(typeof run!=='function')return result('unsupported');
  try{
    const exe=path.win32.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    const args=['-NoLogo','-NoProfile','-NonInteractive','-WindowStyle','Hidden','-Command',send];
    const input=[hash(tag).slice(0,16),encode(title),encode(body),''].join('\n');
    const r=run(exe,args,{input,encoding:'utf8',shell:false,windowsHide:true,timeout:8000,maxBuffer:4096,stdio:['pipe','pipe','ignore']});
    if(r?.error?.code==='ETIMEDOUT')return result('timeout');
    if(r?.error||r?.status!==0)return result('unavailable');
    const reply=r.stdout.trim();
    return result(['accepted','policy','disabled','unavailable'].includes(reply)?reply:'failed');
  }catch{return result('failed');}
}
