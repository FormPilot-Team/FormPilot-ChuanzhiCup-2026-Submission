"""Build the FormPilot Web Windows offline package.

Usage (from apps/platform, after `pnpm install` here and in apps/motion-games-lab/app):
    python -I -B scripts/competition-package/build_package.py --out <folder>

Steps
1. `vite build --mode competition` (AI Coach ACTIVE, owner-approved experimental model) straight into
   <out>/FormPilot-Web-V<version>/platform, with VITE_MOTION_GAMES_URL=http://localhost:5181/ so the game center finds the
   packaged games.
2. `pnpm build` of apps/motion-games-lab/app, copied to .../games.
3. Launcher (start-formpilot.cmd / .ps1) and the package documents from scripts/competition-package/docs.
4. SHA256SUMS.txt for every file, then a ZIP and its own .sha256.

Restore the original dh-1.1.0 files to public/assets first. FFmpeg packages the same video streams with the
source audio removed and the two missing-picture tails trimmed.
"""
from __future__ import annotations

import argparse
import json
import hashlib
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parent.parent
GAMES = PLATFORM.parent / 'motion-games-lab' / 'app'
PRODUCT_NAME = 'FormPilot智能运动训练与动作评估Web平台'
PUBLIC = PLATFORM / 'public'
DIGITAL_HUMAN = Path('assets/routines/digital-human')
ROUTINES = ('baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing')
MEDIA_TRIMS = {'yijinjing': 763.13, 'wuqinxi': 783.6}
WARM_UP = ('shoulder-rotation', 'overhead-raise', 'lateral-raise', 'step-jack', 'squat', 'knee-raise')
REQUIRED_MEDIA = [
    *(f'assets/coach/moves/{movement}.mp4' for movement in WARM_UP),
    'web-v1/assets/coach-orb-loop.webm', 'web-v1/assets/coach-orb-poster.png',
]
# assets/demos: earlier demonstration films, only used as a pretended camera in tests.
EXCLUDED_PUBLIC = {
    *(f'assets/demos/{name}.mp4' for name in ('alternating-knee-raise', 'lateral-raise', 'overhead-raise', 'shoulder-rotation', 'squat', 'step-jack')),
    'web-v1/assets/badanjin.jpg', 'web-v1/assets/taichi.jpg',
    'web-v1/assets/wuxinqi.jpg', 'web-v1/assets/yijinjing.jpg',
    *(f'assets/routines/{routine}{suffix}' for routine in ROUTINES for suffix in ('-standard.mp4', '-poster.jpg')),
}
LOCAL_AI_SOURCES = [
    'server/coachAgent/agent/config.ts', 'server/coachAgent/agent/index.ts', 'server/coachAgent/agent/server.ts',
    'server/coachAgent/local/config.ts', 'server/coachAgent/local/transport.ts', 'src/features/coachLlm/protocol.ts',
]
FORBIDDEN_SUFFIXES = ('.gguf', '.safetensors')
FORBIDDEN_NAMES = ('.env', '.env.local', 'members.local.json', 'id_rsa', '.npmrc')


def run(command: list[str], cwd: Path, env: dict[str, str] | None = None) -> None:
    print('$', ' '.join(command), f'(in {cwd})', flush=True)
    subprocess.run(command, cwd=cwd, env=env, check=True, shell=os.name == 'nt')


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1 << 20), b''):
            digest.update(block)
    return digest.hexdigest()


def digital_human_sources() -> list[tuple[Path, dict, float, float | None]]:
    manifest = json.loads((PUBLIC / DIGITAL_HUMAN / 'digital-human-manifest.json').read_text(encoding='utf-8'))
    expected_names = ('alpha_web.webm', 'packed_alpha.mp4', 'fallback.mp4', 'poster.png')
    sources = []
    ids = [routine['routineId'] for routine in manifest['routines']]
    if sorted(ids) != sorted(ROUTINES):
        raise ValueError('The digital-human manifest must cover all four routines')
    for routine in manifest['routines']:
        routine_id = routine['routineId']
        files = (routine['transparentVideo']['web'], routine['packedAlphaVideo'], routine['fallbackVideo'], routine['poster'])
        for name, asset in zip(expected_names, files, strict=True):
            relative = DIGITAL_HUMAN / routine_id / f'{routine_id}_dh_{name}'
            if asset['src'] != f'/{relative.as_posix()}' or sha256(PUBLIC / relative) != asset['sha256']:
                raise ValueError(f'Unexpected dh-1.1.0 file path or SHA-256: {relative}')
            sources.append((relative, asset, routine['duration'], MEDIA_TRIMS.get(routine_id)))
    return sources


def copy_public_assets(destination: Path) -> None:
    for public_file in sorted(PUBLIC.rglob('*')):
        if not public_file.is_file():
            continue
        relative = public_file.relative_to(PUBLIC)
        if relative.as_posix() in EXCLUDED_PUBLIC or relative.name.endswith('-world.json'):
            continue
        if relative.parts[:2] == ('assets', 'digital-human'):
            continue
        if DIGITAL_HUMAN in relative.parents and relative.name != 'digital-human-manifest.json':
            continue
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(public_file, target)


def package_digital_human(destination: Path, sources: list[tuple[Path, dict, float, float | None]]) -> list[dict]:
    ffmpeg = shutil.which('ffmpeg')
    ffprobe = shutil.which('ffprobe')
    if not ffmpeg or not ffprobe:
        raise RuntimeError('FFmpeg and FFprobe must be available on PATH')
    output = []
    for relative, asset, reference_end, trim_end in sources:
        source = PUBLIC / relative
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        row = {'path': relative.as_posix(), 'sourceSha256': asset['sha256']}
        if source.suffix == '.png':
            shutil.copy2(source, target)
        else:
            command = [ffmpeg, '-v', 'error', '-nostdin', '-copyts', '-i', str(source),
                       '-map', '0:v:0', '-c:v', 'copy', '-an', '-map_metadata', '-1', '-map_chapters', '-1']
            if trim_end is not None:
                command += ['-t', str(trim_end)]
            if source.suffix == '.mp4':
                command += ['-movflags', '+faststart']
            if source.suffix == '.webm':
                command += ['-metadata:s:v:0', 'alpha_mode=1']
            subprocess.run([*command, str(target)], check=True)
            inspection = json.loads(subprocess.check_output([
                ffprobe, '-v', 'error', '-show_entries', 'stream=codec_type,width,height:stream_tags:format=duration',
                '-of', 'json', str(target),
            ]))
            streams = inspection['streams']
            tags = {key.lower(): value for key, value in streams[0].get('tags', {}).items()} if streams else {}
            duration = float(inspection['format']['duration'])
            effective_end = reference_end if trim_end is None else trim_end
            if (len(streams) != 1 or streams[0]['codec_type'] != 'video'
                    or (streams[0]['width'], streams[0]['height']) != (asset['width'], asset['height'])
                    or abs(duration - effective_end) > 0.08
                    or source.suffix == '.webm' and tags.get('alpha_mode') != '1'):
                raise ValueError(f'Exported video does not match the silent runtime specification: {target}')
            row.update({'durationSeconds': duration, 'playableEndSeconds': effective_end, 'audioStreams': 0})
        row['sha256'] = sha256(target)
        output.append(row)
    return output


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True)
    product_version = json.loads((PLATFORM / 'package.json').read_text(encoding='utf-8'))['version']
    parser.add_argument('--version', default=product_version)
    parser.add_argument('--no-zip', action='store_true', help='Keep the self-contained directory only')
    parser.add_argument('--license-dir', type=Path, help='Verified MediaPipe and package license notices')
    args = parser.parse_args()
    if args.version != product_version:
        parser.error('--version must match the browser product version in package.json')

    for media in REQUIRED_MEDIA:
        if not (PLATFORM / 'public' / media).is_file():
            print(f'missing git-ignored media: public/{media}', file=sys.stderr)
            return 2

    sources = digital_human_sources()
    out = Path(args.out).resolve()
    name = f'FormPilot-Web-V{args.version}'
    package = out / name
    if package.exists():
        print(f'{package} already exists; choose a new --out', file=sys.stderr)
        return 2
    package.mkdir(parents=True)

    env = dict(os.environ, VITE_MOTION_GAMES_URL='http://localhost:5181/', FORMPILOT_PACKAGE_PUBLIC='manual')
    run(['pnpm', 'exec', 'tsc', '-b'], PLATFORM)
    run(['pnpm', 'exec', 'vite', 'build', '--mode', 'competition', '--outDir', str(package / 'platform'), '--emptyOutDir'], PLATFORM, env)
    copy_public_assets(package / 'platform')
    media_manifest = package_digital_human(package / 'platform', sources)
    (package / 'DIGITAL_HUMAN_MEDIA.json').write_text(json.dumps(media_manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    run(['pnpm', 'build'], GAMES)
    shutil.copytree(GAMES / 'dist', package / 'games')
    for launcher in ('start-formpilot.cmd', 'start-formpilot.ps1'):
        shutil.copy2(HERE / launcher, package / launcher)
    for doc in sorted((HERE / 'docs').glob('*.md')):
        content = doc.read_text(encoding='utf-8')
        content = content.replace('{product_name}', PRODUCT_NAME).replace('{product_version}', f'V{args.version}')
        (package / doc.name).write_text(content, encoding='utf-8')
    shutil.copy2(PLATFORM / 'public' / 'web-v1' / 'ASSET_SOURCES.md', package / '素材来源.md')
    if args.license_dir:
        shutil.copytree(args.license_dir.resolve(strict=True), package / 'third-party')
    # Optional V1.2 local AI coach: the agent bridge sources (Node runs them as-is) + a launcher that only checks for and
    # starts against an already-installed local Ollama. No model, no Ollama, no key in the package.
    local_ai = package / 'ai-coach-local'
    for source in LOCAL_AI_SOURCES:
        (local_ai / source).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(PLATFORM / source, local_ai / source)
    for launcher in ('start-ai-coach-local.cmd', 'start-ai-coach-local.ps1'):
        shutil.copy2(HERE / 'ai-coach-local' / launcher, local_ai / launcher)
    (local_ai / 'package.json').write_text(json.dumps({'name': 'formpilot-ai-coach-local', 'private': True, 'type': 'module'}, indent=2) + chr(10), encoding='utf-8')

    # Traceability: the exact source commit this package was built from (and whether the tree had local edits).
    commit = subprocess.run(['git', 'rev-parse', 'HEAD'], cwd=PLATFORM, capture_output=True, text=True, check=True).stdout.strip()
    dirty = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=no'], cwd=PLATFORM, capture_output=True, text=True, check=True).stdout.strip()
    built = __import__('datetime').datetime.now().astimezone().isoformat(timespec='seconds')
    (package / 'VERSION.txt').write_text('\n'.join([
        f'{PRODUCT_NAME} V{args.version}',
        f'source commit: {commit}' + (' (WITH UNCOMMITTED CHANGES)' if dirty else ''),
        f'built: {built}',
        'platform: vite build --mode competition (AI Coach decision model ACTIVE; free-text questions need a local model, see 01)',
        'games: Motion Games Lab (apps/motion-games-lab/app) production build',
        'package exclusions: large language model weights, Ollama, API keys, personal training records',
        'file list and SHA-256: SHA256SUMS.txt',
        '',
    ]), encoding='utf-8')
    files = sorted(p for p in package.rglob('*') if p.is_file())
    leaked = [p for p in files if p.name in FORBIDDEN_NAMES or p.suffix.lower() in FORBIDDEN_SUFFIXES or p.name.lower().startswith('ollama')]
    if leaked:
        print('refusing to package sensitive files:', leaked, file=sys.stderr)
        return 3
    sums = [f'{sha256(p)}  {p.relative_to(package).as_posix()}' for p in files]
    # Bytes with LF line endings: `sha256sum -c` and Get-FileHash both work on Windows.
    (package / 'SHA256SUMS.txt').write_bytes(('\n'.join(sums) + '\n').encode('utf-8'))

    total = sum(p.stat().st_size for p in files)
    print(f'package: {package} ({len(files)} files, {total / 1e6:.1f} MB)')
    if not args.no_zip:
        archive = out / f'{name}.zip'
        with zipfile.ZipFile(archive, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            for path in sorted(p for p in package.rglob('*') if p.is_file()):
                zf.write(path, f'{name}/{path.relative_to(package).as_posix()}')
        (out / f'{name}.zip.sha256').write_bytes(f'{sha256(archive)}  {archive.name}\n'.encode('utf-8'))
        print(f'zip:     {archive} ({archive.stat().st_size / 1e6:.1f} MB) sha256 {sha256(archive)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
