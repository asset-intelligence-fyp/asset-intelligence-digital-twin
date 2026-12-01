
import sys
import runpy
from . import e8a, e9

print("E9 HYBRID ADAPTER ACTIVE: src.e9.run_e9_detection", file=sys.stderr, flush=True)
e8a.run_e8a_detection = e9.run_e9_detection
runpy.run_module("src.cli", run_name="__main__", alter_sys=True)
