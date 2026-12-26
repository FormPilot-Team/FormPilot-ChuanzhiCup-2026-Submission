"""Check every file of this repository against docs/submission/source-files.json. Needs no other repository.

Each file has one of three origins:
  product   identical, byte for byte, to the released product V1.3.0
  adapted   part of V1.3.0, changed for this repository; the reason is given
  added     belongs to this repository only (games' sources, submission documents, licences)
"""
import hashlib
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LIST = 'docs/submission/source-files.json'
sys.stdout.reconfigure(encoding='utf-8')


def blob(path: Path) -> str:
    data = path.read_bytes()
    return hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()


listed = {entry['path']: entry for entry in json.loads((ROOT / LIST).read_text(encoding='utf-8'))['files']}
tracked = set(subprocess.check_output(['git', '-c', 'core.quotepath=false', 'ls-files', '-z'], cwd=ROOT).decode('utf-8').split('\0')) - {'', LIST}
problems = [f'not listed: {path}' for path in sorted(tracked - listed.keys())]
problems += [f'listed but missing: {path}' for path in sorted(listed.keys() - tracked)]
problems += [f'different content: {path}' for path in sorted(tracked & listed.keys()) if blob(ROOT / path) != listed[path]['blob']]
problems += [f'no reason given: {path}' for path, entry in listed.items() if entry['origin'] != 'product' and not entry.get('reason')]
counts = Counter(entry['origin'] for entry in listed.values())
print(f"product {counts['product']}, adapted {counts['adapted']}, added {counts['added']}, problems {len(problems)}")
for problem in problems:
    print('  -', problem)
raise SystemExit(bool(problems))
