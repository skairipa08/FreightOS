"""Build a fresh local graph without modifying the source extract."""
import json
import os
from pathlib import Path
import subprocess
import sys
import valhalla

source = Path(sys.argv[1]).resolve(strict=True)
work = Path(sys.argv[2]).resolve()
tiles = work / 'tiles'
tiles.mkdir(parents=True, exist_ok=False)
base = Path(valhalla.__file__).parent
os.environ['PATH'] = str(base.parent / 'pyvalhalla.libs') + os.pathsep + os.environ['PATH']
config = valhalla.get_config(tile_extract='', tile_dir=tiles, verbose=True)
config['mjolnir'].update(concurrency=2, use_admin_db=False)
path = work / 'valhalla.json'
path.write_text(json.dumps(config))
subprocess.run([base / 'bin' / ('valhalla_build_tiles.exe' if os.name == 'nt' else 'valhalla_build_tiles'),
                '-c', path, source], cwd=work, check=True)
