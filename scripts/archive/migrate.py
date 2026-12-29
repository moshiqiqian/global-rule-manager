"""Offline preparation and transactional cutover. Nothing runs on import."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import hashlib
from history import require, sha
from prepare import prepare


def atomic(file,data):
    file.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=file.parent,delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    try:
        os.replace(f.name,file)
    finally:
        Path(f.name).unlink(missing_ok=True)


def fingerprint(file):
    h=hashlib.sha256()
    with file.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):
            h.update(block)
    return h.hexdigest()


def component(name):
    require(isinstance(name,str) and re.fullmatch(r'[\w .（）·-]{1,90}',name) and name.strip(' .')==name and
            name not in ('报价','飞书','执行') and '历史' not in name,'invalid session component')
    return name


def copy_checked(source,target):
    require(source.is_file() and not source.is_symlink(),'source not regular')
    original=fingerprint(source)
    target.parent.mkdir(parents=True,exist_ok=True)
    if not target.exists():
        require(shutil.disk_usage(target.parent).free > source.stat().st_size + 1024*1024,'insufficient space')
        with target.open('xb') as out, source.open('rb') as src:
            shutil.copyfileobj(src,out)
    require(not target.is_symlink() and fingerprint(target)==original==fingerprint(source),'changed source or destination')
    return original


def attach(source,target):
    require(source.is_dir() and not source.is_symlink(),'link source unavailable')
    target.parent.mkdir(parents=True,exist_ok=True)
    if not os.path.lexists(target):
        if os.name=='nt':
            subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-Command',
                "$ErrorActionPreference='Stop'; New-Item -ItemType Junction -Path $env:LINK_TARGET -Value $env:LINK_SOURCE | Out-Null"],
                env={**os.environ,'LINK_TARGET':str(target),'LINK_SOURCE':str(source)},check=True)
        else:
            target.symlink_to(source,target_is_directory=True)
    require(target.resolve(strict=True)==source.resolve(strict=True),'invalid archive link')


def link_session(root,record,storage,copy_to=None):
    platform=record['platform']
    require(platform in ('ClaudeCode','Codex'),'unknown platform')
    project,name=map(component,[record['project'],record['name']])
    sid=record['sid']
    require(re.fullmatch('[a-fA-F0-9-]{36}',sid) and record['side'] in ('desktop','server'),'identity')
    side=record['side']
    require(platform!='ClaudeCode' or side=='server','Claude originals stay on server')
    key=sha(('codex\0'+sid).encode())[:20] if platform=='Codex' else record['key']
    require(key==record['key'] and re.fullmatch('[0-9a-f]{20}',key),'binding')
    folder=root/'会话'/platform/project/(name+'-'+key)
    identity=root/'身份'/platform/(sha(sid.encode())+'.json')
    old=json.loads(identity.read_bytes()) if identity.exists() else None
    if old:
        require(Path(old['folder'])==folder and (old['platform'],old['side'],old['sid'],old['key'])==(platform,side,sid,key),'duplicate identity')
    link=folder/'可恢复归档'
    if os.name=='nt':
        require(all(len(str(p).encode('utf-16-le'))<520 for p in (link,identity,folder/'对话关联.json',folder/'截断记录.json')), 'ordinary path unavailable')
    folder.mkdir(parents=True,exist_ok=True)
    if record.get('memory'):
        original=Path(record['memory'])
        require(json.loads((original/'scope.json').read_bytes())['key']==key,'memory identity')
        attach(original,folder/'记忆')
    if record.get('restored'):
        base=root/'注意事项/全局规则管理'
        a=json.loads((base/'state/transfer/bindings.json').read_bytes())[project+'/'+name]
        require(a.get('ready') and a['key']==key and a['id']==record['restored'] and a.get('origin') and a.get('target'),'restoration identity')
        restored=base/'conversations/restored'/sha(a['id'].encode())[:20]
        require(any((restored/n).is_file() for n in ('memory.md','RULES.md')),'missing restored files')
        attach(restored,folder/'恢复档案')
    archives=storage/platform/side/sid
    require(storage.is_dir(),'archive volume offline')
    archives.mkdir(parents=True,exist_ok=True)
    if old:
        require(Path(old['archives']).resolve(strict=True)==link.resolve(strict=True),'stale archive association')
        require(Path(old['archives'])==archives or (copy_to and Path(old['archives'])==copy_to/platform/side/sid),'unexpected volume')
    if copy_to:
        require(copy_to.is_dir() and copy_to.resolve()!=storage.resolve(),'destination offline')
        dest=copy_to/platform/side/sid
        dest.mkdir(parents=True,exist_ok=True)
        for file in archives.glob('*.zip'):
            copy_checked(file,dest/file.name)
        require({p.name:fingerprint(p) for p in archives.glob('*.zip')}==
                {p.name:fingerprint(p) for p in dest.glob('*.zip')},'archive set changed')
        archives=dest
    def listing(base):
        return {p.name:fingerprint(p) for p in base.glob('*.zip')}
    hashes=listing(archives)
    if os.name=='nt':
        require(all(len(str(link/n).encode('utf-16-le'))<520 for n in hashes),'ordinary archive path unavailable')
    replacing=bool(old and Path(old['archives'])!=archives)
    def detach(p):
        if p.is_symlink():
            p.unlink()
        elif os.name=='nt' and os.path.isjunction(p):
            p.rmdir()
        else:
            raise ValueError('not a managed link')
    temp=folder/'archive.new'
    backup=folder/'archive.previous'
    require(not os.path.lexists(temp) and not os.path.lexists(backup),'unfinished switch')
    meta=dict(platform=platform,side=side,key=key,sid=sid,project=project,name=name,folder=str(folder),archives=str(archives))
    data=json.dumps(meta,ensure_ascii=False).encode()
    changes={folder/'对话关联.json':data,folder/'截断记录.json':json.dumps(hashes).encode(),identity:data}
    prev={p:p.read_bytes() if p.exists() else None for p in changes}
    created=not os.path.lexists(link)
    written=[]
    try:
        if replacing:
            require(link.is_symlink() or (os.name=='nt' and os.path.isjunction(link)), 'not a managed link')
            attach(archives,temp)
            link.rename(backup)
            temp.rename(link)
        else:
            attach(archives,link)
        require(link.resolve(strict=True)==archives.resolve(strict=True) and listing(link)==hashes,'archive readback failed')
        for p,b in changes.items():
            if prev[p]!=b:
                atomic(p,b)
                written.append(p)
            require(p.read_bytes()==b,'invalid metadata readback')
        require(listing(link)==listing(storage/platform/side/sid)==hashes,'source changed during switch')
        if replacing:
            detach(backup)
        return folder
    except Exception:
        if os.path.lexists(backup):
            if os.path.lexists(link):
                detach(link)
            backup.rename(link)
        elif created and os.path.lexists(link):
            detach(link)
        if os.path.lexists(temp):
            detach(temp)
        for p in reversed(written):
            if prev[p] is None:
                p.unlink()
            else:
                atomic(p,prev[p])
        raise


def cron_plan(current,old,new):
    result=current
    for schedule,entry in [('0 16 * * *','slim-transcripts.py'),('10 16 * * *','daily-cut.py'),
                           ('10 16 * * 6','conversation-cut/codex_cut.py --both --scheduled')]:
        script=Path(entry.split()[0]).name
        active=[line for line in current.splitlines() if line.strip() and not line.lstrip().startswith('#')]
        require(sum(len(re.findall(r'(?<![\w.-])'+re.escape(script)+r'(?![\w.-])',line)) for line in active)==1,'duplicate cron '+entry)
        match=[line for line in active if line.startswith(schedule+' ') and str(old/entry) in line]
        require(len(match)==1,'missing or duplicate cron '+entry)
        line=match[0]
        target=new/entry.replace('conversation-cut/','')
        require((new/target.name.split(' ')[0]).is_file(),'missing cron target')
        import shlex
        command=shlex.quote(str(new/target.name.split(' ')[0]))+(' --both --scheduled' if ' --both' in entry else '')
        result=result.replace(line,line.replace(str(old/entry),command).replace(str(old/'conversation-cut/codex.log'),shlex.quote(str(new/'codex.log'))))
    return result


def switch(adapter,changes,backup,approved=False):
    require(approved,'quality approval required')
    require(len(changes)==len({x['id'] for x in changes}),'duplicate job')
    backup.mkdir(parents=True,exist_ok=True)
    lock=backup/'switch.lock'
    lock.touch(exist_ok=False)
    done=[]
    try:
        for x in changes:
            require(not adapter.busy(x['id']) and adapter.read(x['id'])==x['old'],'busy or changed')
            require(adapter.valid(x),'unverified dependency')
        journal=backup/'rollback.json'
        require(not journal.exists(),'use a new backup directory')
        atomic(journal,json.dumps(changes,ensure_ascii=False).encode())
        for x in changes:
            if x['old']==x['new']:
                continue
            k=x['id']
            require(not adapter.busy(k) and adapter.read(k)==x['old'],'concurrent change')
            done.append(x)
            adapter.write(k,x['new'])
            require(adapter.read(k)==x['new'],'activation failed')
        atomic(backup/'verified.json',json.dumps([x['id'] for x in changes]).encode())
    except Exception:
        rollback(adapter,done)
        raise
    finally:
        lock.unlink()


def rollback(adapter,changes):
    for x in reversed(changes):
        k=x['id']
        if adapter.read(k)==x['old']:
            continue
        require(not adapter.busy(k) and adapter.read(k)==x['new'],'rollback conflict')
        adapter.write(k,x['old'])
        require(adapter.read(k)==x['old'],'rollback incomplete')


class Server:
    def read(self,key):
        require(key=='crontab','invalid server target')
        return subprocess.check_output(['crontab','-l']).decode()

    def busy(self,key):
        programs=('daily-cut.py','slim-transcripts.py','codex_cut.py','cut-at-compact.py')
        for cmd in Path('/proc').glob('[0-9]*/cmdline'):
            try:
                if cmd.stat().st_uid==os.getuid() and any(p.endswith(programs) for p in cmd.read_bytes().decode(errors='replace').split('\0')):
                    return True
            except FileNotFoundError:
                continue
        return False

    def valid(self,x):
        dest=Path(x['target'])
        require(x.get('hashes') and all(Path(n).name==n and fingerprint(dest/n)==h for n,h in x['hashes'].items()),'changed task artifacts')
        return x['id']=='crontab' and self.read(x['id'])==x['old'] and x['new']==cron_plan(x['old'],Path(x['source']),Path(x['target']))

    def write(self,key,value):
        require(key=='crontab','invalid server target')
        subprocess.run(['crontab','-'],input=value.encode(),check=True)


def server_plan(old,root,desktop_command,current):
    dest=prepare(old,root/'tasks',desktop_command)
    return [dict(id='crontab',old=current,new=cron_plan(current,old,dest),source=str(old),target=str(dest),
                 hashes={p.name:fingerprint(p) for p in dest.iterdir() if p.is_file()})]


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('action',choices=['prepare','activate','rollback'])
    parser.add_argument('plan',type=Path)
    parser.add_argument('--desktop-command')
    parser.add_argument('--approved-cutover',action='store_true')
    args=parser.parse_args()
    require(args.approved_cutover,'independent review and authorization required')
    server=Server()
    root=Path.home()/'workspace-memory'
    if args.action=='prepare':
        require(not args.plan.exists() and not server.busy('crontab'),'busy or existing plan')
        changes=server_plan(Path.home()/'bin',root,args.desktop_command,server.read('crontab'))
        atomic(args.plan,json.dumps(changes).encode())
    else:
        changes=json.loads(args.plan.read_bytes())
        require(len(changes)==1 and changes[0]['target']==str(root/'tasks'),'invalid plan')
        if args.action=='activate':
            switch(server,changes,root/'backup'/sha(args.plan.read_bytes()),approved=True)
        else:
            rollback(server,changes)
