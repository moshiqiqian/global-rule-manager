"""Verified recovery into a separate continuation. Never writes a live transcript."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import time
from zipfile import ZipFile, ZIP_DEFLATED

UTC = dt.timezone.utc
BJ = dt.timezone(dt.timedelta(hours=8))
DAY = dt.timedelta(days=1)


def require(value, reason):
    if not value:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def stamp(value):
    t = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    require(t.tzinfo is not None, 'timezone required')
    return t


def parse(data, platform, sid):
    require(data and data.endswith(b'\n'), 'incomplete transcript')
    rows = [json.loads(line) for line in data.splitlines() if line.strip()]
    require(rows and all(isinstance(x, dict) for x in rows), 'invalid records')
    if platform == 'Codex':
        require(rows[0]['type'] == 'session_meta' and rows[0]['payload']['id'] == sid, 'wrong thread')
        # Forked sessions may contain a second inherited header.
        require(all(x.get('type') and x.get('timestamp') for x in rows), 'invalid rollout')
    else:
        require(platform == 'ClaudeCode' and {x['sessionId'] for x in rows if x.get('sessionId')} == {sid}, 'wrong Claude session')
    times = [stamp(x['timestamp']) for x in rows if x.get('timestamp')]
    require(times, 'no dates')
    return rows, max(times)


def boundary(rows, indices, now=None):
    limit = (now or dt.datetime.now(UTC)) - 14 * DAY
    result = []
    for i in indices:
        if not rows[i].get('timestamp'):
            continue
        if all(stamp(x['timestamp']) < limit for x in rows[:i+1] if x and x.get('timestamp')):
            result.append(i)
    return result


def metadata(platform, sid, original, retained, side, now=None):
    now = now or dt.datetime.now(UTC)
    rows, last = parse(original, platform, sid)
    kept, _ = parse(retained, platform, sid)
    require(last <= now and len(kept) < len(rows), 'invalid cut')
    if platform == 'Codex':
        require(any(x['type'] == 'compacted' for x in kept), 'missing resumable point')
    else:
        require(any(x.get('isCompactSummary') for x in kept), 'missing summary')
    return dict(schema=2, platform=platform, sid=sid, side=side, created=now.isoformat(),
                original=sha(original), retained=sha(retained), size=len(retained))


def write_zip(dest, path, data, platform, kept, side):
    sid = path.stem[-36:]
    meta = metadata(platform, sid, data, kept, side)
    with ZipFile(dest, 'x', ZIP_DEFLATED) as z:
        z.writestr(path.name, data)
        z.comment = json.dumps(meta, sort_keys=True).encode()
    with ZipFile(dest) as z:
        require(json.loads(z.comment) == meta and z.read(path.name) == data, 'zip verification')


def legacy_join(original, current, platform, sid):
    # Earlier verified full ZIPs contain bytes from before the last compact.
    previous, _ = parse(original, platform, sid)
    live, _ = parse(current, platform, sid)
    if platform == 'Codex':
        i = next(i for i,x in enumerate(live) if x['type'] != 'session_meta')
        require(live[i]['type'] == 'compacted', 'no overlap')
        matches = [j for j,x in enumerate(previous) if x == live[i]]
        require(len(matches) == 1, 'ambiguous boundary')
        suffix = previous[matches[0]:]
        require(live[i:i+len(suffix)] == suffix, 'broken overlap')
        count = i + len(suffix)
    else:
        i = next(i for i,x in enumerate(live) if x.get('subtype') == 'compact_boundary')
        uid = live[i].get('uuid')
        matches = [j for j,x in enumerate(previous) if uid and x.get('uuid') == uid]
        require(len(matches) == 1, 'no Claude overlap')
        suffix = previous[matches[0]:]
        def stable(rows):
            return [{k:v for k,v in x.items() if k not in ('parentUuid','logicalParentUuid')} for x in rows]
        require(stable(live[i:i+len(suffix)]) == stable(suffix), 'broken Claude overlap')
        count = i + len(suffix)
    return original + b''.join(current.splitlines(True)[count:])


def read_candidate(file, current, platform, sid, side, before, legacy=None):
    require(not file.is_symlink() and file.is_file(), 'invalid archive')
    with ZipFile(file) as z:
        require(len(z.infolist()) == 1 and z.infolist()[0].file_size <= 1024**3, 'invalid zip size')
        info = z.infolist()[0]
        require(Path(info.filename).stem.endswith(sid) and info.filename.endswith('.jsonl'), 'wrong source')
        original = z.read(info)
        _, last = parse(original, platform, sid)
        if z.comment:
            m = json.loads(z.comment)
            require((m['schema'], m['platform'], m['sid'], m['side']) == (2, platform, sid, side), 'wrong endpoint')
            when = stamp(m['created'])
            require(sha(original) == m['original'] and 0 < m['size'] < len(original), 'hash mismatch')
            require(sha(current[:m['size']]) == m['retained'], 'no retained prefix')
            merged = original + current[m['size']:]
        else:
            require((legacy or {}).get(sha(file.read_bytes())) == [platform, side, sid], 'legacy endpoint unverified')
            match = re.fullmatch(r'(\d{8}-\d{6})-([a-f0-9]{16})-[a-f0-9]+\.zip',file.name)
            require(match and sha(original).startswith(match[2]), 'legacy digest missing')
            when = dt.datetime.strptime(match[1],'%Y%m%d-%H%M%S').replace(tzinfo=BJ)
            merged = legacy_join(original,current,platform,sid)
        require(last < when + dt.timedelta(seconds=1) and when <= before, 'invalid archive time')
        parse(merged,platform,sid)
        return when, merged


def recover(source, folder, out, platform, sid, side, choice=None, idle=3600, before_publish=None, legacy=None, managed=False):
    require(re.fullmatch(r'[a-fA-F0-9-]{36}',sid) and source.stem.endswith(sid), 'identity mismatch')
    if managed:
        require(folder.name == side and folder.parent.name == '截断备份' and platform == 'Codex' and side == 'desktop' and not legacy, 'scope mismatch')
    else:
        require(folder.name == sid and folder.parent.name == side and folder.parent.parent.name == platform, 'scope mismatch')
    require(source.is_file() and not source.is_symlink(), 'source unavailable')
    version = source.stat()
    require(idle==0 or time.time()-version.st_mtime >= idle, 'busy')
    data = source.read_bytes()
    rows,_ = parse(data,platform,sid)
    if platform == 'Codex':
        turns = [x['payload'].get('type') for x in rows if x.get('type')=='event_msg' and x['payload'].get('type') in ('task_complete','turn_complete','turn_aborted','task_started','turn_started')]
        require(turns and turns[-1] in ('task_complete','turn_complete','turn_aborted'), 'open turn')
    else:
        turns=[x for x in rows if x.get('type') in ('user','assistant')]
        require(turns and turns[-1]['type']=='assistant' and
                (turns[-1].get('message') or {}).get('stop_reason') in ('end_turn','stop_sequence'), 'open Claude turn')
    require(folder.is_dir(), 'memory only or archive missing')
    files = list(folder.glob('*.zip'))
    chain, rejected = [], set()
    merged, before = data, dt.datetime.now(UTC)
    while files:
        options = []
        for file in files:
            try:
                when,full = read_candidate(file,merged,platform,sid,side,before,legacy)
                options.append((when,full,file))
            except Exception:
                rejected.add(file.name)
        if not options:
            break
        latest = max(x[0] for x in options)
        candidates = [x for x in options if x[0]==latest]
        if len({sha(x[1]) for x in candidates})>1:
            selected = [x for x in candidates if x[2].name==choice]
            require(selected,'ambiguous: '+','.join(x[2].name for x in candidates))
            candidates = selected
        when,merged,file = candidates[0]
        before = when-dt.timedelta(microseconds=1)
        chain.append(dict(file=file.name,zipHash=sha(file.read_bytes()),date=when.isoformat()))
        rejected.discard(file.name)
        files.remove(file)
    require(chain,'no verified continuous archive; verify legacy endpoint and continuity; preserve originals')
    dest = out/platform/sid/sha(merged)
    report = dict(mode='independent',nativeChanged=False,platform=platform,sid=sid,side=side,sourceHash=sha(data),result=sha(merged),archives=chain,
                  notLinked=sorted(rejected),source=source.name,continuation='history.jsonl')
    if os.name=='nt':
        require(all(len(str(dest/name).encode('utf-16-le')) < 520 for name in ('origin.json','history.jsonl')), 'ordinary path unavailable')
    if dest.exists():
        prior=json.loads((dest/'origin.json').read_bytes())
        require((dest/'history.jsonl').read_bytes()==merged and all(prior.get(k)==report[k] for k in ('platform','sid','side','sourceHash','result','archives')),'existing result differs')
        require(prior.get('mode')=='independent' and prior.get('nativeChanged') is False,'existing continuation requires review')
        return dest
    dest.parent.mkdir(parents=True,exist_ok=True)
    tmp = Path(tempfile.mkdtemp(dir=dest.parent))
    try:
        (tmp/'history.jsonl').write_bytes(merged)
        (tmp/'origin.json').write_text(json.dumps(report,indent=2),encoding='utf8')
        require((tmp/'history.jsonl').read_bytes()==merged,'write mismatch')
        if before_publish:
            before_publish()
        final = source.stat()
        require((version.st_ino,version.st_mtime_ns,version.st_size)==(final.st_ino,final.st_mtime_ns,final.st_size)
                and source.read_bytes()==data,'source changed')
        tmp.rename(dest)
        try:
            require((dest/'history.jsonl').read_bytes()==merged and json.loads((dest/'origin.json').read_bytes())==report,'published path unavailable')
        except Exception:
            dest.rename(tmp)
            raise
        return dest
    finally:
        if tmp.exists():
            shutil.rmtree(tmp)
