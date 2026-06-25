import os
import re
from pathlib import Path
root = Path(os.path.expanduser('~')) / '.cargo' / 'registry' / 'src'
pattern = re.compile(r'\bSystemTray\b|\bCustomMenuItem\b|\bSystemTrayEvent\b|\bSystemTrayMenu\b')
count = 0
for path in root.rglob('*.rs'):
    try:
        text = path.read_text(errors='ignore')
    except Exception:
        continue
    for i, line in enumerate(text.splitlines(), 1):
        if pattern.search(line):
            print(f'{path}:{i}: {line.strip()}')
            count += 1
            if count >= 50:
                raise SystemExit
