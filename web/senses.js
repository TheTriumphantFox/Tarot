// Optional live sensors. Every reading is folded into one rolling digest and then
// dropped: nothing raw is kept, and only the digest reaches the seed.
import { concat, hex, sha256, utf8 } from "./sha256.js";

const SOUND_MS = 42; // about one 2048-sample buffer at 48 kHz, so little sound is missed
const PROBE_MS = 1500;
const MOTION = window.DeviceMotionEvent;
const TILT = window.DeviceOrientationEvent;

/** Exact bytes of a list of sensor numbers; a missing value is stored as NaN. */
function pack(numbers) {
  const view = new DataView(new ArrayBuffer(numbers.length * 8));
  numbers.forEach((number, i) => view.setFloat64(i * 8, number ?? NaN));
  return new Uint8Array(view.buffer);
}
const size = (...numbers) => Math.hypot(...numbers.map((number) => number ?? 0));

export class Senses {
  #digest = sha256(concat(utf8("signal-tarot-senses-v1\0"), crypto.getRandomValues(new Uint8Array(32))));
  #counts = { motion: 0, microphone: 0 };
  #active = new Set();
  #sound = null; // {context, stream, timer}

  /** onLevel(0..1) follows movement and sound; onChange() runs when a source starts or stops. */
  constructor({ onLevel, onChange }) {
    this.onLevel = onLevel;
    this.onChange = onChange;
  }

  isOn(source) { return this.#active.has(source); }

  /** What a sample seals, or null when no sensor is on. */
  snapshot() {
    if (!this.#active.size) return null;
    return {
      digest: hex(this.#digest),
      readings: this.#counts.motion + this.#counts.microphone,
      sources: [...this.#active].sort(),
    };
  }

  #seal(source, kind, bytes) {
    this.#digest = sha256(concat(this.#digest, utf8(`${kind}\0`), bytes));
    this.#counts[source] += 1;
  }

  // ---------- Motion, tilt and compass

  static motionExists = Boolean(MOTION || TILT);

  /** Whether motion may start without asking. iPhones and "ask" settings need a tap first. */
  static async motionAllowed() {
    if (!MOTION?.requestPermission && !TILT?.requestPermission) return true;
    try {
      return (await navigator.permissions.query({ name: "accelerometer" })).state === "granted";
    } catch {
      return false; // Safari does not know this permission by name
    }
  }

  #onMotion = (event) => {
    const force = event.accelerationIncludingGravity, push = event.acceleration, turn = event.rotationRate;
    const numbers = [
      force?.x, force?.y, force?.z, push?.x, push?.y, push?.z, turn?.alpha, turn?.beta, turn?.gamma,
    ];
    if (!numbers.some(Number.isFinite)) return; // computers without sensors send one empty event
    this.#seal("motion", "motion", pack([event.timeStamp, ...numbers]));
    this.onLevel(Math.max(
      size(push?.x, push?.y, push?.z) / 8,
      size(turn?.alpha, turn?.beta, turn?.gamma) / 250,
    ));
  };

  #onTilt = (event) => {
    const numbers = [event.alpha, event.beta, event.gamma, event.webkitCompassHeading];
    if (!numbers.some(Number.isFinite)) return;
    this.#seal("motion", event.absolute ? "compass" : "tilt", pack([event.timeStamp, ...numbers]));
  };

  /** Resolves to "on", "denied" or "missing". On iPhones this must start from a tap. */
  async startMotion() {
    if (!Senses.motionExists) return "missing";
    try {
      const answers = await Promise.all([MOTION?.requestPermission?.(), TILT?.requestPermission?.()]);
      if (answers.includes("denied")) return "denied";
    } catch {
      return "denied";
    }
    const before = this.#counts.motion;
    addEventListener("devicemotion", this.#onMotion);
    addEventListener("deviceorientation", this.#onTilt);
    addEventListener("deviceorientationabsolute", this.#onTilt);
    for (let waited = 0; waited < PROBE_MS && this.#counts.motion === before; waited += 50) {
      await new Promise((done) => setTimeout(done, 50));
    }
    if (this.#counts.motion === before) {
      this.stopMotion();
      return "missing";
    }
    this.#active.add("motion");
    this.onChange();
    return "on";
  }

  stopMotion() {
    removeEventListener("devicemotion", this.#onMotion);
    removeEventListener("deviceorientation", this.#onTilt);
    removeEventListener("deviceorientationabsolute", this.#onTilt);
    if (this.#active.delete("motion")) this.onChange();
  }

  // ---------- Microphone

  static soundExists = Boolean(navigator.mediaDevices?.getUserMedia && window.AudioContext);

  /** Resolves to "on", "denied" or "missing". Must start from a tap. */
  async startSound() {
    if (!Senses.soundExists) return "missing";
    const context = new AudioContext(); // made before the wait, while the tap still counts
    let stream;
    try {
      // The clean-up filters are off: here the room's noise is the point.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      await context.resume();
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      context.close();
      return error.name === "NotFoundError" ? "missing" : "denied";
    }
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    const mute = context.createGain(); // Safari only runs a chain that ends at the speakers
    mute.gain.value = 0;
    context.createMediaStreamSource(stream).connect(analyser).connect(mute).connect(context.destination);
    const wave = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(wave);
      const loudness = Math.sqrt(wave.reduce((sum, value) => sum + value * value, 0) / wave.length);
      if (!loudness) return; // a muted microphone gives exact zeros, which carry nothing
      this.#seal("microphone", "sound", new Uint8Array(wave.buffer));
      this.onLevel(loudness * 6);
    }, SOUND_MS);
    this.#sound = { context, stream, timer };
    stream.getTracks().forEach((track) => track.addEventListener("ended", () => this.stopSound()));
    this.#active.add("microphone");
    this.onChange();
    return "on";
  }

  stopSound() {
    if (!this.#sound) return;
    const { context, stream, timer } = this.#sound;
    this.#sound = null;
    clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
    context.close();
    this.#active.delete("microphone");
    this.onChange();
  }
}
