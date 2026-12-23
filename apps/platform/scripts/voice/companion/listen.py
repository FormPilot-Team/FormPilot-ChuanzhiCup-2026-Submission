"""Write down what the Windows recogniser hears in every take: python listen.py <takes dir> [processes]

Adds only new or re-recorded takes to <takes dir>/heard.tsv, ready for "build.py heard". Free dictation is unfair to a
line of four or five characters, so every take is also played to a recogniser that knows all the lines and only has to
pick the right one: picked.tsv holds how sure it was (0 = another line, or none). Offline; needs the zh-CN speech pack.
"""
import glob, json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

SCRIPT = r'''
Add-Type -AssemblyName System.Speech
[Console]::OutputEncoding = [Text.Encoding]::UTF8
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
$culture = [Globalization.CultureInfo]'zh-CN'
$r = New-Object System.Speech.Recognition.SpeechRecognitionEngine $culture
if ($env:PHRASES) {
  $b = New-Object System.Speech.Recognition.GrammarBuilder; $b.Culture = $culture
  $b.Append((New-Object System.Speech.Recognition.Choices (,[string[]](Get-Content -Encoding UTF8 $env:PHRASES))))
  $r.LoadGrammar((New-Object System.Speech.Recognition.Grammar $b))
} else { $r.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar)) }
while ($f = [Console]::In.ReadLine()) {
  $r.SetInputToWaveFile($f); $t = ''; $sure = 0
  while ($true) { try { $x = $r.Recognize() } catch { break }; if (-not $x) { break }; $t += $x.Text; $sure = $x.Confidence; if ($env:PHRASES) { break } }
  $r.SetInputToNull(); [Console]::Out.WriteLine([IO.Path]::GetFileName($f) + "`t" + $t + "`t" + $sure.ToString('0.000'))
}
'''
LINES = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../src/features/voice/companion/lines.json')

takes, count = os.path.abspath(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 3
table, pcm = f'{takes}/heard.tsv', f'{takes}/pcm'
os.makedirs(pcm, exist_ok=True)
heard = dict(line.rstrip('\n').split('\t', 1) for line in open(table, encoding='utf8')) if os.path.exists(table) else {}
names = [os.path.basename(path) for path in sorted(glob.glob(f'{takes}/*.[0-9]*.wav'))]


def stale(name): return not os.path.exists(f'{pcm}/{name}') or os.path.getmtime(f'{pcm}/{name}') < os.path.getmtime(f'{takes}/{name}')


def copy(name):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'{takes}/{name}', '-af', 'apad=pad_dur=0.6', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', f'{pcm}/{name}'], check=True)


def listen(batch, phrases=''):
    if not batch: return []
    text = '\n'.join(os.path.normpath(f'{pcm}/{name}') for name in batch) + '\n\n'
    out = subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT], input=text, capture_output=True, encoding='utf8', env={**os.environ, 'PHRASES': phrases}).stdout
    return [line.split('\t') for line in out.lstrip('\ufeff').splitlines() if line.count('\t') == 2]


def write(path, rows):
    with open(path, 'w', encoding='utf8', newline='\n') as file: file.writelines(f'{name}\t{rows[name]}\n' for name in names if name in rows)


script = {line['id']: re.sub(r'[^\u4e00-\u9fff]', '', line.get('say') or line['text']) for line in json.load(open(LINES, encoding='utf8'))}
phrases = f'{takes}/phrases.txt'
with open(phrases, 'w', encoding='utf-8-sig', newline='\n') as file: file.write('\n'.join(sorted({text for text in script.values() if len(text) > 1})) + '\n')
todo = [name for name in names if name not in heard or stale(name)]; picked = {}
with ThreadPoolExecutor(count) as pool:
    list(pool.map(copy, [name for name in todo if stale(name)]))
    for rows in pool.map(listen, [todo[i::count] for i in range(count)]): heard.update((name, text) for name, text, _ in rows)
    known = [name for name in names if len(script.get(name.rsplit('.', 2)[0], '')) > 1]
    for rows in pool.map(lambda batch: listen(batch, phrases), [known[i::count] for i in range(count)]):
        picked.update((name, sure if text == script[name.rsplit('.', 2)[0]] else '0') for name, text, sure in rows)
write(table, heard); write(f'{takes}/picked.tsv', picked)
print(len(todo), 'takes listened to,', sum(name in heard for name in names), 'of', len(names), 'written,', sum(float(sure) > .9 for sure in picked.values()), 'of', len(known), 'picked out of all the lines')
