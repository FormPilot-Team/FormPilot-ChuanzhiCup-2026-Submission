"""Record the companion lines with a local CosyVoice2 model. Nothing leaves this computer.

  python record.py <takes dir> <number of takes> [--only id,id] [--from first take number]

Resumable: a take that already exists is skipped. COSYVOICE_REPO and COSYVOICE_MODEL point at the local install.

The voice is CosyVoice's own sample voice, lowered by VOICE to a grown-up register before the model imitates it. Measured
on eleven lines with a speech recogniser: the sample as it is, asked for a gentle tone, 0.31 of the syllables understood;
the lowered sample with plain imitation, 0.73; a standard system voice, 0.88.
"""
import argparse, json, os, random, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
LINES = os.path.join(HERE, '../../../src/features/voice/companion/lines.json')
REPO = os.environ.get('COSYVOICE_REPO', 'F:/FormPilot/.local-tools/cosyvoice')
MODEL = os.environ.get('COSYVOICE_MODEL', 'F:/FormPilot/.local-tools/cosyvoice-run/models/CosyVoice2-0.5B')
SAMPLE, SAMPLE_TEXT = 'asset/zero_shot_prompt.wav', '希望你以后能够做的比我还好呦。'
VOICE = 0.84

args = argparse.ArgumentParser()
args.add_argument('out'); args.add_argument('takes', type=int)
args.add_argument('--only', default=''); args.add_argument('--from', dest='first', type=int, default=0)
opt = args.parse_args()
out = os.path.abspath(opt.out); os.makedirs(out, exist_ok=True)
lines = json.load(open(LINES, encoding='utf8')); only = set(filter(None, opt.only.split(',')))

sys.path[:0] = [REPO, REPO + '/third_party/Matcha-TTS']; os.chdir(REPO)
import numpy as np, torch, torchaudio  # noqa: E402
from cosyvoice.cli.cosyvoice import CosyVoice2  # noqa: E402

voice = f'{out}/voice.wav'  # not a take: takes are <id>.<n>.wav
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', SAMPLE, '-af', f'aresample=24000,asetrate=24000*{VOICE},aresample=24000,atempo={1 / VOICE:.4f}', voice], check=True)
model = CosyVoice2(MODEL, fp16=True); model.add_zero_shot_spk(SAMPLE_TEXT, voice, 'companion'); started = time.time()
for index, line in enumerate(lines):
    if only and line['id'] not in only: continue
    say = line.get('rec') or line.get('say') or line['text']
    for take in range(opt.first, opt.first + opt.takes):
        path = f"{out}/{line['id']}.{take}.wav"
        if os.path.exists(path): continue
        seed = take * 7 + 1; random.seed(seed); np.random.seed(seed); torch.manual_seed(seed); torch.cuda.manual_seed_all(seed)
        wave = torch.cat([part['tts_speech'] for part in model.inference_zero_shot(say, '', '', zero_shot_spk_id='companion', stream=False)], 1)
        torchaudio.save(path, wave, model.sample_rate, encoding='PCM_S', bits_per_sample=16)
    print('LINE', index + 1, len(lines), line['id'], round(time.time() - started), flush=True)
print('FINISHED')
