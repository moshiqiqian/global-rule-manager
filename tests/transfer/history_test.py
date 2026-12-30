import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from zipfile import ZipFile
import uuid

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts/archive'))
from history import UTC, DAY, write_zip, recover, boundary, sha, BJ
from migrate import link_session, switch, rollback, cron_plan, copy_checked
from prepare import adapt

def line(kind,ts,**extra):
    return json.dumps(dict(type=kind,timestamp=ts.isoformat(),**extra)).encode()+b'\n'


class Archive(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.sid=str(uuid.uuid4())
        self.file=self.root/('rollout-'+self.sid+'.jsonl')
        self.folder=self.root/'volume/Codex/desktop'/self.sid
        self.folder.mkdir(parents=True)
        self.out=self.root/'result'
        self.t=dt.datetime.now(UTC)-20*DAY
        self.header=line('session_meta',self.t,payload={'id':self.sid})
        self.cut=line('compacted',self.t,payload={'replacement_history':[1],'resume_metadata':{'v':1}})
        self.end=line('event_msg',self.t,payload={'type':'task_complete'})
        self.added=line('event_msg',self.t+DAY,payload={'type':'task_complete'})
        self.original=self.header+line('response_item',self.t,payload={})+self.cut+self.end
        self.kept=self.header+self.cut+self.end
        self.file.write_bytes(self.kept+self.added)
        self.zip=self.folder/'snapshot.zip'
        self.write()

    def write(self):
        write_zip(self.zip,self.file,self.original,'Codex',self.kept,'desktop')

    def run_restore(self,**opts):
        return recover(self.file,self.folder,self.out,'Codex',self.sid,'desktop',idle=0,**opts)

    def test_managed_backup_only(self):
        folder=self.root/'Codex'/'workspace'/'example'/'截断备份'/'desktop'
        folder.mkdir(parents=True)
        (folder/'test.zip').write_bytes(self.zip.read_bytes())
        result=recover(self.file,folder,self.out,'Codex',self.sid,'desktop',idle=0,managed=True)
        self.assertEqual((result/'history.jsonl').read_bytes(),self.original+self.added)
        for side in ('server','unknown'):
            with self.assertRaises(ValueError):
                recover(self.file,folder,self.out,'Codex',self.sid,side,idle=0,managed=True)

    def test_roundtrip_new_old_idempotent(self):
        out=self.run_restore()
        self.assertEqual((out/'history.jsonl').read_bytes(),self.original+self.added)
        self.assertEqual(json.loads((out/'origin.json').read_bytes())['mode'],'independent')
        self.assertEqual(self.run_restore(),out)
        self.assertEqual(self.file.read_bytes(),self.kept+self.added)
        self.zip.unlink()
        date=dt.datetime.now(BJ).strftime('%Y%m%d-%H%M%S')
        with ZipFile(self.folder/(date+'-'+sha(self.original)[:16]+'-aaaa.zip'),'x') as z:
            z.writestr(self.file.name,self.original)
        self.out=self.root/'legacy'
        archive=next(self.folder.glob('*.zip'))
        with self.assertRaises(ValueError): self.run_restore()
        proof={sha(archive.read_bytes()):['Codex','desktop',self.sid]}
        server=self.root/'volume/Codex/server'/self.sid
        server.mkdir(parents=True)
        (server/archive.name).write_bytes(archive.read_bytes())
        with self.assertRaises(ValueError):
            recover(self.file,server,self.out,'Codex',self.sid,'server',idle=0,legacy=proof)
        self.assertEqual((self.run_restore(legacy=proof)/'history.jsonl').read_bytes(),self.original+self.added)

    @unittest.skipUnless(os.name=='nt','Windows ordinary path')
    def test_long_path(self):
        base=self.root/'Codex'/self.sid/('0'*64)/'history.jsonl'
        self.out=self.root/('x'*(262-len(str(base))))
        probe=self.out/'Codex'/self.sid/('0'*64)/'history.jsonl'
        self.assertEqual(len(str(probe)),263)
        with self.assertRaisesRegex(ValueError,'ordinary path'):
            self.run_restore()
        self.assertFalse(self.out.exists())

    def test_desktop_legacy_on_server(self):
        server=self.root/'volume/Codex/server'/self.sid
        server.mkdir(parents=True)
        date=dt.datetime.now(BJ).strftime('%Y%m%d-%H%M%S')
        with ZipFile(server/(date+'-'+sha(self.original)[:16]+'-aaaa.zip'),'x') as z:
            z.writestr(self.file.name,self.original)
        os.utime(self.file,(1,1))
        with self.assertRaisesRegex(ValueError,'no verified continuous archive'):
            recover(self.file,server,self.out,'Codex',self.sid,'server')
        self.assertFalse(self.out.exists())

    def test_missing_mapping_or_chain(self):
        import resume, io, contextlib
        from unittest.mock import patch
        side='desktop' if os.name=='nt' else 'server'
        root=self.root/'Desktop/工作区与记忆管家' if side=='desktop' else self.root/'workspace-memory'
        link=root/'身份/Codex'/(sha(self.sid.encode())+'.json')
        other=self.root/'empty/Codex'/side/self.sid
        other.mkdir(parents=True)
        os.utime(self.file,(1,1))
        for reason in ('no verified archive mapping','no verified continuous archive'):
            output=io.StringIO()
            with patch.object(resume,'current',return_value=(self.sid,self.file)),patch.object(Path,'home',return_value=self.root),patch.object(sys,'argv',['resume.py']),contextlib.redirect_stdout(output):
                resume.main()
            result=json.loads(output.getvalue())
            self.assertIn(reason,result['reason'])
            self.assertFalse(result['nativeChanged'])
            self.assertIsNone(result['continuation'])
            link.parent.mkdir(parents=True,exist_ok=True)
            link.write_text(json.dumps(dict(platform='Codex',sid=self.sid,side=side,folder=str(root/'personal'),archives=str(other))))
        self.assertFalse((root/'personal').exists())

    def test_chain(self):
        # Use a distinct retained prefix for the second compact.
        tail=line('compacted',self.t+DAY,payload={'round':2})+self.end
        second=self.kept+self.added+tail
        kept=self.header+tail
        self.file.write_bytes(kept+self.added)
        write_zip(self.folder/'second.zip',self.file,second,'Codex',kept,'desktop')
        out=self.run_restore()
        self.assertEqual((out/'history.jsonl').read_bytes(),self.original+self.added+tail+self.added)
        self.assertEqual(len(json.loads((out/'origin.json').read_bytes())['archives']),2)

    def test_wrong_id_corruption_and_busy(self):
        with self.assertRaises(ValueError):
            recover(self.file,self.folder,self.out,'Codex',self.sid,'desktop')
        self.file.write_bytes(self.kept.replace(self.sid.encode(),str(uuid.uuid4()).encode()))
        with self.assertRaises(ValueError):self.run_restore()
        self.file.write_bytes(self.kept)
        self.zip.write_bytes(b'bad')
        with self.assertRaises(ValueError):self.run_restore()
        self.zip.unlink()
        with self.assertRaises(ValueError):self.run_restore()
        self.assertFalse(self.out.exists())

    def test_changed_and_broken_continuity(self):
        self.file.write_bytes(self.kept.replace(b'compacted',b'replaced'))
        with self.assertRaises(ValueError):self.run_restore()
        self.file.write_bytes(self.kept)
        with self.assertRaises(ValueError):
            self.run_restore(before_publish=lambda:self.file.write_bytes(self.kept+self.added))
        self.assertFalse(list(self.out.rglob('history.jsonl')))
        self.assertTrue(self.run_restore().is_dir())

    def test_claude_boundary_and_delivery(self):
        now=dt.datetime.now(UTC)
        dates=[now-15*DAY,now-14*DAY,now-DAY]
        self.assertEqual(boundary([{'timestamp':t.isoformat()} for t in dates],[0,1,2],now),[0])
        self.file=self.root/(self.sid+'.jsonl')
        folder=self.root/'ClaudeCode/server'/self.sid
        folder.mkdir(parents=True)
        kept=line('system',self.t,sessionId=self.sid,subtype='compact_boundary',uuid='c')+line('user',self.t,sessionId=self.sid,isCompactSummary=True)
        full=line('user',self.t,sessionId=self.sid)+kept
        new=line('assistant',self.t+DAY,sessionId=self.sid,message={'stop_reason':'end_turn'})
        self.file.write_bytes(kept+new)
        write_zip(folder/'backup.zip',self.file,full,'ClaudeCode',kept,'server')
        self.file.write_bytes(kept+new+line('user',self.t+DAY,sessionId=self.sid))
        os.utime(self.file,(1,1))
        with self.assertRaisesRegex(ValueError,'open Claude'):
            recover(self.file,folder,self.out,'ClaudeCode',self.sid,'server')
        self.file.write_bytes(kept+new)
        dest=recover(self.file,folder,self.out,'ClaudeCode',self.sid,'server',idle=0)
        self.assertEqual((dest/'history.jsonl').read_bytes(),full+new)

    def test_storage_migration_verified(self):
        target=self.root/'other'
        target.mkdir()
        key=sha(('codex\0'+self.sid).encode())[:20]
        memory=self.root/'formal'
        memory.mkdir()
        (memory/'scope.json').write_text(json.dumps({'key':key}))
        record=dict(name='Example',platform='Codex',project='开发',key=key,sid=self.sid,side='desktop',memory=str(memory))
        folder=link_session(self.root/'manager',record,self.root/'volume')
        import migrate
        from unittest.mock import patch
        original=migrate.atomic
        def fail(p,b):
            if p.name.endswith('.json') and p.parent.name=='Codex':raise OSError('identity fault')
            original(p,b)
        with patch.object(migrate,'atomic',fail),self.assertRaisesRegex(OSError,'identity fault'):
            link_session(self.root/'manager',record,self.root/'volume',target)
        self.assertEqual((folder/'可恢复归档').resolve(),self.folder.resolve())
        self.assertEqual(json.loads((folder/'对话关联.json').read_bytes())['archives'],str(self.folder))
        folder=link_session(self.root/'manager',record,self.root/'volume',target)
        self.assertEqual((folder/'可恢复归档/snapshot.zip').read_bytes(),self.zip.read_bytes())
        self.assertEqual((folder/'记忆').resolve(),memory)
        self.assertEqual(folder,link_session(self.root/'manager',record,self.root/'volume',target))
        with self.assertRaises(ValueError):link_session(self.root/'manager',dict(record,project='报价'),self.root/'volume')
        self.assertTrue(self.zip.exists())

    def test_server_cron_cutover_and_rollback(self):
        old=self.root/'old'
        new=self.root/'tasks'
        new.mkdir()
        text='# keep\n'
        for time,entry in [('0 16 * * *','slim-transcripts.py'),('10 16 * * *','daily-cut.py'),('10 16 * * 6','conversation-cut/codex_cut.py --both --scheduled')]:
            (new/Path(entry.split()[0]).name).write_text('pass')
            text+=time+' python3 '+str(old/entry)+'\n'
        with self.assertRaisesRegex(ValueError,'duplicate cron'):
            cron_plan(text+'11 16 * * * python3 '+str(old/'daily-cut.py')+'\n',old,new)
        change=cron_plan(text,old,new)
        self.assertNotIn(str(old),change)
        self.assertEqual(text.count('\n'),change.count('\n'))
        class Tasks:
            def __init__(self):self.table={'a':text,'b':text}
            def read(self,k):return self.table[k]
            def write(self,k,v):
                if k=='b' and v==change:raise ValueError('inject')
                self.table[k]=v
            def busy(self,k):return False
            def valid(self,x):return True
        target=Tasks()
        changes=[dict(id=k,old=text,new=change) for k in target.table]
        with self.assertRaises(ValueError):switch(target,changes,self.root/'backup',True)
        self.assertEqual(target.read('a'),text)
        switch(target,changes[:1],self.root/'backup2',True)
        self.assertEqual(target.read('a'),change)
        rollback(target,changes[:1])
        self.assertEqual(target.read('a'),text)
        with self.assertRaises(ValueError):adapt('guard.py','unknown')


if __name__=='__main__':
    unittest.main(verbosity=2)
