// Narration with the browser's speech engine, limited to voices that run on this
// device: online voices would send the reading to a speech service.
const engine = window.speechSynthesis;

export class Speech {
  #turn = 0;

  constructor(onAvailability) {
    if (!engine) return;
    const check = () => onAvailability(this.available);
    engine.addEventListener?.("voiceschanged", check);
    check();
  }

  get voice() {
    const local = engine?.getVoices().filter((voice) => voice.localService) ?? [];
    const english = local.filter((voice) => /^en/i.test(voice.lang));
    return english.find((voice) => voice.default) ??
      english.find((voice) => voice.lang.replace("_", "-") === navigator.language) ?? english[0];
  }

  get available() { return Boolean(this.voice); }

  /** Phones only allow later speech once a tap has started some. */
  unlock() {
    if (!this.available) return;
    const silence = new SpeechSynthesisUtterance(" ");
    silence.voice = this.voice;
    silence.volume = 0;
    engine.speak(silence);
  }

  speak(text) {
    this.stop();
    const turn = this.#turn;
    // Chrome can drop speech queued right after cancel(), and stalls on long passages.
    setTimeout(() => {
      if (turn !== this.#turn) return;
      const { voice } = this;
      if (!voice) return;
      for (const sentence of text.match(/[^.!?]+[.!?]*\s*/g) ?? []) {
        const utterance = new SpeechSynthesisUtterance(sentence.trim());
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.rate = 0.95;
        engine.speak(utterance);
      }
    }, 60);
  }

  stop() {
    this.#turn += 1;
    engine?.cancel();
  }
}
