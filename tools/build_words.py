"""Merge words/part-*.txt into app/words.json and report problems."""
import glob, json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rows, seen, problems = [], set(), []
for path in sorted(glob.glob(os.path.join(ROOT, 'words', 'part-*.txt'))):
    for n, line in enumerate(open(path, encoding='utf-8'), 1):
        line = line.rstrip('\n')
        if not line.strip():
            continue
        f = [x.strip() for x in line.split('|')]
        where = f'{path.rsplit("/",1)[1]}:{n}'
        if len(f) != 5:
            problems.append(f'{where} fields={len(f)}'); continue
        w, p, d, e, s = f
        key = w.lower()
        if p not in ('v.', 'n.', 'adj.', 'adv.'): problems.append(f'{where} pos {p}')
        if key in seen: problems.append(f'{where} duplicate {w}')
        seen.add(key)
        m = re.findall(r'\*([^*]+)\*', e)
        if e.count('*') != 2 or len(m) != 1: problems.append(f'{where} stars {w}')
        else:
            form = m[0].lower()
            stem = key[:max(3, len(key) - 3)]
            if not form.startswith(stem[:4]): problems.append(f'{where} form? {w} -> {m[0]}')
        syn = [x.strip() for x in s.split(',') if x.strip()]
        if len(syn) < 2: problems.append(f'{where} synonyms {w}')
        if any(x.lower() == key for x in syn): problems.append(f'{where} self-synonym {w}')
        if not d: problems.append(f'{where} empty def {w}')
        rows.append([w, p, d, e, ', '.join(syn)])
rows.sort(key=lambda r: r[0].lower())
json.dump(rows, open(os.path.join(ROOT, 'docs', 'words.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
from collections import Counter
print(len(rows), 'words', dict(Counter(r[1] for r in rows)))
print('\n'.join(problems) or 'no problems')
