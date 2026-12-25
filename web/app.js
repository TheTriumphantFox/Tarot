import { Dial, Lever, SignalMeter } from "./controls.js";
import { cardSpeech, formatSpreadReading, keywordLine, orientation, spreadSpeech } from "./interpretation.js";
import { layoutSpread } from "./layout.js";
import { Senses } from "./senses.js";
import { DURATIONS, SAMPLE_INTERVAL_MS, SAMPLES_PER_SECOND, SignalSession } from "./session.js";
import { Speech } from "./speech.js";

const INTRO = `HOW TO USE THE INSTRUMENT

1. Choose how long to listen with the Measurement Window dial.
2. Before the first reading, turn any dial or throw a lever to awaken the signal.
3. Choose a draw pattern and select Draw.
4. Concentrate on your question. You may continue tuning the live controls while the instrument listens.

THE ENTROPY ENGINE

Throughout the measurement window, the instrument gathers a rapid series of changing signals from your settings, the path and timing of your movements, and fresh uncertainty supplied by your device. With Motion + Compass or the Microphone on, the movement around the instrument and the sound of the room are sealed in as well. Each moment is sealed separately, then all of them are fused into one final signal that determines the cards.

After a reading, draw again with the same settings or retune the instrument first.`;

const ART_CACHE = "signal-tarot-art-v1"; // also named in sw.js
const $ = (id) => document.getElementById(id);
const ui = {
  sigil: $("sigil"), status: $("status"), description: $("description"), art: $("art"),
  content: $("content"), name: $("card-name"), orientation: $("orientation"), keywords: $("keywords"),
  reading: $("reading"), deck: $("deck"), voice: $("voice"), offline: $("offline"),
  motion: $("motion"), motionNote: $("motion-note"),
  microphone: $("microphone"), microphoneNote: $("microphone-note"),
  spread: $("spread"), draw: $("draw"), reset: $("reset"), overlay: $("overlay"),
};

const response = await fetch("data.json");
const { cards, spreads } = await response.json();
const image = (id, size) => `cards/${size}/${id}.webp`;
const narrow = matchMedia("(max-width: 820px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

let session = new SignalSession(cards);
let busy = false;
let measuring = null; // {spread, duration, samples, firstSense, sense, timer}
let reading = null; // {results, spread, sampleCount, sensed}
let detail = -1; // index of the open card, or -1
let run = 0; // raised to abandon a deal in progress

// ---------- Controls

const changed = (name) => (value, direction) => {
  if (busy && !measuring) return;
  session.recordEvent(name, value, direction);
  meter.pulse(Math.min(0.9, 0.35 + session.interactionCount * 0.035));
  if (!measuring) setStatus("TUNING — SIGNAL SHIFT DETECTED");
  refresh();
};
const range = (low, high) => Array.from({ length: high - low + 1 }, (_, i) => low + i);

const meter = new SignalMeter($("meter"));
const controls = {
  frequency: new Dial({ label: "FREQUENCY", values: range(0, 999), value: 437, onChange: changed("frequency") }),
  resonance: new Dial({ label: "RESONANCE", values: range(0, 100), value: 50, onChange: changed("resonance") }),
  drift: new Dial({ label: "DRIFT", values: range(-100, 100), value: 0, onChange: changed("drift") }),
  duration: new Dial({
    label: "WINDOW", values: DURATIONS, value: 3, suffix: " SEC", onChange: changed("measurement_window"),
  }),
  direction: new Lever({ label: "DIRECTION", states: ["FORWARD", "RETURN"], onChange: changed("direction") }),
  filter: new Lever({ label: "FILTER", states: ["LOW", "HIGH"], onChange: changed("filter") }),
};
controls.duration.face.setAttribute("aria-label", "MEASUREMENT WINDOW");
$("controls").append(...Object.values(controls).map((control) => control.root));

const state = () => ({
  direction: controls.direction.state,
  drift: controls.drift.value,
  filter_mode: controls.filter.state,
  frequency: controls.frequency.value,
  resonance: controls.resonance.value,
});
const setControlsEnabled = (enabled) =>
  Object.values(controls).forEach((control) => control.setEnabled(enabled));

// ---------- Live sensors

const senses = new Senses({
  onLevel: (level) => { if (!busy || measuring) meter.pulse(Math.min(0.9, level)); },
  onChange: () => {
    ui.motion.checked = senses.isOn("motion");
    ui.microphone.checked = senses.isOn("microphone");
    ui.motionNote.textContent = ui.motion.checked ? "Sealing movement" : "Off";
    ui.microphoneNote.textContent = ui.microphone.checked ? "Listening, not recording" : "Off";
  },
});

async function toggleSense(box, note, start, stop, missing) {
  if (!box.checked) return stop();
  box.disabled = true;
  note.textContent = "Starting…";
  const outcome = await start();
  box.disabled = outcome === "missing";
  if (outcome === "on") return;
  box.checked = false;
  note.textContent = outcome === "missing" ? missing : "Blocked in this browser's settings";
}
const toggleMotion = () => toggleSense(
  ui.motion, ui.motionNote, () => senses.startMotion(), () => senses.stopMotion(), "No sensors found");
const toggleMicrophone = () => toggleSense(
  ui.microphone, ui.microphoneNote, () => senses.startSound(), () => senses.stopSound(), "None found");

ui.motion.addEventListener("change", toggleMotion);
ui.microphone.addEventListener("change", toggleMicrophone);
ui.microphone.disabled = !Senses.soundExists;
ui.microphoneNote.textContent = Senses.soundExists ? "Off" : "Not available";
if (!Senses.motionExists) {
  ui.motionNote.textContent = "No sensors found";
} else {
  ui.motion.disabled = false;
  ui.motionNote.textContent = "Off";
  // Where no permission has to be asked for, motion joins in if the hardware exists.
  Senses.motionAllowed().then((allowed) => {
    if (!allowed || ui.motion.checked || ui.motion.disabled) return;
    ui.motion.checked = true;
    toggleMotion();
  });
}

// ---------- Text

const selectedSpread = () => spreads[ui.spread.selectedIndex];
const cardCount = (count) => `${count} ${count === 1 ? "CARD" : "CARDS"}`;

function setStatus(text, tone = "") {
  ui.status.textContent = text;
  ui.status.className = tone;
}

function setHeading(name, line, keywords = "") {
  ui.name.textContent = name;
  ui.orientation.textContent = line;
  ui.keywords.textContent = keywords;
}

function refresh() {
  const count = selectedSpread().positions.length;
  ui.sigil.textContent = `Session sigil ${session.sigil}`;
  ui.deck.textContent =
    `DRAW ${String(session.drawNumber + 1).padStart(2, "0")}  ·  ${session.remainingCount} CARDS REMAIN  ·  ` +
    `${session.interactionCount} SIGNAL EVENTS`;
  ui.draw.textContent = `DRAW ${cardCount(count)}`;
  ui.draw.disabled = busy || !session.canDrawCount(count);
  ui.spread.disabled = busy;
}

function scrollToTop() {
  if (narrow.matches) window.scrollTo({ top: 0 });
  else ui.content.scrollTop = 0;
}

// ---------- Card art

function picture(src, name, isReversed = false) {
  const img = new Image();
  img.src = src;
  img.alt = name;
  img.draggable = false;
  img.classList.toggle("reversed", isReversed);
  img.addEventListener("error", () => {
    const missing = document.createElement("span");
    missing.className = "missing";
    missing.textContent = name || "ARTWORK UNAVAILABLE";
    img.replaceWith(missing);
  });
  return img;
}

const faceOf = (result, size) =>
  picture(image(result.card.id, size), `${result.card.name}, ${orientation(result).toLowerCase()}`, result.reversed);

/** Lay out a spread. Cards show their face when results are given, otherwise the back. */
function showSpread(spread, results = null) {
  const layout = layoutSpread(spread, ui.art.clientWidth);
  const board = document.createElement("div");
  board.className = "spread";
  board.style.width = `${layout.width}px`;
  board.style.height = `${layout.height}px`;
  const places = spread.positions.map((position, index) => {
    const place = document.createElement("div");
    place.className = "place";
    place.classList.toggle("compact", layout.card < 90);
    place.style.width = `${layout.card}px`;
    place.style.transform = `translate(${layout.places[index].x}px, ${layout.places[index].y}px)`;
    const label = document.createElement("div");
    label.className = "label";
    label.textContent = position;
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    card.disabled = true;
    card.style.width = `${layout.card}px`;
    card.style.height = `${layout.cardHeight}px`;
    card.addEventListener("click", () => openDetail(index));
    const turn = document.createElement("div");
    turn.className = "turn";
    place.append(label, card, turn);
    board.append(place);
    const shown = { card, turn };
    if (results) reveal(shown, results[index], results.length);
    else card.append(picture(image("card-back", "small"), "Card back"));
    return shown;
  });
  ui.art.replaceChildren(board);
  return places;
}

function reveal({ card, turn }, result, count, face = faceOf(result, "small")) {
  card.replaceChildren(face);
  turn.textContent = orientation(result);
  card.disabled = count === 1 || busy;
}

function showDetail() {
  const { results, spread } = reading;
  const result = results[detail];
  const button = (text, enabled, action, className = "quiet") => {
    const node = document.createElement("button");
    node.type = "button";
    node.className = className;
    node.textContent = text;
    node.disabled = !enabled;
    node.addEventListener("click", action);
    return node;
  };
  const board = document.createElement("div");
  board.className = "detail";
  const label = document.createElement("p");
  label.className = "label";
  label.textContent = spread.positions[detail];
  const card = document.createElement("div");
  card.className = "card";
  card.append(faceOf(result, "large"));
  board.append(
    label,
    button("‹ PREVIOUS", detail > 0, () => navigate(-1)),
    card,
    button("NEXT ›", detail < results.length - 1, () => navigate(1)),
    button("VIEW FULL SPREAD", true, closeDetail, "quiet full"),
  );
  ui.art.replaceChildren(board);
  setStatus(`CARD ${detail + 1} OF ${results.length} — DETAILS`);
  setHeading(result.card.name.toUpperCase(), orientation(result), keywordLine(result));
  ui.reading.textContent = result.meaning.text;
  if (ui.voice.checked) speech.speak(cardSpeech(result, spread.positions[detail]));
}

function openDetail(index) {
  if (busy || !reading || reading.results.length < 2) return;
  detail = index;
  showDetail();
  ui.status.scrollIntoView({ block: "start" });
  ui.art.querySelector(".full").focus({ preventScroll: true });
}

function navigate(offset) {
  const next = detail + offset;
  if (busy || detail < 0 || next < 0 || next >= reading.results.length) return;
  detail = next;
  showDetail();
}

function closeDetail() {
  if (detail < 0) return;
  speech.stop();
  const index = detail;
  detail = -1;
  const places = showSpread(reading.spread, reading.results);
  places[index].card.focus({ preventScroll: true });
  showSummary();
}

function showSummary() {
  const { results, spread, sampleCount, sensed } = reading;
  const single = results.length === 1;
  if (single) {
    const [result] = results;
    setHeading(result.card.name.toUpperCase(), orientation(result), keywordLine(result));
    ui.reading.textContent = result.meaning.text;
  } else {
    setHeading(spread.name.toUpperCase(), "SELECT A CARD TO VIEW DETAILS",
      `${cardCount(results.length)}  ·  FULL SPREAD READING`);
    ui.reading.textContent = formatSpreadReading(results, spread.positions);
  }
  if (session.remainingCount === 0) {
    setStatus("THE DECK IS EXHAUSTED · RESET TO CONTINUE", "red");
  } else {
    setStatus(`SIGNAL HELD — ${String(sampleCount).padStart(2, "0")} SEEDS FUSED  ·  ` +
      (sensed === null ? "" : `${sensed} SENSOR READINGS SEALED  ·  `) +
      (single ? "DRAW AGAIN OR RETUNE" : "SELECT A CARD FOR DETAILS, DRAW AGAIN, OR RETUNE"));
  }
}

// ---------- Measurement

function beginReading() {
  const spread = selectedSpread();
  if (busy || !session.canDrawCount(spread.positions.length)) return;
  speech.stop();
  if (ui.voice.checked) speech.unlock();
  busy = true;
  detail = -1;
  measuring = { spread, duration: controls.duration.value, samples: [], firstSense: null, sense: null };
  controls.duration.setEnabled(false);
  ui.reset.disabled = true;
  setHeading("—", "CONTROLS ARE LIVE — MOVE THEM THROUGH THE SIGNAL");
  setStatus("THE INSTRUMENT IS LISTENING", "amber");
  ui.reading.textContent = "";
  ui.overlay.hidden = false;
  scrollToTop(); // on a phone the live controls sit above the overlay
  meter.lock();
  refresh();
  sample();
}

function sample() {
  const { samples, duration } = measuring;
  const sense = senses.snapshot();
  if (sense) {
    measuring.firstSense ??= sense;
    measuring.sense = sense;
  }
  samples.push(session.captureSeedSample(state(), samples.length, sense));
  if (samples.length > duration * SAMPLES_PER_SECOND) finishMeasurement();
  else measuring.timer = setTimeout(sample, SAMPLE_INTERVAL_MS);
}

// Browsers slow or freeze timers in a hidden page, so the window would no longer be
// the length that was chosen. Stop it instead of drawing from a broken one.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  senses.stopSound(); // the microphone never stays open behind another page
  if (!measuring) return;
  clearTimeout(measuring.timer);
  measuring = null;
  busy = false;
  reading = null;
  ui.overlay.hidden = true;
  setControlsEnabled(true);
  ui.reset.disabled = false;
  previewSpread();
  setStatus("MEASUREMENT INTERRUPTED · KEEP THIS PAGE OPEN WHILE IT LISTENS, THEN DRAW AGAIN", "red");
});

async function finishMeasurement() {
  const { spread, duration, samples, firstSense, sense } = measuring;
  const results = session.drawFromSamples(state(), spread.positions.length, duration, samples, sense);
  measuring = null;
  const mine = ++run;
  ui.overlay.hidden = true;
  setControlsEnabled(false);
  refresh();
  reading = {
    results, spread, sampleCount: samples.length, sensed: sense && sense.readings - firstSense.readings,
  };
  setStatus(`FUSING ${String(samples.length).padStart(2, "0")} SAMPLE SEEDS…`, "amber");
  setHeading("—", "CARRIER SEARCH IN PROGRESS");
  const places = showSpread(spread);
  places.forEach(({ card }) => card.classList.add("undealt"));
  if (narrow.matches) ui.status.scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" });

  const faces = results.map((result) => faceOf(result, "small"));
  const loaded = Promise.race([Promise.allSettled(faces.map((face) => face.decode())), pause(8000)]);
  await pause(450);
  setStatus("CARRIER FOUND — RESOLVING", "amber");
  await pause(350);
  await loaded;
  await deal(places, faces, results, spread);
  if (mine !== run) return;

  busy = false;
  places.forEach(({ card }) => { card.disabled = results.length === 1; });
  setControlsEnabled(true);
  ui.reset.disabled = false;
  showSummary();
  if (ui.voice.checked) speakReading();
  refresh();
}

// ---------- Dealing

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const animate = (node, frames, duration, easing) =>
  node.animate(frames, { duration: calm.matches ? 1 : duration, easing, fill: "backwards" }).finished;

async function deal(places, faces, results, spread) {
  // Follow the cards down a tall spread until the reader scrolls for themselves.
  let follow = true;
  const letGo = () => { follow = false; };
  const scrolls = ["wheel", "touchmove"];
  scrolls.forEach((type) => window.addEventListener(type, letGo, { passive: true }));
  const keepInView = (node) => {
    if (follow) node.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const count = results.length;

  meter.settle();
  setHeading("—", "CARDS DESCENDING FACE DOWN");
  // The art box clips what flies in from above it, so let it show while dealing.
  // A spread that scrolls sideways has to keep clipping.
  if (ui.art.scrollWidth <= ui.art.clientWidth) ui.art.style.overflow = "visible";
  for (const [index, { card }] of places.entries()) {
    setStatus(`DEALING CARD ${index + 1} OF ${count}…`, "amber");
    keepInView(card);
    const box = card.getBoundingClientRect();
    const dx = innerWidth / 2 - (box.left + box.width / 2);
    card.classList.remove("undealt");
    card.parentElement.style.zIndex = 2;
    await animate(card, [
      { transform: `translate(${dx}px, ${-box.bottom - 10}px)` }, { transform: "none" },
    ], 430, "cubic-bezier(.22, .61, .36, 1)");
    card.parentElement.style.zIndex = "";
    await pause(130);
  }
  ui.art.style.overflow = "";

  setStatus("ALL CARDS RECEIVED — REVEALING IN SEQUENCE", "amber");
  await pause(320);
  for (const [index, place] of places.entries()) {
    const result = results[index];
    setStatus(`REVEALING CARD ${index + 1} OF ${count}…`, "amber");
    keepInView(place.card);
    await animate(place.card.firstChild, [{ transform: "none" }, { transform: "rotateY(90deg)" }], 170, "ease-in");
    reveal(place, result, count, faces[index].complete && faces[index].naturalWidth ? faces[index] : undefined);
    const upright = result.reversed ? "rotate(180deg)" : "";
    await animate(place.card.firstChild, [
      { transform: `rotateY(-90deg) ${upright}` }, { transform: `rotateY(0deg) ${upright}` },
    ], 170, "ease-out");
    setHeading(count === 1 ? result.card.name.toUpperCase()
      : `${spread.positions[index]} — ${result.card.name.toUpperCase()}`, orientation(result));
    await pause(360);
  }
  setStatus("SIGNAL RESOLVED");
  await pause(350);
  scrolls.forEach((type) => window.removeEventListener(type, letGo));
}

// ---------- Voice

const speech = new Speech((available) => {
  ui.voice.disabled = !available;
  if (!available) ui.voice.checked = false;
  ui.voice.nextElementSibling.textContent = available ? "VOICE" : "VOICE UNAVAILABLE";
});

function speakReading() {
  const { results, spread } = reading;
  speech.speak(results.length === 1 ? cardSpeech(results[0]) : spreadSpeech(results, spread.positions));
}

ui.voice.addEventListener("change", () => {
  if (!ui.voice.checked) return speech.stop();
  if (!reading || busy) return speech.unlock();
  if (detail >= 0) speech.speak(cardSpeech(reading.results[detail], reading.spread.positions[detail]));
  else speakReading();
});
addEventListener("pagehide", () => {
  speech.stop();
  senses.stopSound();
});

// ---------- Spread choice, reset, keys, resizing

function previewSpread() {
  const spread = selectedSpread();
  detail = -1;
  ui.description.textContent = spread.description;
  showSpread(spread);
  setHeading(spread.name.toUpperCase(), "SPREAD PREVIEW — POSITIONS READY",
    `${cardCount(spread.positions.length)}  ·  TUNE THE INSTRUMENT, THEN DRAW`);
  ui.reading.textContent = "The selected spread is shown face down above. Each labeled place " +
    "will receive one card when the signal resolves.";
  refresh();
}

ui.spread.append(...spreads.map((spread) => new Option(spread.label)));
ui.spread.addEventListener("change", () => {
  speech.stop();
  reading = null;
  previewSpread();
  setStatus(session.canDrawCount(selectedSpread().positions.length) || !session.interactionCount
    ? "THE SIGNAL IS QUIET" : "TOO FEW CARDS REMAIN · RESET THE DECK FOR THIS SPREAD");
  if (!narrow.matches) scrollToTop();
});

function reset() {
  speech.stop();
  run += 1;
  session = new SignalSession(cards);
  reading = null;
  controls.frequency.set(437);
  controls.resonance.set(50);
  controls.drift.set(0);
  controls.duration.set(3);
  controls.direction.set(0);
  controls.filter.set(0);
  setControlsEnabled(true);
  meter.settle();
  previewSpread();
  setStatus("THE SIGNAL IS QUIET");
  setHeading("—", "TUNE THE INSTRUMENT TO BEGIN");
  ui.reading.textContent = INTRO;
  scrollToTop();
}

ui.draw.addEventListener("click", beginReading);
ui.reset.addEventListener("click", reset);
document.addEventListener("keydown", (event) => {
  if (detail < 0 || event.target === ui.spread) return;
  if (event.key === "ArrowLeft") navigate(-1);
  else if (event.key === "ArrowRight") navigate(1);
  else if (event.key === "Escape") closeDetail();
});

let lastWidth = 0;
new ResizeObserver(() => {
  const width = ui.art.clientWidth;
  if (width === lastWidth || busy || detail >= 0) return;
  lastWidth = width;
  if (reading) showSpread(reading.spread, reading.results);
  else showSpread(selectedSpread());
}).observe(ui.content);

reset();

// ---------- Offline copy

const artUrls = (size) => ["card-back", ...cards.map((card) => card.id)].map((id) => image(id, size));

async function saveArt(urls, onProgress) {
  const cache = await caches.open(ART_CACHE);
  let done = 0;
  const queue = [...urls];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      if (!(await cache.match(url))) await cache.add(url);
      onProgress?.(++done);
    }
  }));
}

if ("serviceWorker" in navigator && "caches" in window) {
  try {
    await navigator.serviceWorker.register("sw.js");
    // All the small faces are fetched up front, so a spread never asks the
    // server for just the cards that were drawn.
    await saveArt(artUrls("small"));
    const cache = await caches.open(ART_CACHE);
    const saved = await Promise.all(artUrls("large").map((url) => cache.match(url)));
    ui.offline.hidden = saved.every(Boolean);
  } catch (error) {
    console.warn("Offline copy not saved:", error);
  }
}

ui.offline.addEventListener("click", async () => {
  ui.offline.disabled = true;
  try {
    const urls = artUrls("large");
    await saveArt(urls, (done) => { ui.offline.textContent = `SAVING ART ${done} OF ${urls.length}`; });
    ui.offline.textContent = "ART SAVED FOR OFFLINE";
  } catch {
    ui.offline.textContent = "SAVE INTERRUPTED · TRY AGAIN";
    ui.offline.disabled = false;
  }
});
