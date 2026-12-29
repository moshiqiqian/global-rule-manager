import json
import sys
from pathlib import Path
from migrate import link_session

if __name__=='__main__':
    arg=json.load(sys.stdin.buffer)
    root=Path(arg['root'])
    storage=Path(arg['storage'])
    move=Path(arg['copyTo']) if arg.get('copyTo') else None
    result=[str(link_session(root,r,storage,move)) for r in arg['records']]
    print(json.dumps(result))
