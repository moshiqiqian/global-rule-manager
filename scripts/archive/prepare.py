"""Build validated deployment artifacts from the owner's existing private scripts."""
import ast
import json
from pathlib import Path



def substitute(text, source, replacement):
    if text.count(source) != 1:
        raise ValueError('unrecognized runtime version: ' + source[:35])
    return text.replace(source, replacement)


def adapt(name, text):
    if name == 'daily-cut.py':
        text = substitute(text,"os.path.join(HOME, 'bin', 'cut-at-compact.py')","os.path.join(os.path.dirname(__file__), 'cut-at-compact.py')")
        text = substitute(text,"os.path.join(HOME,'bin','conversation-cut')","os.path.dirname(__file__)")
    elif name == 'cut-at-compact.py':
        text = substitute(text,"os.path.join(HOME, 'bin', 'trim-transcripts.py')","os.path.join(os.path.dirname(__file__), 'trim-transcripts.py')")
        text = substitute(text,'    if not b:',"    from history import boundary\n    b=boundary(rows,b)\n    if not b:")
        text = substitute(text,"        full=safe.archive(p,original,'ClaudeCode')\n        print('verified',full,flush=True)","        # Archive after deriving the exact retained prefix.")
        text = substitute(text,'    folder = trim.title_of',r"""    if safe:
        full=safe.archive(p,original,'ClaudeCode','\n'.join(keep).encode('utf8'))
        print('verified',full,flush=True)
    folder = trim.title_of""")
    elif name == 'guard.py':
        text = substitute(text,'def archive(path,data,platform):','def archive(path,data,platform,kept):')
        text = substitute(text,"        with zipfile.ZipFile(z,'x',zipfile.ZIP_DEFLATED) as f:\n            f.writestr(path.name,data)",
                          "        from history import write_zip\n        write_zip(z,path,data,platform,kept,side)")
        text = substitute(text,'def verify_remote(remote,data):','def verify_remote(remote,data,expected=None):')
        text = substitute(text,'        check_zip(target,data)','        check_zip(target,data)\n        if expected and digest(target.read_bytes())!=expected: raise IOError("ZIP metadata changed")')
        text = substitute(text,'verify_remote(str(dest),data)','verify_remote(str(dest),data,digest(z.read_bytes()))')
        text = substitute(text,'            check_zip(dest,data)','            check_zip(dest,data)\n            if digest(dest.read_bytes())!=digest(z.read_bytes()): raise IOError("ZIP metadata changed")')
    elif name == 'codex_cut.py':
        text = substitute(text,"archive(p,data,'Codex')","archive(p,data,'Codex',new)")
        line=next(x for x in text.splitlines() if x.strip().startswith('cmd=r'))
        text=substitute(text,line,"        cmd=CONFIG['desktop_command']")
    return text


def prepare(source, dest, desktop_command, desktop=False):
    if not desktop_command or any(c in desktop_command for c in '\r\n&|<>;'):
        raise ValueError('invalid local endpoint')
    source,dest=Path(source),Path(dest)
    dest.mkdir(parents=True,exist_ok=True)
    names=['codex_cut.py','guard.py']
    if not desktop:
        names+=['daily-cut.py','cut-at-compact.py','trim-transcripts.py','slim-transcripts.py']
    for name in names:
        file=source/name
        if not file.is_file() and name in ('guard.py','codex_cut.py'):
            file=source/'conversation-cut'/name
        text=adapt(name,file.read_text(encoding='utf8'))
        ast.parse(text)
        with (dest/name).open('x',encoding='utf8',newline='\n') as f:
            f.write(text)
        (dest/name).chmod(file.stat().st_mode & 0o755)
    cfg=source/'codex.json'
    if not cfg.exists():
        cfg=source/'conversation-cut/codex.json'
    conf=json.loads(cfg.read_bytes())
    if conf['mode']!='biweekly' or conf['keep_days']!=14:
        raise ValueError('unknown schedule')
    conf['desktop_command']=desktop_command
    with (dest/'codex.json').open('x',encoding='utf8') as f:
        json.dump(conf,f,ensure_ascii=False)
    for name in ('history.py','resume.py'):
        with (dest/name).open('xb') as out:
            out.write(Path(__file__).with_name(name).read_bytes())
    return dest


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('source',type=Path)
    parser.add_argument('dest',type=Path)
    parser.add_argument('--approved-cutover',action='store_true',required=True)
    args=parser.parse_args()
    prepare(args.source,args.dest,'disabled',desktop=True)
