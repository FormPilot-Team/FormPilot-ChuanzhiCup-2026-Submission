"""Pick the best take of every companion line and build the clips the app plays.

  python build.py check <takes dir>                         score the takes, list the lines worth recording again
  python build.py trial <takes dir> <dir> [ids]             finish every take of these lines the way the app will play it
  python build.py heard <takes dir> <heard.tsv>...          compare what a recogniser heard with the script, by sound
  python build.py clips <takes dir>                         write public/assets/voice/companion/*.mp3 and clips.json

A take is judged by pace, pauses, pitch against the whole set, liveliness and clipping. "heard" notes misreadings in
<takes dir>/misread.json, which "check" and "clips" then avoid; given two tables (the takes and their "trial") it counts
the mean, because finishing can blur a take that was clear. picked.tsv beside a table counts more than the dictation:
whether the take is told apart from all other lines. force.json {"line id": take} overrides the choice.
"""
import glob, json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__)); APP = os.path.abspath(os.path.join(HERE, '../../..'))
PACK = os.path.join(APP, 'src/features/voice/companion'); OUT = os.path.join(APP, 'public/assets/voice/companion')
LINES = json.load(open(os.path.join(PACK, 'lines.json'), encoding='utf8'))
# A little slower and a little brighter: measured to be understood better, without changing the character of the voice.
MASTERING = ['atempo=0.93', 'highpass=f=70', 'equalizer=f=3000:t=q:w=0.9:g=3']
TRIM = ('silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03,areverse,'
        'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.1,afade=t=in:d=0.05,areverse')


def spoken(line): return line.get('say') or line['text']
def han(text): return re.findall(r'[\u4e00-\u9fff]', text)
def load(path): return json.load(open(path, encoding='utf8')) if os.path.exists(path) else {}


def read(path):
    import numpy as np
    out = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ar', '16000', '-ac', '1', '-f', 's16le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(out, np.int16) / 32768, 16000


def measure(job):
    import numpy as np
    line_id, count, path = job
    cache = path[:-4] + '.json'
    if os.path.exists(cache) and os.path.getmtime(cache) >= os.path.getmtime(path):
        row = json.load(open(cache))
        if 'talk' in row: return row
    y, sr = read(path); size, hop = 1024, 160
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(y, size // 2), size)[::hop]
    db = 10 * np.log10((frames ** 2).mean(1) + 1e-10); db -= db.max()
    on = np.flatnonzero(db > -35); quiet = db[on[0]:on[-1] + 1] < -35
    gaps = [len(run) * hop / sr for run in ''.join('1' if q else '0' for q in quiet).split('0')]
    dur = (on[-1] - on[0] + 1) * hop / sr
    # Pitch by autocorrelation, corrected for the window; only clearly voiced frames count.
    window = np.hanning(size); voiced = (frames[db > -25] - frames[db > -25].mean(1, keepdims=True)) * window
    corr = np.fft.irfft(np.abs(np.fft.rfft(voiced, 2 * size)) ** 2)[:, :size]; own = np.fft.irfft(np.abs(np.fft.rfft(window, 2 * size)) ** 2)[:size]
    corr = corr / corr[:, :1] / (own / own[0]); low, high = sr // 600, sr // 90
    tops = corr[:, low:high]; first = (tops > .9 * tops.max(1, keepdims=True)).argmax(1)  # the first strong peak, not its double
    lag = np.array([low + f + int(row[f:f + 8].argmax()) for f, row in zip(first, tops)]); f0 = sr / lag[tops.max(1) > .75]
    if len(f0) < 5: f0 = np.array([1., 2.])
    f0 = f0[np.abs(12 * np.log2(f0 / np.median(f0))) < 14]
    row = dict(id=line_id, n=count, take=int(path.split('.')[-2]), dur=dur, talk=dur - sum(gap for gap in gaps if gap > .12), pause=max(gaps),
               med=float(np.median(f0)), spread=float(np.std(12 * np.log2(f0))), peak=float(np.abs(y).max()))
    json.dump(row, open(cache, 'w')); return row


def choose(takes):
    import numpy as np
    jobs = [(line['id'], len(han(spoken(line))), path) for line in LINES for path in sorted(glob.glob(f"{takes}/{line['id']}.[0-9]*.wav"))]
    with ThreadPoolExecutor(6) as pool: rows = list(pool.map(measure, jobs))
    misread, force = load(f'{takes}/misread.json'), load(f'{takes}/force.json')
    middle = np.median([row['med'] for row in rows if row['n'] > 2])
    fit = np.polyfit([row['n'] for row in rows], [row['talk'] for row in rows], 1)  # time spent speaking; short lines are naturally slower per character
    for row in rows:
        row['rel'] = row['talk'] / np.polyval(fit, row['n']); row['semi'] = 12 * np.log2(row['med'] / middle)
        row['cost'] = (5 * abs(np.log(row['rel'])) + max(0, row['pause'] - .9) * 3 + abs(row['semi']) * .35 + max(0, row['spread'] - 5) * .6
                       + max(0, 2 - row['spread']) * .5 + (3 if row['peak'] > .995 else 0))
        if row['n'] < 3: row['cost'] = 0 if .2 < row['talk'] < .8 else 3
        # Being understood comes first: a line the recogniser follows is preferred over one with a prettier melody.
        row['cost'] += 5 * misread.get(f"{row['id']}.{row['take']}", 0) * (row['n'] > 2)
    best = {}
    for line in LINES:
        own = [row for row in rows if row['id'] == line['id']]
        if own: best[line['id']] = next((row for row in own if row['take'] == force.get(line['id'])), None) or min(own, key=lambda row: row['cost'])
    print('median pitch %.0f Hz; talking seconds = %.2f x characters + %.2f; %d of %d lines recorded' % (middle, *fit, len(best), len(LINES)))
    return best, force


def check(takes):
    best, force = choose(takes); again = []
    for line in LINES:
        row = best.get(line['id'])
        if row is None: again.append(line['id']); print('MISSING', line['id']); continue
        if row['cost'] > 3 and line['id'] not in force:
            again.append(line['id'])
            print('AGAIN %-16s take %d cost %.1f length %.2f pause %.2f pitch %+.1f spread %.1f | %s' % (
                line['id'], row['take'], row['cost'], row['rel'], row['pause'], row['semi'], row['spread'], spoken(line)))
    print('again:', ','.join(again))


def heard(takes, *tables):
    from pypinyin import Style, lazy_pinyin
    from difflib import SequenceMatcher
    script = {line['id']: spoken(line) for line in LINES}; scores = {}
    sound = lambda text: lazy_pinyin(''.join(han(text)), style=Style.NORMAL)
    rows = lambda path: [row.rstrip('\n').partition('\t')[::2] for row in open(path, encoding='utf-8-sig')] if os.path.exists(path) else []
    for table in tables:
        picked = {name: float(sure) for name, sure in rows(os.path.join(os.path.dirname(table), 'picked.tsv'))}
        for name, text in rows(table):
            line_id, take = name[:-4].rsplit('.', 1)
            if line_id not in script: continue
            miss = 1 - SequenceMatcher(None, sound(script[line_id]), sound(text), autojunk=False).ratio()
            if name in picked: miss = .3 * miss + .7 * (1 - picked[name])
            scores.setdefault(f'{line_id}.{take}', []).append(miss)
            if miss > .4: print('%.2f %-18s %s | %s' % (miss, f'{line_id}.{take}', script[line_id], text))
    misread = {take: round(sum(own) / len(own), 2) for take, own in scores.items()}
    json.dump(misread, open(f'{takes}/misread.json', 'w'), indent=0)


def encode(job):
    source, target, count = job
    master = ','.join(MASTERING[count < 3:])  # 三 二 一 come every second: they are not slowed down
    probe = subprocess.run(['ffmpeg', '-hide_banner', '-i', source, '-af', f'{TRIM},{master},apad=pad_dur=1,ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True, encoding='utf8').stderr
    gain = -17 - float(re.findall(r'I:\s+(-?[\d.]+) LUFS', probe)[-1])  # one gain per clip, so quiet endings are not pumped up
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', source, '-af', f'{TRIM},{master},volume={gain:.2f}dB,alimiter=limit=0.84:level=false,apad=pad_dur=0.06',
                    '-ar', '24000', '-ac', '1', '-b:a', '56k', '-map_metadata', '-1', target], check=True)
    return round(float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', target], capture_output=True, text=True).stdout), 2)


def trial(takes, folder, ids=''):
    wanted = {i: len(han(spoken(line))) for line in LINES for i in [line['id']] if not ids or i in ids.split(',')}; os.makedirs(folder, exist_ok=True)
    jobs = [(path, f'{folder}/{os.path.basename(path)}', count) for i, count in wanted.items() for path in glob.glob(f'{takes}/{i}.[0-9]*.wav')]
    with ThreadPoolExecutor(6) as pool: list(pool.map(encode, jobs))
    print(len(jobs), 'takes finished')


def clips(takes):
    best, _ = choose(takes); os.makedirs(OUT, exist_ok=True)
    ids = [line['id'] for line in LINES if line['id'] in best]
    with ThreadPoolExecutor(6) as pool: seconds = list(pool.map(encode, [(f"{takes}/{i}.{best[i]['take']}.wav", f'{OUT}/{i}.mp3', best[i]['n']) for i in ids]))
    with open(os.path.join(PACK, 'clips.json'), 'w', encoding='utf8', newline='\n') as file:
        file.write('{\n' + ',\n'.join(f'  "{i}": {s}' for i, s in zip(ids, seconds)) + '\n}\n')
    print(len(ids), 'clips,', round(sum(seconds)), 's,', round(sum(os.path.getsize(f'{OUT}/{i}.mp3') for i in ids) / 1e6, 2), 'MB')


if __name__ == '__main__': {'check': check, 'heard': heard, 'trial': trial, 'clips': clips}[sys.argv[1]](*sys.argv[2:])
