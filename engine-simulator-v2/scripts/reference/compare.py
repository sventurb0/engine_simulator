"""Replay inferred speed traces and compare spectra with locally supplied recordings."""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from playwright.sync_api import sync_playwright
from scipy.interpolate import PchipInterpolator

RATE = 48000
CASES = json.loads(Path(__file__).with_name("cases.json").read_text())


def render(browser, bundle, case, model='acoustic', tuning=None):
    name, scale, start, end, lift, times, freq = case
    t = np.arange(1080) / 120 - 1.25 + start
    # Account for RPM smoothing. Never feed measured amplitudes into the synth.
    rpm = PchipInterpolator(times, freq)(np.clip(t + .052, start, end)) * scale
    pedal = np.where((t >= lift[0]) & (t < lift[1]), 0, 1)
    page = browser.new_page()
    page.on("console", lambda msg: print(msg.text) if msg.type in ("warning", "error") else None)
    try:
        for filename in ["app.js", "driver.js"]:
            page.add_script_tag(path=bundle / filename)
        data = page.evaluate("c => renderTrace(c)", {
            "name": name, "modelName": model, "tuning": tuning or {}, "rpm": np.rint(rpm).astype(int).tolist(), "pedal": pedal.tolist()
        })
    finally:
        page.close()
    return base64.b64decode(data)


def metric(key, case, raw, offset):
    _, _, start, end, lift, times, freq = case
    first = round(offset * RATE)
    length = round((end - start) * RATE)
    samples = np.frombuffer(raw, "<f4").reshape(-1, 2)[first:first + length]
    if len(samples) != length or not np.isfinite(samples).all() or not samples.any():
        raise ValueError(f"Invalid audio for {key}")
    timescale = np.arange(start + .1, end - .09, .025)
    pitch = PchipInterpolator(times, freq)(timescale)
    on = (timescale < lift[0] - .05) | (timescale > lift[1] + .3)
    hz = np.fft.rfftfreq(16384, 1 / RATE)
    window = np.hanning(7680)[:, None]
    result = []
    for time, fundamental in zip(timescale, pitch):
        h = round((time - start) * RATE)
        fft = np.fft.rfft(window * samples[h-3840:h+3840], n=16384, axis=0)
        power = np.mean(abs(fft)**2, axis=1)

        def band(low, high):
            return max(1e-18, power[(hz >= low) & (hz < high)].sum())

        result.append([10*np.log10(band(45, 6000)),
                       100*band(fundamental-12, fundamental+12)/band(45, 6000),
                       10*np.log10(band(45, 1000)/band(1000, 5000))])
    data = np.asarray(result)
    if key == "s2k":
        return np.median(data[on & (pitch > 212), 1])
    if key == "z06b":
        return np.median(data[on, 2])
    before = (timescale > 49.74) & (timescale < 50.28)
    coast = (timescale > 50.94) & (timescale < 51.34)
    return np.median(data[before, 0]) - np.median(data[coast, 0])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clips", type=Path, help="Directory with s2k.opus, z06b.opus and evo.opus")
    parser.add_argument("--save", type=Path, help="Optional output directory for stereo float32 renders")
    parser.add_argument("--model", choices=("acoustic", "gas-v3"), default="acoustic")
    args = parser.parse_args()
    if args.save:
        args.save.mkdir(parents=True, exist_ok=True)
    # Regression tolerances for these particular traces, not perceptual scores.
    limits = {"s2k": (10, "percentage points"), "z06b": (6, "dB"), "evo": (6, "dB")}
    failed = []
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        subprocess.run(["node", "scripts/reference/bundle.mjs", tmp], check=True)
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        for key, case in CASES.items():
            reference = subprocess.check_output([
                "ffmpeg", "-v", "error", "-i", str(args.clips / (key + ".opus")),
                "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"])
            synth = render(browser, Path(tmp), case, args.model)
            if args.save:
                (args.save / (key + "-next.raw")).write_bytes(synth)
            target = metric(key, case, reference, case[2])
            actual = metric(key, case, synth, 1.25)
            limit, units = limits[key]
            error = abs(actual-target)
            print(f"{case[0]}   reference {target:.1f}   simulated {actual:.1f}   gap {error:.1f} {units}")
            if not np.isfinite(error) or error > limit:
                failed.append(case[0])
        browser.close()
    if failed:
        raise SystemExit("Outside reference tolerances for " + ", ".join(failed))


if __name__ == "__main__":
    main()
