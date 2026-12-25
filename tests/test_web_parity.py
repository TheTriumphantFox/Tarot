"""The web version must turn the same inputs into the same reading as the desktop app."""
import hashlib
import hmac
import importlib.util
import json
import random
import shutil
import subprocess
import unittest
from pathlib import Path

from app.deck import load_deck
from app.interpretation import format_spread_reading
from app.models import ControlState
from app.session import SignalSession
from app.spreads import SPREADS

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")


def random_state(rng):
    return ControlState(
        frequency=rng.randint(0, 999),
        resonance=rng.randint(0, 100),
        drift=rng.randint(-100, 100),
        direction=rng.choice(("forward", "return")),
        filter_mode=rng.choice(("low", "high")),
    )


def make_scenario(rng, cards):
    """Run the desktop session on random input; return the input and its result."""
    clock, entropy = [], []
    now = rng.randint(0, 2**52)

    def tick():
        nonlocal now
        now += rng.randint(0, 3_000_000_000)
        clock.append(now)
        return now

    def fresh(count):
        entropy.append(rng.randbytes(count).hex())
        return bytes.fromhex(entropy[-1])

    nonce = rng.randbytes(32)
    session = SignalSession(
        cards, nonce_provider=lambda _: nonce, sample_entropy_provider=fresh, clock=tick
    )
    draws, expected = [], []
    while True:
        spread = rng.choice(SPREADS)
        if session.remaining_count < len(spread.positions) or len(draws) == 8:
            break
        events = []
        for _ in range(rng.randint(0 if draws else 1, 12)):
            state = random_state(rng)
            name, value = rng.choice((
                ("frequency", state.frequency),
                ("drift", state.drift),
                ("direction", state.direction),
                ("measurement_window", rng.choice((1, 3, 5, 7, 10))),
            ))
            events.append((name, value, rng.choice(("up", "down", "left", "right"))))
            session.record_event(*events[-1], state)
        duration = rng.choice((1, 3, 5, 7, 10))
        states = [random_state(rng) for _ in range(duration * 5 + 1)]
        samples = [session.capture_seed_sample(state, i) for i, state in enumerate(states)]
        results = session.draw_many_from_samples(
            states[-1], len(spread.positions), duration, samples
        )
        draws.append({
            "events": events,
            "duration": duration,
            "states": [state.as_seed_data() for state in states],
            "positions": spread.positions,
        })
        expected.append({
            "samples": [sample.hex() for sample in samples],
            "master": results[0].master_seed_hex,
            "digest": results[0].interaction_digest_hex,
            "cards": [[r.card.id, r.reversed, r.draw_number, r.meaning.text] for r in results],
            "reading": format_spread_reading(results, spread.positions) if len(results) > 1 else "",
        })
    scenario = {"nonce": nonce.hex(), "clock": clock, "entropy": entropy, "draws": draws}
    return scenario, {
        "sigil": session.sigil, "remaining": session.remaining_count, "draws": expected
    }


@unittest.skipUnless(NODE, "Node.js is not installed")
class WebParityTests(unittest.TestCase):
    def test_same_input_gives_the_same_reading(self):
        rng = random.Random(78)
        cards = load_deck(ROOT / "data")
        pairs = [make_scenario(rng, cards) for _ in range(60)]
        run = subprocess.run(
            [NODE, str(ROOT / "tests" / "web_parity.mjs")],
            input=json.dumps([scenario for scenario, _ in pairs]),
            capture_output=True, text=True, encoding="utf-8", check=True,
        )
        for index, (actual, (_, expected)) in enumerate(zip(json.loads(run.stdout), pairs, strict=True)):
            with self.subTest(scenario=index):
                self.assertEqual(actual, expected)

    def test_hashes_match_python_at_every_padding_length(self):
        script = (
            "import {sha256,hmacSha256,hex} from './web/sha256.js';"
            "const o=[];for(let n=0;n<200;n++){const m=new Uint8Array(n).map((_,i)=>i*7+n);"
            "o.push([hex(sha256(m)),hex(hmacSha256(m,m))])}console.log(JSON.stringify(o))"
        )
        run = subprocess.run(
            [NODE, "--input-type=module", "-e", script],
            cwd=ROOT, capture_output=True, text=True, check=True,
        )
        for n, (digest, mac) in enumerate(json.loads(run.stdout)):
            message = bytes((i * 7 + n) % 256 for i in range(n))
            self.assertEqual(digest, hashlib.sha256(message).hexdigest())
            self.assertEqual(mac, hmac.digest(message, message, "sha256").hex())


    def test_sensor_draws_use_v5_and_every_reading_counts(self):
        """Rebuild the web-only v5 seeds from their written definition."""
        script = """
import {SignalSession} from './web/session.js'; import {hex} from './web/sha256.js';
import {readFileSync} from 'node:fs';
const {cards} = JSON.parse(readFileSync('web/data.json'));
const state = {direction:'forward', drift:0, filter_mode:'low', frequency:437, resonance:50};
const run = (digest, readings) => {
  let now = 0;
  const s = new SignalSession(cards, {nonceProvider:()=>new Uint8Array(32),
    entropyProvider:()=>new Uint8Array(32), clock:()=>now+=1000});
  s.recordEvent('drift', 1, 'up');
  const sensors = digest && {digest, readings, sources:['microphone','motion']};
  const seeds = [0,1,2,3,4,5].map(i=>s.captureSeedSample(state, i, i === 2 ? null : sensors));
  const [r] = s.drawFromSamples(state, 1, 1, seeds, sensors);
  return {seeds:seeds.map(hex), master:r.masterSeedHex, digest:r.interactionDigestHex};
};
console.log(JSON.stringify([run('aa',7), run('ab',7), run('aa',8), run(null)]));
"""
        out = json.loads(subprocess.run(
            [NODE, "--input-type=module", "-e", script],
            cwd=ROOT, capture_output=True, text=True, check=True,
        ).stdout)
        self.assertEqual(len({run["master"] for run in out}), 4)
        self.assertEqual(len({run["seeds"][0] for run in out}), 4)
        self.assertEqual(len({run["seeds"][2] for run in out}), 1)  # sensor off for that sample

        def seal(payload):
            text = json.dumps(payload, separators=(",", ":"), sort_keys=True)
            return hashlib.sha256(text.encode()).hexdigest()

        first, zero = out[0], "00" * 32
        state = ControlState().as_seed_data()
        sensors = {"digest": "aa", "readings": 7, "sources": ["microphone", "motion"]}
        self.assertEqual(first["seeds"][0], seal({
            "control_state": state, "draw_number_start": 1, "elapsed_ns": 2000,
            "fresh_os_entropy": zero, "interaction_count": 1,
            "interaction_digest": first["digest"], "nonce": zero,
            "protocol": "signal-tarot-sample-v3", "sample_index": 0, "sensors": sensors,
        }))
        self.assertEqual(first["master"], seal({
            "card_count": 1, "draw_number_start": 1, "duration_seconds": 1,
            "final_control_state": state, "final_elapsed_ns": 8000,
            "final_interaction_count": 1, "final_interaction_digest": first["digest"],
            "nonce": zero, "protocol": "signal-tarot-seed-v5", "sample_count": 6,
            "sample_seeds": first["seeds"], "sensors": sensors,
        }))


class WebAssetTests(unittest.TestCase):
    def test_web_data_is_current(self):
        spec = importlib.util.spec_from_file_location("build_web", ROOT / "tools" / "build-web.py")
        build = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(build)
        current = (ROOT / "web" / "data.json").read_text(encoding="utf-8")
        self.assertEqual(current, build.web_data(), "Run: python tools/build-web.py --data-only")

    def test_every_card_has_both_web_images(self):
        names = [card.id for card in load_deck(ROOT / "data")] + ["card-back"]
        for size in ("small", "large"):
            for name in names:
                self.assertTrue((ROOT / "web" / "cards" / size / f"{name}.webp").is_file(), name)


if __name__ == "__main__":
    unittest.main()
