// Play features: Copy the Siren, the Paint Shop and Rescue Drive.
// They use the sounds, garage and saved progress from app.js through window.App.
(() => {
  const { state, save, toast, byId, playKey, driveBy, openSheet, hooks, findSound, renderGarage } = App;
  const $ = sel => document.querySelector(sel);
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // ---------- little sound effects (their own audio, so the siren keeps playing) ----------
  const Fx = (() => {
    let ctx = null;
    function unlock() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume();
      loadHorn();
    }
    // the horn is a real one: a blast cut from the recording of a Toronto fire truck's air horn
    const HORN = { file: 'audio/canada-fire-air-horn.m4a', from: 8.77, len: 0.96 };
    let hornBuf = null, hornAsked = false;
    function loadHorn() {
      if (hornAsked || !ctx) return;
      hornAsked = true;
      fetch(HORN.file).then(r => r.arrayBuffer())
        .then(data => new Promise((ok, no) => ctx.decodeAudioData(data, ok, no)))
        .then(buf => { hornBuf = buf; })
        .catch(() => { hornAsked = false; });
    }
    function honk() {
      if (!ctx || ctx.state !== 'running') return;
      if (!hornBuf) { note('sawtooth', 233, 233, 0.38, 0.14); note('sawtooth', 294, 294, 0.38, 0.12); return; } // until it has loaded
      const t = ctx.currentTime, src = ctx.createBufferSource(), vol = ctx.createGain();
      src.buffer = hornBuf;
      vol.gain.setValueAtTime(0, t);
      vol.gain.linearRampToValueAtTime(0.95, t + 0.03);
      vol.gain.setValueAtTime(0.95, t + HORN.len - 0.1);
      vol.gain.linearRampToValueAtTime(0, t + HORN.len);
      src.connect(vol); vol.connect(ctx.destination);
      src.start(t, HORN.from, HORN.len + 0.05);
    }
    // one note: a pitch that can slide, with a quick fade in and out
    function note(type, f0, f1, len, gain, delay = 0) {
      if (!ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime + delay;
      const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + len);
      lp.type = 'lowpass'; lp.frequency.value = 3200;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.015);
      g.gain.setValueAtTime(gain, t + Math.max(0.02, len - 0.05));
      g.gain.linearRampToValueAtTime(0, t + len);
      o.connect(lp); lp.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + len + 0.05);
    }
    return {
      unlock,
      honk,
      ding: () => { note('sine', 1320, 1320, 0.09, 0.2); note('sine', 1760, 1760, 0.22, 0.2, 0.08); },
      bonk: () => note('triangle', 170, 55, 0.28, 0.4),
      buzz: () => note('sawtooth', 120, 90, 0.45, 0.16),
      tick: () => note('triangle', 300, 240, 0.07, 0.14),
      splash: () => { note('sine', 520, 140, 0.3, 0.22); note('triangle', 900, 300, 0.18, 0.1, 0.03); },
      zoom: () => { note('square', 260, 1040, 0.4, 0.06); note('sine', 520, 1560, 0.4, 0.14, 0.05); },
      screech: () => note('sawtooth', 1500, 1100, 0.32, 0.06),
      rung: n => note('triangle', 300 + n * 70, 340 + n * 70, 0.12, 0.2),
      drop: () => { note('sine', 880, 440, 0.16, 0.18, 0.1); note('sine', 660, 300, 0.22, 0.16, 0.24); },
      win: () => [523, 659, 784, 1047].forEach((f, i) => note('triangle', f, f, i === 3 ? 0.45 : 0.16, 0.24, i * 0.14)),
    };
  })();

  // ---------- sounds the games share ----------
  const sweep = (lo, hi, up, down) => ({ layers: [{ type: 'sweep', lo, hi, up, down }] });
  const tones = seq => ({ layers: [{ type: 'tones', seq }] });
  const horn = (freqs, pattern) => ({ layers: [{ type: 'horn', freqs, pattern, gain: 0.16 }] });

  // =====================================================================
  // COPY THE SIREN: watch the pads light up, then tap them back in order
  // =====================================================================
  const Copy = (() => {
    const PADS = [
      { name: 'Wail', icon: '🌊', colour: '#ff4d4d', recipe: sweep(520, 1150, 0.5, 0.5) },
      { name: 'Yelp', icon: '⚡', colour: '#3aa0ff', recipe: sweep(650, 1500, 0.1, 0.12) },
      { name: 'Two-Tone', icon: '🎶', colour: '#35d07f', recipe: tones([[700, 0.2], [520, 0.2]]) },
      { name: 'Horn', icon: '📯', colour: '#ffd23f', recipe: horn([196, 247], [[0.7, 0.05]]) },
    ];
    let seq = [], pos = 0, phase = 'idle', timers = [], offTimer = 0, drawn = false;
    const later = (f, ms) => timers.push(setTimeout(f, ms));
    const grid = () => $('#copy-grid');

    function reset() {
      timers.forEach(clearTimeout); timers = [];
      clearTimeout(offTimer);
      Sirens.stop();
      document.querySelectorAll('.copy-pad').forEach(el => el.classList.remove('lit', 'hint'));
    }
    function paint(text) {
      if (text) $('#copy-status').innerHTML = text;
      grid().classList.toggle('locked', phase === 'show' || phase === 'wait');
      $('#copy-start').style.visibility = phase === 'idle' || phase === 'over' ? 'visible' : 'hidden';
      $('#copy-start').textContent = phase === 'over' ? '🔁 Try again' : '▶ Start';
      $('#copy-best').innerHTML = `🏆 <span>Best: ${state.copyBest}</span>`;
    }
    function open() {
      if (!drawn) {
        grid().innerHTML = PADS.map((p, i) =>
          `<button class="copy-pad" data-copy="${i}" style="--c:${p.colour}"><span class="copy-icon">${p.icon}</span><span>${p.name}</span></button>`).join('');
        drawn = true;
      }
      reset();
      phase = 'idle';
      paint('Watch the sirens, then tap them back in the same order!');
    }
    // light a pad up and play its sound for a moment
    function flash(i, ms) {
      const el = grid().children[i];
      clearTimeout(offTimer); // a quick second tap takes over from the first
      document.querySelectorAll('.copy-pad.lit').forEach(x => x.classList.remove('lit'));
      Sirens.play(PADS[i].recipe);
      el.classList.add('lit');
      offTimer = setTimeout(() => { el.classList.remove('lit'); Sirens.stop(); }, ms);
    }
    function start() { reset(); seq = []; next(); }
    function next() {
      seq.push(Math.floor(Math.random() * PADS.length));
      pos = 0; phase = 'show';
      paint(`👀 Round ${seq.length}: watch and listen…`);
      const len = Math.max(300, 580 - seq.length * 22), gap = 170;
      seq.forEach((p, k) => later(() => flash(p, len), 700 + k * (len + gap)));
      later(() => { phase = 'input'; paint(`👉 Your turn! Tap ${seq.length === 1 ? 'it' : 'them'} back.`); }, 700 + seq.length * (len + gap));
    }
    function tap(i) {
      if (phase === 'show' || phase === 'wait') return;
      if (phase !== 'input') return flash(i, 420); // just playing with the pads
      if (i !== seq[pos]) return wrong();
      flash(i, 320);
      pos++;
      if (pos < seq.length) return paint(`👉 ${pos} / ${seq.length}`);
      phase = 'wait';
      if (seq.length > state.copyBest) { state.copyBest = seq.length; save(); }
      paint(`✅ ${pick(['Great ears!', 'You got it!', 'Super!', 'Perfect!'])}`);
      later(next, 1100);
    }
    function wrong() {
      const score = seq.length - 1, right = grid().children[seq[pos]];
      reset();
      phase = 'over';
      Fx.buzz();
      right.classList.add('hint');
      grid().classList.remove('shake'); void grid().offsetWidth; grid().classList.add('shake');
      paint(score > 0
        ? `Oops! It was ${PADS[seq[pos]].icon}. You copied <b>${score}</b> siren${score === 1 ? '' : 's'} in a row!`
        : `Oops! It was ${PADS[seq[pos]].icon}. Have another go!`);
    }
    hooks.close.push(id => { if (id === 'copy') { reset(); phase = 'idle'; } });
    return { open, start, tap };
  })();

  // =====================================================================
  // PAINT SHOP: design a vehicle, give it a sound, park it in the garage
  // =====================================================================
  const WHITE = '#f7f9fc', BLACK = '#16181d';
  const COLOURS = ['#d9252a', '#ff7a1a', '#f6e500', '#1f9d55', '#1f6fff', '#7a3cff', BLACK, WHITE];
  const LIGHTS = [
    { icon: '🔴🔵', pair: ['#e5262b', '#1f6fff'] },
    { icon: '🔴🔴', pair: ['#e5262b', '#e5262b'] },
    { icon: '🔵🔵', pair: ['#1f6fff', '#1f6fff'] },
    { icon: '🟠🟠', pair: ['#ff9a1a', '#ff9a1a'] },
    { icon: '🟢🟢', pair: ['#27c46b', '#27c46b'] },
    { icon: '🔴⚪', pair: ['#e5262b', WHITE] },
  ];
  const KINDS = [['fire', '🚒 Fire'], ['police', '🚓 Police'], ['ems', '🚑 Ambulance']];
  const PATTERNS = [['stripe', 'Stripes'], ['checks', 'Checks'], ['doors', 'Doors'], ['split', 'Half']];
  const SOUNDS = {
    wail: { label: '🌊 Wail', recipe: sweep(560, 1400, 1.9, 2.9) },
    yelp: { label: '⚡ Yelp', recipe: sweep(600, 1400, 0.13, 0.2) },
    twotone: { label: '🎶 Two-Tone', recipe: tones([[700, 0.5], [560, 0.5]]) },
    horn: { label: '📯 Horn', recipe: horn([220, 277], [[1.3, 0.3], [0.45, 0.25], [1.9, 0.9]]) },
    mine: { label: '🎛️ My Siren' },
  };
  const MAX_PAINTED = 12;
  const PAINT = { id: 'paint', flag: '🎨', name: "Beckham's own" };
  const PLIVE = 'paint/x/live'; // the vehicle on the Paint Shop's stage right now

  // which ink shows up best on top of these colours
  function lum(hex) {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  function ink(under, choices = [WHITE, BLACK]) {
    let best = choices[0], score = 0;
    for (const c of choices) {
      const s = Math.min(...under.map(u => contrast(c, u)));
      if (s > score) { score = s; best = c; }
    }
    return best;
  }
  const cleanText = t => String(t || '').toUpperCase().replace(/[^A-Z0-9 !-]/g, '').slice(0, 10);

  function paintLivery(p) {
    // what the words and the ambulance star end up sitting on
    const wordsOn = p.pattern === 'doors' ? (p.kind === 'police' ? [p.band] : [p.band, p.body])
      : p.pattern === 'split' && p.kind !== 'police' ? [p.band] : [p.body];
    const starOn = p.pattern === 'split' ? p.band : p.body;
    return {
      body: p.body, pattern: p.pattern,
      band: p.pattern === 'checks' ? [p.band, ink([p.band])] : [p.band],
      lights: (LIGHTS[p.lights] || LIGHTS[0]).pair,
      text: cleanText(p.text), textColor: ink(wordsOn, [WHITE, BLACK, '#ffd23f']),
      symbol: p.kind === 'ems' ? ink([starOn], ['#1f4fd8', WHITE, '#d9252a']) : undefined,
    };
  }
  const paintRecipe = p => (p.sound === 'mine' && p.mine) || (SOUNDS[p.sound] || SOUNDS.wail).recipe || SOUNDS.wail.recipe;
  const makerSiren = () => { const hit = findSound('my/x/live'); return hit ? { layers: hit.sound.layers } : null; };

  const Paint = (() => {
    const fresh = () => ({ kind: 'fire', body: COLOURS[0], pattern: 'stripe', band: WHITE, lights: 5, text: 'BECKHAM', sound: 'wail', mine: null });
    let p = { ...fresh(), ...(state.paint || {}) };
    let drawn = false;

    const seg = (id, list, key) => {
      $(id).innerHTML = list.map(([v, label]) =>
        `<button class="seg-btn${String(p[key]) === String(v) ? ' on' : ''}" data-pt="${key}=${v}">${label}</button>`).join('');
    };
    const swatches = (id, key) => {
      $(id).innerHTML = COLOURS.map(c =>
        `<button class="swatch${p[key] === c ? ' on' : ''}" data-pt="${key}=${c}" style="background:${c}" aria-label="colour"></button>`).join('');
    };
    function render() {
      seg('#paint-kind', KINDS, 'kind');
      swatches('#paint-body', 'body');
      seg('#paint-pattern', PATTERNS, 'pattern');
      swatches('#paint-band', 'band');
      seg('#paint-lights', LIGHTS.map((l, i) => [i, l.icon]), 'lights');
      seg('#paint-sound', Object.entries(SOUNDS).map(([k, s]) => [k, s.label]), 'sound');
      $('#paint-vehicle').innerHTML = vehicleSVG(p.kind, paintLivery(p));
    }
    function open() {
      if (p.sound === 'mine') p.mine = makerSiren() || p.mine; // pick up his newest Siren Maker sound
      if (!drawn) { $('#paint-text').value = p.text; drawn = true; }
      render();
      paint(null);
    }
    function changed(soundToo) {
      state.paint = { ...p };
      save();
      render();
      if (soundToo && playing()) playKey(PLIVE, { toggle: false, restart: true });
    }
    let nowPlaying = null;
    const playing = () => nowPlaying === PLIVE;
    function set(pair) {
      const at = pair.indexOf('='), key = pair.slice(0, at), v = pair.slice(at + 1);
      p[key] = key === 'lights' ? Number(v) : v;
      if (key === 'sound' && v === 'mine') p.mine = makerSiren();
      changed(key === 'sound');
    }
    function words(v) {
      const clean = cleanText(v);
      if (clean !== v) $('#paint-text').value = clean;
      p.text = clean;
      changed(false);
    }
    function random() {
      const body = pick(COLOURS);
      p = { ...p, kind: pick(KINDS)[0], body, band: pick(COLOURS.filter(c => c !== body)), pattern: pick(PATTERNS)[0],
        lights: Math.floor(Math.random() * LIGHTS.length), sound: pick(['wail', 'yelp', 'twotone', 'horn']) };
      changed(true);
    }
    function keep() {
      if (state.painted.length >= MAX_PAINTED) return toast('🅿️ Your garage has 12 of your painted vehicles. Take one out first!');
      const id = ++state.paintSeq;
      state.painted.push({ ...p, text: cleanText(p.text), id });
      state.favs.push(`paint/${p.kind}/${id}`);
      save();
      renderGarage();
      toast(`⭐ ${cleanText(p.text) || 'Your vehicle'} is parked in your garage!`);
    }
    function paint(key) {
      nowPlaying = key;
      $('#paint-stage').classList.toggle('playing', playing());
      $('#paint-vehicle').classList.toggle('lights-on', playing());
      $('#paint-play').textContent = playing() ? '⏹ Stop' : '▶ Play';
    }
    hooks.paint.push(paint);
    return { open, set, words, random, keep, settings: () => p, toggle: () => playKey(PLIVE), drive: () => driveBy($('#paint-stage'), PLIVE) };
  })();

  // lets the rest of the app play and show vehicles from the Paint Shop ("paint/<kind>/<id>")
  hooks.find.paint = nid => {
    const live = nid === 'live';
    const p = live ? Paint.settings() : state.painted.find(x => String(x.id) === nid);
    if (!p) return null;
    return {
      c: PAINT, sid: p.kind,
      svc: { label: 'Paint Shop', livery: paintLivery(p) },
      sound: { id: nid, name: cleanText(p.text) || 'My Vehicle', icon: '🎨', says: 'Painted by Beckham', ...paintRecipe(p) },
    };
  };

  // =====================================================================
  // RESCUE DRIVE: steer through traffic to get to the rescue in time.
  // Four levels, each unlocked by finishing the one before; the road is drawn in 3D from behind the vehicle.
  // =====================================================================
  const Drive = (() => {
    const MISSIONS = {
      fire: [['🐱 A kitten is stuck up a tree!', 'You got the kitten down safely!'], ['🥖 Smoke at the bakery!', 'The fire is out and the bread is saved!'],
        ['🏕️ A campfire got too big!', 'You put the campfire out!'], ['🎈 A balloon is stuck on the roof!', 'You rescued the balloon!']],
      police: [['🐶 A puppy is lost!', 'You found the puppy!'], ['🚦 The traffic lights are broken!', 'The traffic is moving again!'],
        ['🦆 Ducks are crossing the road!', 'All the ducks got across safely!'], ['🎪 The parade needs a leader!', 'You led the parade!']],
      ems: [['🩹 Someone bumped their knee!', 'All patched up and smiling!'], ['🤒 Someone has a tummy ache!', 'They feel much better now!'],
        ['🛹 A skater took a tumble!', 'Back on their feet again!'], ['👵 Grandma needs a check-up!', 'Grandma is doing great!']],
    };
    const CAR_COLOURS = ['#f2c14e', '#5fa8d3', '#9bc53d', '#e56b6f', '#b388eb', '#f7f9fc', '#ff9f1c', '#6c757d'];
    const GAP = 0.6;        // road between rows of traffic (one unit of road is eight lanes long)
    const K = 8;            // lane widths in one unit of road
    const CAM_BACK = 0.42;  // how far behind our vehicle the camera rides
    const CAM_H = 2.3;      // how high the camera is, in lane widths
    const SEG = 0.05;       // the road is drawn in slices this long
    const VIEW = 2.7;       // how far ahead he can see
    const NEAR = 0.07;      // nothing closer to the camera than this is drawn
    const FLAT = { slick: 1, hole: 1, boost: 1 }; // things lying flat on the road

    // Four levels. Each has its own place, traffic and rules:
    //   rows/speed/slack/spare  how long the road is, how fast we go and how kind the clock is
    //   trucks/cones/twoCars/twoCones/runs  what is in the way (runs = roadworks that go on for two rows)
    //   deaf   share of cars with headphones on, who only move when honked at
    //   react  how far ahead cars notice the siren;  bump = seconds lost in a crash;  bend = how twisty
    //   flow   how fast the traffic drives along, as a share of our own speed
    //   horn   seconds the horn takes to be ready again after a honk
    //   lanes  how wide the road is;  extra = chance of one more car on a row of a wide road
    //   block  what the roadblocks look like;  slick/holes/boost = chance of a puddle, pothole or boost arrows per row
    //   side   an extra level that later levels do not wait for
    //   hill   how hilly;  shade = how dark shadows are;  clouds = their colour;  sea/snow/plough/gulls = what the place has
    //   cross  who crosses the road: how often, how fast (lanes a second), [picture, height] and whether they get a zebra crossing
    const LEVELS = [
      { id: 'easy', name: 'Easy', icon: '🌻', place: 'Sunny Farm Road',
        rows: 14, speed: 0.4, slack: 1.5, spare: 6, trucks: 0.06, cones: 0.3, twoCars: 0.15, twoCones: 0, runs: 0, deaf: 0, react: 0.7, bump: 1.2, bend: 0.006, flow: 0.25, horn: 1.5,
        lanes: 3, extra: 0, block: ['🎃'], slick: 0.1, slickRGB: '110,78,46', holes: 0, boost: 0.12,
        cross: { chance: 0.22, sp: 0.7, who: [['🐄', 0.9], ['🐑', 0.65], ['🦆', 0.45], ['🐓', 0.45]] },
        tip: 'Cows, sheep and ducks wander across. Mind the pumpkins and the mud!', hill: 1.1, shade: 0.2, clouds: '#ffffff',
        sky: ['#3d9bf0', '#c9ecff'], ground: ['#3fae5a', '#37a152'], road: ['#5b6573', '#566070'], kerb: ['#f7f9fc', '#e0262b'],
        line: 'rgba(255,255,255,0.85)', haze: '201,236,255', dark: 0, sideGap: 0.2 },
      { id: 'beach', name: 'Beach', icon: '🏖️', place: 'Seaside Road', side: true,
        rows: 17, speed: 0.45, slack: 1.4, spare: 6, trucks: 0.08, cones: 0.3, twoCars: 0.25, twoCones: 0.1, runs: 0, deaf: 0, react: 0.66, bump: 1.2, bend: 0.012, flow: 0.26, horn: 1.8,
        lanes: 3, extra: 0, block: ['⛱️', '🚧'], slick: 0.13, slickRGB: '236,206,140', holes: 0, boost: 0.12,
        cross: { chance: 0.24, sp: 0.6, who: [['🦀', 0.4], ['🐢', 0.42], ['🚶', 0.85], ['🚶‍♀️', 0.85]] },
        tip: 'Crabs and turtles are slow to cross, and sand on the road makes you skid!', hill: 0.5, shade: 0.2, clouds: '#ffffff', sea: true, gulls: true,
        sky: ['#1e90e6', '#bfeaff'], ground: ['#f1dfa6', '#ecd899'], road: ['#6a7079', '#656b74'], kerb: ['#f7f9fc', '#2f9be0'],
        line: 'rgba(255,255,255,0.9)', haze: '191,234,255', dark: 0, sideGap: 0.2 },
      { id: 'medium', name: 'Medium', icon: '🏘️', place: 'Busy Town',
        rows: 20, speed: 0.5, slack: 1.32, spare: 5, trucks: 0.1, cones: 0.34, twoCars: 0.4, twoCones: 0.25, runs: 0, deaf: 0, react: 0.62, bump: 1.3, bend: 0.01, flow: 0.28, horn: 2.2,
        lanes: 3, extra: 0, block: ['🚧', '🗑️'], slick: 0.05, slickRGB: '120,170,230', holes: 0.1, boost: 0.1,
        cross: { chance: 0.22, sp: 0.85, zebra: true, who: [['🚶', 0.85], ['🚶‍♀️', 0.85], ['🐕', 0.5]] },
        tip: 'People use the zebra crossings. Mind the bins, cones and potholes!', hill: 1.3, shade: 0.22, clouds: '#ffd9b8',
        sky: ['#e9793f', '#ffe2a8'], ground: ['#86b35c', '#7ca953'], road: ['#565d69', '#515864'], kerb: ['#f7f9fc', '#b9c2d0'],
        line: 'rgba(255,255,255,0.85)', haze: '255,226,168', dark: 0, sideGap: 0.15 },
      { id: 'snow', name: 'Snow', icon: '🏔️', place: 'Snowy Mountain Pass', side: true,
        rows: 23, speed: 0.54, slack: 1.3, spare: 5, trucks: 0.12, cones: 0.32, twoCars: 0.4, twoCones: 0.3, runs: 0.15, deaf: 0.08, react: 0.6, bump: 1.35, bend: 0.02, flow: 0.28, horn: 2.6,
        lanes: 3, extra: 0, block: ['⛄', '🚧'], slick: 0.2, slickRGB: '205,235,255', holes: 0.04, boost: 0.1,
        cross: { chance: 0.22, sp: 1.2, who: [['⛷️', 0.85], ['🦌', 0.95]] },
        tip: 'Ice makes you skid. Honk at the snowplough, and watch for skiers and reindeer!', hill: 2.4, shade: 0.14, clouds: '#f4f7fb', snow: true, plough: true,
        sky: ['#6f9fd1', '#e6f1fb'], ground: ['#f4f8fc', '#e7eef6'], road: ['#7a828d', '#747c87'], kerb: ['#ffffff', '#dfe7f0'],
        line: 'rgba(255,255,255,0.75)', haze: '230,241,251', dark: 0, sideGap: 0.15 },
      { id: 'hard', name: 'Hard', icon: '🌃', place: 'Big City at Night',
        rows: 26, speed: 0.6, slack: 1.22, spare: 4, trucks: 0.12, cones: 0.36, twoCars: 0.45, twoCones: 0.45, runs: 0.3, deaf: 0.15, react: 0.6, bump: 1.4, bend: 0.014, flow: 0.3, horn: 3,
        lanes: 4, extra: 0.45, block: ['🚧', '🛢️'], slick: 0.1, slickRGB: '120,90,200', holes: 0.12, boost: 0.1,
        cross: { chance: 0.24, sp: 1.15, zebra: true, who: [['🚶', 0.85], ['🚶‍♀️', 0.85], ['🏃', 0.85]] },
        tip: 'Four lanes of night traffic, people crossing, barrels, potholes and oil.', hill: 1.2,
        sky: ['#070b1f', '#2a1f5c'], ground: ['#1b2338', '#182033'], road: ['#2c313c', '#292e38'], kerb: ['#ffd23f', '#3a4150'],
        line: 'rgba(255,255,255,0.7)', haze: '42,31,92', dark: 0.5, sideGap: 0.14, lamps: 0.4 },
      { id: 'real', name: 'REAL LIFE', icon: '🌧️', place: 'Rainy Motorway',
        rows: 32, speed: 0.68, slack: 1.12, spare: 3, trucks: 0.14, cones: 0.34, twoCars: 0.5, twoCones: 0.5, runs: 0.4, deaf: 0.35, react: 0.5, bump: 1.6, bend: 0.011, flow: 0.34, horn: 3.5,
        lanes: 4, extra: 0.55, block: ['🚧'], slick: 0.18, slickRGB: '120,170,230', holes: 0.08, boost: 0.08,
        cross: { chance: 0.14, sp: 1.8, who: [['🦌', 0.95]] },
        tip: 'Four fast lanes in the rain: deep puddles, roadworks and leaping deer!', hill: 0.9,
        sky: ['#2b3442', '#7d8a99'], ground: ['#34463c', '#2f4037'], road: ['#3a3f47', '#373c44'], kerb: ['#e8ecf2', '#e8ecf2'],
        line: 'rgba(255,255,255,0.8)', haze: '125,138,153', dark: 0.35, sideGap: 0.16, lamps: 0.6, rain: true, rail: true },
    ];
    const byLevel = Object.fromEntries(LEVELS.map(l => [l.id, l]));
    // A level opens once the main level before it is won. Beach and Snow are side stops: they open the same
    // way but nothing waits on them, so levels he could already play stay open.
    const gate = i => { let j = i - 1; while (j > 0 && LEVELS[j].side) j--; return LEVELS[j]; }; // the level to win first
    const unlocked = i => i === 0 || state.driveLv[gate(i).id] > 0 || LEVELS.slice(i).some(l => state.driveLv[l.id] > 0);

    const sel = { c: byId[state.home] ? state.home : 'us', kind: 'fire', lv: null };
    let run = null, raf = 0, canvas = null, g = null, W = 0, H = 0;

    const body = () => $('#drive-body');
    const mineOK = () => !!(state.paint || state.painted.length);
    // the vehicle, colours and siren for what is picked on the setup screen
    function chosen() {
      if (sel.kind === 'mine') {
        const hit = findSound(PLIVE);
        return { kind: hit.sid, livery: hit.svc.livery, sound: realSiren(hit.svc, hit.sid, hit.sound), name: hit.sound.name };
      }
      const c = byId[sel.c], svc = c.services[sel.kind];
      return { kind: sel.kind, livery: svc.livery, sound: realSiren(svc, sel.kind), name: `${c.flag} ${svc.label}` };
    }
    // The drive always plays a real recording: the crew's own siren if they have one (not a horn or a
    // drive-past clip), else a recorded siren of the same sort (wail or two-tone) from another country.
    const BORROW = { fire: { sweep: ['us', 'wail'], tones: ['de', 'air'] }, police: { sweep: ['si', 'wail'], tones: ['de', 'city'] }, ems: { sweep: ['au', 'wail'], tones: ['fr', 'samu'] } };
    const sirenClip = s => s && s.file && !/pass|arriv|horn|postbus/.test(s.id + s.file);
    function realSiren(svc, kind, first) {
      const own = [first].concat(svc.sounds.filter(s => !s.once), svc.sounds).find(sirenClip);
      if (own) return own;
      const like = svc.sounds.find(s => !s.once) || svc.sounds[0];
      const [cid, sid] = (BORROW[kind] || BORROW.fire)[like.layers && like.layers[0].type === 'tones' ? 'tones' : 'sweep'];
      return byId[cid].services[kind in BORROW ? kind : 'fire'].sounds.find(s => s.id === sid) || like;
    }
    function best() { $('#drive-best').innerHTML = `🏅 <span>${state.driveWins} rescue${state.driveWins === 1 ? '' : 's'}</span>`; }
    const medals = n => '⭐'.repeat(n) + (n < 3 ? `<i>${'⭐'.repeat(3 - n)}</i>` : '');
    // the level he is up to: the first one not finished yet, or the last one
    function current() {
      if (sel.lv && unlocked(LEVELS.indexOf(byLevel[sel.lv]))) return byLevel[sel.lv];
      return LEVELS.find((l, i) => unlocked(i) && !state.driveLv[l.id]) || LEVELS[LEVELS.length - 1];
    }

    // ----- the screen where he picks a level, a country and a vehicle -----
    function setup() {
      quit();
      if (sel.kind === 'mine' && !mineOK()) sel.kind = 'fire';
      const v = chosen(), L = current();
      sel.lv = L.id;
      const kinds = KINDS.concat(mineOK() ? [['mine', '🎨 Mine']] : []);
      body().innerHTML = `
        <div class="drive-setup">
          <p class="drive-how">Steer <b>◀ ▶</b> round whatever is in the way. Honk <b>📯</b> at sleepy trucks and anyone crossing (the horn needs a rest after each honk). Grab the <b>⭐</b> and the yellow <b>boost arrows</b>. Every bump costs a ⭐, and stars win <b>rewards</b> for your vehicle!</p>
          <p class="drive-how drive-tip" id="drive-tip">${L.icon} <b>${L.place}:</b> ${L.tip}</p>
          <div class="drive-map" id="drive-map"><canvas aria-hidden="true"></canvas>${LEVELS.map((l, i) => {
            const open = unlocked(i), won = state.driveLv[l.id] || 0, [x, y] = STOPS[l.id];
            return `<button class="map-stop${l === L ? ' on' : ''}${open ? '' : ' locked'}" data-dl="${l.id}" style="left:${x * 100}%;top:${y * 100}%" aria-label="${l.name}, ${l.place}${open ? '' : `, locked: finish ${gate(i).name} first`}">
              <span class="map-pin lv-${l.id}">${open ? l.icon : '🔒'}</span>
              <span class="map-label"><b>${l.name}</b>${open ? `<span class="drive-lv-stars">${medals(won)}</span>` : ''}</span></button>`;
          }).join('')}
            <div class="map-car" style="left:${STOPS[L.id][0] * 100}%;top:${STOPS[L.id][1] * 100}%">${vehicleSVG(v.kind, v.livery)}</div></div>
          <button class="big-btn drive" id="drive-go">🏁 Go! · ${L.icon} ${L.name}</button>
          ${preview(v)}
          ${shelf()}
          <div class="seg small drive-kinds">${kinds.map(([k, label]) =>
            `<button class="seg-btn${sel.kind === k ? ' on' : ''}" data-dv="${k}">${label}</button>`).join('')}</div>
          <div class="drive-flags${sel.kind === 'mine' ? ' off' : ''}">${Object.values(byId).map(c =>
            `<button class="flag-btn${sel.c === c.id ? ' on' : ''}" data-dvc="${c.id}" aria-label="${c.name}">${c.flag}</button>`).join('')}</div>
        </div>`;
      if (mapWatch) { mapWatch.disconnect(); mapWatch.observe($('#drive-map')); }
      paintMap();
      best();
    }

    // ----- building a road full of traffic -----
    function build(L) {
      const N = L.lanes, ents = [];
      const all = Array.from({ length: N }, (_, i) => i);
      const coned = all.map(() => []);                 // where the roadblocks are in each lane
      const span = L.flow * VIEW / (1 - L.flow) + 0.2; // how far a vehicle drives while he can see it
      // traffic drives along at L.flow of our speed, so it starts nearer and we catch it up at d
      const rolling = (e, d) => ents.push({ ...e, d: d * (1 - L.flow), v: L.flow });
      const car = (lane, d) => rolling({ type: 'car', lane, colour: pick(CAR_COLOURS), asleep: Math.random() < L.deaf }, d);
      const cones = (lane, d, ch) => { ents.push({ type: 'cones', lane, d, ch }); coned[lane].push(d); };
      // lanes with no roadblocks in the stretch a vehicle will drive through on its way to d
      const clear = (lanes, d) => lanes.filter(l => !coned[l].some(c => c > d - span && c < d + 0.1));
      let stars = 0, works = -1, block = '', crossed = -9; // works: a lane still blocked from the row before
      for (let i = 0; i < L.rows; i++) {
        const d = 1.6 + i * GAP;
        const lanes = all.slice().sort(() => Math.random() - 0.5);
        const r = Math.random();
        const used = new Set(); // lanes with something in them on this row
        let closed = -1;
        if (works >= 0) {
          cones(works, d, block); used.add(works);
          const other = clear(lanes.filter(l => l !== works), d)[0];
          if (other !== undefined && Math.random() < 0.5) { car(other, d); used.add(other); }
          works = -1;
        } else if (i % 5 === 3 || r < L.trucks) {
          const lane = clear(lanes, d)[0] ?? lanes[0];
          rolling({ type: 'truck', lane, asleep: true, colour: pick(L.plough ? ['#f08c1e', '#f5a623'] : ['#8d99ae', '#c98b4d', '#5b8e7d']) }, d); used.add(lane);
        } else if (r < L.trucks + L.cones) {
          block = pick(L.block);
          cones(lanes[0], d, block); used.add(lanes[0]);
          if (Math.random() < L.twoCones) { cones(lanes[1], d, block); used.add(lanes[1]); }
          else if (Math.random() < L.runs && i < L.rows - 1) { works = lanes[0]; cones(works, d + GAP / 2, block); closed = works; }
        } else if (r < 0.9) {
          const free = clear(lanes, d);
          const where = Math.random() < L.twoCars && free.length > 1 ? free.slice(0, 2) : [free[0] ?? lanes[0]];
          where.forEach(lane => { car(lane, d); used.add(lane); });
        }
        // a wide road is busier: one more car, as long as a lane stays empty
        if (Math.random() < L.extra && used.size < N - 1) {
          const lane = clear(lanes.filter(l => !used.has(l)), d)[0];
          if (lane !== undefined) car(lane, d);
        }
        // half a row on: a star, and sometimes a puddle, a pothole or boost arrows in another lane
        const free = all.filter(l => l !== closed).sort(() => Math.random() - 0.5);
        if (Math.random() < 0.65) { ents.push({ type: 'star', lane: free.pop(), d: d + GAP / 2 }); stars++; }
        const f = Math.random();
        const flat = f < L.slick ? 'slick' : f < L.slick + L.holes ? 'hole' : f < L.slick + L.holes + L.boost ? 'boost' : '';
        if (flat && i > 0 && free.length) ents.push({ type: flat, lane: free.pop(), d: d + GAP / 2 });
        // now and then somebody crosses the road just past the row
        if (i > 1 && i < L.rows - 1 && i - crossed > 2 && Math.random() < L.cross.chance) {
          crossed = i;
          const dir = pick([-1, 1]), [ch, h] = pick(L.cross.who);
          const reach = 0.9 + Math.random() * N; // how many lanes across they will be as we arrive
          ents.push({ type: 'walker', d: d + GAP * 0.25, lane: dir > 0 ? -1.35 : N + 0.35, dir, ch, h, sp: L.cross.sp, zebra: !!L.cross.zebra,
            at: Math.min(2.4, L.speed * reach / L.cross.sp) });
        }
      }
      const total = 1.6 + L.rows * GAP + 0.6;
      return { ents, total, speed: L.speed, stars, time: Math.ceil(total / L.speed * L.slack + L.spare) };
    }

    function go() {
      quit();
      const v = chosen(), L = current(), road = build(L);
      const mi = Math.floor(Math.random() * MISSIONS[v.kind].length), mission = MISSIONS[v.kind][mi];
      run = { ...road, L, art: art(L), v, mission, mi, wear: worn(), dist: 0, lane: 1, x: 1, boost: 0, slip: 0, left: road.time, got: 0, bump: 0, banner: 3.4, honkT: 0, lostT: 0, horn: 0, cd: '', on: true, t: 0, hud: '', bg: 0, bendNow: 0 };
      body().innerHTML = `
        <div class="drive-run">
          <div class="drive-hud">
            <span class="drive-chip" id="drive-time">⏱ ${run.left}</span>
            <div class="drive-bar"><i id="drive-prog"></i><b id="drive-mark">${{ fire: '🚒', police: '🚓', ems: '🚑' }[v.kind]}</b><em>🏁</em></div>
            <span class="drive-chip" id="drive-stars">⭐ 0</span>
          </div>
          <div class="drive-road" id="drive-road">
            <canvas id="drive-canvas"></canvas>
            <div class="drive-banner" id="drive-banner"><small>${L.icon} ${L.name} · ${L.place}</small>${mission[0]}</div>
            <div class="drive-over" id="drive-over" hidden></div>
          </div>
          <div class="drive-ctl">
            <button class="drive-key" id="drive-left" aria-label="Steer left">◀</button>
            <button class="drive-key honk" id="drive-honk" aria-label="Honk">📯</button>
            <button class="drive-key" id="drive-right" aria-label="Steer right">▶</button>
          </div>
        </div>`;
      canvas = $('#drive-canvas'); g = canvas.getContext('2d');
      size();
      siren();
      let last = performance.now();
      const frame = now => {
        if (!run) return;
        const dt = clamp((now - last) / 1000, 0, 0.05); // a frame's clock can start a hair before ours
        last = now;
        if (run.on) step(dt);
        draw();
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    }
    function size() {
      if (!canvas) return;
      const box = canvas.parentNode.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(200, Math.round(box.width)); H = Math.max(200, Math.round(box.height));
      canvas.width = W * dpr; canvas.height = H * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // keeps the siren going for the whole drive
    function siren() { if (run && run.on) Sirens.play(run.v.sound, siren); }
    function quit() {
      cancelAnimationFrame(raf);
      const was = run;
      run = null; canvas = null;
      if (was) Sirens.stop();
    }

    // ----- controls -----
    function steer(by) { if (run && run.on) run.lane = clamp(run.lane + by, 0, run.L.lanes - 1); }
    function honk() {
      if (!run || !run.on) return;
      if (run.horn > 0) return Fx.tick(); // still getting its breath back
      Fx.honk();
      run.honkT = 0.35;
      run.horn = run.L.horn;
      for (const e of run.ents) {
        const ahead = e.d - run.dist;
        // anyone crossing hurries up; anyone still at the kerb waits for us to go by
        if (e.type === 'walker') { if (ahead > -0.05 && ahead < 1.5 && !e.done) { if (e.walking) e.hurry = true; else e.wait = true; } continue; }
        if (e.asleep && ahead > -0.05 && ahead < 1.05) {
          e.asleep = false; e.wake = 0.25;
        }
      }
    }

    // a driver heads for the hard shoulder, away from us (or the nearer one if we are right behind)
    function pullOver(e) {
      if (e.moving) return;
      e.moving = true; e.asleep = false; e.go = undefined;
      const N = run.L.lanes, side = Math.abs(run.lane - e.lane) > 0.3 ? e.lane - run.lane : e.lane - (N - 1) / 2 - 0.01;
      e.to = side < 0 ? -0.7 : N - 0.3;
    }
    // is there room for vehicle e in this lane: no roadworks just ahead, nobody alongside
    function roomIn(lane, e) {
      const r = run;
      if (Math.abs(r.lane - lane) < 0.5 && Math.abs(r.dist - e.d) < 0.4) return false;
      return !r.ents.some(o => o !== e && !o.gone && (o.type === 'cones'
        ? o.lane === lane && o.d - e.d > -0.15 && o.d - e.d < 0.65
        : o.v !== undefined && Math.abs((o.go ?? o.lane) - lane) < 0.6 && Math.abs(o.d - e.d) < 0.34));
    }

    // ----- one tick of the game -----
    function step(dt) {
      const r = run, L = r.L;
      r.t += dt;
      r.bump = Math.max(0, r.bump - dt);
      r.honkT = Math.max(0, r.honkT - dt);
      r.lostT = Math.max(0, r.lostT - dt);
      r.horn = Math.max(0, r.horn - dt);
      r.boost = Math.max(0, r.boost - dt);
      r.slip = Math.max(0, r.slip - dt);
      r.banner = Math.max(0, r.banner - dt);
      const v = r.speed * (r.bump > 0 ? 0.25 : r.boost > 0 ? 1.7 : 1);
      r.dist += v * dt;
      r.left -= dt;
      r.x += (r.lane - r.x) * Math.min(1, dt * 13);
      // the road bends gently; the far-off scenery slides the other way
      r.bendNow = L.bend * (0.65 * Math.sin(r.dist * 0.8) + 0.35 * Math.sin(r.dist * 1.9 + 1));
      r.bg += r.bendNow * K * K * v * dt;

      const N = L.lanes;
      // a bump slows us right down and costs a star
      const crash = (k = 1) => {
        r.bump = L.bump * k; r.boost = 0;
        if (r.got > 0) { r.got--; r.lostT = 1.1; Fx.drop(); }
      };
      let sleepy = false;
      for (const e of r.ents) if (e.v !== undefined) e.d += r.speed * e.v * dt; // the traffic drives along too
      for (const e of r.ents) {
        const ahead = e.d - r.dist;
        if (ahead > VIEW + 0.2 || ahead < -0.5 || e.gone) continue;
        if (e.type === 'walker') {
          // people and animals wait at the side, then set off so they are in the road as we arrive
          if (!e.walking && !e.wait && !e.done && ahead < e.at) e.walking = true;
          if (e.walking) {
            e.lane += e.dir * e.sp * (e.hurry ? 2.6 : 1) * dt;
            if (e.dir > 0 ? e.lane >= N + 0.35 : e.lane <= -1.35) { e.walking = false; e.done = true; }
          }
          const inRoad = e.lane > -0.75 && e.lane < N - 0.25;
          if (inRoad && !e.hurry && ahead > 0 && ahead < 1.3) sleepy = true;
          if (!e.hit && inRoad && Math.abs(e.lane - r.x) < 0.5 && Math.abs(ahead) < 0.09) {
            e.hit = true; e.hurry = true; e.walking = !e.done; // we brake hard and they scurry out of the way
            crash(); Fx.screech();
          }
          continue;
        }
        if (e.type === 'car' && !e.asleep && !e.moving && ahead < L.react) pullOver(e); // they hear the siren and pull over
        if (e.wake !== undefined) { e.wake -= dt; if (e.wake <= 0) pullOver(e); }
        if (e.moving) {
          e.lane += Math.sign(e.to - e.lane) * Math.min(Math.abs(e.to - e.lane), dt * 3.4);
          e.v += (L.flow * 0.3 - e.v) * Math.min(1, dt * 2); // and slow right down on the shoulder
        } else if (e.v !== undefined) {
          // steer round roadworks ahead: into a free lane, else onto the shoulder, else stop behind them
          const lane = Math.round(e.lane);
          if (e.go === undefined && e.v > 0 && r.ents.some(c => c.type === 'cones' && c.lane === lane && c.d - e.d > 0 && c.d - e.d < 0.45)) {
            const free = [lane - 1, lane + 1].filter(l => l >= 0 && l < N && roomIn(l, e));
            if (free.length) e.go = pick(free); else if (lane === 0 || lane === N - 1) pullOver(e); else e.v = 0;
          }
          if (e.go !== undefined) {
            e.lane += Math.sign(e.go - e.lane) * Math.min(Math.abs(e.go - e.lane), dt * 2.4);
            if (e.lane === e.go) e.go = undefined;
          }
        }
        if (e.asleep && ahead > 0 && ahead < 1.05) sleepy = true;
        if (e.hit) continue;
        const flat = FLAT[e.type];
        const reach = e.type === 'truck' ? 0.2 : e.type === 'star' ? 0.14 : e.type === 'cones' ? 0.11 : flat ? 0.08 : 0.15;
        if (Math.abs(e.lane - r.x) < (e.type === 'star' ? 0.55 : flat ? 0.5 : 0.62) && Math.abs(ahead) < reach) {
          e.hit = true;
          if (e.type === 'star') { e.gone = true; r.got++; Fx.ding(); }
          else if (e.type === 'boost') { r.boost = 1.8; Fx.zoom(); }
          else if (e.type === 'slick') { // a puddle: no harm done, but we skid into the next lane
            r.slip = 0.7; Fx.splash();
            r.lane = clamp(r.lane + (r.lane <= 0 ? 1 : r.lane >= N - 1 ? -1 : pick([-1, 1])), 0, N - 1);
          } else {
            crash(e.type === 'hole' ? 0.8 : 1); Fx.bonk();
            e.spin = r.x <= e.lane ? 1 : -1;
            if (e.v !== undefined) pullOver(e);
          }
        }
      }
      const btn = $('#drive-honk');
      if (btn) {
        btn.classList.toggle('nudge', sleepy && r.horn <= 0);
        btn.classList.toggle('cool', r.horn > 0);
        const cd = (r.horn / L.horn).toFixed(2); // 1 just after a honk, 0 when ready again
        if (cd !== r.cd) { r.cd = cd; btn.style.setProperty('--cd', cd); }
      }

      const hud = `${Math.max(0, Math.ceil(r.left))}|${r.got}|${Math.round(clamp(r.dist / r.total, 0, 1) * 100)}|${r.lostT > 0}`;
      if (hud !== r.hud) {
        r.hud = hud;
        const pct = clamp(r.dist / r.total, 0, 1) * 100;
        $('#drive-time').textContent = `⏱ ${Math.max(0, Math.ceil(r.left))}`;
        $('#drive-time').classList.toggle('low', r.left < 8);
        $('#drive-stars').textContent = `⭐ ${r.got}`;
        $('#drive-stars').classList.toggle('low', r.lostT > 0);
        $('#drive-prog').style.width = pct + '%';
        $('#drive-mark').style.left = pct + '%';
      }
      const banner = $('#drive-banner');
      if (banner) banner.classList.toggle('gone', r.banner <= 0);
      if (r.dist >= r.total) finish(true);
      else if (r.left <= 0) finish(false);
    }

    function finish(won) {
      const r = run, L = r.L;
      r.on = false;
      Sirens.stop();
      const over = $('#drive-over');
      if (!won) {
        over.innerHTML = `<div class="drive-card"><span class="drive-big">⏰</span><b>Out of time!</b><p>You were ${Math.round(r.dist / r.total * 100)}% of the way there. So close!</p>
          <button class="big-btn drive" id="drive-again">🔁 Try again</button>
          <button class="pill small" id="drive-change">🗺️ Levels</button></div>`;
        over.hidden = false;
        return;
      }
      // the win counts from the moment he arrives; the card is shown once the rescue is done
      const share = r.stars ? r.got / r.stars : 1, medal = share >= 0.8 ? 3 : share >= 0.45 ? 2 : 1;
      const i = LEVELS.indexOf(L), next = LEVELS[i + 1], opens = next && !unlocked(i + 1), first = !state.driveLv[L.id];
      state.driveLv[L.id] = Math.max(state.driveLv[L.id] || 0, medal);
      const had = state.driveStars;
      state.driveWins++; state.driveStars += r.got; save(); best();
      const gift = REWARDS.filter(x => had < x.at && earned(x)).map(x => `<p class="drive-unlock">🎁 New reward: ${x.icon} ${x.name}!</p>`).join('');
      const toGo = nextReward();
      const total = `<p class="drive-total">⭐ ${state.driveStars} altogether${toGo ? ` · ${toGo.at - state.driveStars} more for ${toGo.icon}` : ''}</p>`;
      const news = opens ? `<p class="drive-unlock">🔓 ${next.icon} ${next.name} is unlocked!</p>` : first && !next ? '<p class="drive-unlock">🏆 You finished every level!</p>' : '';
      r.card = `<div class="drive-card"><span class="drive-big">${next ? '🎉' : '🏆'}</span><b>You made it!</b><p>${r.mission[1]}</p>
        <p class="drive-medal">${medals(medal)}</p>
        <p class="drive-score">⭐ ${r.got} of ${r.stars} stars · ⏱ ${Math.ceil(r.left)}s to spare</p>${total}${gift}${news}
        ${next ? `<button class="big-btn drive" id="drive-next">${next.icon} ${next.name} ▶</button>` : ''}
        <div class="drive-row"><button class="pill small" id="drive-again">🔁 ${L.name} again</button>
        <button class="pill small" id="drive-change">🗺️ Levels</button></div></div>`;
      startRescue();
    }

    // ----- the rescue: a quick job to do on arrival, one for each call-out (same order as MISSIONS) -----
    //   ladder  tap the button to raise the ladder to `top`
    //   tap     tap every item until it is done: `faces` are what one item shows after each tap, or `items` lists them
    //   find    one of the hiding places has `found` in it
    const RESCUES = {
      fire: [
        { type: 'ladder', say: 'Raise the ladder to reach the kitten!', base: '🌳', top: '🐱', saved: '😺' },
        { type: 'tap', say: 'Tap the flames to squirt them out!', hero: '🏪', n: 4, faces: ['🔥', '🔥', '💨'], wet: true },
        { type: 'tap', say: 'Tap the flames to squirt them out!', hero: '🏕️', n: 3, faces: ['🔥', '🔥', '💨'], wet: true },
        { type: 'ladder', say: 'Raise the ladder to reach the balloon!', base: '🏠', top: '🎈', saved: '🎈' },
      ],
      police: [
        { type: 'find', say: 'Where is the puppy hiding? Tap to look!', hero: '🔦', hide: ['🌳', '📦', '🌲', '🛒', '🌳'], found: '🐶', miss: ['🍃', '🐿️', '🐦'] },
        { type: 'tap', say: 'Tap each traffic light to turn it green!', hero: '🚦', n: 3, faces: ['', ''], lights: true },
        { type: 'tap', say: 'Tap each duck to wave it across!', hero: '🛑', n: 4, faces: ['🦆', '🦆'] },
        { type: 'tap', say: 'Tap everyone to start the parade!', hero: '🎪', items: ['🥁', '🎺', '🎷', '🤹'] },
      ],
      ems: [
        { type: 'tap', say: 'Tap each ouch to put a plaster on!', hero: '🧒', after: '😊', n: 3, faces: ['💥', '🩹'] },
        { type: 'tap', say: 'Tap each one to help the tummy ache!', hero: '🤒', after: '😊', items: ['🌡️', '💊', '🧸'] },
        { type: 'tap', say: 'Tap each ouch to put a bandage on!', hero: '🤕', after: '😊', n: 3, faces: ['💥', '🩹'] },
        { type: 'tap', say: 'Tap the heart to listen to it beat!', hero: '👵', after: '🥰', n: 1, faces: ['❤️', '❤️', '❤️', '❤️', '💖'] },
      ],
    };
    const LADDER = 5; // taps to get the ladder all the way up
    function startRescue() {
      const r = run, spec = RESCUES[r.v.kind][r.mi], q = r.res = { spec, done: false, at: 0, items: [] };
      let scene;
      if (spec.type === 'ladder') {
        scene = `<div class="rescue-climb"><div class="rescue-tower"><span class="rescue-goal" id="rescue-goal">${spec.top}</span><span class="rescue-base">${spec.base}</span></div>
          <div class="rescue-ladder"><i id="rescue-ladder"></i></div></div>
          <button class="big-btn drive" data-ri="up">⬆ Ladder up!</button>`;
      } else {
        if (spec.type === 'find') {
          const right = Math.floor(Math.random() * spec.hide.length);
          q.items = spec.hide.map((face, i) => ({ faces: [face, i === right ? spec.found : pick(spec.miss)], right: i === right }));
        } else if (spec.items) q.items = spec.items.map(face => ({ faces: [face, face] }));
        else q.items = Array.from({ length: spec.n }, () => ({ faces: spec.faces }));
        q.items.forEach(it => { it.state = 0; it.hits = it.faces.length - 1; });
        scene = `<span class="rescue-hero" id="rescue-hero">${spec.hero}</span>
          <div class="rescue-items">${q.items.map((it, i) => `<button class="rescue-it${spec.lights ? ' tl' : ''}" data-ri="${i}" aria-label="Tap me">${it.faces[0]}</button>`).join('')}</div>`;
      }
      const over = $('#drive-over');
      over.innerHTML = `<div class="drive-card rescue"><b>${{ fire: '🚒', police: '🚓', ems: '🚑' }[r.v.kind]} You're here!</b><p>${spec.say}</p><div class="rescue-scene">${scene}</div></div>`;
      over.hidden = false;
      Fx.ding();
    }
    function rescueTap(key) {
      const r = run, q = r && r.res;
      if (!q || q.done) return;
      const spec = q.spec;
      if (spec.type === 'ladder') {
        if (key !== 'up') return;
        q.at++; Fx.rung(q.at);
        const rail = $('#rescue-ladder');
        if (rail) rail.style.height = `${12 + 88 * q.at / LADDER}%`;
        if (q.at >= LADDER) rescued();
        return;
      }
      const it = q.items[Number(key)], el = document.querySelector(`.rescue-it[data-ri="${Number(key)}"]`);
      if (!it || !el || it.state >= it.hits) return;
      it.state++;
      el.textContent = it.faces[it.state];
      el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); // a little bounce on every tap
      const done = it.state >= it.hits;
      if (spec.wet) el.classList.toggle('half', !done);
      if (spec.type === 'find') {
        el.classList.add(it.right ? 'ok' : 'no');
        if (it.right) rescued(); else Fx.tick();
        return;
      }
      if (done) el.classList.add('ok');
      (spec.wet ? Fx.splash : Fx.ding)();
      if (q.items.every(i => i.state >= i.hits)) rescued();
    }
    function rescued() {
      const r = run, q = r.res, spec = q.spec;
      q.done = true;
      Fx.win();
      const hero = $('#rescue-hero'), goal = $('#rescue-goal');
      if (hero) { if (spec.after) hero.textContent = spec.after; hero.classList.add('yay'); }
      if (goal) { goal.textContent = spec.saved; goal.classList.add('down'); }
      setTimeout(() => { if (run === r) $('#drive-over').innerHTML = r.card; }, 1400); // then the medal card
    }

    // ----- pictures made once and reused: emoji stamps, skylines and all the scenery, drawn by hand -----
    const seeded = s => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
    const glyphs = new Map();
    // an emoji drawn once, optionally dimmed for dusk and night
    function glyph(ch, dark = 0) {
      const key = ch + '|' + dark;
      if (glyphs.has(key)) return glyphs.get(key);
      const [c, x] = sheet(120, 120);
      x.font = '92px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(ch, 60, 66);
      if (dark) { x.globalCompositeOperation = 'source-atop'; x.fillStyle = `rgba(6,10,28,${dark})`; x.fillRect(0, 0, 120, 120); }
      glyphs.set(key, c);
      return c;
    }
    const pick2 = (rnd, list) => list[Math.floor(rnd() * list.length)];
    // little helpers for painting on a sheet
    const disc = (x, cx, cy, r, fill) => { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = fill; x.fill(); };
    const shape = (x, pts, fill) => { x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.closePath(); x.fillStyle = fill; x.fill(); };
    // dims what has been painted so far, for dusk, rain and night (lit windows are painted afterwards)
    const dim = (c, x, a) => { if (!a) return; x.save(); x.globalCompositeOperation = 'source-atop'; x.fillStyle = `rgba(6,10,28,${a})`; x.fillRect(0, 0, c.width, c.height); x.restore(); };

    // the far-off skyline behind the road; its left and right edges match so it can slide for ever
    function backdrop(L, rnd) {
      const [c, x] = sheet(1024, 220);
      const wave = (n, a, p) => i => Math.sin(i / 1024 * Math.PI * 2 * n + p) * a;
      const hills = (base, parts, fill) => {
        x.beginPath(); x.moveTo(0, 220);
        for (let i = 0; i <= 1024; i += 8) x.lineTo(i, base + parts.reduce((s, f) => s + f(i), 0));
        x.lineTo(1024, 220); x.closePath(); x.fillStyle = fill; x.fill();
      };
      const blocks = (colour, lo, hi, lit, step) => {
        for (let px = 4; px < 1000;) {
          const w = 26 + rnd() * 40, h = lo + rnd() * (hi - lo);
          if (px + w > 1020) break;
          x.fillStyle = colour; x.fillRect(px, 220 - h, w, h);
          if (lit) for (let wy = 220 - h + 6; wy < 214; wy += step) for (let wx = px + 4; wx < px + w - 5; wx += step) {
            if (rnd() < 0.38) { x.fillStyle = rnd() < 0.8 ? lit : '#9fd2ff'; x.fillRect(wx, wy, 3, 4); }
          }
          px += w + 2 + rnd() * 10;
        }
      };
      // a mountain with a shaded side and a cap of snow, drawn again past each edge so the picture tiles
      const peak = (px, h, hw, rock) => [-1024, 0, 1024].forEach(o => {
        const cx = px + o, top = 220 - h, cap = h * 0.36, k = cap / h;
        shape(x, [[cx - hw, 220], [cx, top], [cx + hw, 220]], rock);
        shape(x, [[cx, top], [cx + hw, 220], [cx + hw * 0.2, 220]], 'rgba(30,50,90,0.2)');
        shape(x, [[cx - hw * k, top + cap], [cx, top], [cx + hw * k, top + cap], [cx + hw * k * 0.45, top + cap * 0.78], [cx + hw * k * 0.1, top + cap * 1.12], [cx - hw * k * 0.4, top + cap * 0.8]], '#ffffff');
      });
      if (L.id === 'easy') {
        hills(132, [wave(2, 26, 0), wave(5, 9, 1)], '#86cf8a');
        hills(168, [wave(3, 17, 2), wave(7, 6, 0.5)], '#58b568');
      } else if (L.id === 'beach') {
        hills(172, [wave(2, 15, 1), wave(5, 6, 0)], '#a9cfe2');
        hills(199, [wave(3, 6, 2), wave(7, 3, 1)], '#bcd3a0');
      } else if (L.id === 'medium') {
        hills(120, [wave(2, 22, 1), wave(4, 8, 0)], '#d99a62');
        for (let px = 6; px < 990;) { // a row of roofs, with a church spire now and then
          const w = 30 + rnd() * 26, h = 30 + rnd() * 34, spire = rnd() < 0.1;
          x.fillStyle = pick2(rnd, ['#8f5b45', '#a8694c', '#7b4f43', '#9c6a55']);
          x.fillRect(px, 220 - h, w, h);
          x.beginPath(); x.moveTo(px - 3, 220 - h); x.lineTo(px + w / 2, 220 - h - (spire ? 46 : 16)); x.lineTo(px + w + 3, 220 - h); x.closePath();
          x.fillStyle = '#6b3f38'; x.fill();
          if (rnd() < 0.7) { x.fillStyle = '#ffe9a8'; x.fillRect(px + w * 0.3, 220 - h + 10, 6, 7); }
          px += w + 4 + rnd() * 8;
        }
        hills(196, [wave(3, 6, 2)], '#6f9a55');
      } else if (L.id === 'snow') {
        [[90, 150, 150], [330, 192, 180], [560, 140, 140], [760, 204, 190], [960, 160, 150]].forEach(([px, h, hw]) => peak(px, h, hw, '#8fa6c2'));
        [[200, 100, 130], [460, 112, 140], [660, 90, 120], [880, 106, 135]].forEach(([px, h, hw]) => peak(px, h, hw, '#aebfd4'));
        hills(198, [wave(3, 7, 1)], '#e9f0f7');
      } else if (L.id === 'hard') {
        blocks('#161b40', 70, 170, null, 9);
        blocks('#0c1026', 40, 120, '#ffd76a', 9);
      } else {
        hills(112, [wave(2, 28, 1), wave(3, 11, 0)], '#66727f');
        blocks('#56626e', 20, 70, null, 9);
        hills(176, [wave(4, 13, 2), wave(6, 5, 1)], '#44525b');
      }
      return c;
    }

    // --- trees and other things that grow ---
    function treeRound(o = {}) {
      const [c, x] = sheet(220, 270);
      const [lo, mid, hi] = o.leaf || ['#2c8a44', '#40a658', '#63c274'];
      x.fillStyle = '#7b5231'; x.fillRect(99, 150, 22, 120);
      x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(112, 150, 9, 120);
      const blobs = [[110, 118, 74], [62, 132, 48], [158, 132, 48], [80, 82, 50], [142, 80, 50], [110, 54, 44]];
      blobs.forEach(([bx, by, br]) => disc(x, bx + 3, by + 7, br, lo));
      blobs.forEach(([bx, by, br]) => disc(x, bx - 3, by - 2, br * 0.88, mid));
      blobs.forEach(([bx, by, br]) => disc(x, bx - br * 0.28, by - br * 0.3, br * 0.42, hi));
      dim(c, x, o.dark);
      return c;
    }
    function pine(o = {}) {
      const [c, x] = sheet(170, 300);
      x.fillStyle = '#6e4a2c'; x.fillRect(77, 240, 16, 60);
      [[252, 80], [198, 68], [148, 56], [102, 44]].forEach(([by, hw], i) => { // [bottom, half width] of each tier
        const top = by - 92 + i * 6;
        shape(x, [[85 - hw, by], [85, top], [85 + hw, by]], '#1f6f43');
        shape(x, [[85 - hw, by], [85, top], [85, by]], '#2f8f55');
        if (o.snow) {
          const m = by - (by - top) * 0.5;
          shape(x, [[85 - hw * 0.5, m], [85, top], [85 + hw * 0.5, m], [85 + hw * 0.22, m - 8], [85, m + 6], [85 - hw * 0.24, m - 7]], '#ffffff');
          shape(x, [[85, top], [85 + hw * 0.5, m], [85 + hw * 0.22, m - 8], [85, m + 6]], 'rgba(120,160,210,0.25)');
        }
      });
      dim(c, x, o.dark);
      return c;
    }
    function palm() {
      const [c, x] = sheet(260, 330);
      for (let i = 0; i <= 14; i++) { // a leaning trunk, ring by ring
        const t = i / 14;
        disc(x, 108 + Math.sin(t * 1.3) * 34, 326 - t * 226, 11 - t * 4, i % 2 ? '#8a6238' : '#a67a45');
      }
      const tx = 108 + Math.sin(1.3) * 34, ty = 100;
      [[-3.4, 84], [-2.9, 104], [-2.3, 112], [-1.55, 96], [-0.75, 112], [-0.15, 104], [0.35, 84]].forEach(([ang, len], i) => {
        x.save(); x.translate(tx, ty); x.rotate(ang);
        x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(len * 0.5, -len * 0.42, len, len * 0.18); x.quadraticCurveTo(len * 0.5, -len * 0.1, 0, 0);
        x.fillStyle = i % 2 ? '#35a455' : '#237f40'; x.fill();
        x.restore();
      });
      disc(x, tx - 7, ty + 9, 7, '#6b4a2a'); disc(x, tx + 6, ty + 11, 7, '#5c3f24');
      return c;
    }
    function bush(o = {}) {
      const [c, x] = sheet(170, 100);
      const [lo, mid, hi] = o.leaf || ['#2c8a44', '#40a658', '#63c274'];
      const blobs = [[50, 66, 34], [88, 52, 40], [124, 68, 32]];
      blobs.forEach(([bx, by, br]) => disc(x, bx + 2, by + 4, br, lo));
      blobs.forEach(([bx, by, br]) => disc(x, bx - 2, by - 1, br * 0.86, mid));
      blobs.forEach(([bx, by, br]) => disc(x, bx - br * 0.3, by - br * 0.3, br * 0.36, hi));
      if (o.snow) blobs.forEach(([bx, by, br]) => { x.beginPath(); x.arc(bx, by, br, Math.PI * 1.08, Math.PI * 1.92); x.closePath(); x.fillStyle = '#ffffff'; x.fill(); });
      dim(c, x, o.dark);
      return c;
    }
    function sunflowers() {
      const [c, x] = sheet(130, 150);
      [[30, 62], [66, 38], [100, 70]].forEach(([fx, fy]) => {
        x.fillStyle = '#3c9a4b'; x.fillRect(fx - 3, fy, 6, 150 - fy);
        x.beginPath(); x.ellipse(fx + 12, fy + 46, 13, 6, -0.5, 0, Math.PI * 2); x.fill();
        for (let i = 0; i < 12; i++) disc(x, fx + Math.cos(i * 0.5236) * 19, fy + Math.sin(i * 0.5236) * 19, 8, '#ffd23f');
        disc(x, fx, fy, 13, '#6b4423');
      });
      return c;
    }
    function duneGrass() {
      const [c, x] = sheet(130, 70);
      x.lineCap = 'round'; x.lineWidth = 4;
      for (let i = 0; i < 16; i++) {
        const bx = 20 + (i * 37) % 90, lean = ((i * 53) % 40 - 20);
        x.strokeStyle = i % 2 ? '#8fae5a' : '#6f964a';
        x.beginPath(); x.moveTo(bx, 70); x.quadraticCurveTo(bx + lean * 0.3, 40, bx + lean, 12 + (i * 7) % 22); x.stroke();
      }
      return c;
    }

    // --- buildings: each has a front, and an end wall on its right so it looks solid (flipped across the road) ---
    function house(rnd, o = {}) {
      const fw = o.fw || 150, wh = o.wh || 100, sd = o.sd || 64, rh = o.rh || 62, lift = sd * 0.16;
      const [c, x] = sheet(fw + sd + 24, wh + rh + 24);
      const x0 = 12, x1 = x0 + fw, yB = c.height - 2, yT = yB - wh;
      const wall = o.wall || pick2(rnd, ['#f3e3c2', '#e8c9a0', '#dfe8ee', '#f0d9d2', '#cfe3c8']);
      const roof = o.snow ? '#f4f8fc' : (o.roof || pick2(rnd, ['#b5533c', '#8e4a3a', '#5d6b7a', '#a8683f']));
      const end = [[x1, yB], [x1 + sd, yB - lift], [x1 + sd, yT - lift * 0.4], [x1 + sd / 2, yT - rh], [x1, yT]];
      shape(x, end, wall); shape(x, end, 'rgba(20,24,50,0.28)');
      x.fillStyle = '#7d4a3a'; x.fillRect(x0 + fw * 0.7, yT - rh - 12, 16, 40); // chimney, behind the roof
      if (o.snow) { x.fillStyle = '#ffffff'; x.fillRect(x0 + fw * 0.7 - 2, yT - rh - 16, 20, 6); }
      x.fillStyle = wall; x.fillRect(x0, yT, fw, wh);
      if (o.logs) { x.fillStyle = 'rgba(0,0,0,0.16)'; for (let ly = yT + 12; ly < yB; ly += 14) x.fillRect(x0, ly, fw, 3); }
      shape(x, [[x0 - 9, yT + 5], [x1 + 3, yT + 5], [x1 + sd / 2 + 2, yT - rh - 2], [x0 + sd / 2 - 9, yT - rh - 2]], roof);
      x.fillStyle = o.snow ? 'rgba(120,160,210,0.3)' : 'rgba(0,0,0,0.2)'; x.fillRect(x0 - 9, yT, fw + 12, 5);
      x.fillStyle = o.door || pick2(rnd, ['#8f2a22', '#2c5d8f', '#3f7a4a', '#6b4423']);
      x.fillRect(x0 + fw * 0.42, yB - wh * 0.6, fw * 0.17, wh * 0.6);
      disc(x, x0 + fw * 0.56, yB - wh * 0.3, 2.5, '#ffd23f');
      dim(c, x, o.dark);
      const glass = o.lit ? '#ffd97a' : '#bfe3ff';
      const win = (wx, wy, ww, wt) => {
        x.fillStyle = '#ffffff'; x.fillRect(wx - 3, wy - 3, ww + 6, wt + 6);
        x.fillStyle = glass; x.fillRect(wx, wy, ww, wt);
        x.fillStyle = 'rgba(255,255,255,0.85)'; x.fillRect(wx + ww / 2 - 1.5, wy, 3, wt); x.fillRect(wx, wy + wt / 2 - 1.5, ww, 3);
      };
      win(x0 + fw * 0.1, yT + wh * 0.22, fw * 0.22, wh * 0.36);
      win(x0 + fw * 0.68, yT + wh * 0.22, fw * 0.22, wh * 0.36);
      x.save(); x.transform(1, -lift / sd, 0, 1, x1, 0); // a window on the end wall, leaning with it
      x.fillStyle = '#e9edf2'; x.fillRect(sd * 0.3 - 3, yT + wh * 0.22 - 3, sd * 0.4 + 6, wh * 0.36 + 6);
      x.fillStyle = o.lit ? '#e8bf62' : '#8fb9d8'; x.fillRect(sd * 0.3, yT + wh * 0.22, sd * 0.4, wh * 0.36);
      x.restore();
      return c;
    }
    // a barn or a beach hut: the pointed end faces the road and the long side runs back
    function barn(o = {}) {
      const fw = o.fw || 150, wh = o.wh || 96, rh = o.rh || 58, sd = o.sd || 90, lift = sd * 0.16;
      const [c, x] = sheet(fw + sd + 22, wh + rh + 20);
      const x0 = 10, x1 = x0 + fw, yB = c.height - 2, yT = yB - wh, ax = x0 + fw / 2, ay = yT - rh;
      const wall = o.wall || '#b83a2e', roof = o.roof || '#6b7480';
      const side = [[x1, yB], [x1 + sd, yB - lift], [x1 + sd, yT - lift * 0.4], [x1, yT]];
      shape(x, side, wall); shape(x, side, 'rgba(20,24,50,0.3)');
      shape(x, [[x1 + 2, yT + 2], [x1 + sd + 2, yT - lift * 0.4 + 2], [ax + sd, ay + 3], [ax, ay]], roof);
      const front = [[x0, yB], [x1, yB], [x1, yT], [ax, ay], [x0, yT]];
      shape(x, front, wall);
      if (o.stripes) { // beach-hut stripes
        x.save(); x.beginPath(); front.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.closePath(); x.clip();
        x.fillStyle = '#ffffff'; for (let sx = x0 + fw / 8; sx < x1; sx += fw / 4) x.fillRect(sx, 0, fw / 8, c.height);
        x.restore();
      }
      x.strokeStyle = '#ffffff'; x.lineWidth = 5; x.lineJoin = 'round';
      x.beginPath(); x.moveTo(x0 - 3, yT + 2); x.lineTo(ax, ay - 2); x.lineTo(x1 + 3, yT + 2); x.stroke();
      const dw = fw * (o.stripes ? 0.34 : 0.44), dh = wh * 0.74, dx = ax - dw / 2, dy = yB - dh;
      x.fillStyle = o.door || '#8f2a22'; x.fillRect(dx, dy, dw, dh);
      x.strokeRect(dx, dy, dw, dh);
      if (!o.stripes) { x.beginPath(); x.moveTo(dx, dy); x.lineTo(dx + dw, dy + dh); x.moveTo(dx + dw, dy); x.lineTo(dx, dy + dh); x.stroke(); }
      disc(x, ax, yT - rh * 0.38, 9, '#ffffff');
      return c;
    }
    // a shop with an awning and a sign
    function shop(rnd, o = {}) {
      const fw = o.fw || 170, wh = o.wh || 124, sd = 60, lift = sd * 0.16, drop = sd * 0.05;
      const [c, x] = sheet(fw + sd + 22, wh + 14);
      const x0 = 10, x1 = x0 + fw, yB = c.height - 2, yT = yB - wh;
      const wall = o.wall || pick2(rnd, ['#f1e2c6', '#e3d4e8', '#d6e6ef', '#f2d7c4']);
      const awn = o.awn || pick2(rnd, ['#e0262b', '#1f6fff', '#2e9e5b', '#f08c1e']);
      const side = [[x1, yB], [x1 + sd, yB - lift], [x1 + sd, yT + drop], [x1, yT]];
      shape(x, side, wall); shape(x, side, 'rgba(20,24,50,0.3)');
      x.fillStyle = wall; x.fillRect(x0, yT, fw, wh);
      x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(x0, yT, fw, 7);
      x.fillStyle = '#ffffff'; x.fillRect(x0 + fw * 0.1, yT + wh * 0.1, fw * 0.8, wh * 0.18);
      x.fillStyle = awn; x.font = `900 ${Math.round(wh * 0.14)}px system-ui, -apple-system, "Segoe UI", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(o.sign || 'SHOP', x0 + fw / 2, yT + wh * 0.2);
      for (let i = 0; i < 8; i++) { // awning
        const ax = x0 + 4 + i * (fw - 8) / 8, aw = (fw - 8) / 8;
        x.fillStyle = i % 2 ? '#ffffff' : awn; x.fillRect(ax, yT + wh * 0.33, aw, wh * 0.13);
        disc(x, ax + aw / 2, yT + wh * 0.46, aw / 2, i % 2 ? '#ffffff' : awn);
      }
      x.fillStyle = pick2(rnd, ['#4a5568', '#8f2a22', '#2c5d8f']); x.fillRect(x0 + fw * 0.7, yB - wh * 0.44, fw * 0.2, wh * 0.44);
      dim(c, x, o.dark);
      x.fillStyle = '#ffffff'; x.fillRect(x0 + fw * 0.08 - 3, yB - wh * 0.42 - 3, fw * 0.54 + 6, wh * 0.32 + 6);
      x.fillStyle = o.lit ? '#ffd97a' : '#bfe3ff'; x.fillRect(x0 + fw * 0.08, yB - wh * 0.42, fw * 0.54, wh * 0.32);
      x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(x0 + fw * 0.08, yB - wh * 0.42, fw * 0.12, wh * 0.32);
      return c;
    }
    // a tall block: flats, offices, a hospital, or a city tower at night
    function block(rnd, o = {}) {
      const fw = o.fw || 124, h = o.h || 300, sd = o.sd || 54, lift = sd * 0.16, drop = sd * 0.06;
      const [c, x] = sheet(fw + sd + 12, h + 18);
      const x0 = 4, x1 = x0 + fw, yB = c.height, yT = yB - h;
      const wall = o.wall || pick2(rnd, ['#d9cdbb', '#c9d3dc', '#e3c9b4', '#cfd8c4']);
      const side = [[x1, yB], [x1 + sd, yB - lift], [x1 + sd, yT + drop], [x1, yT]];
      shape(x, side, wall); shape(x, side, o.night ? 'rgba(0,0,0,0.32)' : 'rgba(20,24,50,0.3)');
      x.fillStyle = wall; x.fillRect(x0, yT, fw, h);
      x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(x0, yT, fw, 8);
      if (o.night) { x.fillStyle = '#0a0e22'; x.fillRect(x0 + fw * 0.4, yT - 16, 5, 16); }
      dim(c, x, o.dark);
      const lit = o.lit === undefined ? 0 : o.lit, dull = o.night ? '#242c52' : '#9fc3df';
      const glass = () => (rnd() < lit ? (rnd() < 0.8 ? '#ffd76a' : '#9fd2ff') : dull);
      const top = yT + 20, bottom = yB - (o.night ? 22 : 46);
      for (let wy = top; wy < bottom - 14; wy += 26) {
        for (let wx = x0 + 12; wx < x1 - 16; wx += 24) { x.fillStyle = glass(); x.fillRect(wx, wy, 14, 16); }
        // the same floor seen along the end wall, which leans back
        const t = (yB - wy) / h, slope = (-lift + (lift + drop) * t) / sd, slope2 = (-lift + (lift + drop) * (t - 16 / h)) / sd;
        for (let a = 0.16; a < 0.8; a += 0.4) {
          const xa = sd * a, xb = sd * (a + 0.26);
          shape(x, [[x1 + xa, wy + slope * xa], [x1 + xb, wy + slope * xb], [x1 + xb, wy + 16 + slope2 * xb], [x1 + xa, wy + 16 + slope2 * xa]], glass());
          shape(x, [[x1 + xa, wy + slope * xa], [x1 + xb, wy + slope * xb], [x1 + xb, wy + 16 + slope2 * xb], [x1 + xa, wy + 16 + slope2 * xa]], 'rgba(10,14,40,0.3)');
        }
      }
      if (!o.night) { x.fillStyle = '#4a5568'; x.fillRect(x0 + fw * 0.38, yB - 38, fw * 0.24, 38); }
      if (o.cross) { // a hospital
        x.fillStyle = '#ffffff'; x.fillRect(x0 + fw / 2 - 24, yT + 12, 48, 48);
        x.fillStyle = '#e0262b'; x.fillRect(x0 + fw / 2 - 7, yT + 18, 14, 36); x.fillRect(x0 + fw / 2 - 18, yT + 29, 36, 14);
      }
      return c;
    }
    function silo() {
      const [c, x] = sheet(96, 270);
      const body = x.createLinearGradient(14, 0, 82, 0);
      body.addColorStop(0, '#e6ebf0'); body.addColorStop(0.45, '#cfd6de'); body.addColorStop(1, '#8e99a6');
      x.fillStyle = body; x.fillRect(14, 50, 68, 220);
      x.beginPath(); x.ellipse(48, 50, 34, 40, 0, Math.PI, 0); x.fill();
      x.fillStyle = 'rgba(0,0,0,0.14)'; for (let by = 84; by < 262; by += 36) x.fillRect(14, by, 68, 4);
      return c;
    }
    function bale() {
      const [c, x] = sheet(120, 100);
      disc(x, 60, 54, 44, '#c99a36'); disc(x, 58, 52, 41, '#e2b84e');
      x.strokeStyle = 'rgba(150,104,30,0.55)'; x.lineWidth = 3;
      [30, 19, 9].forEach(rr => { x.beginPath(); x.arc(58, 52, rr, 0.4, Math.PI * 1.8); x.stroke(); });
      return c;
    }
    function snowman() {
      const [c, x] = sheet(120, 176);
      disc(x, 60, 134, 40, '#dfe8f2'); disc(x, 57, 131, 38, '#ffffff');
      disc(x, 60, 80, 28, '#dfe8f2'); disc(x, 58, 78, 26, '#ffffff');
      disc(x, 60, 42, 19, '#dfe8f2'); disc(x, 58, 40, 18, '#ffffff');
      x.fillStyle = '#e0262b'; x.fillRect(38, 56, 44, 8); x.fillRect(72, 60, 9, 24);
      x.fillStyle = '#20242c'; x.fillRect(42, 20, 36, 5); x.fillRect(48, 2, 24, 20);
      disc(x, 52, 37, 2.6, '#20242c'); disc(x, 65, 37, 2.6, '#20242c'); disc(x, 58, 76, 2.6, '#20242c'); disc(x, 58, 90, 2.6, '#20242c');
      shape(x, [[58, 42], [58, 48], [76, 46]], '#f08c1e');
      return c;
    }
    function rock() {
      const [c, x] = sheet(190, 110);
      shape(x, [[8, 110], [30, 52], [74, 18], [120, 30], [164, 64], [184, 110]], '#7f8b9a');
      shape(x, [[120, 30], [164, 64], [184, 110], [112, 110]], 'rgba(20,30,60,0.22)');
      shape(x, [[30, 52], [74, 18], [120, 30], [140, 46], [112, 56], [86, 44], [60, 62]], '#ffffff');
      return c;
    }
    function parasol(rnd) {
      const [c, x] = sheet(176, 170);
      const col = pick2(rnd, ['#e0262b', '#1f6fff', '#f08c1e', '#2e9e5b']);
      x.fillStyle = '#d7dde6'; x.fillRect(86, 70, 5, 100);
      for (let i = 0; i < 6; i++) { // six wedges of canopy
        x.beginPath(); x.moveTo(88, 84); x.arc(88, 84, 80, Math.PI + i * Math.PI / 6, Math.PI + (i + 1) * Math.PI / 6); x.closePath();
        x.fillStyle = i % 2 ? '#ffffff' : col; x.fill();
      }
      x.fillStyle = pick2(rnd, ['#ffd23f', '#7fd4c1', '#ff8fa3']); x.fillRect(18, 156, 62, 12); // a towel
      return c;
    }
    function lighthouse() {
      const [c, x] = sheet(130, 390);
      const body = [[34, 390], [50, 96], [80, 96], [96, 390]];
      shape(x, body, '#ffffff');
      x.save(); x.beginPath(); body.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.closePath(); x.clip();
      x.fillStyle = '#e0262b'; [130, 230, 330].forEach(by => x.fillRect(0, by, 130, 50));
      x.fillStyle = 'rgba(20,24,50,0.22)'; x.fillRect(65, 0, 65, 390);
      x.restore();
      x.fillStyle = '#39424f'; x.fillRect(40, 86, 50, 10);
      x.fillStyle = '#ffe58a'; x.fillRect(50, 52, 30, 34);
      x.fillStyle = '#39424f'; x.fillRect(63, 52, 4, 34);
      shape(x, [[44, 52], [65, 22], [86, 52]], '#e0262b');
      return c;
    }
    function sailboat(rnd) {
      const [c, x] = sheet(150, 150);
      shape(x, [[20, 120], [130, 120], [112, 146], [38, 146]], pick2(rnd, ['#e0262b', '#1f4e8c', '#ffffff']));
      x.fillStyle = '#6b4423'; x.fillRect(72, 14, 4, 108);
      shape(x, [[78, 16], [78, 112], [134, 112]], '#ffffff');
      shape(x, [[70, 30], [70, 112], [26, 112]], pick2(rnd, ['#ffd23f', '#ff8fa3', '#ffffff']));
      return c;
    }
    function cloud(tint) {
      const [c, x] = sheet(260, 112);
      [[46, 82, 24], [80, 68, 36], [128, 52, 46], [178, 66, 38], [214, 82, 24]].forEach(([cx, cy, cr]) => disc(x, cx, cy, cr, tint));
      x.fillStyle = tint; x.fillRect(46, 80, 168, 26);
      return c;
    }
    // a street lamp whose arm reaches left, toward the road (it is flipped for the other side)
    function lamp() {
      const [c, x] = sheet(100, 260);
      const glow = x.createRadialGradient(26, 30, 2, 26, 30, 26);
      glow.addColorStop(0, 'rgba(255,236,170,0.95)'); glow.addColorStop(1, 'rgba(255,236,170,0)');
      x.fillStyle = glow; x.fillRect(0, 4, 52, 52);
      x.fillStyle = '#8b94a3'; x.fillRect(76, 22, 6, 238); x.fillRect(22, 22, 58, 5);
      x.fillStyle = '#fff3c4'; x.fillRect(16, 24, 22, 8);
      return c;
    }
    function sign(text) {
      const [c, x] = sheet(240, 210);
      x.fillStyle = '#8b94a3'; x.fillRect(40, 90, 8, 120); x.fillRect(192, 90, 8, 120);
      x.fillStyle = '#f7f9fc'; x.beginPath(); x.roundRect ? x.roundRect(4, 4, 232, 110, 12) : x.rect(4, 4, 232, 110); x.fill();
      x.fillStyle = '#1f7a4d'; x.beginPath(); x.roundRect ? x.roundRect(10, 10, 220, 98, 8) : x.rect(10, 10, 220, 98); x.fill();
      x.fillStyle = '#f7f9fc'; x.font = '900 34px system-ui, -apple-system, "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(text, 120, 60);
      return c;
    }

    // Everything beside the road for one level, in rows. A row is a list of pictures placed every `gap` of road,
    // `off` lanes out from the tarmac plus up to `spread` more; both = one each side; side = one side only.
    // solid pictures have an end wall, so they are flipped across the road to keep it facing us.
    function art(L) {
      if (L.art) return L.art;
      const rnd = seeded(LEVELS.indexOf(L) * 7919 + 17);
      const it = (img, h, o) => ({ img, h, w: h * img.width / img.height, ...o });
      const solid = { solid: true };
      const A = { back: backdrop(L, rnd), rows: [], lamp: L.lamps ? lamp() : null, cloud: L.clouds ? cloud(L.clouds) : null };
      A.dots = Array.from({ length: 46 }, () => [rnd(), rnd() * 0.8, 0.6 + rnd() * 1.1]); // stars in the night sky
      if (L.id === 'easy') {
        const trees = [it(treeRound(), 2.8), it(treeRound({ leaf: ['#3b8f3a', '#55ad4a', '#80c96a'] }), 2.3), it(pine(), 3), it(bush(), 0.8)];
        A.rows = [
          { gap: 0.2, off: 0.5, spread: 2.2, items: trees.concat([it(barn(), 3, solid), it(silo(), 3.3), it(bale(), 0.9), it(bale(), 0.8), it(sunflowers(), 1.2),
            it(house(rnd, { wall: '#f3e3c2', roof: '#b5533c' }), 2.6, solid), it(treeRound(), 2.5)]) },
          { gap: 0.23, off: 4.8, spread: 5, salt: 71, items: trees },
        ];
      } else if (L.id === 'beach') {
        const huts = [['#e0262b', '#8f2a22'], ['#1f9bd6', '#1f4e8c'], ['#f6b21b', '#a8683f']].map(([wall, door]) =>
          it(barn({ fw: 96, wh: 96, rh: 40, sd: 50, wall, door, roof: '#f4f6f8', stripes: true }), 1.9, solid));
        const palms = [it(palm(), 3.4), it(palm(), 2.8)];
        A.rows = [
          { gap: 0.2, off: 0.5, spread: 2, side: 1, items: palms.concat(huts, [it(parasol(rnd), 1.3), it(duneGrass(), 0.6), it(bush({ leaf: ['#5f9a4a', '#7fb35c', '#a3cf7c'] }), 0.8), it(palm(), 3.1)]) },
          { gap: 0.24, off: 0.4, spread: 1.1, side: -1, salt: 31, items: [it(parasol(rnd), 1.3), it(parasol(rnd), 1.2), it(duneGrass(), 0.6), it(palm(), 2.6), it(duneGrass(), 0.5)] },
          { gap: 0.7, off: 6, spread: 9, side: -1, salt: 57, items: [it(sailboat(rnd), 1.8), it(sailboat(rnd), 1.5)] },
          { gap: 0.9, off: 5.5, spread: 3, side: 1, salt: 13, items: [it(lighthouse(), 8), it(palm(), 3.6), it(palm(), 3.2)] },
          { gap: 0.26, off: 4.6, spread: 5, side: 1, salt: 71, items: palms.concat([it(duneGrass(), 0.7)]) },
        ];
      } else if (L.id === 'medium') {
        const d = 0.1, lit = true;
        const trees = [it(treeRound({ dark: d }), 2.5), it(treeRound({ leaf: ['#3b7f3a', '#58a04a', '#86bd66'], dark: d }), 2.1)];
        A.rows = [
          { gap: 0.3, off: 0.5, spread: 0.5, both: true, items: [
            it(house(rnd, { dark: d, lit }), 2.6, solid), it(house(rnd, { dark: d, lit }), 2.6, solid), it(house(rnd, { dark: d, lit, fw: 170, wh: 112 }), 2.9, solid),
            it(shop(rnd, { dark: d, lit, sign: 'BAKERY' }), 2.5, solid), it(shop(rnd, { dark: d, lit, sign: 'TOYS' }), 2.5, solid), it(shop(rnd, { dark: d, lit, sign: 'CAFE' }), 2.5, solid),
            it(block(rnd, { dark: d, lit: 0.5, h: 250, cross: true, wall: '#eef2f5' }), 4.4, solid), it(block(rnd, { dark: d, lit: 0.5, h: 230 }), 4), trees[0], trees[1]] },
          { gap: 0.28, off: 5.6, spread: 4, salt: 71, items: trees.concat([it(block(rnd, { dark: d, lit: 0.5, h: 280 }), 5, solid)]) },
        ];
      } else if (L.id === 'snow') {
        const pines = [it(pine({ snow: true }), 3.2), it(pine({ snow: true }), 2.6), it(pine({ snow: true }), 3.8)];
        A.rows = [
          { gap: 0.15, off: 0.5, spread: 2.2, items: pines.concat([it(house(rnd, { snow: true, logs: true, lit: true, wall: '#8a5a3a', door: '#5c3a22' }), 2.6, solid),
            it(rock(), 1.2), it(snowman(), 1.3), it(bush({ snow: true }), 0.8), pines[0], pines[1]]) },
          { gap: 0.13, off: 4.6, spread: 6, salt: 71, items: pines },
        ];
      } else if (L.id === 'hard') {
        const walls = ['#131a36', '#1a1f44', '#0f1530', '#1d1838', '#16203c'];
        const towers = [320, 420, 360, 480, 300, 440].map((h, i) => it(block(rnd, { night: true, lit: 0.45, h, wall: walls[i % walls.length], fw: 120 + (i % 3) * 16 }), h / 54, solid));
        A.rows = [
          { gap: 0.22, off: 0.9, spread: 0.5, both: true, items: towers.concat([it(treeRound({ dark: 0.55 }), 2.2)]) },
          { gap: 0.3, off: 5, spread: 3, both: true, salt: 71, items: towers },
        ];
      } else {
        const d = 0.42;
        const trees = [it(pine({ dark: d }), 3.1), it(pine({ dark: d }), 2.6), it(treeRound({ dark: d }), 2.7), it(pine({ dark: d }), 3.3), it(bush({ dark: d }), 0.8)];
        A.rows = [
          { gap: 0.16, off: 0.7, spread: 2.4, items: trees.concat([it(sign('HOSPITAL ↑'), 2.6), it(treeRound({ dark: d }), 2.3), it(sign('EXIT ➜'), 2.6)]) },
          { gap: 0.2, off: 4.8, spread: 5, salt: 71, items: trees.slice(0, 4) },
        ];
      }
      return (L.art = A);
    }

    // ----- the level map: the six stops along a road, painted with the same scenery as the drive -----
    // where each stop sits, as shares of the map's width and height
    const STOPS = { easy: [0.12, 0.76], beach: [0.25, 0.36], medium: [0.4, 0.68], snow: [0.58, 0.28], hard: [0.66, 0.78], real: [0.87, 0.62] };
    // the roads between them, and how far each one bows to the side
    const ROADS = [['easy', 'medium', -0.1], ['medium', 'hard', 0.08], ['hard', 'real', -0.06], ['easy', 'beach', 0.06], ['medium', 'snow', -0.06]];
    // scenery on the map: [picture, x, y of its foot, height in px, flags: w = only on a wide map, f = floats (no shadow)]
    const MAP_BITS = [
      ['boat', 0.09, 0.14, 24, 'f'], ['palm', 0.05, 0.56, 44], ['sol', 0.12, 0.33, 18], ['light', 0.36, 0.17, 46], ['sol2', 0.37, 0.31, 18],
      ['spine', 0.47, 0.25, 34], ['spine', 0.7, 0.26, 38], ['cabin', 0.76, 0.44, 30], ['spine', 0.8, 0.3, 30, 'w'],
      ['house', 0.33, 0.6, 34], ['tree', 0.54, 0.6, 36], ['shop', 0.52, 0.95, 32, 'w'],
      ['tree', 0.04, 0.72, 38, 'w'], ['barn', 0.24, 0.97, 34], ['tree2', 0.36, 0.99, 34], ['sun', 0.45, 0.99, 20], ['sun', 0.17, 0.6, 18, 'w'],
      ['t1', 0.82, 0.99, 62], ['t2', 0.9, 0.99, 50], ['t1', 0.96, 0.99, 44], ['t2', 0.57, 0.99, 40, 'w'],
      ['dpine', 0.93, 0.5, 38], ['dpine', 0.8, 0.5, 32],
    ];
    let mapArt = null;
    const mapWatch = window.ResizeObserver ? new ResizeObserver(() => paintMap()) : null;
    function paintMap() {
      const el = $('#drive-map'), cv = el && el.querySelector('canvas');
      if (!cv) return;
      const w = el.clientWidth, h = el.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (!w || !h) return;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      const m = cv.getContext('2d'), rnd = seeded(4242), u = clamp(h / 340, 0.9, 1.2);
      m.setTransform(dpr, 0, 0, dpr, 0, 0);
      const A = mapArt || (mapArt = {
        tree: treeRound(), tree2: treeRound({ leaf: ['#3b8f3a', '#55ad4a', '#80c96a'] }), barn: barn(), sun: sunflowers(),
        palm: palm(), sol: parasol(rnd), sol2: parasol(rnd), boat: sailboat(rnd), light: lighthouse(),
        spine: pine({ snow: true }), cabin: house(rnd, { snow: true, logs: true, lit: true, wall: '#8a5a3a', door: '#5c3a22' }),
        house: house(rnd, { wall: '#f3e3c2', roof: '#b5533c' }), shop: shop(rnd, { sign: 'TOYS' }),
        t1: block(rnd, { night: true, lit: 0.45, h: 320, wall: '#131a36', fw: 120 }), t2: block(rnd, { night: true, lit: 0.45, h: 420, wall: '#1a1f44', fw: 136 }),
        dpine: pine({ dark: 0.42 }), cloud: cloud('#6a7686'),
      });
      const blob = (cx, cy, rx, ry, fill, soft = 0) => {
        m.save(); m.shadowColor = fill; m.shadowBlur = soft;
        m.beginPath(); m.ellipse(cx * w, cy * h, rx * w, ry * h, 0, 0, Math.PI * 2); m.fillStyle = fill; m.fill(); m.restore();
      };
      // meadow
      const land = m.createLinearGradient(0, 0, 0, h);
      land.addColorStop(0, '#9bd684'); land.addColorStop(1, '#6fbf63');
      m.fillStyle = land; m.fillRect(0, 0, w, h);
      for (let i = 0; i < 14; i++) blob(rnd(), rnd(), 0.04 + rnd() * 0.06, 0.03 + rnd() * 0.04, 'rgba(255,255,255,0.07)');
      // the seaside, top left
      blob(0, 0, 0.44, 0.6, '#f1dfa6', 6); blob(0, 0, 0.275, 0.3, '#ffffff'); blob(0, 0, 0.26, 0.28, '#3fa9e8'); blob(0, 0, 0.16, 0.17, '#2c90dc');
      m.strokeStyle = 'rgba(255,255,255,0.7)'; m.lineWidth = 2; m.lineCap = 'round';
      [[0.05, 0.07], [0.15, 0.05], [0.04, 0.2], [0.17, 0.17]].forEach(([x, y]) => { m.beginPath(); m.arc(x * w, y * h, 7, Math.PI * 1.15, Math.PI * 1.85); m.stroke(); });
      // the snowy mountains, top middle
      blob(0.63, 0.12, 0.22, 0.42, '#f4f8fc', 16);
      [[0.52, 0.2, 0.15], [0.72, 0.19, 0.13], [0.62, 0.21, 0.2]].forEach(([cx, by, ph]) => {
        const x = cx * w, y = by * h, p = ph * h, b = p * 0.95;
        const tri = (pts, fill) => { m.beginPath(); pts.forEach(([px, py], i) => (i ? m.lineTo(px, py) : m.moveTo(px, py))); m.closePath(); m.fillStyle = fill; m.fill(); };
        tri([[x - b, y], [x, y - p], [x + b, y]], '#9db0c8'); tri([[x, y - p], [x + b, y], [x + b * 0.15, y]], '#8399b5');
        tri([[x - b * 0.36, y - p * 0.64], [x, y - p], [x + b * 0.36, y - p * 0.64], [x + b * 0.14, y - p * 0.56], [x, y - p * 0.66], [x - b * 0.16, y - p * 0.55]], '#ffffff');
      });
      // the city at night and the rainy motorway, on the right
      blob(0.82, 0.97, 0.24, 0.17, '#3a3f66', 18); blob(0.9, 0.46, 0.12, 0.26, '#8f9bab', 18);
      // roads: bright where he can drive, pale where the next stop is still locked
      const pt = id => [STOPS[id][0] * w, STOPS[id][1] * h];
      const lane = (a, b, bow, open) => {
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        const cx = (a[0] + b[0]) / 2 - dy / len * bow * h, cy = (a[1] + b[1]) / 2 + dx / len * bow * h;
        const stroke = (width, colour, dash) => {
          m.beginPath(); m.moveTo(a[0], a[1]); m.quadraticCurveTo(cx, cy, b[0], b[1]);
          m.lineWidth = width; m.strokeStyle = colour; m.setLineDash(dash || []); m.stroke();
        };
        stroke(18, 'rgba(0,0,0,0.16)'); stroke(14, open ? '#f4f6f8' : '#dfe4ea'); stroke(10, open ? '#4a5059' : '#9aa3ad');
        stroke(2, open ? '#ffd23f' : 'rgba(255,255,255,0.75)', [6, 7]);
        m.setLineDash([]);
      };
      lane([-0.05 * w, 0.97 * h], pt('easy'), 0.04, true);
      ROADS.forEach(([from, to, bow]) => lane(pt(from), pt(to), bow, unlocked(LEVELS.indexOf(byLevel[to]))));
      // scenery, nearest last
      MAP_BITS.filter(b => w > 560 || !(b[4] || '').includes('w')).sort((a, b) => a[2] - b[2]).forEach(([key, x, y, px, flags]) => {
        const img = A[key], dh = px * u, dw = dh * img.width / img.height;
        if (!(flags || '').includes('f')) { m.beginPath(); m.ellipse(x * w, y * h - 1, dw * 0.42, Math.max(2, dh * 0.07), 0, 0, Math.PI * 2); m.fillStyle = 'rgba(0,0,0,0.16)'; m.fill(); }
        m.drawImage(img, x * w - dw / 2, y * h - dh, dw, dh);
      });
      // a rain cloud over the motorway
      const cw = 84 * u, ch = cw * A.cloud.height / A.cloud.width, cx = 0.9 * w, cy = 0.1 * h;
      m.strokeStyle = 'rgba(214,232,255,0.8)'; m.lineWidth = 2;
      for (let i = 0; i < 7; i++) { const rx = cx - cw * 0.36 + i * cw * 0.12, ry = cy + ch * 0.9 + (i % 3) * 7; m.beginPath(); m.moveTo(rx, ry); m.lineTo(rx - 4, ry + 11); m.stroke(); }
      m.drawImage(A.cloud, cx - cw / 2, cy, cw, ch);
    }
    // marks the picked stop on the map and drives the little vehicle over to it
    function showLevel() {
      const el = $('#drive-map'), L = current();
      if (!el) return;
      el.querySelectorAll('.map-stop').forEach(b => b.classList.toggle('on', b.dataset.dl === L.id));
      const car = el.querySelector('.map-car'), [x, y] = STOPS[L.id];
      car.style.left = x * 100 + '%'; car.style.top = y * 100 + '%';
      $('#drive-tip').innerHTML = `${L.icon} <b>${L.place}:</b> ${L.tip}`;
      $('#drive-go').textContent = `🏁 Go! · ${L.icon} ${L.name}`;
    }

    // ----- star rewards: extras for the vehicle, opened by the stars collected over every drive -----
    const REWARDS = [
      { id: 'sparkle', icon: '✨', name: 'Sparkle trail', at: 10 },
      { id: 'flag', icon: '🚩', name: 'Roof flag', at: 25 },
      { id: 'balloons', icon: '🎈', name: 'Balloons', at: 45 },
      { id: 'rainbow', icon: '🌈', name: 'Rainbow trail', at: 70 },
      { id: 'disco', icon: '🎉', name: 'Party lights', at: 100 },
      { id: 'crown', icon: '👑', name: 'Gold crown', at: 140 },
    ];
    const byReward = Object.fromEntries(REWARDS.map(x => [x.id, x]));
    const RAINBOW = ['255,77,77', '255,159,28', '255,210,63', '76,201,112', '61,155,240', '155,93,229'];
    const earned = x => state.driveStars >= x.at;
    // a reward is worn as soon as it is earned, until he taps it off
    const wearing = id => earned(byReward[id]) && !state.driveOff.includes(id);
    const worn = () => Object.fromEntries(REWARDS.map(x => [x.id, wearing(x.id)]));
    const nextReward = () => REWARDS.find(x => !earned(x));
    // a bright colour for a place on the colour wheel, as #rrggbb
    const hue = h => {
      const f = n => { const k = (n + (((h % 360) + 360) % 360) / 60) % 6; return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); };
      return '#' + f(5) + f(3) + f(1);
    };
    // the vehicle on the setup screen, wearing its rewards
    function preview(v) {
      const on = worn();
      return `<div class="drive-preview lights-on k-${v.kind}${on.disco ? ' party' : ''}" id="drive-preview">${on.rainbow ? '<i class="px px-rainbow"></i>' : ''}${vehicleSVG(v.kind, v.livery)}${
        ['sparkle', 'flag', 'balloons', 'crown'].filter(id => on[id]).map(id => `<span class="px px-${id}">${byReward[id].icon}</span>`).join('')}</div>`;
    }
    // the shelf of rewards: tap one he has earned to put it on or take it off
    function shelf() {
      const have = state.driveStars, next = nextReward(), i = REWARDS.indexOf(next), from = i > 0 ? REWARDS[i - 1].at : 0;
      const share = next ? (have - from) / (next.at - from) : 1;
      return `<div class="drive-rewards" id="drive-rewards">
        <p class="rw-head">⭐ <b>${have}</b> star${have === 1 ? '' : 's'} collected · ${next ? `${next.at - have} more for ${next.icon} ${next.name}` : 'you have every reward! 🎉'}</p>
        <div class="rw-bar"><i style="width:${Math.round(clamp(share, 0, 1) * 100)}%"></i></div>
        <div class="rw-row">${REWARDS.map(x => earned(x)
          ? `<button class="rw got${wearing(x.id) ? ' on' : ''}" data-rw="${x.id}" aria-pressed="${wearing(x.id)}" aria-label="${x.name}"><span>${x.icon}</span><small>${x.name}</small></button>`
          : `<button class="rw locked" data-rw="${x.id}" aria-label="${x.name}, locked until ${x.at} stars"><span>${x.icon}</span><small>${x.at} ⭐</small></button>`).join('')}</div></div>`;
    }
    function reward(id) {
      const x = byReward[id];
      if (!x) return;
      if (!earned(x)) return toast(`🔒 Collect ${x.at - state.driveStars} more ⭐ to get the ${x.name.toLowerCase()}!`);
      const at = state.driveOff.indexOf(id);
      if (at < 0) state.driveOff.push(id); else state.driveOff.splice(at, 1);
      save();
      $('#drive-rewards').outerHTML = shelf();
      $('#drive-preview').outerHTML = preview(chosen());
    }

    // ----- drawing: a road seen from behind our vehicle -----
    function box(x, y, w, h, rad, fill) {
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y, w, h, Math.max(0, Math.min(rad, w / 2, h / 2))); else g.rect(x, y, w, h);
      g.fillStyle = fill; g.fill();
    }
    function oval(x, y, rx, ry, fill) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); }
    function poly(points, fill) {
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath(); g.fillStyle = fill; g.fill();
    }
    // an emoji stamp, centred on x, y
    function stamp(ch, x, y, px) { g.drawImage(glyph(ch), x - px / 2, y - px / 2, px, px); }
    // a picture standing on the ground at x, y (its foot), h pixels tall
    function stand(img, x, y, h, flip) {
      const w = h * img.width / img.height;
      if (x + w / 2 < 0 || x - w / 2 > W) return;
      if (flip) { g.save(); g.translate(x, 0); g.scale(-1, 1); g.drawImage(img, -w / 2, y - h, w, h); g.restore(); }
      else g.drawImage(img, x - w / 2, y - h, w, h);
    }
    function glowDot(x, y, rad, rgb, alpha) {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(${rgb},${alpha})`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // a car seen from behind: x is its middle, gy the ground under it, s the width of a lane there
    function carBack(x, gy, s, e, L) {
      const w = 0.8 * s, h = 0.6 * s, night = L.dark >= 0.3;
      oval(x, gy, w * 0.58, s * 0.07, 'rgba(0,0,0,0.3)');
      if (L.rain) { // tail lights shining on the wet road
        const wet = g.createLinearGradient(0, gy, 0, gy + h * 0.9);
        wet.addColorStop(0, 'rgba(255,60,50,0.3)'); wet.addColorStop(1, 'rgba(255,60,50,0)');
        g.fillStyle = wet; g.fillRect(x - w * 0.47, gy, w * 0.17, h * 0.9); g.fillRect(x + w * 0.3, gy, w * 0.17, h * 0.9);
      }
      box(x - w * 0.47, gy - h * 0.24, w * 0.17, h * 0.24, 2, '#14171c');
      box(x + w * 0.3, gy - h * 0.24, w * 0.17, h * 0.24, 2, '#14171c');
      const roof = [[x - w * 0.42, gy - h * 0.58], [x - w * 0.31, gy - h], [x + w * 0.31, gy - h], [x + w * 0.42, gy - h * 0.58]];
      poly(roof, e.colour); poly(roof, 'rgba(0,0,0,0.16)');
      poly([[x - w * 0.35, gy - h * 0.6], [x - w * 0.27, gy - h * 0.93], [x + w * 0.27, gy - h * 0.93], [x + w * 0.35, gy - h * 0.6]], night ? '#1c2a44' : '#bfe6ff');
      box(x - w / 2, gy - h * 0.62, w, h * 0.5, h * 0.12, e.colour);
      box(x - w / 2, gy - h * 0.22, w, h * 0.1, 2, 'rgba(10,20,40,0.5)');
      box(x - w * 0.13, gy - h * 0.4, w * 0.26, h * 0.12, 1, '#f7f9fc');
      box(x - w * 0.47, gy - h * 0.54, w * 0.17, h * 0.14, 2, '#ff3b30');
      box(x + w * 0.3, gy - h * 0.54, w * 0.17, h * 0.14, 2, '#ff3b30');
      if (night) { glowDot(x - w * 0.385, gy - h * 0.47, w * 0.3, '255,60,50', 0.55); glowDot(x + w * 0.385, gy - h * 0.47, w * 0.3, '255,60,50', 0.55); }
      const aim = e.moving ? e.to : e.go;
      if (aim !== undefined && aim !== e.lane && Math.floor(run.t * 5) % 2) { // indicator on the side it is heading for
        const side = aim > e.lane ? 1 : -1;
        box(x + side * w * 0.385 - w * 0.085, gy - h * 0.54, w * 0.17, h * 0.14, 2, '#ffb020');
        glowDot(x + side * w * 0.385, gy - h * 0.47, w * 0.34, '255,176,32', 0.6);
      }
      if (L.rain || L.snow) spray(x, gy, w, s, e);
    }
    // mist thrown up behind the wheels on a wet or snowy road
    function spray(x, gy, w, s, e) {
      if (!(e.v > 0.05)) return;
      const puff = 0.5 + 0.5 * Math.sin(run.t * 14 + e.d * 30);
      for (const side of [-1, 1]) oval(x + side * w * 0.38, gy - s * 0.03, s * (0.13 + puff * 0.05), s * (0.07 + puff * 0.03), 'rgba(235,243,255,0.32)');
    }
    function truckBack(x, gy, s, e, L) {
      const w = 0.94 * s, h = 1.25 * s, night = L.dark >= 0.3;
      oval(x, gy, w * 0.6, s * 0.08, 'rgba(0,0,0,0.32)');
      box(x - w * 0.46, gy - h * 0.14, w * 0.2, h * 0.14, 2, '#14171c');
      box(x + w * 0.26, gy - h * 0.14, w * 0.2, h * 0.14, 2, '#14171c');
      box(x - w / 2, gy - h, w, h * 0.9, w * 0.05, e.colour);
      box(x - w * 0.44, gy - h * 0.94, w * 0.88, h * 0.74, w * 0.03, 'rgba(255,255,255,0.22)');
      g.fillStyle = 'rgba(10,20,40,0.45)'; g.fillRect(x - 1, gy - h * 0.94, 2, h * 0.74);
      box(x - w / 2, gy - h * 0.16, w, h * 0.07, 2, '#39424f');
      box(x - w * 0.47, gy - h * 0.25, w * 0.14, h * 0.07, 2, '#ff3b30');
      box(x + w * 0.33, gy - h * 0.25, w * 0.14, h * 0.07, 2, '#ff3b30');
      if (night) { glowDot(x - w * 0.4, gy - h * 0.215, w * 0.26, '255,60,50', 0.55); glowDot(x + w * 0.4, gy - h * 0.215, w * 0.26, '255,60,50', 0.55); }
      if (L.plough) { // a snowplough: a wide yellow blade and a flashing amber light
        const on = Math.floor(run.t * 4) % 2;
        box(x - w * 0.58, gy - h * 0.1, w * 1.16, h * 0.09, 2, '#ffd23f');
        box(x - w * 0.1, gy - h - s * 0.1, w * 0.2, s * 0.1, 3, on ? '#ffb020' : '#8a5a10');
        if (on) glowDot(x, gy - h - s * 0.05, w * 0.55, '255,176,32', 0.6);
      }
      if (L.rain || L.snow) spray(x, gy, w, s, e);
    }
    // our own vehicle, from behind
    function player(p, L) {
      const r = run, lv = r.v.livery, s = p.s, kind = r.v.kind;
      const flip = Math.abs(Math.floor(r.t * 6)) % 2, night = L.dark >= 0.3;
      const band = (lv.band && lv.band[0]) || WHITE;
      const w = (kind === 'police' ? 0.86 : 0.98) * s, h = (kind === 'police' ? 0.64 : kind === 'ems' ? 1.04 : 1.1) * s;
      g.save();
      g.translate(p.x + (r.bump > 0 ? Math.sin(r.t * 40) * s * 0.03 : 0), p.y);
      g.rotate(clamp((r.lane - r.x) * 0.1, -0.12, 0.12));
      const wear = r.wear, lights = wear.disco ? [hue(r.t * 300), hue(r.t * 300 + 150)] : lv.lights;
      if (wear.rainbow) { // stripes streaming out behind
        const len = s * 0.5, bw = w * 0.66 / RAINBOW.length;
        RAINBOW.forEach((c, i) => {
          const fade = g.createLinearGradient(0, 0, 0, len), x0 = -w * 0.33 + i * bw, wob = Math.sin(r.t * 9 + i) * bw * 0.14;
          fade.addColorStop(0, `rgba(${c},0.92)`); fade.addColorStop(1, `rgba(${c},0)`);
          poly([[x0, 0], [x0 + bw + 0.5, 0], [(x0 + bw) * 1.25 + wob, len], [x0 * 1.25 + wob, len]], fade);
        });
      }
      oval(0, 0, w * 0.6, s * 0.085, 'rgba(0,0,0,0.34)');
      glowDot(0, -h, w * (night ? 2 : 1.5), hexRGB(lights[flip]), night ? 0.6 : 0.45);
      box(-w * 0.47, -s * 0.2, w * 0.2, s * 0.2, 3, '#14171c');
      box(w * 0.27, -s * 0.2, w * 0.2, s * 0.2, 3, '#14171c');
      if (kind === 'police') {
        const roof = [[-w * 0.42, -h * 0.58], [-w * 0.31, -h], [w * 0.31, -h], [w * 0.42, -h * 0.58]];
        poly(roof, lv.body);
        poly([[-w * 0.35, -h * 0.6], [-w * 0.27, -h * 0.93], [w * 0.27, -h * 0.93], [w * 0.35, -h * 0.6]], night ? '#1c2a44' : '#bfe6ff');
        box(-w / 2, -h * 0.62, w, h * 0.5, h * 0.12, lv.body);
        box(-w / 2, -h * 0.47, w, h * 0.12, 0, band);
        box(-w * 0.13, -h * 0.3, w * 0.26, h * 0.12, 1, '#f7f9fc');
      } else {
        box(-w / 2, -h, w, h * 0.9, w * 0.06, lv.body);
        if (lv.top) box(-w / 2, -h, w, h * 0.12, w * 0.06, lv.top);
        if (kind === 'fire') {
          box(-w * 0.37, -h * 0.82, w * 0.74, h * 0.4, 3, '#c9d2de');
          g.fillStyle = 'rgba(10,20,40,0.28)';
          for (let i = 1; i < 6; i++) g.fillRect(-w * 0.37, -h * 0.82 + h * 0.4 * i / 6, w * 0.74, 1.5);
          g.fillStyle = '#d7dde6'; g.fillRect(-w * 0.3, -h * 1.09, w * 0.6, h * 0.035); g.fillRect(-w * 0.3, -h * 1.03, w * 0.6, h * 0.035);
        } else {
          box(-w * 0.4, -h * 0.84, w * 0.36, h * 0.26, 3, night ? '#1c2a44' : '#9fd2ff');
          box(w * 0.04, -h * 0.84, w * 0.36, h * 0.26, 3, night ? '#1c2a44' : '#9fd2ff');
          g.fillStyle = 'rgba(10,20,40,0.4)'; g.fillRect(-1, -h * 0.9, 2, h * 0.72);
        }
        box(-w / 2, -h * 0.4, w, h * 0.1, 0, band);
        box(-w / 2, -h * 0.17, w, h * 0.08, 2, '#39424f');
      }
      const ty = kind === 'police' ? -h * 0.6 : -h * 0.29, th = kind === 'police' ? h * 0.12 : h * 0.09;
      box(-w * 0.48, ty, w * 0.14, th, 2, '#ff3b30'); box(w * 0.34, ty, w * 0.14, th, 2, '#ff3b30');
      // light bar
      const bh = Math.max(5, s * 0.09), by = -h - bh * (kind === 'fire' ? 0.2 : 1);
      box(-w * 0.34, by, w * 0.68, bh, 3, '#39424f');
      box(-w * 0.34, by, w * 0.32, bh, 3, flip ? lights[0] : '#39424f');
      box(w * 0.02, by, w * 0.32, bh, 3, flip ? '#39424f' : lights[1]);
      if (wear.flag) { // a pennant fluttering on a pole
        const fx = -w * 0.28, top = -h - s * 0.6, wave = Math.sin(r.t * 9) * s * 0.03;
        box(fx - 1.5, top, 3, s * 0.6, 1, '#e8ecf2');
        poly([[fx, top], [fx + s * 0.34, top + s * 0.1 + wave], [fx, top + s * 0.2]], '#ff4757');
        poly([[fx, top + s * 0.05], [fx + s * 0.17, top + s * 0.1 + wave * 0.5], [fx, top + s * 0.15]], '#ffd23f');
      }
      if (wear.balloons) { // three balloons tied to the back corner
        const ax = w * 0.4, ay = -h;
        [['#ff4757', -0.1, 0.78], ['#ffd23f', 0.08, 0.94], ['#3d9bf0', 0.25, 0.74]].forEach(([c, dx, up], i) => {
          const bx = ax + dx * s + Math.sin(r.t * 2.4 + i * 2) * s * 0.03, top = ay - up * s + Math.cos(r.t * 3 + i) * s * 0.015;
          g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, top + s * 0.13); g.stroke();
          oval(bx, top, s * 0.11, s * 0.135, c);
          oval(bx - s * 0.035, top - s * 0.05, s * 0.03, s * 0.045, 'rgba(255,255,255,0.55)');
        });
      }
      if (wear.crown) { // a gold crown above the light bar
        const cw = w * 0.3, ch = s * 0.2, cy = by - s * 0.015, tips = [[-cw * 0.58, cy - ch], [0, cy - ch * 1.12], [cw * 0.58, cy - ch]];
        poly([[-cw / 2, cy], tips[0], [-cw * 0.22, cy - ch * 0.5], tips[1], [cw * 0.22, cy - ch * 0.5], tips[2], [cw / 2, cy]], '#ffc928');
        box(-cw / 2, cy - ch * 0.28, cw, ch * 0.28, 1, '#f0a800');
        [['#ff4757', 0], ['#3d9bf0', -0.3], ['#4cc970', 0.3]].forEach(([c, dx]) => oval(cw * dx, cy - ch * 0.14, ch * 0.09, ch * 0.09, c));
        tips.forEach(([px, py]) => oval(px, py, ch * 0.09, ch * 0.09, '#fff3b0'));
      }
      if (wear.sparkle) { // twinkles drifting out behind
        for (let i = 0; i < 7; i++) {
          const k = (r.t * 1.2 + i / 7) % 1, sx = ((i * 0.618) % 1 - 0.5) * w * 1.1, sy = -s * 0.12 + k * s * 0.6;
          const sz = (1 - k) * s * 0.1 * (0.7 + 0.3 * Math.sin(r.t * 14 + i * 3)), q = sz * 0.28;
          g.globalAlpha = 1 - k;
          poly([[sx, sy - sz], [sx + q, sy - q], [sx + sz, sy], [sx + q, sy + q], [sx, sy + sz], [sx - q, sy + q], [sx - sz, sy], [sx - q, sy - q]], i % 2 ? '#fff7b0' : '#ffffff');
        }
        g.globalAlpha = 1;
      }
      g.restore();
      if (r.honkT > 0) stamp('📯', p.x + w * 0.85, p.y - h * 1.05, s * 0.5);
      if (r.bump > 0) stamp('💫', p.x, p.y - h * 1.25, s * 0.6);
      if (r.slip > 0) { stamp('💦', p.x - w * 0.75, p.y - h * 0.2, s * 0.55); stamp('💦', p.x + w * 0.75, p.y - h * 0.2, s * 0.55); }
      if (r.boost > 0) stamp('⚡', p.x - w * 0.85, p.y - h * 1.05, s * 0.5);
      if (r.lostT > 0) { // the star he just lost tumbles away
        const k = 1 - r.lostT / 1.1;
        g.save(); g.globalAlpha = 1 - k; g.translate(p.x + s * (0.5 + k * 0.9), p.y - h * 1.1 - k * s * 1.6); g.rotate(k * 3);
        stamp('⭐', 0, 0, s * 0.6); g.restore();
        g.save(); g.globalAlpha = 1 - k; g.font = `900 ${Math.round(s * 0.42)}px system-ui, -apple-system, "Segoe UI", sans-serif`; g.textAlign = 'center';
        g.lineWidth = 4; g.strokeStyle = 'rgba(7,18,38,0.8)'; g.fillStyle = '#ff6b6b';
        g.strokeText('−1', p.x - s * 0.55, p.y - h * 1.2 - k * s * 0.5); g.fillText('−1', p.x - s * 0.55, p.y - h * 1.2 - k * s * 0.5); g.restore();
      }
    }
    function hexRGB(hex) {
      const n = parseInt(String(hex).replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
      return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    }

    // how high the road is at d, in lane widths: long, gentle hills and dips
    const rise = (L, d) => (L.hill || 0) * (0.7 * Math.sin(d * 0.7) + 0.3 * Math.sin(d * 1.5 + 1));
    // the sun or moon of each level: [across, down, size, glow colour, colour, glow strength, glow size]
    const SUNS = {
      easy: [0.78, 0.3, 0.11, '255,243,160', '#fff3a0', 0.55, 0.34], beach: [0.72, 0.24, 0.1, '255,250,205', '#fffbe0', 0.6, 0.4],
      medium: [0.3, 0.74, 0.12, '255,214,130', '#ffe7a6', 0.6, 0.5], snow: [0.26, 0.36, 0.08, '255,255,255', '#ffffff', 0.5, 0.32],
      hard: [0.74, 0.26, 0.09, '244,241,208', '#f4f1d0', 0.35, 0.26],
    };

    function draw() {
      if (!run || !g) return;
      const r = run, L = r.L, A = r.art;
      const N = L.lanes, mid = (N - 1) / 2, half = N / 2;
      const SHOULDER = half + 0.65; // half the width of the tarmac, in lanes
      const lanePx = Math.min(W * 1.118 / (N + 1.3), H * 0.2);
      const groundY = H * 0.86, hy = groundY - CAM_H * lanePx; // where our wheels and the horizon sit
      const camD = r.dist - CAM_BACK, camX = (r.x - mid) * 0.55, c = r.bendNow, c0 = (CAM_BACK * K) ** 2;
      const here = rise(L, r.dist); // the ground under our own wheels
      // where a point d along the road lands on the screen: x for the middle of the road, s = one lane in pixels
      const P = d => {
        const z = d - camD, s = lanePx * CAM_BACK / z;
        return { z, s, x: W / 2 + (c * ((z * K) ** 2 - c0) - camX) * s, y: hy + (CAM_H - rise(L, d) + here) * s };
      };
      g.save();
      if (r.bump > L.bump - 0.3) g.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);

      // sky, sun or moon, drifting clouds, and the far-off skyline
      const sky = g.createLinearGradient(0, 0, 0, hy);
      sky.addColorStop(0, L.sky[0]); sky.addColorStop(1, L.sky[1]);
      g.fillStyle = sky; g.fillRect(-10, -10, W + 20, hy + 12);
      if (L.dark >= 0.5) { g.fillStyle = 'rgba(255,255,255,0.8)'; for (const [sx, sy, sr] of A.dots) g.fillRect(sx * W, sy * hy, sr, sr); }
      const sun = SUNS[L.id];
      if (sun) { glowDot(W * sun[0], hy * sun[1], hy * sun[6], sun[3], sun[5]); oval(W * sun[0], hy * sun[1], hy * sun[2], hy * sun[2], sun[4]); }
      if (A.cloud) {
        g.globalAlpha = 0.92;
        for (let i = 0; i < 5; i++) {
          const cw = W * (0.2 + (i % 3) * 0.06), drift = i * 0.27 + r.t * 0.005 * (1 + (i % 2) * 0.6) - r.bg * 0.02;
          g.drawImage(A.cloud, ((drift % 1.3) + 1.3) % 1.3 * W - cw, hy * (0.06 + (i * 0.19) % 0.5), cw, cw * A.cloud.height / A.cloud.width);
        }
        g.globalAlpha = 1;
      }
      if (L.gulls) { // seagulls wheeling over the beach
        g.strokeStyle = 'rgba(52,64,84,0.75)'; g.lineWidth = 2; g.lineCap = 'round'; g.beginPath();
        for (let i = 0; i < 4; i++) {
          const gx = ((i * 0.29 + r.t * 0.022) % 1.2) * W - 20, gy = hy * (0.2 + i * 0.13) + Math.sin(r.t * 1.5 + i) * 6, flap = 4 + Math.sin(r.t * 7 + i * 2) * 3;
          g.moveTo(gx - 9, gy - flap); g.quadraticCurveTo(gx - 4, gy - flap - 3, gx, gy); g.quadraticCurveTo(gx + 4, gy - flap - 3, gx + 9, gy - flap);
        }
        g.stroke();
      }
      const bh = H * 0.23, bw = bh * 1024 / 220, slide = ((-r.bg * bw * 0.15) % bw + bw) % bw;
      for (let bx = slide - bw; bx < W; bx += bw) g.drawImage(A.back, bx, hy - bh + 2, bw + 1, bh);
      g.fillStyle = L.ground[0]; g.fillRect(-10, hy, W + 20, H - hy + 10);

      // Hills: a crest hides whatever lies beyond it. crest[i] is the highest the road reaches on the
      // screen nearer than slice i, so anything standing further off is cut off at that line.
      const base = Math.floor(camD / SEG), last = base + Math.ceil(VIEW / SEG);
      const crest = [];
      for (let n = base, top = Infinity; n <= last + 1; n++) { crest.push(top); top = Math.min(top, P(Math.max(n * SEG, camD + NEAR)).y); }
      const crestAt = d => crest[clamp(Math.floor(d / SEG) + 1 - base, 0, crest.length - 1)];
      const behind = (d, y, fn) => {
        const cy = crestAt(d);
        if (y <= cy + 1) return fn();
        g.save(); g.beginPath(); g.rect(-20, -20, W + 40, cy + 20); g.clip(); fn(); g.restore();
      };
      // haze thickens with distance (sooner in rain and snow), so the far road melts into the sky
      const fog0 = L.rain || L.snow ? 0.38 : 0.55, fogMax = L.rain ? 0.95 : 0.86;
      const end = P((last + 1) * SEG);
      if (end.y > hy) { g.fillStyle = `rgba(${L.haze},${fogMax})`; g.fillRect(-10, hy - 1, W + 20, end.y - hy + 2); }

      // the road, far to near, one slice at a time
      const quad = (a, b, x0, x1, fill) => poly([[a.x + x0 * a.s, a.y - 0.6], [a.x + x1 * a.s, a.y - 0.6], [b.x + x1 * b.s, b.y], [b.x + x0 * b.s, b.y]], fill);
      const SEA = SHOULDER + 3.5; // lanes of sand before the water, on the left
      let far = end;
      for (let n = last; n >= base; n--) {
        const near = P(Math.max(n * SEG, camD + NEAR));
        if (near.y - far.y < 0.2) { far = near; continue; } // too thin to see, or facing away over a crest
        const top = far.y - 0.6, tall = near.y - far.y + 1;
        g.fillStyle = L.ground[(n >> 2) & 1]; g.fillRect(-10, top, W + 20, tall);
        if (L.sea) { // the sea, with a line of foam where it meets the sand
          const e0 = far.x - SEA * far.s, e1 = near.x - SEA * near.s;
          if (e0 > -10 || e1 > -10) {
            poly([[-10, top], [e0, top], [e1, near.y], [-10, near.y]], (n >> 2) & 1 ? '#2f93d6' : '#2889cc');
            poly([[e0 - 0.3 * far.s, top], [e0, top], [e1, near.y], [e1 - 0.3 * near.s, near.y]], `rgba(255,255,255,${0.55 + 0.3 * Math.sin(r.t * 2 + n)})`);
            if (n % 3 === 0 && e0 > 20) { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(e0 * (((n * 37) % 83) / 100), top + tall * 0.3, Math.max(4, far.s * 0.5), Math.max(1, tall * 0.18)); }
          }
        }
        quad(far, near, -SHOULDER, SHOULDER, L.road[(n >> 1) & 1]);
        quad(far, near, -half - 0.13, -half, L.kerb[(n >> 1) & 1]); quad(far, near, half, half + 0.13, L.kerb[(n >> 1) & 1]);
        if (n % 6 < 3) for (let i = 1; i < N; i++) quad(far, near, i - half - 0.04, i - half + 0.04, L.line);
        if (L.rail) for (const side of [-1, 1]) { // crash barrier along the motorway
          const X = side * (SHOULDER + 0.12);
          poly([[far.x + X * far.s, far.y - 0.42 * far.s], [near.x + X * near.s, near.y - 0.42 * near.s], [near.x + X * near.s, near.y - 0.24 * near.s], [far.x + X * far.s, far.y - 0.24 * far.s]], '#aeb6c2');
          if (n % 4 === 0) { g.fillStyle = '#7d8794'; g.fillRect(near.x + X * near.s - near.s * 0.03, near.y - 0.42 * near.s, near.s * 0.06, 0.42 * near.s); }
        }
        const f = clamp((far.z - VIEW * fog0) / (VIEW * (1 - fog0)), 0, 1);
        if (f > 0) { g.fillStyle = `rgba(${L.haze},${(f * f * fogMax).toFixed(3)})`; g.fillRect(-10, top, W + 20, tall); }
        far = near;
      }
      // the finish line painted on the road
      if (r.total - camD < VIEW && r.total - camD > NEAR + 0.08) {
        const a = P(r.total + 0.06), b = P(r.total);
        behind(r.total, b.y, () => { for (let i = 0; i < N * 4; i++) quad(a, b, -half + i * 0.25, -half + 0.25 + i * 0.25, i % 2 ? '#16181d' : '#f7f9fc'); });
      }
      // painted on or lying on the road: zebra crossings, puddles, potholes and boost arrows
      const onRoad = (lx, dd) => { const q = P(Math.max(dd, camD + NEAR)); return [q.x + (lx - mid) * q.s, q.y]; };
      for (const e of r.ents) {
        const z = e.d - camD;
        if (z < NEAR + 0.06 || z > VIEW || !(FLAT[e.type] || e.zebra)) continue;
        g.globalAlpha = clamp((VIEW - z) / 0.35, 0, 1);
        const p = P(e.d);
        behind(e.d, p.y, () => {
          if (e.zebra) {
            for (let i = 0; i < N * 2; i++) poly([onRoad(i * 0.5 - 0.4, e.d + 0.035), onRoad(i * 0.5 - 0.1, e.d + 0.035), onRoad(i * 0.5 - 0.1, e.d - 0.035), onRoad(i * 0.5 - 0.4, e.d - 0.035)], 'rgba(255,255,255,0.82)');
          } else if (e.type === 'boost') {
            const lit = e.hit ? 0.3 : 0.75 + 0.25 * Math.sin(r.t * 9);
            for (let j = 0; j < 3; j++) {
              const d0 = e.d - 0.045 + j * 0.036;
              poly([onRoad(e.lane - 0.33, d0), onRoad(e.lane, d0 + 0.03), onRoad(e.lane + 0.33, d0), onRoad(e.lane + 0.33, d0 - 0.015), onRoad(e.lane, d0 + 0.015), onRoad(e.lane - 0.33, d0 - 0.015)], `rgba(255,210,63,${lit})`);
            }
          } else {
            const a = P(e.d + 0.05), b = P(Math.max(e.d - 0.05, camD + NEAR));
            const x = p.x + (e.lane - mid) * p.s, cy = (a.y + b.y) / 2, ry = Math.abs(b.y - a.y) / 2, rx = p.s * 0.4;
            if (e.type === 'hole') { oval(x, cy, rx * 0.86, ry * 0.86, 'rgba(232,222,200,0.4)'); oval(x, cy + ry * 0.07, rx * 0.7, ry * 0.68, '#0a0c10'); }
            else { oval(x, cy, rx, ry, `rgba(${L.slickRGB},0.66)`); oval(x - rx * 0.25, cy - ry * 0.22, rx * 0.4, ry * 0.3, 'rgba(255,255,255,0.3)'); }
          }
        });
      }
      g.globalAlpha = 1;
      const road = P(r.dist), me = { ...road, x: road.x + (r.x - mid) * road.s }; // our own vehicle
      if (L.dark >= 0.3) { // headlights reaching down the road
        const a = P(r.dist + 0.05), b = P(r.dist + 0.62), o = r.x - mid;
        const beam = g.createLinearGradient(0, a.y, 0, b.y);
        beam.addColorStop(0, 'rgba(255,240,190,0.36)'); beam.addColorStop(1, 'rgba(255,240,190,0)');
        poly([[a.x + (o - 0.42) * a.s, a.y], [a.x + (o + 0.42) * a.s, a.y], [b.x + (o + 1.2) * b.s, b.y], [b.x + (o - 1.2) * b.s, b.y]], beam);
      }

      // everything standing on or beside the road, far to near
      const things = [];
      const shade = L.shade ? `rgba(10,20,40,${L.shade})` : '', lean = sun ? (0.5 - sun[0]) * 2 * (0.5 + sun[1]) : 0;
      for (const row of A.rows) {
        for (let k = Math.max(1, Math.floor(camD / row.gap)); k <= Math.ceil((camD + VIEW) / row.gap); k++) {
          for (let b = 0; b < (row.both ? 2 : 1); b++) {
            const seed = ((k + (row.salt || 0)) * 2654435761 + b * 40503) >>> 0;
            const side = row.side || (row.both ? (b ? 1 : -1) : seed & 1 ? 1 : -1);
            const it = row.items[(seed >>> 3) % row.items.length];
            const off = SHOULDER + row.off + it.w / 2 + ((seed >>> 9) % 100) / 100 * row.spread;
            things.push({ d: k * row.gap + 0.03 + b * 0.011 + (row.salt || 0) * 0.0003, soft: true, fn: p => {
              const x = p.x + side * off * p.s, w = it.w * p.s;
              if (x + w < 0 || x - w > W) return;
              if (shade) oval(x + lean * w * 0.45, p.y, w * 0.52, w * 0.1, shade); // its shadow falls away from the sun
              stand(it.img, x, p.y + it.h * p.s * 0.01, it.h * p.s, it.solid && side > 0);
            } });
          }
        }
      }
      if (A.lamp) for (let k = Math.max(1, Math.floor(camD / L.lamps)); k <= Math.ceil((camD + VIEW) / L.lamps); k++) {
        things.push({ d: k * L.lamps, fn: p => {
          for (const side of [1, -1]) {
            const x = p.x + side * (SHOULDER + 0.62) * p.s;
            if (L.rain) { // lamplight smeared down the wet road
              const lx = x - side * 0.55 * p.s, wet = g.createLinearGradient(0, p.y, 0, p.y + p.s * 1.1);
              wet.addColorStop(0, 'rgba(255,236,170,0.2)'); wet.addColorStop(1, 'rgba(255,236,170,0)');
              g.fillStyle = wet; g.fillRect(lx - p.s * 0.14, p.y, p.s * 0.28, p.s * 1.1);
            }
            stand(A.lamp, x, p.y, 3.4 * p.s, side < 0);
          }
        } });
      }
      things.push({ d: r.total, fn: p => { // the finish gate
        const x0 = p.x - SHOULDER * p.s, x1 = p.x + SHOULDER * p.s, top = p.y - 3.5 * p.s, sq = (x1 - x0) / 16;
        g.fillStyle = '#d7dde6'; g.fillRect(x0 - p.s * 0.08, top, p.s * 0.16, 3.5 * p.s); g.fillRect(x1 - p.s * 0.08, top, p.s * 0.16, 3.5 * p.s);
        for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#16181d' : '#f7f9fc'; g.fillRect(x0 + i * sq, top + j * sq, sq + 0.5, sq + 0.5); }
        stamp('🏁', x0, top - p.s * 0.25, p.s * 0.9); stamp('🏁', x1, top - p.s * 0.25, p.s * 0.9);
      } });
      for (const e of r.ents) {
        if (e.gone || FLAT[e.type]) continue;
        things.push({ d: e.d, fn: p => {
          let x = p.x + (e.lane - mid) * p.s;
          const s = p.s;
          if (e.type === 'walker') { // the pictures face left, so turn them round to walk right
            const tall = s * e.h, hop = e.walking ? Math.abs(Math.sin(r.t * (e.hurry ? 17 : 9) + e.d * 5)) * s * 0.07 : 0;
            oval(x + lean * tall * 0.2, p.y, tall * 0.26, s * 0.04, 'rgba(0,0,0,0.25)');
            stand(glyph(e.ch, L.dark * 0.5), x, p.y + tall * 0.07 - hop, tall, e.dir > 0);
            const mark = e.hit ? '❗' : e.wait ? '✋' : e.hurry && e.walking ? '💨' : '';
            if (mark) stamp(mark, x - e.dir * tall * 0.45, p.y - tall * 1.05, s * 0.4);
            return;
          }
          if (e.type === 'star') { oval(x, p.y, s * 0.2, s * 0.045, 'rgba(0,0,0,0.25)'); stamp('⭐', x, p.y - s * (0.55 + Math.sin(r.t * 5 + e.d * 9) * 0.06), s * 0.62); return; }
          if (e.type === 'cones') {
            if (e.hit) { g.save(); g.translate(x + e.spin * s * 0.5, p.y - s * 0.3); g.rotate(e.spin * 0.9); stamp(e.ch, 0, 0, s * 0.75); g.restore(); }
            else { oval(x + lean * s * 0.12, p.y, s * 0.34, s * 0.05, 'rgba(0,0,0,0.25)'); stamp(e.ch, x, p.y - s * 0.4, s * 0.9); }
            return;
          }
          if (e.hit) x += e.spin * s * 0.3;
          const tall = e.type === 'truck' ? 1.25 : 0.6;
          if (e.type === 'truck') truckBack(x, p.y, s, e, L); else carBack(x, p.y, s, e, L);
          if (e.asleep) stamp(e.type === 'truck' ? '💤' : '🎧', x + s * 0.45, p.y - s * (tall + 0.3) + Math.sin(r.t * 3) * s * 0.03, s * 0.5);
          else if (e.wake !== undefined && e.wake > -0.6) stamp('❗', x + s * 0.45, p.y - s * (tall + 0.3), s * 0.5);
        } });
      }
      things.sort((a, b) => b.d - a.d);
      let mine = false;
      for (const t of things) {
        const z = t.d - camD;
        if (z < NEAR + 0.03 || z > VIEW) continue;
        if (!mine && t.d < r.dist) { player(me, L); mine = true; }
        const p = P(t.d);
        g.globalAlpha = clamp((VIEW - z) / (t.soft ? 0.9 : 0.35), 0, 1); // far things come out of the haze instead of popping up
        behind(t.d, p.y, () => t.fn(p));
        g.globalAlpha = 1;
      }
      if (!mine) player(me, L);

      if (L.rain) {
        g.strokeStyle = 'rgba(220,235,255,0.38)'; g.lineWidth = 1.3; g.beginPath();
        for (let i = 0; i < 90; i++) {
          const sp = 1.5 + (i % 7) * 0.12, x = ((i * 0.6180339887 - r.t * 0.3) % 1 + 1) % 1 * (W + 40), y = ((i * 0.381966 + r.t * sp) % 1) * (H + 40) - 20;
          g.moveTo(x, y); g.lineTo(x - 6, y + 16 + (i % 5) * 3);
        }
        g.stroke();
        g.fillStyle = 'rgba(40,52,66,0.14)'; g.fillRect(-10, -10, W + 20, H + 20);
      }
      if (L.snow) { // snowflakes drifting down
        g.fillStyle = 'rgba(255,255,255,0.88)'; g.beginPath();
        for (let i = 0; i < 80; i++) {
          const sp = 0.1 + (i % 5) * 0.035, x = ((i * 0.6180339887 + Math.sin(r.t * 0.8 + i) * 0.015 - r.t * 0.02) % 1 + 1) % 1 * (W + 20) - 10;
          const y = ((i * 0.381966 + r.t * sp) % 1) * (H + 20) - 10, rad = 1.2 + (i % 4) * 0.7;
          g.moveTo(x + rad, y); g.arc(x, y, rad, 0, Math.PI * 2);
        }
        g.fill();
      }
      g.restore();
    }

    hooks.close.push(id => { if (id === 'drive') quit(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && run) setup(); });
    window.addEventListener('resize', () => { if (run) size(); });
    document.addEventListener('keydown', e => {
      if (!run || !run.on) return;
      if (e.key === 'ArrowLeft') steer(-1);
      else if (e.key === 'ArrowRight') steer(1);
      else if (e.key === ' ' || e.key === 'ArrowUp') honk();
      else return;
      e.preventDefault();
    });
    // steering answers the moment a finger lands, not when it lifts
    document.addEventListener('pointerdown', e => {
      if (!run) return;
      const key = e.target.closest('.drive-key');
      if (key) {
        e.preventDefault();
        if (key.id === 'drive-left') steer(-1); else if (key.id === 'drive-right') steer(1); else honk();
      } else if (e.target.id === 'drive-canvas') {
        const box = e.target.getBoundingClientRect();
        steer(e.clientX < box.left + box.width / 2 ? -1 : 1);
      }
    });

    return {
      open: setup, go, setup, rescue: rescueTap,
      kind: k => { sel.kind = k; setup(); },
      country: id => { sel.c = id; if (sel.kind === 'mine') sel.kind = 'fire'; setup(); },
      reward,
      level: id => {
        const i = LEVELS.indexOf(byLevel[id]);
        if (i < 0) return;
        if (!unlocked(i)) return toast(`🔒 Finish ${gate(i).name} first!`);
        sel.lv = id; showLevel();
      },
      next: () => { const n = LEVELS[LEVELS.indexOf(current()) + 1]; if (n && unlocked(LEVELS.indexOf(n))) sel.lv = n.id; go(); },
    };
  })();

  // ---------- taps ----------
  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    Fx.unlock();
    if (t.dataset.copy) return Copy.tap(Number(t.dataset.copy));
    if (t.dataset.pt) return Paint.set(t.dataset.pt);
    if (t.dataset.dv) return Drive.kind(t.dataset.dv);
    if (t.dataset.dvc) return Drive.country(t.dataset.dvc);
    if (t.dataset.dl) return Drive.level(t.dataset.dl);
    if (t.dataset.ri) return Drive.rescue(t.dataset.ri);
    if (t.dataset.rw) return Drive.reward(t.dataset.rw);
    switch (t.id) {
      case 'open-copy': Copy.open(); openSheet('#copy'); break;
      case 'copy-start': Copy.start(); break;
      case 'open-paint': Paint.open(); openSheet('#paint'); break;
      case 'paint-random': Paint.random(); break;
      case 'paint-play': Paint.toggle(); break;
      case 'paint-drive': Paint.drive(); break;
      case 'paint-save': Paint.keep(); break;
      case 'open-drive': Drive.open(); openSheet('#drive'); break;
      case 'drive-go': case 'drive-again': Drive.go(); break;
      case 'drive-next': Drive.next(); break;
      case 'drive-change': Drive.setup(); break;
    }
  });
  document.addEventListener('input', e => { if (e.target.id === 'paint-text') Paint.words(e.target.value); });
})();
