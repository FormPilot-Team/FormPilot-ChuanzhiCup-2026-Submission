"""Write down what the Windows recogniser hears in every take: python listen.py <takes dir> [processes]

Adds only new or re-recorded takes to <takes dir>/heard.tsv, ready for "build.py heard". Offline; needs the zh-CN speech pack.
"""
import glob, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

SCRIPT = r'''
Add-Type -AssemblyName System.Speech
[Console]::OutputEncoding = [Text.Encoding]::UTF8
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
$r = New-Object System.Speech.Recognition.SpeechRecognitionEngine ([Globalization.CultureInfo]'zh-CN')
$r.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
while ($f = [Console]::In.ReadLine()) {
  $r.SetInputToWaveFile($f); $t = ''
  while ($true) { try { $x = $r.Recognize() } catch { break }; if (-not $x) { break }; $t += $x.Text }
  $r.SetInputToNull(); [Console]::Out.WriteLine([IO.Path]::GetFileName($f) + "`t" + $t)
}
'''

takes, count = os.path.abspath(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 3
table, pcm = f'{takes}/heard.tsv', f'{takes}/pcm'
os.makedirs(pcm, exist_ok=True)
heard = dict(line.rstrip('\n').split('\t', 1) for line in open(table, encoding='utf8')) if os.path.exists(table) else {}
names = [os.path.basename(path) for path in sorted(glob.glob(f'{takes}/*.[0-9]*.wav'))]


def stale(name): return not os.path.exists(f'{pcm}/{name}') or os.path.getmtime(f'{pcm}/{name}') < os.path.getmtime(f'{takes}/{name}')


def copy(name):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'{takes}/{name}', '-af', 'apad=pad_dur=0.6', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', f'{pcm}/{name}'], check=True)


def listen(batch):
    if not batch: return ''
    text = '\n'.join(os.path.normpath(f'{pcm}/{name}') for name in batch) + '\n\n'
    return subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT], input=text, capture_output=True, encoding='utf8').stdout


todo = [name for name in names if name not in heard or stale(name)]
with ThreadPoolExecutor(count) as pool:
    list(pool.map(copy, [name for name in todo if stale(name)]))
    for out in pool.map(listen, [todo[i::count] for i in range(count)]):
        heard.update(line.split('\t', 1) for line in out.lstrip('\ufeff').splitlines() if '\t' in line)
with open(table, 'w', encoding='utf8', newline='\n') as file: file.writelines(f'{name}\t{heard[name]}\n' for name in names if name in heard)
print(len(todo), 'takes listened to,', sum(name in heard for name in names), 'of', len(names), 'written')
