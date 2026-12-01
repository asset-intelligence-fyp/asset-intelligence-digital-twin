#!/usr/bin/env python3
"""Compare paired inference JSONL without consulting labels during inference.

For independent evaluation, optionally provide --labels PATH (CSV/JSONL) with
sensor_id, origin, label fields. This tool never modifies model predictions.
"""
from __future__ import annotations
import argparse
import csv
import json
from pathlib import Path
from collections import Counter

ALERTS = {'suspect', 'anomaly'}
ALLOWED = ALERTS | {'normal', 'unknown'}


def read_jsonl(path: Path):
    data = [json.loads(s) for s in path.read_text().splitlines() if s.strip()]
    if not data or any(r.get('valid') is not True or r.get('verified_status') not in ALLOWED for r in data):
        raise ValueError(f'{path}: empty, unsuccessful or unexpected status')
    index = {(r['sensor_id'], r['origin']): r for r in data}
    if len(index) != len(data):
        raise ValueError(f'{path}: repeated sensor/origin')
    return index


def read_labels(path: Path):
    if path.suffix.lower() == '.csv':
        with path.open(newline='') as f:
            data = list(csv.DictReader(f))
    else:
        data = [json.loads(s) for s in path.read_text().splitlines() if s.strip()]
    keys = {(r['sensor_id'], r['origin']): str(r['label']).lower() for r in data}
    if len(keys) != len(data):
        raise ValueError('Duplicate labels')
    if not set(keys.values()) <= {'normal', 'anomaly'}:
        raise ValueError('Labels must be normal/anomaly')
    return keys


def report(name, rows, keys, labels=None):
    rs = [rows[key] for key in keys]
    stat = Counter(r['verified_status'] for r in rs)
    calls = sum(r.get('llm_calls', 0) or 0 for r in rs)
    latency = sum(r.get('latency_ms', 0) or 0 for r in rs) / len(rs) / 1000
    issues = sum(bool(r.get('validation', {}).get('e9_numeric_claim_issues')) for r in rs)
    repairs = sum(bool(r.get('review_audit', {}).get('repair_attempted')) for r in rs)
    print(f'\n{name}: model={Counter(r.get("model") for r in rs)} N={len(rs)}')
    print('verified_status:', dict(stat), 'avg_latency_s:', round(latency, 2),
          'total_LLM_calls:', calls, 'numeric_claim_issues:', issues, 'repairs:', repairs)
    if labels:
        tp = fp = tn = fn = 0
        for key in keys:
            if key not in labels: continue
            pred = rows[key]['verified_status'] in ALERTS
            truth = labels[key] == 'anomaly'
            tp += pred and truth
            fp += pred and not truth
            tn += not pred and not truth
            fn += not pred and truth
        precision = tp/(tp+fp) if tp+fp else 0
        recall = tp/(tp+fn) if tp+fn else 0
        f1 = 2*precision*recall/(precision+recall) if precision+recall else 0
        print(f'Labels supplied: TP={tp} FP={fp} TN={tn} FN={fn} '
              f'precision={precision:.3f} recall={recall:.3f} F1={f1:.3f}')
        print('Note: unknown counts as no-alert in end-to-end metrics; report abstentions separately.')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--baseline', type=Path, required=True)
    p.add_argument('--candidate', type=Path, required=True)
    p.add_argument('--labels', type=Path, help='Independent labels CSV or JSONL; optional')
    args = p.parse_args()
    a, b = read_jsonl(args.baseline), read_jsonl(args.candidate)
    if a.keys() != b.keys():
        raise ValueError('Not a paired comparison: sensor/timestamp sets differ')
    keys = sorted(a)
    labels = read_labels(args.labels) if args.labels else None
    report('Baseline', a, keys, labels)
    report('Candidate', b, keys, labels)
    same = sum(a[k].get('screening_status') == b[k].get('screening_status') for k in keys)
    changes = [(key, a[key]['verified_status'], b[key]['verified_status'])
               for key in keys if a[key]['verified_status'] != b[key]['verified_status']]
    print(f'\nScreening status matches: {same}/{len(keys)}')
    print(f'Changed verified decisions: {len(changes)}/{len(keys)}')
    for (sensor, origin), x, y in changes[:30]:
        print(f'  {sensor} {origin}: {x} -> {y}')
    if len(changes) > 30:
        print(f'... {len(changes)-30} more changes')
    if same != len(keys):
        print('WARNING: screening was not fully paired; cannot attribute all changes to verifier.')
    if {r['model'] for r in a.values()} != {r['model'] for r in b.values()}:
        print('WARNING: model differs; this is NOT an isolated pipeline comparison.')


if __name__ == '__main__':
    main()
