// Port of app/session.py. The protocol names, JSON bytes and hashing order must
// stay identical to the desktop app; tests/test_web_parity.py checks that.
import { concat, hex, hmacSha256, sha256, utf8 } from "./sha256.js";

const PROTOCOL = "signal-tarot-seed-v4";
const SAMPLE_PROTOCOL = "signal-tarot-sample-v2";
// Web only: used when a sensor is on. Without sensors a draw is plain v4.
const SENSED_PROTOCOL = "signal-tarot-seed-v5";
const SENSED_SAMPLE_PROTOCOL = "signal-tarot-sample-v3";
export const SAMPLES_PER_SECOND = 5;
export const SAMPLE_INTERVAL_MS = 200;
export const DURATIONS = [1, 3, 5, 7, 10];

const SIGIL_WORDS = [
  "ASH", "BELL", "CROW", "DUSK", "EMBER", "FERN", "GLASS", "HOLLOW",
  "IVY", "LANTERN", "MOTH", "NIGHT", "ORCHARD", "RIVER", "SABLE", "THORN",
];

const randomBytes = (count) => crypto.getRandomValues(new Uint8Array(count));
// Whole nanoseconds, as Python's perf_counter_ns. Exact up to 104 days of uptime.
const browserClock = () => Math.round(performance.now() * 1e6);

/** The bytes of Python's json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False). */
export function canonicalJson(value) {
  const sorted = (item) => {
    if (Array.isArray(item)) return item.map(sorted);
    if (item && typeof item === "object") {
      return Object.fromEntries(Object.keys(item).sort().map((key) => [key, sorted(item[key])]));
    }
    return item;
  };
  return utf8(JSON.stringify(sorted(value)));
}

export class SignalSession {
  #remaining;
  #clock;
  #entropy;
  #nonce;
  #started;
  #digest;
  #events = 0;
  #draws = 0;

  constructor(cards, { nonceProvider = randomBytes, entropyProvider = randomBytes, clock = browserClock } = {}) {
    if (!cards.length) throw new Error("A session requires at least one card.");
    this.#remaining = [...cards];
    this.#clock = clock;
    this.#entropy = entropyProvider;
    this.#nonce = nonceProvider(32);
    if (this.#nonce.length !== 32) throw new Error("The nonce must be exactly 32 bytes.");
    this.#started = clock();
    this.#digest = sha256(concat(utf8("signal-tarot-interaction-v1\0"), this.#nonce));
  }

  get sigil() {
    const digest = sha256(concat(utf8("signal-tarot-sigil-v1\0"), this.#nonce));
    const number = ((digest[2] << 8) | digest[3]) % 100;
    return `${SIGIL_WORDS[digest[0] % 16]}-${SIGIL_WORDS[digest[1] % 16]}-${String(number).padStart(2, "0")}`;
  }

  get remainingCount() { return this.#remaining.length; }
  get interactionCount() { return this.#events; }
  get drawNumber() { return this.#draws; }

  canDrawCount(count) {
    return this.#events > 0 && this.#remaining.length >= count;
  }

  recordEvent(control, value, direction) {
    this.#events += 1;
    const event = {
      control,
      direction,
      elapsed_ns: this.#clock() - this.#started,
      event_number: this.#events,
      value,
    };
    this.#digest = sha256(concat(this.#digest, canonicalJson(event)));
  }

  /**
   * state: {direction, drift, filter_mode, frequency, resonance}
   * sensors: null, or {digest, readings, sources} from the live sensors
   */
  captureSeedSample(state, sampleIndex, sensors = null) {
    if (this.#events === 0) throw new Error("Tune at least one control before measuring the signal.");
    const elapsed = this.#clock() - this.#started;
    const entropy = this.#entropy(32);
    if (entropy.length !== 32) throw new Error("Sample entropy must be exactly 32 bytes.");
    return sha256(canonicalJson({
      control_state: state,
      draw_number_start: this.#draws + 1,
      elapsed_ns: elapsed,
      interaction_count: this.#events,
      interaction_digest: hex(this.#digest),
      fresh_os_entropy: hex(entropy),
      nonce: hex(this.#nonce),
      protocol: sensors ? SENSED_SAMPLE_PROTOCOL : SAMPLE_PROTOCOL,
      sample_index: sampleIndex,
      ...(sensors && { sensors }),
    }));
  }

  drawFromSamples(state, count, durationSeconds, sampleSeeds, sensors = null) {
    if (!DURATIONS.includes(durationSeconds)) throw new Error("Unknown measurement duration.");
    const expected = durationSeconds * SAMPLES_PER_SECOND + 1;
    if (sampleSeeds.length !== expected) {
      throw new Error(`A ${durationSeconds}-second window requires ${expected} samples.`);
    }
    const elapsed = this.#clock() - this.#started;
    if (this.#events === 0) throw new Error("Tune at least one control before the first draw.");
    if (count < 1 || this.#remaining.length < count) {
      throw new Error(`Only ${this.#remaining.length} card(s) remain; this draw requires ${count}.`);
    }

    const nextDraw = this.#draws + 1;
    const masterSeed = sha256(canonicalJson({
      card_count: count,
      duration_seconds: durationSeconds,
      final_control_state: state,
      final_elapsed_ns: elapsed,
      final_interaction_count: this.#events,
      final_interaction_digest: hex(this.#digest),
      draw_number_start: nextDraw,
      nonce: hex(this.#nonce),
      protocol: sensors ? SENSED_PROTOCOL : PROTOCOL,
      sample_count: sampleSeeds.length,
      ...(sensors && { sensors }),
      sample_seeds: sampleSeeds.map(hex),
    }));
    const cardSeed = hmacSha256(masterSeed, utf8("card-selection"));
    const orientationSeed = hmacSha256(masterSeed, utf8("orientation"));

    // Hex keeps byte order; the id breaks ties, as in the Python sort key.
    const selected = this.#remaining
      .map((card) => ({ card, key: hex(hmacSha256(cardSeed, utf8(card.id))) + card.id }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .slice(0, count)
      .map((entry) => entry.card);

    const results = selected.map((card, position) => {
      const reversed = hmacSha256(orientationSeed, utf8(`position:${position}\0${card.id}`))[0] < 128;
      return {
        card,
        reversed,
        meaning: reversed ? card.reversed : card.upright,
        drawNumber: nextDraw + position,
        masterSeedHex: hex(masterSeed),
        interactionDigestHex: hex(this.#digest),
      };
    });
    this.#remaining = this.#remaining.filter((card) => !selected.includes(card));
    this.#draws += count;
    return results;
  }
}
