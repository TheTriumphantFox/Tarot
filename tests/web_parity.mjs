// Replays scenarios from stdin through the web session; used by test_web_parity.py.
import { readFileSync } from "node:fs";
import { formatSpreadReading } from "../web/interpretation.js";
import { SignalSession } from "../web/session.js";
import { hex } from "../web/sha256.js";

const { cards } = JSON.parse(readFileSync(new URL("../web/data.json", import.meta.url)));
const scenarios = JSON.parse(readFileSync(0, "utf8"));
const bytes = (text) => Uint8Array.from(text.match(/../g), (pair) => parseInt(pair, 16));

const output = scenarios.map((scenario) => {
  const clock = scenario.clock.slice();
  const entropy = scenario.entropy.slice();
  const session = new SignalSession(cards, {
    nonceProvider: () => bytes(scenario.nonce),
    entropyProvider: () => bytes(entropy.shift()),
    clock: () => clock.shift(),
  });
  const draws = scenario.draws.map((draw) => {
    for (const [control, value, direction] of draw.events) session.recordEvent(control, value, direction);
    const samples = draw.states.map((state, index) => session.captureSeedSample(state, index));
    const results = session.drawFromSamples(draw.states.at(-1), draw.positions.length, draw.duration, samples);
    return {
      samples: samples.map(hex),
      master: results[0].masterSeedHex,
      digest: results[0].interactionDigestHex,
      cards: results.map((r) => [r.card.id, r.reversed, r.drawNumber, r.meaning.text]),
      reading: results.length > 1 ? formatSpreadReading(results, draw.positions) : "",
    };
  });
  return { sigil: session.sigil, remaining: session.remainingCount, draws };
});
process.stdout.write(JSON.stringify(output));
