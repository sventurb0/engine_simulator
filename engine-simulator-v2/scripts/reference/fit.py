"""Find candidate Gen 3 settings from local recordings, without changing presets."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from playwright.sync_api import sync_playwright
from compare import CASES, RATE, render, metric

# A small deterministic search. Evaluate on the final third of each clip
# only after choosing settings on the first two thirds.
CANDIDATES = [{}, {"gasWeight": .36}, {"gasWeight": .8},
              {"soundTexture": .85}, {"intakeLoudness": .8}, {"intakeLoudness": 1.65}]


def features(raw, offset, length):
    samples = np.frombuffer(raw, "<f4").reshape(-1, 2)
    start = round(offset * RATE)
    count = int(length * 10)
    blocks = samples[start:start + count*4800].reshape(count, 4800, 2)
    fft = np.fft.rfft(blocks * np.hanning(4800)[None, :, None], axis=1)
    power = np.mean(np.abs(fft)**2, axis=2)
    edges = [5, 12, 25, 50, 100, 200, 400, 600]
    bands = np.stack([power[:, a:b].sum(1) for a, b in zip(edges, edges[1:])], axis=1)
    # Log band shares remove the recording gain. Floor weak bands at -40 dB.
    return 10*np.log10(np.maximum(1e-4, bands / bands.sum(1, keepdims=True)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clips", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    report = {}
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        subprocess.run(["node", "scripts/reference/bundle.mjs", tmp], check=True)
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        for key, case in CASES.items():
            reference = subprocess.check_output([
                "ffmpeg", "-v", "error", "-i", str(args.clips / (key + ".opus")),
                "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"])
            length = case[3] - case[2]
            target = features(reference, case[2], length)
            split = len(target)*2//3
            runs = []
            for settings in CANDIDATES:
                raw = render(browser, Path(tmp), case, "gas-v3", settings)
                diff = np.abs(target - features(raw, 1.25, length))
                if not np.isfinite(diff).all():
                    raise ValueError(f"Invalid render for {key}")
                runs.append((float(diff[:split].mean()), settings, diff, raw))
            winner = min(runs, key=lambda x: x[0])
            result = {}
            for label, run in [("default", runs[0]), ("candidate", winner)]:
                train, settings, diff, raw = run
                result[label] = dict(settings=settings, fit_db=train, holdout_db=float(diff[split:].mean()),
                                     check_gap=abs(float(metric(key, case, raw, 1.25)-metric(key, case, reference, case[2]))))
            report[key] = result
            print(case[0], result, flush=True)
        browser.close()
    args.output.write_text(json.dumps(report, indent=2)+"\n")


if __name__ == "__main__":
    main()
