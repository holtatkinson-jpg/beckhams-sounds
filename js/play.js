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
      honk: () => { note('sawtooth', 233, 233, 0.38, 0.14); note('sawtooth', 294, 294, 0.38, 0.12); },
      ding: () => { note('sine', 1320, 1320, 0.09, 0.2); note('sine', 1760, 1760, 0.22, 0.2, 0.08); },
      bonk: () => note('triangle', 170, 55, 0.28, 0.4),
      buzz: () => note('sawtooth', 120, 90, 0.45, 0.16),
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
    const SHOULDER = 2.15;  // half the width of the tarmac, in lanes (the three lanes end at 1.5)

    // Four levels. Each has its own place, traffic and rules:
    //   rows/speed/slack/spare  how long the road is, how fast we go and how kind the clock is
    //   trucks/cones/twoCars/twoCones/runs  what is in the way (runs = roadworks that go on for two rows)
    //   deaf   share of cars with headphones on, who only move when honked at
    //   react  how far ahead cars notice the siren;  bump = seconds lost in a crash;  bend = how twisty
    const LEVELS = [
      { id: 'easy', name: 'Easy', icon: '🌻', place: 'Sunny Farm Road',
        rows: 14, speed: 0.4, slack: 1.5, spare: 6, trucks: 0.06, cones: 0.3, twoCars: 0.15, twoCones: 0, runs: 0, deaf: 0, react: 0.7, bump: 1.2, bend: 0.006,
        sky: ['#3d9bf0', '#c9ecff'], ground: ['#3fae5a', '#37a152'], road: ['#5b6573', '#566070'], kerb: ['#f7f9fc', '#e0262b'],
        line: 'rgba(255,255,255,0.85)', haze: '201,236,255', dark: 0, sideGap: 0.2 },
      { id: 'medium', name: 'Medium', icon: '🏘️', place: 'Busy Town',
        rows: 20, speed: 0.5, slack: 1.32, spare: 5, trucks: 0.1, cones: 0.34, twoCars: 0.4, twoCones: 0.25, runs: 0, deaf: 0, react: 0.62, bump: 1.3, bend: 0.01,
        sky: ['#e9793f', '#ffe2a8'], ground: ['#86b35c', '#7ca953'], road: ['#565d69', '#515864'], kerb: ['#f7f9fc', '#b9c2d0'],
        line: 'rgba(255,255,255,0.85)', haze: '255,226,168', dark: 0, sideGap: 0.15 },
      { id: 'hard', name: 'Hard', icon: '🌃', place: 'Big City at Night',
        rows: 26, speed: 0.6, slack: 1.22, spare: 4, trucks: 0.12, cones: 0.36, twoCars: 0.45, twoCones: 0.45, runs: 0.3, deaf: 0.15, react: 0.6, bump: 1.4, bend: 0.014,
        sky: ['#070b1f', '#2a1f5c'], ground: ['#1b2338', '#182033'], road: ['#2c313c', '#292e38'], kerb: ['#ffd23f', '#3a4150'],
        line: 'rgba(255,255,255,0.7)', haze: '42,31,92', dark: 0.5, sideGap: 0.14, lamps: 0.4 },
      { id: 'real', name: 'REAL LIFE', icon: '🌧️', place: 'Rainy Motorway',
        rows: 32, speed: 0.68, slack: 1.12, spare: 3, trucks: 0.14, cones: 0.34, twoCars: 0.5, twoCones: 0.5, runs: 0.4, deaf: 0.35, react: 0.5, bump: 1.6, bend: 0.011,
        sky: ['#2b3442', '#7d8a99'], ground: ['#34463c', '#2f4037'], road: ['#3a3f47', '#373c44'], kerb: ['#e8ecf2', '#e8ecf2'],
        line: 'rgba(255,255,255,0.8)', haze: '125,138,153', dark: 0.35, sideGap: 0.16, lamps: 0.6, rain: true, rail: true },
    ];
    const byLevel = Object.fromEntries(LEVELS.map(l => [l.id, l]));
    const unlocked = i => i === 0 || state.driveLv[LEVELS[i - 1].id] > 0;

    const sel = { c: byId[state.home] ? state.home : 'us', kind: 'fire', lv: null };
    let run = null, raf = 0, canvas = null, g = null, W = 0, H = 0;

    const body = () => $('#drive-body');
    const mineOK = () => !!(state.paint || state.painted.length);
    // the vehicle, colours and siren for what is picked on the setup screen
    function chosen() {
      if (sel.kind === 'mine') {
        const hit = findSound(PLIVE);
        return { kind: hit.sid, livery: hit.svc.livery, sound: hit.sound, name: hit.sound.name };
      }
      const c = byId[sel.c], svc = c.services[sel.kind];
      return { kind: sel.kind, livery: svc.livery, sound: svc.sounds.find(s => !s.once) || svc.sounds[0], name: `${c.flag} ${svc.label}` };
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
          <p class="drive-how">Steer <b>◀ ▶</b> around the roadworks, honk <b>📯</b> at sleepy trucks, grab the <b>⭐</b> and beat the clock!</p>
          <div class="drive-levels">${LEVELS.map((l, i) => {
            const open = unlocked(i), won = state.driveLv[l.id] || 0;
            return `<button class="drive-lv lv-${l.id}${l === L ? ' on' : ''}" data-dl="${l.id}"${open ? '' : ' disabled'}>
              <span class="drive-lv-ico">${open ? l.icon : '🔒'}</span><b>${l.name}</b><small>${l.place}</small>
              <span class="drive-lv-stars">${open ? medals(won) : `Finish ${LEVELS[i - 1].name}`}</span></button>`;
          }).join('')}</div>
          <div class="drive-preview lights-on">${vehicleSVG(v.kind, v.livery)}</div>
          <div class="seg small drive-kinds">${kinds.map(([k, label]) =>
            `<button class="seg-btn${sel.kind === k ? ' on' : ''}" data-dv="${k}">${label}</button>`).join('')}</div>
          <div class="drive-flags${sel.kind === 'mine' ? ' off' : ''}">${Object.values(byId).map(c =>
            `<button class="flag-btn${sel.c === c.id ? ' on' : ''}" data-dvc="${c.id}" aria-label="${c.name}">${c.flag}</button>`).join('')}</div>
          <button class="big-btn drive" id="drive-go">🏁 Go! · ${L.icon} ${L.name}</button>
        </div>`;
      best();
    }

    // ----- building a road full of traffic -----
    function build(L) {
      const ents = [];
      let stars = 0, works = -1; // works: a lane still coned off from the row before
      for (let i = 0; i < L.rows; i++) {
        const d = 1.6 + i * GAP;
        const lanes = [0, 1, 2].sort(() => Math.random() - 0.5);
        const r = Math.random();
        let closed = -1;
        if (works >= 0) {
          ents.push({ type: 'cones', lane: works, d });
          const other = lanes.find(l => l !== works);
          if (Math.random() < 0.5) ents.push({ type: 'car', lane: other, d, colour: pick(CAR_COLOURS), to: other === 0 ? -0.7 : other === 2 ? 2.7 : works === 0 ? 2.7 : -0.7, asleep: Math.random() < L.deaf });
          works = -1;
        } else if (i % 5 === 3 || r < L.trucks) {
          ents.push({ type: 'truck', lane: lanes[0], d, asleep: true, colour: pick(['#8d99ae', '#c98b4d', '#5b8e7d']) });
        } else if (r < L.trucks + L.cones) {
          ents.push({ type: 'cones', lane: lanes[0], d });
          if (Math.random() < L.twoCones) ents.push({ type: 'cones', lane: lanes[1], d });
          else if (Math.random() < L.runs && i < L.rows - 1) { works = lanes[0]; ents.push({ type: 'cones', lane: works, d: d + GAP / 2 }); closed = works; }
        } else if (r < 0.9) {
          const where = Math.random() < L.twoCars ? [0, 2] : [lanes[0]];
          where.forEach(lane => ents.push({ type: 'car', lane, d, colour: pick(CAR_COLOURS), asleep: Math.random() < L.deaf,
            to: lane === 0 ? -0.7 : lane === 2 ? 2.7 : pick([-0.7, 2.7]) }));
        }
        if (Math.random() < 0.65) {
          const free = [0, 1, 2].filter(l => l !== closed);
          ents.push({ type: 'star', lane: pick(free), d: d + GAP / 2 }); stars++;
        }
      }
      const total = 1.6 + L.rows * GAP + 0.6;
      return { ents, total, speed: L.speed, stars, time: Math.ceil(total / L.speed * L.slack + L.spare) };
    }

    function go() {
      quit();
      const v = chosen(), L = current(), road = build(L);
      const mission = pick(MISSIONS[v.kind]);
      run = { ...road, L, art: art(L), v, mission, dist: 0, lane: 1, x: 1, left: road.time, got: 0, bump: 0, banner: 3.4, honkT: 0, on: true, t: 0, hud: '', bg: 0, bendNow: 0 };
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
    function steer(by) { if (run && run.on) run.lane = clamp(run.lane + by, 0, 2); }
    function honk() {
      if (!run || !run.on) return;
      Fx.honk();
      run.honkT = 0.35;
      for (const e of run.ents) {
        const ahead = e.d - run.dist;
        if (e.asleep && ahead > -0.05 && ahead < 1.05) {
          e.asleep = false; e.wake = 0.25;
          if (e.type === 'truck') e.to = e.lane === 0 ? -0.7 : e.lane === 2 ? 2.7 : (run.x < 1 ? 2.7 : -0.7);
        }
      }
    }

    // ----- one tick of the game -----
    function step(dt) {
      const r = run, L = r.L;
      r.t += dt;
      r.bump = Math.max(0, r.bump - dt);
      r.honkT = Math.max(0, r.honkT - dt);
      r.banner = Math.max(0, r.banner - dt);
      const v = r.speed * (r.bump > 0 ? 0.25 : 1);
      r.dist += v * dt;
      r.left -= dt;
      r.x += (r.lane - r.x) * Math.min(1, dt * 13);
      // the road bends gently; the far-off scenery slides the other way
      r.bendNow = L.bend * (0.65 * Math.sin(r.dist * 0.8) + 0.35 * Math.sin(r.dist * 1.9 + 1));
      r.bg += r.bendNow * K * K * v * dt;

      let sleepy = false;
      for (const e of r.ents) {
        const ahead = e.d - r.dist;
        if (ahead > VIEW || ahead < -0.5 || e.gone) continue;
        if (e.type === 'car' && !e.asleep && !e.moving && ahead < L.react) e.moving = true; // they hear the siren and pull over
        if (e.wake !== undefined) { e.wake -= dt; if (e.wake <= 0) e.moving = true; }
        if (e.moving) e.lane += Math.sign(e.to - e.lane) * Math.min(Math.abs(e.to - e.lane), dt * 3.4);
        if (e.asleep && ahead > 0 && ahead < 1.05) sleepy = true;
        if (e.hit) continue;
        const reach = e.type === 'truck' ? 0.2 : e.type === 'star' ? 0.14 : e.type === 'cones' ? 0.11 : 0.15;
        if (Math.abs(e.lane - r.x) < (e.type === 'star' ? 0.55 : 0.62) && Math.abs(ahead) < reach) {
          e.hit = true;
          if (e.type === 'star') { e.gone = true; r.got++; Fx.ding(); } else { r.bump = L.bump; e.spin = r.x <= e.lane ? 1 : -1; Fx.bonk(); }
        }
      }
      const btn = $('#drive-honk');
      if (btn) btn.classList.toggle('nudge', sleepy);

      const hud = `${Math.max(0, Math.ceil(r.left))}|${r.got}|${Math.round(clamp(r.dist / r.total, 0, 1) * 100)}`;
      if (hud !== r.hud) {
        r.hud = hud;
        const pct = clamp(r.dist / r.total, 0, 1) * 100;
        $('#drive-time').textContent = `⏱ ${Math.max(0, Math.ceil(r.left))}`;
        $('#drive-time').classList.toggle('low', r.left < 8);
        $('#drive-stars').textContent = `⭐ ${r.got}`;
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
      if (won) {
        Fx.win();
        const share = r.stars ? r.got / r.stars : 1, medal = share >= 0.8 ? 3 : share >= 0.45 ? 2 : 1;
        const first = !state.driveLv[L.id], next = LEVELS[LEVELS.indexOf(L) + 1];
        state.driveLv[L.id] = Math.max(state.driveLv[L.id] || 0, medal);
        state.driveWins++; state.driveStars += r.got; save(); best();
        const news = !first ? '' : next ? `<p class="drive-unlock">🔓 ${next.icon} ${next.name} is unlocked!</p>` : '<p class="drive-unlock">🏆 You finished every level!</p>';
        over.innerHTML = `<div class="drive-card"><span class="drive-big">${next ? '🎉' : '🏆'}</span><b>You made it!</b><p>${r.mission[1]}</p>
          <p class="drive-medal">${medals(medal)}</p>
          <p class="drive-score">⭐ ${r.got} of ${r.stars} stars · ⏱ ${Math.ceil(r.left)}s to spare</p>${news}
          ${next ? `<button class="big-btn drive" id="drive-next">${next.icon} ${next.name} ▶</button>` : ''}
          <div class="drive-row"><button class="pill small" id="drive-again">🔁 ${L.name} again</button>
          <button class="pill small" id="drive-change">🗺️ Levels</button></div></div>`;
      } else {
        over.innerHTML = `<div class="drive-card"><span class="drive-big">⏰</span><b>Out of time!</b><p>You were ${Math.round(r.dist / r.total * 100)}% of the way there. So close!</p>
          <button class="big-btn drive" id="drive-again">🔁 Try again</button>
          <button class="pill small" id="drive-change">🗺️ Levels</button></div>`;
      }
      over.hidden = false;
    }

    // ----- pictures made once and reused: emoji stamps, skylines, towers, lamps, road signs -----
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
      if (L.id === 'easy') {
        x.font = '44px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; x.textAlign = 'center';
        [[130, 50], [420, 82], [700, 44], [900, 90]].forEach(([cx, cy]) => x.fillText('☁️', cx, cy));
        hills(132, [wave(2, 26, 0), wave(5, 9, 1)], '#86cf8a');
        hills(168, [wave(3, 17, 2), wave(7, 6, 0.5)], '#58b568');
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
    const pick2 = (rnd, list) => list[Math.floor(rnd() * list.length)];
    function tower(rnd) {
      const h = 250 + Math.floor(rnd() * 170);
      const [c, x] = sheet(120, h);
      x.fillStyle = pick2(rnd, ['#131a36', '#1a1f44', '#0f1530', '#1d1838']); x.fillRect(6, 14, 108, h - 14);
      x.fillStyle = '#0a0e22'; x.fillRect(0, h - 10, 120, 10); x.fillRect(40, 0, 6, 14);
      for (let wy = 26; wy < h - 26; wy += 17) for (let wx = 14; wx < 104; wx += 16) {
        x.fillStyle = rnd() < 0.45 ? (rnd() < 0.8 ? '#ffd76a' : '#9fd2ff') : '#242c52';
        x.fillRect(wx, wy, 10, 11);
      }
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
    function art(L) {
      if (L.art) return L.art;
      const rnd = seeded(LEVELS.indexOf(L) * 7919 + 17);
      const em = (ch, h, dark = 0) => ({ img: glyph(ch, dark), h });
      const A = { back: backdrop(L, rnd), side: [], lamp: L.lamps ? lamp() : null };
      A.dots = Array.from({ length: 46 }, () => [rnd(), rnd() * 0.8, 0.6 + rnd() * 1.1]); // stars in the night sky
      if (L.id === 'easy') A.side = [em('🌳', 2.6), em('🌲', 2.9), em('🌳', 2.2), em('🐄', 1), em('🌻', 1), em('🚜', 1.3), em('🐑', 0.8), em('🏡', 2.5), em('🌳', 2.8), em('🌾', 0.9)];
      else if (L.id === 'medium') A.side = [em('🏠', 2.7), em('🏡', 2.7), em('🏬', 3.6), em('🏪', 3), em('🌳', 2.4), em('🏫', 3.4), em('⛽', 2.3), em('🌳', 2.2), em('🏥', 3.6), em('🏠', 2.5)];
      else if (L.id === 'hard') A.side = [5.4, 7.6, 6.2, 9, 5, 8.2].map(h => ({ img: tower(rnd), h })).concat([em('🌳', 2.2, 0.55)]);
      else A.side = [em('🌲', 3.1, 0.45), em('🌲', 2.6, 0.45), em('🌳', 2.7, 0.45), em('🌲', 3.3, 0.45), { img: sign('HOSPITAL ↑'), h: 2.6 }, em('🌳', 2.3, 0.45), { img: sign('EXIT ➜'), h: 2.6 }];
      return (L.art = A);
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
      if (e.moving && Math.floor(run.t * 5) % 2) { // indicator on the side it is pulling over to
        const side = e.to > e.lane ? 1 : -1;
        box(x + side * w * 0.385 - w * 0.085, gy - h * 0.54, w * 0.17, h * 0.14, 2, '#ffb020');
        glowDot(x + side * w * 0.385, gy - h * 0.47, w * 0.34, '255,176,32', 0.6);
      }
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
      oval(0, 0, w * 0.6, s * 0.085, 'rgba(0,0,0,0.34)');
      glowDot(0, -h, w * (night ? 2 : 1.5), hexRGB(lv.lights[flip]), night ? 0.6 : 0.45);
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
      box(-w * 0.34, by, w * 0.32, bh, 3, flip ? lv.lights[0] : '#39424f');
      box(w * 0.02, by, w * 0.32, bh, 3, flip ? '#39424f' : lv.lights[1]);
      g.restore();
      if (r.honkT > 0) stamp('📯', p.x + w * 0.85, p.y - h * 1.05, s * 0.5);
      if (r.bump > 0) stamp('💫', p.x, p.y - h * 1.25, s * 0.6);
    }
    function hexRGB(hex) {
      const n = parseInt(String(hex).replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
      return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    }

    function draw() {
      if (!run || !g) return;
      const r = run, L = r.L, A = r.art;
      const lanePx = Math.min(W * 0.26, H * 0.2);
      const groundY = H * 0.86, hy = groundY - CAM_H * lanePx; // where our wheels and the horizon sit
      const camD = r.dist - CAM_BACK, camX = (r.x - 1) * 0.55, c = r.bendNow, c0 = (CAM_BACK * K) ** 2;
      // where a point d along the road lands on the screen: x for the middle of the road, s = one lane in pixels
      const P = d => {
        const z = d - camD, s = lanePx * CAM_BACK / z;
        return { z, s, x: W / 2 + (c * ((z * K) ** 2 - c0) - camX) * s, y: hy + CAM_H * s };
      };
      g.save();
      if (r.bump > L.bump - 0.3) g.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);

      // sky, sun or moon, and the far-off skyline
      const sky = g.createLinearGradient(0, 0, 0, hy);
      sky.addColorStop(0, L.sky[0]); sky.addColorStop(1, L.sky[1]);
      g.fillStyle = sky; g.fillRect(-10, -10, W + 20, hy + 12);
      if (L.dark >= 0.5) { g.fillStyle = 'rgba(255,255,255,0.8)'; for (const [sx, sy, sr] of A.dots) g.fillRect(sx * W, sy * hy, sr, sr); }
      const bh = H * 0.23, bw = bh * 1024 / 220, slide = ((-r.bg * bw * 0.15) % bw + bw) % bw;
      if (L.id === 'easy') { glowDot(W * 0.78, hy * 0.3, hy * 0.34, '255,243,160', 0.55); oval(W * 0.78, hy * 0.3, hy * 0.11, hy * 0.11, '#fff3a0'); }
      else if (L.id === 'medium') { glowDot(W * 0.3, hy * 0.74, hy * 0.5, '255,214,130', 0.6); oval(W * 0.3, hy * 0.74, hy * 0.12, hy * 0.12, '#ffe7a6'); }
      else if (L.id === 'hard') { glowDot(W * 0.74, hy * 0.26, hy * 0.26, '244,241,208', 0.35); oval(W * 0.74, hy * 0.26, hy * 0.09, hy * 0.09, '#f4f1d0'); }
      for (let bx = slide - bw; bx < W; bx += bw) g.drawImage(A.back, bx, hy - bh + 2, bw + 1, bh);
      g.fillStyle = L.ground[0]; g.fillRect(-10, hy, W + 20, H - hy + 10);

      // the road, far to near, one slice at a time
      const quad = (a, b, x0, x1, fill) => poly([[a.x + x0 * a.s, a.y - 0.6], [a.x + x1 * a.s, a.y - 0.6], [b.x + x1 * b.s, b.y], [b.x + x0 * b.s, b.y]], fill);
      const base = Math.floor(camD / SEG), last = base + Math.ceil(VIEW / SEG);
      let far = P((last + 1) * SEG);
      for (let n = last; n >= base; n--) {
        const near = P(Math.max(n * SEG, camD + NEAR));
        if (near.y - far.y < 0.2) { far = near; continue; }
        g.fillStyle = L.ground[(n >> 2) & 1]; g.fillRect(-10, far.y - 0.6, W + 20, near.y - far.y + 1);
        quad(far, near, -SHOULDER, SHOULDER, L.road[(n >> 1) & 1]);
        quad(far, near, -1.63, -1.5, L.kerb[(n >> 1) & 1]); quad(far, near, 1.5, 1.63, L.kerb[(n >> 1) & 1]);
        if (n % 6 < 3) { quad(far, near, -0.54, -0.46, L.line); quad(far, near, 0.46, 0.54, L.line); }
        if (L.rail) for (const side of [-1, 1]) { // crash barrier along the motorway
          const X = side * (SHOULDER + 0.12);
          poly([[far.x + X * far.s, far.y - 0.42 * far.s], [near.x + X * near.s, near.y - 0.42 * near.s], [near.x + X * near.s, near.y - 0.24 * near.s], [far.x + X * far.s, far.y - 0.24 * far.s]], '#aeb6c2');
          if (n % 4 === 0) { g.fillStyle = '#7d8794'; g.fillRect(near.x + X * near.s - near.s * 0.03, near.y - 0.42 * near.s, near.s * 0.06, 0.42 * near.s); }
        }
        far = near;
      }
      // the finish line painted on the road
      if (r.total - camD < VIEW && r.total - camD > NEAR + 0.08) {
        const a = P(r.total + 0.06), b = P(r.total);
        for (let i = 0; i < 12; i++) quad(a, b, -1.5 + i * 0.25, -1.25 + i * 0.25, i % 2 ? '#16181d' : '#f7f9fc');
      }
      // mist where the road meets the sky
      const mist = g.createLinearGradient(0, hy - 2, 0, hy + H * (L.rain ? 0.2 : 0.1));
      mist.addColorStop(0, `rgba(${L.haze},${L.rain ? 0.95 : 0.8})`); mist.addColorStop(1, `rgba(${L.haze},0)`);
      g.fillStyle = mist; g.fillRect(-10, hy - 2, W + 20, H * 0.22);
      const road = P(r.dist), me = { ...road, x: road.x + (r.x - 1) * road.s }; // our own vehicle
      if (L.dark >= 0.3) { const beam = P(r.dist + 0.3); glowDot(me.x, beam.y + (me.y - beam.y) * 0.35, me.s * 2.4, '255,240,190', 0.2); }

      // everything standing on or beside the road, far to near
      const things = [];
      const k0 = Math.floor(camD / L.sideGap), k1 = Math.ceil((camD + VIEW) / L.sideGap);
      for (let k = k0; k <= k1; k++) {
        if (k < 1) continue;
        const seed = (k * 2654435761) >>> 0, side = seed & 1 ? 1 : -1, it = A.side[(seed >>> 3) % A.side.length];
        things.push({ d: k * L.sideGap + 0.03, fn: p => stand(it.img, p.x + side * (SHOULDER + 0.7 + it.h * 0.22 + ((seed >>> 9) % 100) / 100 * 2.6) * p.s, p.y + it.h * p.s * 0.05, it.h * p.s) });
      }
      if (A.lamp) for (let k = Math.floor(camD / L.lamps); k <= Math.ceil((camD + VIEW) / L.lamps); k++) {
        if (k < 1) continue;
        things.push({ d: k * L.lamps, fn: p => { stand(A.lamp, p.x + (SHOULDER + 0.62) * p.s, p.y, 3.4 * p.s); stand(A.lamp, p.x - (SHOULDER + 0.62) * p.s, p.y, 3.4 * p.s, true); } });
      }
      things.push({ d: r.total, fn: p => { // the finish gate
        const x0 = p.x - SHOULDER * p.s, x1 = p.x + SHOULDER * p.s, top = p.y - 3.5 * p.s, sq = (x1 - x0) / 16;
        g.fillStyle = '#d7dde6'; g.fillRect(x0 - p.s * 0.08, top, p.s * 0.16, 3.5 * p.s); g.fillRect(x1 - p.s * 0.08, top, p.s * 0.16, 3.5 * p.s);
        for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#16181d' : '#f7f9fc'; g.fillRect(x0 + i * sq, top + j * sq, sq + 0.5, sq + 0.5); }
        stamp('🏁', x0, top - p.s * 0.25, p.s * 0.9); stamp('🏁', x1, top - p.s * 0.25, p.s * 0.9);
      } });
      for (const e of r.ents) {
        if (e.gone) continue;
        things.push({ d: e.d, fn: p => {
          let x = p.x + (e.lane - 1) * p.s;
          const s = p.s;
          if (e.type === 'star') { oval(x, p.y, s * 0.2, s * 0.045, 'rgba(0,0,0,0.25)'); stamp('⭐', x, p.y - s * (0.55 + Math.sin(r.t * 5 + e.d * 9) * 0.06), s * 0.62); return; }
          if (e.type === 'cones') {
            if (e.hit) { g.save(); g.translate(x + e.spin * s * 0.5, p.y - s * 0.3); g.rotate(e.spin * 0.9); stamp('🚧', 0, 0, s * 0.75); g.restore(); }
            else { oval(x, p.y, s * 0.34, s * 0.05, 'rgba(0,0,0,0.25)'); stamp('🚧', x, p.y - s * 0.4, s * 0.9); }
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
        g.globalAlpha = clamp((VIEW - z) / 0.35, 0, 1); // far things fade in instead of popping up
        t.fn(P(t.d));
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
      open: setup, go, setup,
      kind: k => { sel.kind = k; setup(); },
      country: id => { sel.c = id; if (sel.kind === 'mine') sel.kind = 'fire'; setup(); },
      level: id => { if (byLevel[id] && unlocked(LEVELS.indexOf(byLevel[id]))) { sel.lv = id; setup(); } },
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
