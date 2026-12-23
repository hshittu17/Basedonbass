
// =====================================================================
// Basedonbass: FM / AM bass synth UI
//
// How this script is organised
//   1. Constants         colours, limits, knob sizes, effect definitions
//   2. Maths helpers     clamp, waveform shapes, SVG path data
//   3. Formatters        how a 0..1 knob value is shown as text
//   4. Component         state, state changes, then renderVals()
//
// renderVals() does no work itself. It calls one small build...()
// method per panel of the template, and each of those returns the
// named values that panel uses (freqKnobs, fmList, carrierKnobs, ...).
//
// Every knob stores a value from 0 to 1. The formatters turn that into
// what the person sees (Hz, dB, %, ...).
// =====================================================================


// ---------------------------------------------------------------------
// 1. Constants
// ---------------------------------------------------------------------

const TAU = Math.PI * 2;

const COLORS = { teal: '#5fd0dc', copper: '#f2a272', cream: '#f0d9b5' };

// Most of each thing the person can add.
const MAX_CARRIERS = 4;
const MAX_FM_MODULATORS = 4;
const MAX_AM_MODULATORS = 4;
const MAX_EFFECTS = 5;

// Knob diameters in px.
const KNOB_SIZE = { hero: 120, small: 38, modulator: 40, carrier: 44, effect: 44 };

// Width of the column a knob (and its label) sits in.
const KNOB_CELL = { hero: '100%', small: '33.33%', modulator: '76px', carrier: '58px', effect: '72px' };

const WAVEFORM_OPTIONS = ['sin', 'tri', 'saw'].map((shape) => ({
  value: shape,
  label: shape.toUpperCase(),
  aria: 'Waveform ' + shape,
}));

const AM_MODE_OPTIONS = [
  { value: 'am', label: 'AM', aria: 'Amplitude modulation' },
  { value: 'ring', label: 'RING', aria: 'Ring modulation' },
];

// Segmented control (SIN / TRI / SAW, AM / RING) colours.
const SEGMENT_STYLE = {
  onBackground: 'linear-gradient(180deg,rgba(255,255,255,0.3),rgba(255,255,255,0.12))',
  onColor: '#ffffff',
  offBackground: 'transparent',
  offColor: 'rgba(243,239,232,0.74)',
};

// On/bypass button of the selected effect.
const EFFECT_BUTTON_STYLE = {
  on: { background: 'rgba(95,208,220,0.18)', border: 'rgba(95,208,220,0.7)', color: '#bff3ff' },
  bypassed: { background: 'rgba(255,255,255,0.06)', border: 'rgba(255,255,255,0.28)', color: 'rgba(243,239,232,0.8)' },
};

// Each effect: its name, its three parameter knobs (label, how the value is
// shown, starting value). The order here is the order of the "add effect" menu.
const EFFECT_TYPES = {
  tube:  { name: 'Tube Distortion', shortName: 'TUBE',  paramLabels: ['Drive', 'Bias', 'Tone'],   paramFormats: ['percent', 'percent', 'percent'], defaults: [0.45, 0.5, 0.6] },
  crush: { name: 'Bit Crush',       shortName: 'CRUSH', paramLabels: ['Bits', 'Rate', 'Dither'],  paramFormats: ['bits', 'kilohertz', 'percent'],  defaults: [0.55, 0.6, 0.2] },
  fuzz:  { name: 'Fuzz',            shortName: 'FUZZ',  paramLabels: ['Fuzz', 'Gate', 'Tone'],    paramFormats: ['percent', 'percent', 'percent'], defaults: [0.7, 0.2, 0.5] },
  tape:  { name: 'Tape',            shortName: 'TAPE',  paramLabels: ['Sat', 'Wow', 'Warmth'],    paramFormats: ['percent', 'percent', 'percent'], defaults: [0.5, 0.25, 0.55] },
  fold:  { name: 'Wave Folding',    shortName: 'FOLD',  paramLabels: ['Fold', 'Symm', 'Smooth'],  paramFormats: ['multiplier', 'percent', 'percent'], defaults: [0.5, 0.5, 0.4] },
};

// The curve drawn in the FX panel: what each effect does to one input level x
// (-1 to 1). Only the first one or two parameters shape the curve.
const EFFECT_TRANSFER = {
  tube(x, [drive, bias]) {
    const gain = 1 + drive * 9;
    const offset = (bias - 0.5) * 0.9;
    const fullScale = Math.tanh(gain + offset) - Math.tanh(offset);
    return (Math.tanh(gain * x + offset) - Math.tanh(offset)) / (fullScale || 1);
  },
  crush(x, [bits]) {
    const levels = 2 + Math.round(bits * 14);
    return Math.round(x * levels) / levels;
  },
  fuzz(x, [fuzz]) {
    const gain = 2 + fuzz * 24;
    return x >= 0 ? Math.tanh(gain * x) : -Math.min(1, -gain * x * 0.7);
  },
  tape(x, [saturation]) {
    const gain = 1 + saturation * 4;
    return Math.tanh(gain * x) / Math.tanh(gain);
  },
  fold(x, [fold, symmetry]) {
    const folds = 1 + fold * 5;
    const shift = (symmetry - 0.5) * 0.6;
    return Math.sin((x + shift) * folds * Math.PI / 2);
  },
};

// Keyboard: 3 octaves, C1 to B3.
const WHITE_NOTE_NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const FIRST_OCTAVE = 1;
const WHITE_KEY_COUNT = 21;
const WHITE_KEY_GAP = 2;
const KEYBOARD_WIDTH = 1208;
const BLACK_KEY_WIDTH = 34;
// Positions within an octave (C D E F G A B = 0..6) that have a black key to their right.
const WHITE_KEYS_WITH_SHARP = [0, 1, 3, 4, 5];

const KEY_STYLE = {
  whiteUp:   { background: 'linear-gradient(180deg,#f6f1e8,#d6cdbf)', shadow: 'inset 0 -6px 10px rgba(0,0,0,0.12), inset 0 1px 0 #ffffff', marker: 'rgba(255,255,255,0.24)' },
  whiteDown: { background: 'linear-gradient(180deg,#8fe3ec,#f2a272)', shadow: '0 0 22px rgba(95,208,220,0.6), inset 0 -6px 10px rgba(0,0,0,0.15)', marker: '#5fd0dc' },
  blackUp:   { background: 'linear-gradient(180deg,#24242c,#07070a)', shadow: 'inset 0 1px 0 rgba(255,255,255,0.22), 0 6px 10px rgba(0,0,0,0.55)' },
  blackDown: { background: 'linear-gradient(180deg,#f2a272,#b4562a)', shadow: '0 0 16px rgba(242,162,114,0.7)' },
};


// ---------------------------------------------------------------------
// 2. Maths helpers
// ---------------------------------------------------------------------

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// One sample of a waveform. `phase` is in radians; the result is -1..1.
function waveSample(shape, phase) {
  if (shape === 'sin') return Math.sin(phase);
  if (shape === 'tri') return (2 / Math.PI) * Math.asin(Math.sin(phase));
  const cycles = phase / TAU;                       // saw
  return 2 * (cycles - Math.floor(cycles)) - 1;
}

// Turns a list of [x, y] points into SVG path data ("M x y L x y ...").
function toPathData(points) {
  return points
    .map(([x, y], i) => (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1) + ' ')
    .join('');
}

// Path data for `cycles` periods of a waveform, drawn to fit a width x height box.
function waveformPath(shape, width, height, cycles) {
  const steps = 96;
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const progress = i / steps;
    const sample = waveSample(shape, progress * cycles * TAU);
    points.push([progress * width, height / 2 - sample * (height / 2) * 0.8]);
  }
  return toPathData(points);
}

// Knob value (0..1) to the real quantity it controls.
function fmRatioFromKnob(value)  { return 0.25 * Math.pow(2, value * 6); }     // 0.25x to 16x
function amRateFromKnob(value)   { return 0.1 * Math.pow(10, value * 3); }     // 0.1 Hz to 100 Hz
function octaveOffset(carrier)   { return Math.round(carrier.octave * 4) - 2; } // -2 to +2


// ---------------------------------------------------------------------
// 3. Formatters: knob value (0..1) to display text
// ---------------------------------------------------------------------

function formatPercent(value)    { return Math.round(value * 100) + '%'; }
function formatHz(value)         { return (20 * Math.pow(10, value)).toFixed(1) + ' Hz'; }
function formatDb(value)         { return (-48 + 54 * value).toFixed(1) + ' dB'; }
function formatMilliseconds(v)   { return Math.round(v * 500) + ' ms'; }
function formatSemitones(value)  { return (value * 24).toFixed(1) + ' st'; }
function formatAttack(value)     { return Math.round(1 + value * value * 500) + ' ms'; }
function formatDegrees(value)    { return Math.round(value * 360) + ' deg'; }

function formatCents(value) {
  const cents = Math.round((value - 0.5) * 100);
  return (cents >= 0 ? '+' : '') + cents + ' ct';
}

function formatRelease(value) {
  const ms = 5 + value * value * 2000;
  return ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(2) + ' s';
}

function formatOctave(carrier) {
  const offset = octaveOffset(carrier);
  return (offset > 0 ? '+' : '') + offset + ' oct';
}

function formatAmRate(value) {
  const hz = amRateFromKnob(value);
  return (hz < 10 ? hz.toFixed(2) : hz.toFixed(1)) + ' Hz';
}

// Effect parameters are shown in different units depending on the effect.
function formatEffectParam(format, value) {
  if (format === 'bits')       return Math.round(1 + value * 15) + ' bit';
  if (format === 'kilohertz')  return (1 + value * 43).toFixed(1) + ' kHz';
  if (format === 'multiplier') return (1 + value * 7).toFixed(1) + 'x';
  return formatPercent(value);
}


// ---------------------------------------------------------------------
// 4. Component
// ---------------------------------------------------------------------

class Component extends DCLogic {

  // ----- State -------------------------------------------------------
  state = {
    // Top-level knobs, each 0..1.
    frequency: 0.44, fine: 0.5, glide: 0.18, pitchEnv: 0.32,
    amplitude: 0.8, attack: 0.08, release: 0.4, velocity: 0.6,

    amMode: 'am',          // 'am' or 'ring'
    freqAmpRatio: 0.35,    // 0 = all FM, 1 = all AM

    carriers: [
      { id: 'c1', wave: 'sin', level: 0.8, octave: 0.5,  detune: 0.5,  phase: 0 },
      { id: 'c2', wave: 'saw', level: 0.4, octave: 0.25, detune: 0.58, phase: 0.25 },
    ],
    selectedCarrierId: 'c1',

    fmModulators: [
      { id: 'f1', wave: 'sin', ratio: 0.33, index: 0.4 },
      { id: 'f2', wave: 'tri', ratio: 0.55, index: 0.18 },
    ],
    amModulators: [
      { id: 'a1', wave: 'tri', rate: 0.3, depth: 0.45 },
    ],

    // Effects run in this order. `params` holds the effect's three knobs.
    effects: [
      { id: 'x1', type: 'tube', enabled: true, params: [0.45, 0.5, 0.6],   mix: 0.8 },
      { id: 'x2', type: 'tape', enabled: true, params: [0.5, 0.25, 0.55],  mix: 0.7 },
      { id: 'x3', type: 'fold', enabled: true, params: [0.5, 0.5, 0.4],    mix: 0.5 },
    ],
    selectedEffectId: 'x1',
    effectMenuOpen: false,

    pressedKeys: {},       // note id -> true while that key is held
    idCounter: 10,         // used to make ids for carriers, modulators and effects added later
  };


  // ----- State changes -----------------------------------------------

  setValue(field, value) {
    this.setState({ [field]: value });
  }

  // Changes one field of one item in a list (carriers, fmModulators, amModulators).
  updateItem(listName, id, field, value) {
    this.setState({
      [listName]: this.state[listName].map((item) => (item.id === id ? { ...item, [field]: value } : item)),
    });
  }

  updateEffect(id, changes) {
    this.setState({
      effects: this.state.effects.map((effect) => (effect.id === id ? { ...effect, ...changes } : effect)),
    });
  }

  updateEffectParam(effectId, paramIndex, value) {
    const effect = this.state.effects.find((e) => e.id === effectId);
    if (!effect) return;
    const params = effect.params.map((current, i) => (i === paramIndex ? value : current));
    this.updateEffect(effectId, { params });
  }

  // Next unused id, e.g. 'c11'. The caller saves the new counter too.
  newId(prefix) {
    const idCounter = this.state.idCounter + 1;
    return { id: prefix + idCounter, idCounter };
  }

  addCarrier() {
    const { carriers } = this.state;
    if (carriers.length >= MAX_CARRIERS) return;
    const { id, idCounter } = this.newId('c');
    this.setState({
      idCounter,
      selectedCarrierId: id,
      carriers: [...carriers, { id, wave: 'sin', level: 0.6, octave: 0.5, detune: 0.5, phase: 0 }],
    });
  }

  // Removes the selected carrier and selects the one before it.
  removeCarrier() {
    const { carriers, selectedCarrierId } = this.state;
    if (carriers.length <= 1) return;
    const removedIndex = carriers.findIndex((c) => c.id === selectedCarrierId);
    const remaining = carriers.filter((c) => c.id !== selectedCarrierId);
    this.setState({
      carriers: remaining,
      selectedCarrierId: remaining[Math.max(0, removedIndex - 1)].id,
    });
  }

  addModulator(listName, idPrefix, maxCount, startingValues) {
    const modulators = this.state[listName];
    if (modulators.length >= maxCount) return;
    const { id, idCounter } = this.newId(idPrefix);
    this.setState({
      idCounter,
      [listName]: [...modulators, { id, wave: 'sin', ...startingValues }],
    });
  }

  addFmModulator() {
    this.addModulator('fmModulators', 'f', MAX_FM_MODULATORS, { ratio: 0.4, index: 0.3 });
  }

  addAmModulator() {
    this.addModulator('amModulators', 'a', MAX_AM_MODULATORS, { rate: 0.3, depth: 0.4 });
  }

  removeModulator(listName, id) {
    this.setState({ [listName]: this.state[listName].filter((item) => item.id !== id) });
  }

  addEffect(type) {
    const { effects } = this.state;
    if (effects.length >= MAX_EFFECTS) {
      this.setState({ effectMenuOpen: false });
      return;
    }
    const { id, idCounter } = this.newId('x');
    this.setState({
      idCounter,
      selectedEffectId: id,
      effectMenuOpen: false,
      effects: [...effects, { id, type, enabled: true, params: [...EFFECT_TYPES[type].defaults], mix: 0.7 }],
    });
  }

  // Removes the selected effect and selects the one before it.
  removeEffect() {
    const { effects, selectedEffectId } = this.state;
    const removedIndex = effects.findIndex((e) => e.id === selectedEffectId);
    const remaining = effects.filter((e) => e.id !== selectedEffectId);
    this.setState({
      effects: remaining,
      selectedEffectId: remaining.length ? remaining[Math.max(0, removedIndex - 1)].id : '',
      effectMenuOpen: false,
    });
  }

  // Switching an effect's type resets its parameters to that type's defaults.
  changeEffectType(effectId, type) {
    if (!EFFECT_TYPES[type]) return;
    this.updateEffect(effectId, { type, params: [...EFFECT_TYPES[type].defaults] });
  }

  setKeyPressed(noteId, isPressed) {
    const pressed = this.state.pressedKeys;
    if (!!pressed[noteId] === isPressed) return;
    const next = { ...pressed };
    if (isPressed) next[noteId] = true;
    else delete next[noteId];
    this.setState({ pressedKeys: next });
  }


  // ----- Lookups -------------------------------------------------------

  getSelectedCarrier() {
    const { carriers, selectedCarrierId } = this.state;
    return carriers.find((c) => c.id === selectedCarrierId) || carriers[0];
  }

  // May be undefined when the effect chain is empty.
  getSelectedEffect() {
    const { effects, selectedEffectId } = this.state;
    return effects.find((e) => e.id === selectedEffectId) || effects[0];
  }


  // ----- Render: one build...() method per panel -----------------------

  renderVals() {
    return {
      ...this.buildFrequencyAndAmplitudePanels(),
      ...this.buildFmPanel(),
      ...this.buildAmPanel(),
      ...this.buildCarrierPanel(),
      ...this.buildRatioPanel(),
      ...this.buildEffectsPanel(),
      ...this.buildKeyboard(),
    };
  }


  // ----- Reusable pieces: knobs and segmented controls ----------------

  // Everything the template needs to draw and operate one knob.
  // Drag up/down to turn (hold Shift for fine control); the hidden range
  // input lets the keyboard and screen readers turn it too.
  makeKnob({ key, label, value, readout, size, color, cellWidth, onChange, isHero = false }) {
    const circumference = 2 * Math.PI * 42;     // radius of the knob's ring
    const sweep = 0.75 * circumference;         // the ring covers 270 degrees

    return {
      label,
      readout,
      size,
      color,
      cell: cellWidth || (size + 20) + 'px',
      showLabel: !isHero,
      readSize: isHero ? 17 : 11,

      // Ring: grey track plus the coloured part up to the current value.
      track: sweep + ' ' + circumference,
      fill: (sweep * value) + ' ' + circumference,
      angle: -135 + 270 * value,
      v1000: Math.round(value * 1000),

      down: (event) => {
        this.activeDrag = { key, startY: event.clientY, startValue: value };
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch (error) { /* not supported */ }
      },
      move: (event) => {
        const drag = this.activeDrag;
        if (!drag || drag.key !== key) return;
        const pixelsForFullTurn = event.shiftKey ? 700 : 180;
        onChange(clamp(drag.startValue + (drag.startY - event.clientY) / pixelsForFullTurn, 0, 1));
      },
      up: () => { this.activeDrag = null; },
      input: (event) => onChange(clamp(Number(event.target.value) / 1000, 0, 1)),
    };
  }

  // A knob bound to one top-level state field (frequency, attack, ...).
  makeFieldKnob(field, label, readout, color, isHero = false) {
    return this.makeKnob({
      key: field,
      label,
      readout,
      color,
      value: this.state[field],
      size: isHero ? KNOB_SIZE.hero : KNOB_SIZE.small,
      cellWidth: isHero ? KNOB_CELL.hero : KNOB_CELL.small,
      isHero,
      onChange: (value) => this.setValue(field, value),
    });
  }

  // A knob bound to one field of one list item (a carrier or modulator).
  makeItemKnob(listName, item, field, label, readout, { color, size, cellWidth }) {
    return this.makeKnob({
      key: listName + ':' + item.id + ':' + field,
      label,
      readout,
      color,
      size,
      cellWidth,
      value: item[field],
      onChange: (value) => this.updateItem(listName, item.id, field, value),
    });
  }

  // Buttons for a row such as SIN | TRI | SAW. `options` are { value, label, aria }.
  buildSegmentedControl(options, currentValue, onPick) {
    return options.map((option) => {
      const isOn = option.value === currentValue;
      return {
        label: option.label,
        aria: option.aria,
        on: isOn,
        bg: isOn ? SEGMENT_STYLE.onBackground : SEGMENT_STYLE.offBackground,
        fg: isOn ? SEGMENT_STYLE.onColor : SEGMENT_STYLE.offColor,
        pick: () => onPick(option.value),
      };
    });
  }

  buildWaveformSelector(currentShape, onPick) {
    return this.buildSegmentedControl(WAVEFORM_OPTIONS, currentShape, onPick);
  }

  // One card in the FM or AM modulator list: title, waveform buttons, a small
  // waveform preview, a remove button and its knobs.
  buildModulatorCard(listName, modulator, { title, removeLabel, knobs }) {
    return {
      id: modulator.id,
      title,
      removeLabel,
      seg: this.buildWaveformSelector(modulator.wave, (shape) => this.updateItem(listName, modulator.id, 'wave', shape)),
      path: waveformPath(modulator.wave, 124, 30, 2.5),
      remove: () => this.removeModulator(listName, modulator.id),
      knobs,
    };
  }


  // ----- Left and right hero panels ------------------------------------

  buildFrequencyAndAmplitudePanels() {
    const { frequency, fine, glide, pitchEnv, amplitude, attack, release, velocity } = this.state;
    const { teal, copper } = COLORS;
    return {
      freqKnobs: [
        this.makeFieldKnob('frequency', 'Frequency', formatHz(frequency), teal, true),
        this.makeFieldKnob('fine', 'Fine', formatCents(fine), teal),
        this.makeFieldKnob('glide', 'Glide', formatMilliseconds(glide), teal),
        this.makeFieldKnob('pitchEnv', 'Pitch Env', formatSemitones(pitchEnv), teal),
      ],
      ampKnobs: [
        this.makeFieldKnob('amplitude', 'Amplitude', formatDb(amplitude), copper, true),
        this.makeFieldKnob('attack', 'Attack', formatAttack(attack), copper),
        this.makeFieldKnob('release', 'Release', formatRelease(release), copper),
        this.makeFieldKnob('velocity', 'Velocity', formatPercent(velocity), copper),
      ],
    };
  }


  // ----- FM and AM modulator lists --------------------------------------

  buildFmPanel() {
    const { fmModulators } = this.state;
    const style = { color: COLORS.teal, size: KNOB_SIZE.modulator, cellWidth: KNOB_CELL.modulator };

    const fmList = fmModulators.map((mod, i) =>
      this.buildModulatorCard('fmModulators', mod, {
        title: 'FM ' + (i + 1),
        removeLabel: 'Remove FM ' + (i + 1),
        knobs: [
          this.makeItemKnob('fmModulators', mod, 'ratio', 'Ratio', fmRatioFromKnob(mod.ratio).toFixed(2) + 'x', style),
          this.makeItemKnob('fmModulators', mod, 'index', 'Index', (mod.index * 12).toFixed(1), style),
        ],
      })
    );

    return {
      fmList,
      fmCount: fmModulators.length + '/' + MAX_FM_MODULATORS,
      fmFull: fmModulators.length >= MAX_FM_MODULATORS,
      fmEmpty: fmModulators.length === 0,
      addFm: () => this.addFmModulator(),
    };
  }

  buildAmPanel() {
    const { amModulators, amMode } = this.state;
    const style = { color: COLORS.copper, size: KNOB_SIZE.modulator, cellWidth: KNOB_CELL.modulator };

    const amList = amModulators.map((mod, i) =>
      this.buildModulatorCard('amModulators', mod, {
        title: (amMode === 'ring' ? 'RING ' : 'AM ') + (i + 1),
        removeLabel: 'Remove AM ' + (i + 1),
        knobs: [
          this.makeItemKnob('amModulators', mod, 'rate', 'Rate', formatAmRate(mod.rate), style),
          this.makeItemKnob('amModulators', mod, 'depth', 'Depth', formatPercent(mod.depth), style),
        ],
      })
    );

    return {
      amList,
      amCount: amModulators.length + '/' + MAX_AM_MODULATORS,
      amFull: amModulators.length >= MAX_AM_MODULATORS,
      amEmpty: amModulators.length === 0,
      addAm: () => this.addAmModulator(),
      amModeSeg: this.buildSegmentedControl(AM_MODE_OPTIONS, amMode, (mode) => this.setValue('amMode', mode)),
    };
  }


  // ----- Carrier panel and its live output preview -----------------------

  buildCarrierPanel() {
    const { carriers } = this.state;
    const selected = this.getSelectedCarrier();
    const selectedPosition = carriers.indexOf(selected) + 1;
    const style = { color: COLORS.cream, size: KNOB_SIZE.carrier, cellWidth: KNOB_CELL.carrier };
    const preview = this.buildOutputPreview(selected);

    // The other carriers peek out behind the selected one as clickable tabs.
    const carrierSlivers = carriers
      .filter((c) => c.id !== selected.id)
      .map((carrier, stackIndex) => {
        const position = carriers.indexOf(carrier) + 1;
        return {
          label: 'C' + position,
          aria: 'Show carrier ' + position,
          inset: 10 + stackIndex * 8,
          z: 19 - stackIndex,
          pick: () => this.setValue('selectedCarrierId', carrier.id),
        };
      });

    return {
      carrierPos: selectedPosition + ' / ' + carriers.length,
      cMax: carriers.length >= MAX_CARRIERS,
      cMin: carriers.length <= 1,
      addCarrier: () => this.addCarrier(),
      removeCarrier: () => this.removeCarrier(),
      carrierSeg: this.buildWaveformSelector(selected.wave, (shape) => this.updateItem('carriers', selected.id, 'wave', shape)),
      carrierKnobs: [
        this.makeItemKnob('carriers', selected, 'level',  'Level',  formatPercent(selected.level),   style),
        this.makeItemKnob('carriers', selected, 'octave', 'Octave', formatOctave(selected),          style),
        this.makeItemKnob('carriers', selected, 'detune', 'Detune', formatCents(selected.detune),    style),
        this.makeItemKnob('carriers', selected, 'phase',  'Phase',  formatDegrees(selected.phase),   style),
      ],
      carrierSlivers,
      pureD: preview.carrierOnlyPath,
      outD: preview.outputPath,
      routeSummary: this.describeSignalRoute(),
    };
  }

  describeSignalRoute() {
    const { carriers, fmModulators, amModulators } = this.state;
    const carrierWord = carriers.length === 1 ? ' carrier' : ' carriers';
    return carriers.length + carrierWord + ' / ' + fmModulators.length + ' FM / ' + amModulators.length + ' AM';
  }

  // Two curves for the carrier display (a rough picture, not real audio):
  //   carrierOnlyPath  the selected carrier's own wave (dashed line)
  //   outputPath       all carriers after FM and AM (bright line)
  // The ratio slider scales how strong FM and AM are: 0 gives FM double
  // strength and no AM, 1 gives AM double strength and no FM.
  buildOutputPreview(selectedCarrier) {
    const { carriers, fmModulators, amModulators, amMode, freqAmpRatio } = this.state;
    const fmStrength = 2 * (1 - freqAmpRatio);
    const amStrength = 2 * freqAmpRatio;
    const width = 168;
    const height = 120;
    const steps = 150;
    const outputPoints = [];
    const carrierOnlyPoints = [];

    for (let i = 0; i <= steps; i++) {
      const progress = i / steps;
      const phase = TAU * 2 * progress;     // two cycles across the display

      // FM: every FM modulator pushes the carriers' phase around.
      let phaseShift = 0;
      fmModulators.forEach((mod) => {
        const modulatorPhase = phase * Math.min(fmRatioFromKnob(mod.ratio), 5);
        phaseShift += mod.index * 2.6 * waveSample(mod.wave, modulatorPhase);
      });
      phaseShift *= fmStrength;

      // Sum the carriers (weighted by level), then scale back to -1..1.
      let sum = 0;
      let totalLevel = 0;
      carriers.forEach((carrier) => {
        const pitchMultiplier = Math.pow(1.6, octaveOffset(carrier)) * (1 + (carrier.detune - 0.5) * 0.1);
        sum += carrier.level * waveSample(carrier.wave, phase * pitchMultiplier + carrier.phase * TAU + phaseShift);
        totalLevel += carrier.level;
      });
      let output = totalLevel ? sum / totalLevel : 0;

      // AM (or ring mod): every AM modulator changes the loudness.
      amModulators.forEach((mod) => {
        const lfo = waveSample(mod.wave, phase * (0.15 + mod.rate * 1.4));
        const depth = clamp(mod.depth * amStrength, 0, 1);
        output *= amMode === 'ring'
          ? (1 - depth) + depth * lfo
          : 1 - depth * 0.5 * (1 + lfo);
      });

      const carrierOnly = waveSample(
        selectedCarrier.wave,
        phase * Math.pow(1.6, octaveOffset(selectedCarrier)) + selectedCarrier.phase * TAU
      );

      const x = progress * width;
      outputPoints.push([x, height / 2 - clamp(output, -1.2, 1.2) * height * 0.36]);
      carrierOnlyPoints.push([x, height / 2 - carrierOnly * height * 0.36]);
    }

    return { outputPath: toPathData(outputPoints), carrierOnlyPath: toPathData(carrierOnlyPoints) };
  }


  // ----- Frequency to amplitude ratio slider -----------------------------

  buildRatioPanel() {
    const ratio = this.state.freqAmpRatio;
    const filledPercent = (ratio * 100).toFixed(1) + '%';
    return {
      ratioV: Math.round(ratio * 1000),
      ratioBg: 'linear-gradient(90deg,#2fb4c4 0%,#f0a070 ' + filledPercent + ',rgba(255,255,255,0.12) ' + filledPercent + ',rgba(255,255,255,0.12) 100%)',
      ratioInput: (event) => this.setValue('freqAmpRatio', clamp(Number(event.target.value) / 1000, 0, 1)),
      ratioReadout: 'FREQ ' + Math.round((1 - ratio) * 100) + '%  /  AMP ' + Math.round(ratio * 100) + '%',
    };
  }


  // ----- Effects panel -----------------------------------------------------

  buildEffectsPanel() {
    const { effects, effectMenuOpen } = this.state;
    const selected = this.getSelectedEffect();    // undefined when there are no effects
    const isOn = !!selected && selected.enabled;
    const buttonStyle = isOn ? EFFECT_BUTTON_STYLE.on : EFFECT_BUTTON_STYLE.bypassed;

    // The other effects show as tabs behind the selected one, dimmed when bypassed.
    const fxSlivers = effects
      .filter((effect) => !selected || effect.id !== selected.id)
      .map((effect, stackIndex) => ({
        label: EFFECT_TYPES[effect.type].shortName,
        aria: 'Show ' + EFFECT_TYPES[effect.type].name,
        inset: 10 + stackIndex * 8,
        z: 19 - stackIndex,
        opacity: effect.enabled ? 1 : 0.55,
        pick: () => this.setState({ selectedEffectId: effect.id, effectMenuOpen: false }),
      }));

    const fxMenuItems = Object.keys(EFFECT_TYPES).map((type) => ({
      name: EFFECT_TYPES[type].name,
      pick: () => this.addEffect(type),
    }));

    return {
      hasFx: !!selected,
      noFx: !selected,
      menu: effectMenuOpen,
      fxFull: effects.length >= MAX_EFFECTS,
      toggleMenu: () => this.setValue('effectMenuOpen', !this.state.effectMenuOpen),
      fxRemove: () => this.removeEffect(),
      fxMenuItems,
      fxSlivers,

      selFxType: selected ? selected.type : 'tube',
      fxTypeChange: (event) => { if (selected) this.changeEffectType(selected.id, event.target.value); },

      fxOn: isOn,
      fxOnLabel: isOn ? 'ON' : 'BYPASS',
      fxOnBg: buttonStyle.background,
      fxOnBorder: buttonStyle.border,
      fxOnFg: buttonStyle.color,
      fxToggle: () => { if (selected) this.updateEffect(selected.id, { enabled: !selected.enabled }); },

      fxKnobs: selected ? this.buildEffectKnobs(selected) : [],
      fxCurveD: selected ? this.buildEffectCurve(selected) : '',
      fxCurveOpacity: isOn ? 1 : 0.4,
    };
  }

  // Three parameter knobs (named per effect type) plus a Mix knob.
  buildEffectKnobs(effect) {
    const definition = EFFECT_TYPES[effect.type];
    const size = KNOB_SIZE.effect;
    const cellWidth = KNOB_CELL.effect;

    const paramKnobs = definition.paramLabels.map((label, i) =>
      this.makeKnob({
        key: 'effect:' + effect.id + ':' + i,
        label,
        value: effect.params[i],
        readout: formatEffectParam(definition.paramFormats[i], effect.params[i]),
        size,
        color: COLORS.copper,
        cellWidth,
        onChange: (value) => this.updateEffectParam(effect.id, i, value),
      })
    );

    const mixKnob = this.makeKnob({
      key: 'effect:' + effect.id + ':mix',
      label: 'Mix',
      value: effect.mix,
      readout: formatPercent(effect.mix),
      size,
      color: COLORS.cream,
      cellWidth,
      onChange: (value) => this.updateEffect(effect.id, { mix: value }),
    });

    return [...paramKnobs, mixKnob];
  }

  // Path data of the effect's transfer curve, drawn in a 112 x 84 box.
  // The dry/wet mix blends the straight line (no effect) with the curve.
  buildEffectCurve(effect) {
    const width = 112;
    const height = 84;
    const steps = 64;
    const transfer = EFFECT_TRANSFER[effect.type];
    const points = [];

    for (let i = 0; i <= steps; i++) {
      const input = -1 + (2 * i) / steps;
      const wet = transfer(input, effect.params);
      const output = clamp(input * (1 - effect.mix) + wet * effect.mix, -1, 1);
      points.push([((input + 1) / 2) * width, (1 - (output + 1) / 2) * height]);
    }
    return toPathData(points);
  }


  // ----- Keyboard ---------------------------------------------------------

  buildKeyboard() {
    const { pressedKeys } = this.state;
    const whiteKeyWidth = (KEYBOARD_WIDTH - (WHITE_KEY_COUNT - 1) * WHITE_KEY_GAP) / WHITE_KEY_COUNT;
    const whites = [];
    const blacks = [];

    for (let i = 0; i < WHITE_KEY_COUNT; i++) {
      const noteName = WHITE_NOTE_NAMES[i % 7];
      const octave = FIRST_OCTAVE + Math.floor(i / 7);
      const noteId = noteName + octave;
      const whiteStyle = pressedKeys[noteId] ? KEY_STYLE.whiteDown : KEY_STYLE.whiteUp;

      whites.push({
        aria: 'Key ' + noteId,
        label: noteName === 'C' ? noteId : '',      // only the C keys are labelled
        bg: whiteStyle.background,
        shadow: whiteStyle.shadow,
        tri: whiteStyle.marker,                     // the small triangle under the key
        down: () => this.setKeyPressed(noteId, true),
        up: () => this.setKeyPressed(noteId, false),
      });

      if (WHITE_KEYS_WITH_SHARP.includes(i % 7)) {
        const sharpId = noteName + '#' + octave;
        const blackStyle = pressedKeys[sharpId] ? KEY_STYLE.blackDown : KEY_STYLE.blackUp;
        // Centre the black key on the gap between this white key and the next.
        const centre = (i + 1) * (whiteKeyWidth + WHITE_KEY_GAP) - WHITE_KEY_GAP / 2;

        blacks.push({
          aria: 'Key ' + noteName + ' sharp ' + octave,
          left: (centre - BLACK_KEY_WIDTH / 2).toFixed(1),
          bg: blackStyle.background,
          shadow: blackStyle.shadow,
          down: () => this.setKeyPressed(sharpId, true),
          up: () => this.setKeyPressed(sharpId, false),
        });
      }
    }

    return { whites, blacks };
  }
}
