"""Build FormPilot for Windows as one program: double-click it, nothing to install or unpack.

Usage (from apps/platform, after `pnpm install`; start it from PowerShell, the page build does not finish under Git Bash):
    python -I -B scripts/competition-package/build_package.py --out <folder>

Steps
1. `vite build --mode competition` (AI Coach ACTIVE, owner-approved experimental model), the git-ignored files of
   public/ (restore dh-1.2.0 first and run scripts/island/build.mjs) and the bundled coach service.
2. FFmpeg packages the digital-human films without the source audio.
3. FormPilot-V<version>.exe: Launcher.cs compiled with the csc.exe of Windows, followed by all files. Text, scripts and
   wasm are stored gzipped and equal files once; the browser unpacks them.
4. The documents from scripts/competition-package/docs, VERSION.txt and SHA256SUMS.txt.
"""
from __future__ import annotations

import argparse
import datetime
import gzip
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parent.parent
CSC = Path(os.environ['WINDIR']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
PRODUCT_NAME = 'FormPilot智能运动训练与动作评估Web平台'
PUBLIC = PLATFORM / 'public'
DIGITAL_HUMAN = Path('assets/routines/digital-human')
ROUTINES = ('baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing')
ISLAND_GAMES = 10
PACKED_SUFFIXES = {'.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.md', '.wasm', '.glb', '.gltf', '.task', '.tflite', '.bin', '.wav', '.ttf', '.data'}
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
FORBIDDEN_SUFFIXES = ('.gguf', '.safetensors')
FORBIDDEN_NAMES = ('.env', '.env.local', 'members.local.json', 'id_rsa', '.npmrc')


def run(command: list[str], cwd: Path, env: dict[str, str] | None = None) -> None:
    print('$', ' '.join(command), f'(in {cwd})', flush=True)
    subprocess.run(command, cwd=cwd, env=env, check=True)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1 << 20), b''):
            digest.update(block)
    return digest.hexdigest()


def digital_human_sources() -> list[tuple[Path, dict, float]]:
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
                raise ValueError(f'Not the film listed in the manifest: {relative}')
            sources.append((relative, asset, routine['duration']))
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


def package_digital_human(destination: Path, sources: list[tuple[Path, dict, float]]) -> list[dict]:
    ffmpeg = shutil.which('ffmpeg')
    ffprobe = shutil.which('ffprobe')
    if not ffmpeg or not ffprobe:
        raise RuntimeError('FFmpeg and FFprobe must be available on PATH')
    version = json.loads((PUBLIC / DIGITAL_HUMAN / 'digital-human-manifest.json').read_text(encoding='utf-8'))['assetVersion']
    output = []
    for relative, asset, duration in sources:
        source = PUBLIC / relative
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        row = {'path': relative.as_posix(), 'version': version, 'sourceSha256': asset['sha256']}
        if source.suffix == '.png':
            shutil.copy2(source, target)
        else:
            command = [ffmpeg, '-v', 'error', '-nostdin', '-copyts', '-i', str(source),
                       '-map', '0:v:0', '-c:v', 'copy', '-an', '-map_metadata', '-1', '-map_chapters', '-1']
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
            packaged = float(inspection['format']['duration'])
            if (len(streams) != 1 or streams[0]['codec_type'] != 'video'
                    or (streams[0]['width'], streams[0]['height']) != (asset['width'], asset['height'])
                    or abs(packaged - duration) > 0.08
                    or source.suffix == '.webm' and tags.get('alpha_mode') != '1'):
                raise ValueError(f'Exported video does not match the silent runtime specification: {target}')
            row.update({'durationSeconds': packaged, 'audioStreams': 0})
        row['sha256'] = sha256(target)
        output.append(row)
    return output


def build_exe(site: Path, target: Path, version: str, work: Path) -> int:
    """Compiles the launcher and appends the files; the layout is described in Launcher.cs."""
    source = work / 'Launcher.cs'
    source.write_text((HERE / 'Launcher.cs').read_text(encoding='utf-8').replace('Version = "0.0.0"', f'Version = "{version}"'), encoding='utf-8-sig')
    manifest = work / 'app.manifest'
    manifest.write_text('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">'
                        '<trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>'
                        '<application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true</dpiAware></windowsSettings></application></assembly>', encoding='utf-8')
    subprocess.run([str(CSC), '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', f'/out:{target}', f'/win32icon:{PUBLIC / "favicon.ico"}', f'/win32manifest:{manifest}',
                    '/reference:System.dll', '/reference:System.Core.dll', '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll', str(source)], check=True)
    index, stored = [], {}
    with target.open('ab') as out:
        for path in sorted(p for p in site.rglob('*') if p.is_file()):
            data = path.read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            if digest not in stored:
                packed = gzip.compress(data, 9, mtime=0) if path.suffix.lower() in PACKED_SUFFIXES else data
                zipped = len(packed) < len(data) * 0.95
                stored[digest] = (out.tell(), len(packed if zipped else data), zipped)
                out.write(packed if zipped else data)
            offset, length, zipped = stored[digest]
            index.append(f'{path.relative_to(site).as_posix()}\t{offset}\t{length}\t{int(zipped)}\t{digest[:16]}')
        table, start = '\n'.join(index).encode('utf-8'), out.tell()
        out.write(table + struct.pack('<qq', start, len(table)) + b'FPACK001')
    return len(index)


def notices() -> str:
    """The licences of the packages that end up in the pages: package.json's dependencies and theirs."""
    waiting = [(PLATFORM, name) for name in json.loads((PLATFORM / 'package.json').read_text(encoding='utf-8'))['dependencies']]
    texts: dict[str, str] = {}
    while waiting:
        user, name = waiting.pop()
        folder = next((f for f in (user / 'node_modules' / name, *(p / name for p in user.parents if p.name == 'node_modules')) if f.is_dir()), None)
        if folder is None:
            continue  # optional, not installed
        folder = folder.resolve()
        info = json.loads((folder / 'package.json').read_text(encoding='utf-8'))
        title = f"{info['name']} {info['version']}"
        if title in texts:
            continue
        files = sorted(f for f in folder.iterdir() if f.is_file() and f.name.lower().startswith(('license', 'licence', 'notice')))
        if name == '@mediapipe/tasks-vision' and not files:
            files = [PUBLIC / 'island/lion/LICENSES/MediaPipe-LICENSE.txt']
        if name == 'react-remove-scroll-bar' and not files:  # the same author and licence; the package itself comes without the text
            files = sorted((folder.parent / 'react-remove-scroll').resolve().glob('LICENSE*')) or sorted((user).glob('LICENSE*'))
        texts[title] = f"{title} ({info.get('license', '?')})\n\n" + '\n\n'.join(f.read_text(encoding='utf-8').strip() for f in files)
        waiting += [(folder, dependency) for dependency in info.get('dependencies', {})]
    islands = '海岛游戏各自的许可证在程序内 /island/<游戏>/LICENSES 下，来源见“素材来源.md”。\n'
    return islands + ''.join(f"\n{'=' * 72}\n{texts[title]}\n" for title in sorted(texts))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True, type=Path, help='New or empty folder for the program and its documents')
    parser.add_argument('--work', type=Path, help='Folder for the files that go into the program; kept for inspection (default: <out>-files)')
    args = parser.parse_args()
    version = json.loads((PLATFORM / 'package.json').read_text(encoding='utf-8'))['version']

    for media in REQUIRED_MEDIA:
        if not (PUBLIC / media).is_file():
            print(f'missing git-ignored media: public/{media}', file=sys.stderr)
            return 2
    games = json.loads((PUBLIC / 'island/games.json').read_text(encoding='utf-8'))
    if len(games) != ISLAND_GAMES:
        print(f'public/island holds {len(games)} games instead of {ISLAND_GAMES}; run scripts/island/build.mjs', file=sys.stderr)
        return 2
    sources = digital_human_sources()
    out = args.out.resolve()
    work = (args.work or out.with_name(out.name + '-files')).resolve()
    for folder in (out, work):
        if folder.exists() and any(folder.iterdir()):
            print(f'{folder} is not empty; choose another one', file=sys.stderr)
            return 2
        folder.mkdir(parents=True, exist_ok=True)
    site = work / 'site'

    node = shutil.which('node') or 'node'
    vite = str(PLATFORM / 'node_modules/vite/bin/vite.js')
    run([node, str(PLATFORM / 'node_modules/typescript/bin/tsc'), '-b'], PLATFORM)
    run([node, vite, 'build', '--mode', 'competition', '--outDir', str(site), '--emptyOutDir'], PLATFORM, dict(os.environ, FORMPILOT_PACKAGE_PUBLIC='manual', VITE_COACH_FLOW_URL='self'))
    copy_public_assets(site)
    media_manifest = package_digital_human(site, sources)
    # The coach service answers free questions where Node and a local model are installed; see Launcher.cs.
    run([node, str(PLATFORM / 'scripts/coach-flow/serve.mjs'), '--build'], PLATFORM)
    (site / 'coach').mkdir()
    shutil.copy2(PLATFORM / 'dist-coach-flow/coach-service.mjs', site / 'coach/coach-service.mjs')

    leaked = [p for p in site.rglob('*') if p.is_file() and (p.name in FORBIDDEN_NAMES or p.suffix.lower() in FORBIDDEN_SUFFIXES or p.name.lower().startswith('ollama'))]
    if leaked:
        print('refusing to package sensitive files:', leaked, file=sys.stderr)
        return 3
    program = out / f'FormPilot-V{version}.exe'
    count = build_exe(site, program, version, work)

    notes = out / '说明文档'
    notes.mkdir()
    for doc in sorted((HERE / 'docs').glob('*.md')):
        content = doc.read_text(encoding='utf-8')
        (notes / doc.name).write_text(content.replace('{product_name}', PRODUCT_NAME).replace('{product_version}', f'V{version}'), encoding='utf-8')
    shutil.copy2(PUBLIC / 'web-v1' / 'ASSET_SOURCES.md', notes / '素材来源.md')
    (notes / 'DIGITAL_HUMAN_MEDIA.json').write_text(json.dumps(media_manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (notes / '第三方许可.txt').write_text(notices(), encoding='utf-8')

    # Traceability: the exact source commit this program was built from (and whether the tree had local edits).
    commit = subprocess.run(['git', 'rev-parse', 'HEAD'], cwd=PLATFORM, capture_output=True, text=True, check=True).stdout.strip()
    dirty = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=no'], cwd=PLATFORM, capture_output=True, text=True, check=True).stdout.strip()
    (notes / 'VERSION.txt').write_text('\n'.join([
        f'{PRODUCT_NAME} V{version}',
        f'source commit: {commit}' + (' (WITH UNCOMMITTED CHANGES)' if dirty else ''),
        f'built: {datetime.datetime.now().astimezone().isoformat(timespec="seconds")}',
        f'contents: {count} files, {len(games)} island games, digital-human films {media_manifest[0]["version"]}',
        'not included: language model weights, Ollama, Node.js, API keys, personal training records',
        '',
    ]), encoding='utf-8')
    files = sorted(p for p in out.rglob('*') if p.is_file())
    # Bytes with LF line endings: `sha256sum -c` and Get-FileHash both work on Windows.
    (out / 'SHA256SUMS.txt').write_bytes(('\n'.join(f'{sha256(p)}  {p.relative_to(out).as_posix()}' for p in files) + '\n').encode('utf-8'))
    print(f'{program} ({program.stat().st_size / 1e6:.0f} MB, {count} files); contents kept in {work}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
