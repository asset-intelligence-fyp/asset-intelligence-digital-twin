"""Run the existing frozen-Qwen monthly research method on one prepared case.
Uses prepared requests and visible historical/calendar CSVs; never reads hidden labels or future outcomes.
"""
import argparse
import os
import json
from datetime import datetime, timezone
from pathlib import Path
import qwen4b_one_month_backtest as research
import agentic_rag_forecast as agent
from types import SimpleNamespace

METHODS = ("original", "structured", "analogue", "agentic")


def run(case_id, model, request_file=research.DEFAULT_OUT / 'requests.jsonl', predict=research.request_ollama, method="original"):
    if method not in METHODS:
        raise ValueError("Unsupported forecasting method")
    research.model_slug(model)
    matches = [r for r in research.read_jsonl(Path(request_file)) if r.get('case_id') == case_id]
    if len(matches) != 1:
        raise ValueError('Unknown or duplicated research case')
    packet = matches[0]['prompt']
    context = packet['context']
    cutoff = research.parse_date(packet['as_of_date'])
    if (packet['case_id'] != case_id or context['history_days'] != 90 or
        research.parse_date(context['observed_end']) >= cutoff or
        context['known_future_calendar']['future_actual_values_available'] is not False or
        packet['forecast_start'] != packet['as_of_date'] or
        research.parse_date(packet['forecast_end_exclusive']) != research.month_after(cutoff)):
        raise ValueError('Invalid historical forecast boundary')
    if method == "original":
        result = predict(packet, model, os.environ.get("TWINLABS_MONITOR_URL", "http://127.0.0.1:11434"), 180, 4096)
        result.update(tool_trace=[], tool_calls=0, llm_calls=1, evidence_ids=[])
    else:
        # Reuse the original research implementation and its chronology guard.
        # Only the two visible CSVs are opened, never future truth or scores.
        if not research.VISIBLE_HISTORY.is_file() or not research.VISIBLE_FUTURE.is_file():
            raise FileNotFoundError("Visible V4 research CSVs missing. Run the upgrade installer.")
        cases = agent.cases(Path(request_file).parent)
        if case_id not in cases:
            raise ValueError("Selected research case is unavailable")
        args = SimpleNamespace(model=model, ollama_url=os.environ.get("TWINLABS_MONITOR_URL", "http://127.0.0.1:11434"), timeout=180, context=6144, max_tools=3)
        result = agent.execute_case(cases[case_id], method, args)
        if result.get("status") != "valid":
            raise ValueError("Agentic research engine returned an invalid result")
        if method == "agentic" and not result.get("tool_calls"):
            raise ValueError("No retrieval tool was executed; not an Agentic RAG result")
    return {'status': 'valid', 'method': method,
            'source': 'synthetic_research_case', 'case_id': case_id, 'model': model,
            'forecast_start': packet['forecast_start'], 'forecast_end_exclusive': packet['forecast_end_exclusive'],
            'generated_at': datetime.now(timezone.utc).isoformat(), **result}


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('case_id')
    p.add_argument('model', choices=['qwen3:1.7b', 'qwen3:4b'])
    p.add_argument('method', choices=METHODS, nargs='?', default='agentic')
    args = p.parse_args()
    try:
        print(json.dumps(run(args.case_id, args.model, method=args.method), ensure_ascii=False, allow_nan=False))
    except Exception as exc:
        print(json.dumps({'status':'error','error':str(exc)[:500]}, ensure_ascii=False))
        raise SystemExit(1)
