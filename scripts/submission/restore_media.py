"""Put back the media that is not in Git (assets-manifest/platform.json), checked by SHA-256. Nothing is downloaded.

From the repository root:
  python scripts/submission/restore_media.py --source <media pack: a zip or an unpacked folder>
  python scripts/submission/restore_media.py --check
Files are found by name and size, so any folder layout works. Existing files that differ are never overwritten.
"""
import argparse
import hashlib
import json
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / 'assets-manifest/platform.json'


def digest(stream) -> str:
    return hashlib.file_digest(stream, 'sha256').hexdigest()


def file_digest(path: Path) -> str:
    with path.open('rb') as stream:
        return digest(stream)


class Folder:
    def __init__(self, path: Path):
        self.files = {}
        for file in path.rglob('*'):
            if file.is_file():
                self.files.setdefault((file.name, file.stat().st_size), []).append(file)

    def open(self, item):
        return item.open('rb')


class Pack:
    def __init__(self, path: Path):
        self.zip = zipfile.ZipFile(path)
        self.files = {}
        for info in self.zip.infolist():
            if not info.is_dir():
                self.files.setdefault((Path(info.filename).name, info.file_size), []).append(info)

    def open(self, item):
        return self.zip.open(item)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--source', type=Path)
    group.add_argument('--check', action='store_true')
    args = parser.parse_args()
    entries = json.loads(MANIFEST.read_text(encoding='utf-8'))['files']
    source = None if args.check else Pack(args.source) if args.source.is_file() else Folder(args.source)
    present, restored, missing = 0, 0, []
    for entry in entries:
        target = (ROOT / 'apps/platform' / entry['path']).resolve()
        if not target.is_relative_to(ROOT / 'apps/platform/public'):
            raise SystemExit(f'Outside the public folder: {entry["path"]}')
        if target.exists():
            if file_digest(target) != entry['sha256']:
                raise SystemExit(f'A different file is already there, nothing overwritten: {entry["path"]}')
            present += 1
            continue
        found = None
        for item in (source.files.get((target.name, entry['size']), []) if source else []):
            with source.open(item) as stream:
                if digest(stream) == entry['sha256']:
                    found = item
                    break
        if found is None:
            missing.append(entry)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        with source.open(found) as stream, target.open('xb') as output:
            shutil.copyfileobj(stream, output)
        if file_digest(target) != entry['sha256']:
            target.unlink()
            raise SystemExit(f'Copy failed: {entry["path"]}')
        restored += 1
    print(f'{present} already there, {restored} restored, {len(missing)} not found')
    for entry in missing:
        print(f'  - {entry["path"]}  ({entry["reason"]})')


if __name__ == '__main__':
    main()
