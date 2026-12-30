"""Resolve the current provider identity locally; never accepts another session id."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
from history import recover, require


def current(home, platform):
    if platform == 'Codex':
        sid=os.environ.get('CODEX_THREAD_ID')
        require(sid, 'missing current Codex identity')
        root=Path(os.environ.get('CODEX_HOME',home/'.codex'))
        with sqlite3.connect((root/'state_5.sqlite').as_uri()+'?mode=ro',uri=True) as db:
            row=db.execute('select rollout_path,cwd,source from threads where id=? and archived=0',(sid,)).fetchone()
        require(row and 'subagent' not in row[2] and Path(row[1]).resolve()==Path.cwd().resolve(),'current workspace mismatch')
        file=Path(row[0].removeprefix('\\\\?\\')).resolve()
        require(file.is_relative_to((root/'sessions').resolve()),'not a current rollout')
    else:
        sid=os.environ.get('CLAUDE_SESSION_ID')
        require(sid,'missing current Claude identity')
        files=[p for p in (home/'.claude/projects').glob('*/*.jsonl') if p.stem==sid and 'feishu-chat' not in str(p)]
        require(len(files)==1,'Claude identity unresolved')
        file=files[0]
    return sid,file


def main():
    a=argparse.ArgumentParser()
    a.add_argument('--platform',choices=['Codex','ClaudeCode'],default='Codex')
    a.add_argument('--choice')
    a.add_argument('--archive-root',type=Path)
    a.add_argument('--managed', action='store_true')
    args=a.parse_args()
    home=Path.home()
    sid,source=current(home,args.platform)
    side='desktop' if os.name=='nt' else 'server'
    root=home/'Desktop/工作区与记忆管家' if side=='desktop' else home/'workspace-memory'
    link=root/'身份'/args.platform/(hashlib.sha256(sid.encode()).hexdigest()+'.json')
    def unavailable(reason):
        print(json.dumps(dict(continuation=None,mode='unavailable',nativeChanged=False,reason=reason)))
    if args.managed:
        import sys
        require(side=='desktop' and args.platform=='Codex' and not args.archive_root,'wrong endpoint')
        folder=Path(json.load(sys.stdin)['folder'])
        meta=json.loads((folder/'来源.json').read_bytes())
        key=hashlib.sha256(('codex\0'+sid).encode()).hexdigest()[:20]
        require(meta['key']==key and meta['side']==side and meta['platform']==args.platform and
                folder.name==meta['name']+'-'+key and folder.parent.name==meta['workspace']==Path.cwd().name and
                folder.resolve()==folder and not (folder/'接续').is_symlink(),'binding mismatch')
        archives=folder/'截断备份'/side
        require(archives.resolve()==archives and (folder/'接续').resolve()==folder/'接续','linked path')
        try:
            result=recover(source,archives,folder/'接续',args.platform,sid,side,args.choice,managed=True)
        except ValueError as exc:
            return unavailable(str(exc))
        print(json.dumps(dict(continuation=str(result),mode='independent',nativeChanged=False)))
        return
    if not link.is_file():
        return unavailable('no verified archive mapping; memory is not a conversation')
    mapping=json.loads(link.read_bytes())
    require(mapping['sid']==sid and mapping['platform']==args.platform and mapping['side']==side,'mapping mismatch')
    folder=Path(mapping['folder'])
    require(folder.resolve().is_relative_to(root.resolve()),'outside personal area')
    archives=Path(mapping['archives'])
    if args.archive_root:
        require(archives.resolve()==(args.archive_root/args.platform/side/sid).resolve(),'unverified archive root')
    proofs=root/'身份'/args.platform/'legacy'/link.name
    legacy=json.loads(proofs.read_bytes()) if proofs.is_file() and not proofs.is_symlink() else {}
    try:
        result=recover(source,archives,folder/'接续',args.platform,sid,side,args.choice,legacy=legacy)
    except ValueError as exc:
        return unavailable(str(exc))
    print(json.dumps(dict(continuation=str(result),mode="independent",nativeChanged=False)))


if __name__=='__main__':
    main()
