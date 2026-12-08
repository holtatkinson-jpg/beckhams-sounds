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
  // RESCUE DRIVE: steer through traffic to get to the rescue in time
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
    const SCENERY = ['🌳', '🌲', '🏠', '🌳', '🏡', '🌴', '🌳', '🏬'];
    const GAP = 0.6;        // screens between rows of traffic
    const PLAYER_Y = 0.8;   // how far down the screen our vehicle sits

    const sel = { c: byId[state.home] ? state.home : 'us', kind: 'fire' };
    let level = 1;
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

    // ----- the screen where he picks a country and a vehicle -----
    function setup() {
      quit();
      if (sel.kind === 'mine' && !mineOK()) sel.kind = 'fire';
      const v = chosen();
      const kinds = KINDS.concat(mineOK() ? [['mine', '🎨 Mine']] : []);
      body().innerHTML = `
        <div class="drive-setup">
          <p class="drive-how">Steer <b>◀ ▶</b> around the roadworks, honk <b>📯</b> to wake up sleepy trucks, grab the <b>⭐</b> and get there before the clock runs out!</p>
          <div class="drive-preview lights-on">${vehicleSVG(v.kind, v.livery)}</div>
          <div class="seg small drive-kinds">${kinds.map(([k, label]) =>
            `<button class="seg-btn${sel.kind === k ? ' on' : ''}" data-dv="${k}">${label}</button>`).join('')}</div>
          <div class="drive-flags${sel.kind === 'mine' ? ' off' : ''}">${Object.values(byId).map(c =>
            `<button class="flag-btn${sel.c === c.id ? ' on' : ''}" data-dvc="${c.id}" aria-label="${c.name}">${c.flag}</button>`).join('')}</div>
          <button class="big-btn drive" id="drive-go">🏁 Go! · Rescue ${level}</button>
        </div>`;
      best();
    }

    // ----- building a road full of traffic -----
    function build() {
      const rows = Math.min(40, 15 + level * 3);
      const ents = [];
      let stars = 0;
      for (let i = 0; i < rows; i++) {
        const d = 1.3 + i * GAP;
        const lanes = [0, 1, 2].sort(() => Math.random() - 0.5);
        const r = Math.random();
        if (i % 5 === 3 || r < 0.14) {
          ents.push({ type: 'truck', lane: lanes[0], d, asleep: true, colour: pick(['#8d99ae', '#c98b4d', '#5b8e7d']) });
        } else if (r < 0.5) {
          ents.push({ type: 'cones', lane: lanes[0], d });
          if (level >= 3 && Math.random() < Math.min(0.6, 0.15 * level)) ents.push({ type: 'cones', lane: lanes[1], d });
        } else if (r < 0.88) {
          const n = Math.random() < 0.4 ? 2 : 1;
          const where = n === 2 ? [0, 2] : [lanes[0]];
          where.forEach(lane => ents.push({ type: 'car', lane, d, colour: pick(CAR_COLOURS), to: lane === 0 ? -0.7 : lane === 2 ? 2.7 : pick([-0.7, 2.7]) }));
        }
        if (Math.random() < 0.65) { ents.push({ type: 'star', lane: Math.floor(Math.random() * 3), d: d + GAP / 2 }); stars++; }
      }
      const total = 1.3 + rows * GAP + 0.5;
      const speed = Math.min(0.78, 0.44 + 0.035 * (level - 1));
      return { ents, total, speed, stars, time: Math.ceil(total / speed * 1.2 + 4) };
    }

    function go() {
      quit();
      const v = chosen(), road = build();
      const mission = pick(MISSIONS[v.kind]);
      run = { ...road, v, mission, dist: 0, lane: 1, x: 1, left: road.time, got: 0, bump: 0, banner: 3, honkT: 0, on: true, t: 0, hud: '' };
      body().innerHTML = `
        <div class="drive-run">
          <div class="drive-hud">
            <span class="drive-chip" id="drive-time">⏱ ${run.left}</span>
            <div class="drive-bar"><i id="drive-prog"></i><b id="drive-mark">${{ fire: '🚒', police: '🚓', ems: '🚑' }[v.kind]}</b><em>🏁</em></div>
            <span class="drive-chip" id="drive-stars">⭐ 0</span>
          </div>
          <div class="drive-road" id="drive-road">
            <canvas id="drive-canvas"></canvas>
            <div class="drive-banner" id="drive-banner">${mission[0]}</div>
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
        if (e.type === 'truck' && e.asleep && ahead > -0.05 && ahead < PLAYER_Y + 0.05) {
          e.asleep = false; e.wake = 0.25;
          e.to = e.lane === 0 ? -0.7 : e.lane === 2 ? 2.7 : (run.x < 1 ? 2.7 : -0.7);
        }
      }
    }

    // ----- one tick of the game -----
    function step(dt) {
      const r = run;
      r.t += dt;
      r.bump = Math.max(0, r.bump - dt);
      r.honkT = Math.max(0, r.honkT - dt);
      r.banner = Math.max(0, r.banner - dt);
      r.dist += r.speed * (r.bump > 0 ? 0.25 : 1) * dt;
      r.left -= dt;
      r.x += (r.lane - r.x) * Math.min(1, dt * 13);

      const geo = shape(), long = geo.ch / H; // a car's length in screens
      let sleepy = false;
      for (const e of r.ents) {
        const ahead = e.d - r.dist;
        if (ahead > 1.2 || ahead < -0.5 || e.gone) continue;
        if (e.type === 'car' && !e.moving && ahead < 0.62) e.moving = true; // they hear the siren and pull over
        if (e.type === 'truck' && !e.asleep) { e.wake -= dt; if (e.wake <= 0) e.moving = true; }
        if (e.moving) e.lane += Math.sign(e.to - e.lane) * Math.min(Math.abs(e.to - e.lane), dt * 3.4);
        if (e.type === 'truck' && e.asleep && ahead > 0 && ahead < PLAYER_Y) sleepy = true;
        if (e.hit) continue;
        const reach = e.type === 'truck' ? long * 1.25 : e.type === 'star' ? long * 0.75 : long * 0.9;
        if (Math.abs(e.lane - r.x) < (e.type === 'star' ? 0.55 : 0.62) && Math.abs(ahead) < reach) {
          e.hit = true;
          if (e.type === 'star') { e.gone = true; r.got++; Fx.ding(); } else { r.bump = 1.3; e.spin = r.x <= e.lane ? 1 : -1; Fx.bonk(); }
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
      const r = run;
      r.on = false;
      Sirens.stop();
      const over = $('#drive-over');
      if (won) {
        Fx.win();
        state.driveWins++; state.driveStars += r.got; save(); best();
        level++;
        over.innerHTML = `<div class="drive-card"><span class="drive-big">🎉</span><b>You made it!</b><p>${r.mission[1]}</p>
          <p class="drive-score">⭐ ${r.got} of ${r.stars} stars · ⏱ ${Math.ceil(r.left)}s to spare</p>
          <button class="big-btn drive" id="drive-again">Next rescue ▶</button>
          <button class="pill small" id="drive-change">🚗 Change vehicle</button></div>`;
      } else {
        over.innerHTML = `<div class="drive-card"><span class="drive-big">⏰</span><b>Out of time!</b><p>You were ${Math.round(r.dist / r.total * 100)}% of the way there. So close!</p>
          <button class="big-btn drive" id="drive-again">🔁 Try again</button>
          <button class="pill small" id="drive-change">🚗 Change vehicle</button></div>`;
      }
      over.hidden = false;
    }

    // ----- drawing -----
    function shape() {
      const rw = W * 0.72, x0 = (W - rw) / 2, lw = rw / 3;
      const cw = Math.min(lw * 0.58, H * 0.115), ch = cw * 1.85;
      return { rw, x0, lw, cw, ch, laneX: l => x0 + (l + 0.5) * lw, y: d => H * PLAYER_Y - (d - run.dist) * H };
    }
    function box(x, y, w, h, rad, fill) {
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y, w, h, rad); else g.rect(x, y, w, h);
      g.fillStyle = fill; g.fill();
    }
    function emoji(ch, x, y, px) {
      g.font = `${Math.round(px)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#000'; // a see-through fill left over from the last shape would fade the picture
      g.fillText(ch, x, y);
    }
    // a vehicle seen from above, pointing up the screen
    function car(x, y, w, h, colour, truck) {
      box(x - w / 2 + 3, y - h / 2 + 5, w, h, w * 0.24, 'rgba(0,0,0,0.28)');
      box(x - w / 2, y - h / 2, w, h, w * 0.24, colour);
      if (truck) {
        box(x - w / 2 + 3, y - h / 2 + h * 0.3, w - 6, h * 0.66, 6, 'rgba(255,255,255,0.28)');
        box(x - w * 0.36, y - h / 2 + h * 0.07, w * 0.72, h * 0.13, 4, '#bfe6ff');
      } else {
        box(x - w * 0.36, y - h * 0.3, w * 0.72, h * 0.2, 5, '#bfe6ff');
        box(x - w * 0.34, y + h * 0.22, w * 0.68, h * 0.12, 4, 'rgba(10,20,40,0.45)');
      }
    }
    function player(geo) {
      const r = run, lv = r.v.livery, { cw: w, ch: h } = geo;
      const x = geo.laneX(r.x), y = H * PLAYER_Y;
      const flip = Math.abs(Math.floor(r.t * 6)) % 2;
      // glow from the flashing lights
      g.save();
      g.globalAlpha = 0.5;
      const glow = g.createRadialGradient(x, y - h * 0.18, 2, x, y - h * 0.18, w * 1.5);
      glow.addColorStop(0, lv.lights[flip]); glow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = glow; g.fillRect(x - w * 1.6, y - h, w * 3.2, h * 1.7);
      g.restore();
      const long = r.v.kind === 'police' ? h : h * 1.12;
      box(x - w / 2 + 3, y - long / 2 + 5, w, long, w * 0.22, 'rgba(0,0,0,0.3)');
      box(x - w / 2, y - long / 2, w, long, w * 0.22, lv.body);
      // the stripe colour down the middle, like a roof stripe
      const band = (lv.band && lv.band[0]) || WHITE;
      if (lv.pattern === 'doors' || lv.pattern === 'split') box(x - w / 2, y - long * 0.1, w, long * 0.42, 3, band);
      else box(x - w * 0.1, y - long * 0.1, w * 0.2, long * 0.56, 2, band);
      box(x - w * 0.36, y - long * 0.38, w * 0.72, long * 0.16, 5, '#bfe6ff');
      // light bar
      const by = y - long * 0.18, bh = Math.max(6, h * 0.075);
      box(x - w * 0.42, by, w * 0.42, bh, 3, flip ? lv.lights[0] : '#39424f');
      box(x, by, w * 0.42, bh, 3, flip ? '#39424f' : lv.lights[1]);
      if (r.honkT > 0) emoji('📯', x + w * 0.9, y - long * 0.55, w * 0.6);
      if (r.bump > 0) emoji('💫', x, y - long * 0.7, w * 0.7);
    }
    function draw() {
      if (!run || !g) return;
      const r = run, geo = shape(), { x0, rw, lw, cw, ch } = geo;
      g.save();
      if (r.bump > 1) g.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
      g.fillStyle = '#2f8f4e'; g.fillRect(-10, -10, W + 20, H + 20);
      g.fillStyle = '#3a9a58';
      const strip = H * 0.5, off = (r.dist * H) % (strip * 2);
      for (let y = off - strip * 2; y < H; y += strip * 2) g.fillRect(-10, y, W + 20, strip);
      g.fillStyle = '#3d4654'; g.fillRect(x0, -10, rw, H + 20);
      g.fillStyle = '#f7f9fc'; g.fillRect(x0 - 4, -10, 4, H + 20); g.fillRect(x0 + rw, -10, 4, H + 20);
      const dash = H * 0.09, period = dash * 2.2, o2 = (r.dist * H) % period;
      g.fillStyle = 'rgba(255,255,255,0.75)';
      for (const l of [1, 2]) for (let y = o2 - period; y < H; y += period) g.fillRect(x0 + l * lw - 2.5, y, 5, dash);
      // houses and trees going past
      const first = Math.floor(r.dist / 0.37) - 1;
      for (let k = first; k < first + 5; k++) {
        if (k < 0) continue;
        const seed = (k * 2654435761) >>> 0;
        const side = seed % 2, sy = geo.y(k * 0.37 + 0.2);
        emoji(SCENERY[(seed >>> 3) % SCENERY.length], side ? x0 + rw + (W - x0 - rw) * 0.55 : x0 * 0.45, sy, Math.min(40, x0 * 0.62));
      }
      // finish line
      const fy = geo.y(r.total);
      if (fy > -40) {
        const sq = lw / 4;
        for (let i = 0; i < 12; i++) for (let j = 0; j < 2; j++) {
          g.fillStyle = (i + j) % 2 ? '#16181d' : '#f7f9fc';
          g.fillRect(x0 + i * sq, fy - sq * 2 + j * sq, sq, sq);
        }
        emoji('🏁', x0 * 0.5, fy - sq, Math.min(40, x0 * 0.7));
        emoji('🏁', W - x0 * 0.5, fy - sq, Math.min(40, x0 * 0.7));
      }
      for (const e of r.ents) {
        if (e.gone) continue;
        const y = geo.y(e.d);
        if (y < -ch * 2 || y > H + ch * 2) continue;
        let x = geo.laneX(e.lane);
        if (e.type === 'star') { emoji('⭐', x, y + Math.sin(r.t * 5 + e.d * 9) * 4, cw * 0.85); continue; }
        if (e.type === 'cones') {
          if (e.hit) { g.save(); g.translate(x + e.spin * cw * 0.7, y); g.rotate(e.spin * 0.9); emoji('🚧', 0, 0, lw * 0.5); g.restore(); }
          else emoji('🚧', x, y, lw * 0.62);
          continue;
        }
        if (e.hit) x += e.spin * cw * 0.35;
        if (e.type === 'truck') {
          car(x, y, cw * 1.08, ch * 1.45, e.colour, true);
          if (e.asleep) emoji('💤', x + cw * 0.75, y - ch * 0.75 + Math.sin(r.t * 3) * 3, cw * 0.7);
          else if (e.wake > -0.6) emoji('❗', x + cw * 0.75, y - ch * 0.75, cw * 0.7);
        } else car(x, y, cw, ch, e.colour, false);
      }
      player(geo);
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
      case 'drive-change': Drive.setup(); break;
    }
  });
  document.addEventListener('input', e => { if (e.target.id === 'paint-text') Paint.words(e.target.value); });
})();
