// The instrument's dials, levers and signal meter.
const NS = "http://www.w3.org/2000/svg";
function svg(tag, attributes, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  parent?.append(node);
  return node;
}

function frame(kind, label, viewBox, role) {
  const root = document.createElement("div");
  root.className = `control ${kind}`;
  const heading = document.createElement("h3");
  heading.textContent = label;
  const face = svg("svg", { viewBox, role, tabindex: 0, "aria-label": label });
  const output = document.createElement("output");
  root.append(heading, face, output);
  return { root, face, output };
}

/** Dial position 0..1 to a point on the face; the sweep runs 270 degrees from lower left. */
function polar(progress, radius) {
  const angle = ((225 - progress * 270) * Math.PI) / 180;
  return [61 + radius * Math.cos(angle), 61 - radius * Math.sin(angle)];
}

export class Dial {
  enabled = true;

  constructor({ label, values, value, suffix = "", onChange }) {
    this.values = values;
    this.value = value;
    this.suffix = suffix;
    this.onChange = onChange;
    const { root, face, output } = frame("dial", label, "0 0 122 122", "slider");
    Object.assign(this, { root, face, output });
    const [x1, y1] = polar(0, 49), [x2, y2] = polar(1, 49);
    svg("path", { class: "line", "stroke-width": 3, d: `M${x1} ${y1}A49 49 0 1 1 ${x2} ${y2}` }, face);
    for (let i = 0; i <= 10; i++) {
      const [ax, ay] = polar(i / 10, i % 5 ? 41 : 36), [bx, by] = polar(i / 10, 49);
      svg("line", { class: "line", x1: ax, y1: ay, x2: bx, y2: by }, face);
    }
    svg("circle", { class: "knob", cx: 61, cy: 61, r: 30 }, face);
    this.pointer = svg("line", { class: "pointer", x1: 61, y1: 61 }, face);
    svg("circle", { class: "hub", cx: 61, cy: 61, r: 4 }, face);
    face.setAttribute("aria-valuemin", values[0]);
    face.setAttribute("aria-valuemax", values.at(-1));

    face.addEventListener("pointerdown", (event) => {
      if (!this.enabled || event.button !== 0) return;
      face.setPointerCapture(event.pointerId);
      this.#point(event);
    });
    face.addEventListener("pointermove", (event) => {
      if (face.hasPointerCapture(event.pointerId)) this.#point(event);
    });
    face.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.#step(event.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    face.addEventListener("keydown", (event) => {
      const steps = {
        ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1,
        PageDown: -10, PageUp: 10, Home: -Infinity, End: Infinity,
      };
      if (!(event.key in steps)) return;
      event.preventDefault();
      event.stopPropagation();
      this.#step(steps[event.key]);
    });
    this.#paint();
  }

  #point(event) {
    if (!this.enabled) return;
    const box = this.face.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = box.top + box.height / 2 - event.clientY;
    let degrees = (Math.atan2(y, x) * 180) / Math.PI;
    if (degrees < -90) degrees += 360; // the gap under the dial splits at the bottom
    const progress = Math.max(0, Math.min(1, (225 - degrees) / 270));
    this.set(this.values[Math.round(progress * (this.values.length - 1))], true);
  }

  #step(amount) {
    if (!this.enabled) return;
    const last = this.values.length - 1;
    this.set(this.values[Math.max(0, Math.min(last, this.values.indexOf(this.value) + amount))], true);
  }

  set(value, notify = false) {
    if (value === this.value) return;
    const direction = value > this.value ? "up" : "down";
    this.value = value;
    this.#paint();
    if (notify) this.onChange(value, direction);
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.root.setAttribute("aria-disabled", !enabled);
    this.face.setAttribute("aria-disabled", !enabled);
  }

  #paint() {
    const [x, y] = polar(this.values.indexOf(this.value) / (this.values.length - 1), 21);
    this.pointer.setAttribute("x2", x);
    this.pointer.setAttribute("y2", y);
    this.output.textContent = this.value + this.suffix;
    this.face.setAttribute("aria-valuenow", this.value);
    this.face.setAttribute("aria-valuetext", this.value + this.suffix);
  }
}

export class Lever {
  enabled = true;
  value = 0;

  constructor({ label, states, onChange }) {
    this.states = states;
    this.onChange = onChange;
    const { root, face, output } = frame("lever", label, "0 0 112 64", "switch");
    Object.assign(this, { root, face, output });
    svg("line", { class: "rail", x1: 22, y1: 32, x2: 90, y2: 32 }, face);
    this.arm = svg("line", { class: "line", "stroke-width": 4, x1: 56, y1: 32, y2: 32 }, face);
    this.grip = svg("circle", { class: "grip", cy: 32, r: 12 }, face);
    face.addEventListener("click", () => this.#move(1 - this.value));
    face.addEventListener("keydown", (event) => {
      const target = { " ": 1 - this.value, Enter: 1 - this.value, ArrowLeft: 0, ArrowRight: 1 }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) this.#move(target);
    });
    this.#paint();
  }

  get state() { return this.states[this.value].toLowerCase(); }

  #move(value) { if (this.enabled) this.set(value, true); }

  set(value, notify = false) {
    if (value === this.value) return;
    this.value = value;
    this.#paint();
    if (notify) this.onChange(this.state, value ? "right" : "left");
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.root.setAttribute("aria-disabled", !enabled);
    this.face.setAttribute("aria-disabled", !enabled);
  }

  #paint() {
    const x = this.value ? 90 : 22;
    this.arm.setAttribute("x2", x);
    this.grip.setAttribute("cx", x);
    this.output.textContent = this.states[this.value];
    this.face.setAttribute("aria-checked", this.value === 1);
    this.face.setAttribute("aria-label", `${this.root.firstChild.textContent}: ${this.states[this.value]}`);
  }
}

export class SignalMeter {
  #phase = 0;
  #energy = 0.08;
  #target = 0.08;

  constructor(canvas) {
    this.canvas = canvas;
    setInterval(() => { if (!document.hidden) this.#draw(); }, 65);
  }

  pulse(strength) { this.#target = Math.max(this.#target, Math.min(1, strength)); }
  lock() { this.#target = 1; }
  settle() { this.#target = 0.04; }

  #draw() {
    this.#phase += 0.22;
    this.#energy += (this.#target - this.#energy) * 0.18;
    this.#target = Math.max(0.08, this.#target * 0.94);
    const { canvas } = this;
    const ratio = devicePixelRatio || 1;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (canvas.width !== Math.round(width * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const pen = canvas.getContext("2d");
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, width, height);
    pen.lineWidth = 1;
    pen.strokeStyle = "#252c31";
    pen.beginPath();
    pen.moveTo(0, height / 2);
    pen.lineTo(width, height / 2);
    pen.stroke();
    pen.lineWidth = 2;
    pen.lineJoin = "round";
    pen.strokeStyle = this.#energy < 0.82 ? "#7b9b78" : "#d9a441";
    pen.beginPath();
    for (let i = 0; i <= 144; i++) {
      const t = i / 2;
      const wave = Math.sin(t * 0.63 + this.#phase) * 0.56 +
        Math.sin(t * 1.71 - this.#phase * 1.3) * 0.27 +
        Math.sin(t * 0.17 + this.#phase * 0.4) * 0.17;
      pen.lineTo((i * width) / 144, height / 2 - wave * this.#energy * height * 0.42);
    }
    pen.stroke();
  }
}
