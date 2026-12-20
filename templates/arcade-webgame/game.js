(() => {
  'use strict';

  // ── Canvas & DOM References ───────────────────────────────────────────────────────────
  const W = 1280;
  const H = 720;
  const SAVE_KEY = 'starlight_drift_v1';
  const PULSE_COST = 5;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const ui = {
    score: document.getElementById('hud-score'),
    combo: document.getElementById('hud-combo'),
    best: document.getElementById('hud-best'),
    wave: document.getElementById('hud-wave'),
    pulseFill: document.getElementById('pulse-fill'),
    btnPulse: document.getElementById('btn-pulse'),
    btnPause: document.getElementById('btn-pause'),
    btnMute: document.getElementById('btn-mute'),
    overlayTitle: document.getElementById('overlay-title'),
    overlayPause: document.getElementById('overlay-pause'),
    overlayOver: document.getElementById('overlay-over'),
    btnStart: document.getElementById('btn-start'),
    btnResume: document.getElementById('btn-resume'),
    btnRetry: document.getElementById('btn-retry'),
    btnRevive: document.getElementById('btn-revive'),
    overScore: document.getElementById('over-score'),
    overBest: document.getElementById('over-best'),
    overWave: document.getElementById('over-wave'),
  };

  // ── Persistent Storage (localStorage → auto-synced to My Game Space on minamisoft.com) ─
  function readSave() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(SAVE_KEY) || '{}');
      return {
        best: Math.max(0, Math.floor(Number(parsed.best) || 0)),
        muted: Boolean(parsed.muted),
      };
    } catch {
      return { best: 0, muted: false };
    }
  }

  function writeSave(data) {
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch { /* storage blocked or full */ }
  }

  const saved = readSave();

  // ── Procedural Web Audio SFX (zero external audio files) ──────────────────────────────
  let audioCtx = null;
  let userMuted = saved.muted;
  let adMuted = false;

  function ensureAudio() {
    if (userMuted || adMuted) return null;
    if (!audioCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, endFreq, duration, type = 'triangle', gainPeak = 0.12) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  const sfx = {
    shard(combo) {
      const base = 520 + Math.min(combo, 12) * 45;
      playTone(base, base * 1.45, 0.14, 'triangle', 0.11);
    },
    pulse() {
      playTone(220, 740, 0.28, 'sine', 0.16);
      playTone(110, 48, 0.34, 'sawtooth', 0.08);
    },
    hit() {
      playTone(170, 42, 0.36, 'sawtooth', 0.16);
    },
    revive() {
      playTone(392, 784, 0.32, 'triangle', 0.14);
    },
    setAdMuted(muted) {
      adMuted = muted;
      if (!audioCtx) return;
      if (muted) audioCtx.suspend().catch(() => {});
      else if (!userMuted) audioCtx.resume().catch(() => {});
    },
  };

  // ── Minami Soft Games Ad SDK Hooks (`window.MinamiGames.ad`) ──────────────────────────
  // On minamisoft.com, free all-ages Arcade games receive window.MinamiGames.ad automatically.
  // Outside minamisoft.com (local dev), window.MinamiGames is undefined and these helpers
  // gracefully resolve as no-ops so the game runs cleanly anywhere.
  let adPaused = false;

  function pauseForAd() {
    adPaused = true;
    keys.clear();
    pointer.active = false;
    sfx.setAdMuted(true);
  }

  function resumeFromAd() {
    adPaused = false;
    lastTime = performance.now();
    sfx.setAdMuted(false);
  }

  async function isRewardedAdAvailable() {
    const fn = window.MinamiGames?.ad?.available;
    if (typeof fn !== 'function') return false;
    try {
      const state = await fn();
      if (typeof state === 'boolean') return state;
      return Boolean(state && state.enabled && state.rewarded);
    } catch {
      return false;
    }
  }

  // ── Game State ────────────────────────────────────────────────────────────────────────
  const keys = new Set();
  const pointer = { active: false, x: W / 2, y: H * 0.72 };

  const stars = Array.from({ length: 130 }, (_, i) => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: i < 85 ? 1.1 : i < 118 ? 1.8 : 2.6,
    speed: i < 85 ? 24 : i < 118 ? 55 : 105,
    alpha: 0.3 + Math.random() * 0.65,
  }));

  const state = {
    mode: 'title', // 'title' | 'playing' | 'paused' | 'gameover'
    score: 0,
    best: saved.best,
    combo: 1,
    comboTimer: 0,
    wave: 1,
    elapsed: 0,
    pulseCharge: 0,
    revivedThisRun: false,
    shake: 0,
    adInFlight: false,
    ship: {
      x: W / 2,
      y: H * 0.75,
      vx: 0,
      vy: 0,
      r: 18,
      tilt: 0,
      invuln: 0,
    },
    meteors: [],
    shards: [],
    particles: [],
    popups: [],
    rings: [],
    meteorCooldown: 0.8,
    shardCooldown: 0.6,
  };

  function syncHud() {
    ui.score.textContent = Math.floor(state.score).toLocaleString('en-US');
    ui.combo.textContent = `x${state.combo}`;
    ui.best.textContent = state.best.toLocaleString('en-US');
    ui.wave.textContent = String(state.wave);
    ui.pulseFill.style.width = `${Math.min(100, Math.round((state.pulseCharge / PULSE_COST) * 100))}%`;
    ui.btnMute.textContent = userMuted ? 'Sound: Off' : 'Sound: On';
    ui.btnPause.textContent = state.mode === 'paused' ? 'Resume' : 'Pause';
  }

  function resetRun() {
    state.mode = 'playing';
    state.score = 0;
    state.combo = 1;
    state.comboTimer = 0;
    state.wave = 1;
    state.elapsed = 0;
    state.pulseCharge = 2;
    state.revivedThisRun = false;
    state.shake = 0;
    state.ship.x = W / 2;
    state.ship.y = H * 0.76;
    state.ship.vx = 0;
    state.ship.vy = 0;
    state.ship.tilt = 0;
    state.ship.invuln = 1.2;
    state.meteors.length = 0;
    state.shards.length = 0;
    state.particles.length = 0;
    state.popups.length = 0;
    state.rings.length = 0;
    state.meteorCooldown = 0.6;
    state.shardCooldown = 0.35;

    ui.overlayTitle.hidden = true;
    ui.overlayPause.hidden = true;
    ui.overlayOver.hidden = true;
    ui.btnRevive.hidden = true;
    ui.btnRevive.disabled = false;

    window.MinamiGames?.step?.('start');
    syncHud();
  }

  // ── Entity Spawners & Helpers ─────────────────────────────────────────────────────────
  function spawnMeteor() {
    const fast = Math.random() < Math.min(0.35, 0.1 + state.wave * 0.03);
    const r = fast ? 16 + Math.random() * 10 : 24 + Math.random() * 24;
    const x = r + Math.random() * (W - r * 2);
    const speedBase = (fast ? 300 : 165) + state.wave * 24;
    const speed = speedBase + Math.random() * 90;
    const vx = (Math.random() - 0.5) * (fast ? 110 : 75);
    const sides = 7 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, () => 0.78 + Math.random() * 0.3);

    state.meteors.push({
      x,
      y: -r - 20,
      vx,
      vy: speed,
      r,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.8,
      fast,
      shape,
    });
  }

  function spawnShard() {
    const golden = Math.random() < 0.16;
    state.shards.push({
      x: 56 + Math.random() * (W - 112),
      y: -26,
      vx: (Math.random() - 0.5) * 40,
      vy: 135 + state.wave * 12 + Math.random() * 45,
      r: golden ? 15 : 12,
      golden,
      phase: Math.random() * Math.PI * 2,
    });
  }

  function spawnBurst(x, y, color, count, speedMax = 260) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 50 + Math.random() * speedMax;
      state.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.4,
        maxLife: 0.75,
        size: 2 + Math.random() * 3.5,
        color,
      });
    }
  }

  function addPopup(x, y, text, color) {
    state.popups.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  function triggerShieldPulse() {
    if (state.mode !== 'playing' || state.pulseCharge < PULSE_COST) return;
    state.pulseCharge = 0;
    state.ship.invuln = Math.max(state.ship.invuln, 1.1);
    state.shake = 12;
    state.rings.push({ x: state.ship.x, y: state.ship.y, r: 24, maxR: 340, life: 0.45, maxLife: 0.45 });
    sfx.pulse();

    let cleared = 0;
    for (let i = state.meteors.length - 1; i >= 0; i--) {
      const m = state.meteors[i];
      if (Math.hypot(m.x - state.ship.x, m.y - state.ship.y) <= 340 + m.r) {
        spawnBurst(m.x, m.y, '#5ce1ff', 14, 240);
        state.meteors.splice(i, 1);
        cleared++;
      }
    }
    if (cleared > 0) {
      const bonus = cleared * 35 * state.combo;
      state.score += bonus;
      addPopup(state.ship.x, state.ship.y - 34, `PULSE +${bonus}`, '#5ce1ff');
    }
    syncHud();
  }

  // ── Game Over & Rewarded Revive Flow ──────────────────────────────────────────────────
  async function triggerGameOver() {
    if (state.mode === 'gameover' || state.adInFlight) return;
    state.mode = 'gameover';
    state.shake = 18;
    sfx.hit();
    spawnBurst(state.ship.x, state.ship.y, '#ff6b6b', 34, 340);
    spawnBurst(state.ship.x, state.ship.y, '#ffd166', 18, 220);

    const finalScore = Math.floor(state.score);
    if (finalScore > state.best) {
      state.best = finalScore;
      writeSave({ best: state.best, muted: userMuted });
    }
    syncHud();

    window.MinamiGames?.step?.('game_over');

    // Show natural-break interstitial on Game Over (respects 60s minimum play & cooldown automatically)
    state.adInFlight = true;
    try {
      await window.MinamiGames?.ad?.interstitial({
        name: 'game_over',
        beforeAd: pauseForAd,
        afterAd: resumeFromAd,
      });
    } catch { /* host unavailable */ }

    const canOfferRevive = !state.revivedThisRun && (await isRewardedAdAvailable());
    state.adInFlight = false;

    ui.overScore.textContent = finalScore.toLocaleString('en-US');
    ui.overBest.textContent = state.best.toLocaleString('en-US');
    ui.overWave.textContent = String(state.wave);
    ui.btnRevive.hidden = !canOfferRevive;
    ui.btnRevive.disabled = false;
    ui.overlayOver.hidden = false;
  }

  function revivePlayer() {
    state.revivedThisRun = true;
    state.mode = 'playing';
    state.ship.invuln = 2.6;
    state.shake = 10;
    state.rings.push({ x: state.ship.x, y: state.ship.y, r: 20, maxR: 420, life: 0.5, maxLife: 0.5 });

    // Clear nearby hazards so the player never spawns inside a meteor
    for (let i = state.meteors.length - 1; i >= 0; i--) {
      const m = state.meteors[i];
      if (Math.hypot(m.x - state.ship.x, m.y - state.ship.y) < 420 + m.r) {
        spawnBurst(m.x, m.y, '#ffd166', 12, 220);
        state.meteors.splice(i, 1);
      }
    }

    ui.overlayOver.hidden = true;
    ui.btnRevive.hidden = true;
    sfx.revive();
    addPopup(state.ship.x, state.ship.y - 40, 'SHIELD REVIVE!', '#ffd166');
    syncHud();
  }

  async function onReviveClick() {
    if (state.adInFlight || state.revivedThisRun) return;
    state.adInFlight = true;
    ui.btnRevive.disabled = true;
    try {
      const res = await window.MinamiGames?.ad?.rewarded({
        name: 'revive',
        beforeAd: pauseForAd,
        afterAd: resumeFromAd,
      });
      if (res?.rewarded) {
        revivePlayer();
      } else {
        ui.btnRevive.disabled = false;
      }
    } catch {
      ui.btnRevive.disabled = false;
    } finally {
      state.adInFlight = false;
    }
  }

  // ── Simulation Step ───────────────────────────────────────────────────────────────────
  function update(dt) {
    // Always drift background stars softly for visual polish
    for (const st of stars) {
      const mult = state.mode === 'playing' ? 1 + state.wave * 0.12 : 0.35;
      st.y += st.speed * mult * dt;
      if (st.y > H + 4) {
        st.y = -4;
        st.x = Math.random() * W;
      }
    }

    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 36);

    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }

    for (let i = state.rings.length - 1; i >= 0; i--) {
      const rg = state.rings[i];
      rg.life -= dt;
      const t = 1 - Math.max(0, rg.life / rg.maxLife);
      rg.r = 24 + (rg.maxR - 24) * t;
      if (rg.life <= 0) state.rings.splice(i, 1);
    }

    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.y -= 48 * dt;
      pop.life -= dt;
      if (pop.life <= 0) state.popups.splice(i, 1);
    }

    if (state.mode !== 'playing') return;

    state.elapsed += dt;
    state.wave = 1 + Math.floor(state.elapsed / 16);
    state.score += dt * (12 + state.wave * 2);

    if (state.comboTimer > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) state.combo = 1;
    }

    // Ship controls: keyboard + smooth mouse/touch follow
    const ship = state.ship;
    if (ship.invuln > 0) ship.invuln = Math.max(0, ship.invuln - dt);

    let ix = 0;
    let iy = 0;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) ix -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) ix += 1;
    if (keys.has('ArrowUp') || keys.has('KeyW')) iy -= 1;
    if (keys.has('ArrowDown') || keys.has('KeyS')) iy += 1;

    if (ix !== 0 || iy !== 0) {
      const len = Math.hypot(ix, iy) || 1;
      const maxSpeed = 540;
      ship.vx = (ix / len) * maxSpeed;
      ship.vy = (iy / len) * maxSpeed;
      ship.x += ship.vx * dt;
      ship.y += ship.vy * dt;
    } else if (pointer.active) {
      const dx = pointer.x - ship.x;
      const dy = pointer.y - ship.y;
      const factor = Math.min(1, dt * 13);
      ship.vx = (dx * factor) / Math.max(dt, 0.008);
      ship.vy = (dy * factor) / Math.max(dt, 0.008);
      ship.x += dx * factor;
      ship.y += dy * factor;
    } else {
      ship.vx *= 0.85;
      ship.vy *= 0.85;
      ship.x += ship.vx * dt;
      ship.y += ship.vy * dt;
    }

    ship.x = Math.max(30, Math.min(W - 30, ship.x));
    ship.y = Math.max(66, Math.min(H - 34, ship.y));
    ship.tilt += (Math.max(-0.4, Math.min(0.4, ship.vx / 900)) - ship.tilt) * Math.min(1, dt * 14);

    // Thruster trail particle
    if (Math.random() < 0.7) {
      state.particles.push({
        x: ship.x + (Math.random() - 0.5) * 8,
        y: ship.y + 20,
        vx: (Math.random() - 0.5) * 30,
        vy: 120 + Math.random() * 80,
        life: 0.24,
        maxLife: 0.24,
        size: 2.5 + Math.random() * 2,
        color: ship.invuln > 0 ? '#ffd166' : '#5ce1ff',
      });
    }

    // Spawners
    state.meteorCooldown -= dt;
    if (state.meteorCooldown <= 0) {
      spawnMeteor();
      const baseGap = Math.max(0.24, 0.78 - state.wave * 0.055);
      state.meteorCooldown = baseGap * (0.75 + Math.random() * 0.5);
    }

    state.shardCooldown -= dt;
    if (state.shardCooldown <= 0) {
      spawnShard();
      state.shardCooldown = 1.05 + Math.random() * 0.55;
    }

    // Shards
    for (let i = state.shards.length - 1; i >= 0; i--) {
      const sh = state.shards[i];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.phase += dt * 5;
      if (sh.y > H + 40) {
        state.shards.splice(i, 1);
        continue;
      }
      if (Math.hypot(sh.x - ship.x, sh.y - ship.y) < sh.r + ship.r + 12) {
        const pts = (sh.golden ? 150 : 50) * state.combo;
        state.score += pts;
        state.combo = Math.min(12, state.combo + 1);
        state.comboTimer = 4.2;
        state.pulseCharge = Math.min(PULSE_COST, state.pulseCharge + (sh.golden ? 2 : 1));
        sfx.shard(state.combo);
        spawnBurst(sh.x, sh.y, sh.golden ? '#ffd166' : '#7ef9ff', 12, 180);
        addPopup(sh.x, sh.y - 12, `+${pts}`, sh.golden ? '#ffd166' : '#7ef9ff');
        state.shards.splice(i, 1);
      }
    }

    // Meteors
    for (let i = state.meteors.length - 1; i >= 0; i--) {
      const m = state.meteors[i];
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.rot += m.spin * dt;
      if (m.y > H + m.r + 40 || m.x < -m.r - 60 || m.x > W + m.r + 60) {
        state.meteors.splice(i, 1);
        continue;
      }
      const dist = Math.hypot(m.x - ship.x, m.y - ship.y);
      if (dist < m.r * 0.82 + ship.r * 0.82) {
        if (ship.invuln > 0) {
          spawnBurst(m.x, m.y, '#ffd166', 14, 220);
          state.meteors.splice(i, 1);
        } else {
          triggerGameOver();
          return;
        }
      }
    }

    syncHud();
  }

  // ── Canvas Renderer ───────────────────────────────────────────────────────────────────
  function render() {
    ctx.save();
    if (state.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    }

    // Cosmic nebula background
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#070b18');
    bg.addColorStop(0.55, '#0d152e');
    bg.addColorStop(1, '#141736');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const neb = ctx.createRadialGradient(W * 0.28, H * 0.3, 40, W * 0.28, H * 0.3, 420);
    neb.addColorStop(0, 'rgba(66, 135, 245, 0.14)');
    neb.addColorStop(1, 'rgba(66, 135, 245, 0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, W, H);

    const neb2 = ctx.createRadialGradient(W * 0.76, H * 0.68, 30, W * 0.76, H * 0.68, 360);
    neb2.addColorStop(0, 'rgba(180, 92, 245, 0.12)');
    neb2.addColorStop(1, 'rgba(180, 92, 245, 0)');
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, W, H);

    // Stars
    for (const st of stars) {
      ctx.fillStyle = `rgba(220, 236, 255, ${st.alpha})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pulse rings
    for (const rg of state.rings) {
      const a = Math.max(0, rg.life / rg.maxLife);
      ctx.strokeStyle = `rgba(92, 225, 255, ${a * 0.85})`;
      ctx.lineWidth = 4 * a + 1;
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Star Shards
    for (const sh of state.shards) {
      ctx.save();
      ctx.translate(sh.x, sh.y);
      ctx.rotate(Math.sin(sh.phase) * 0.25);
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, sh.r * 2.1);
      glow.addColorStop(0, sh.golden ? 'rgba(255, 209, 102, 0.7)' : 'rgba(92, 225, 255, 0.65)');
      glow.addColorStop(1, 'rgba(92, 225, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, sh.r * 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = sh.golden ? '#ffe082' : '#9cf6ff';
      ctx.beginPath();
      ctx.moveTo(0, -sh.r);
      ctx.lineTo(sh.r * 0.72, 0);
      ctx.lineTo(0, sh.r);
      ctx.lineTo(-sh.r * 0.72, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Meteors
    for (const m of state.meteors) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.rot);
      ctx.beginPath();
      for (let i = 0; i < m.shape.length; i++) {
        const ang = (i / m.shape.length) * Math.PI * 2;
        const rad = m.r * m.shape[i];
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = m.fast ? '#5c2c44' : '#353e59';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = m.fast ? '#ff758f' : '#7b8db8';
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (const p of state.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Player Ship
    if (state.mode !== 'gameover') {
      const ship = state.ship;
      ctx.save();
      ctx.translate(ship.x, ship.y);
      ctx.rotate(ship.tilt);

      if (ship.invuln > 0) {
        ctx.strokeStyle = `rgba(255, 209, 102, ${0.45 + 0.35 * Math.sin(performance.now() * 0.02)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, ship.r + 12, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Wings & hull
      ctx.fillStyle = '#e8f4ff';
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.lineTo(20, 18);
      ctx.lineTo(6, 12);
      ctx.lineTo(0, 20);
      ctx.lineTo(-6, 12);
      ctx.lineTo(-20, 18);
      ctx.closePath();
      ctx.fill();

      // Cockpit visor
      ctx.fillStyle = '#4cc9f0';
      ctx.beginPath();
      ctx.ellipse(0, -4, 5, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating score popups
    ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    for (const pop of state.popups) {
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  // ── Main Loop ─────────────────────────────────────────────────────────────────────────
  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    if (!adPaused) {
      update(dt);
      render();
    }
    requestAnimationFrame(frame);
  }

  // ── Input Handlers (Keyboard, Mouse, Touch) ───────────────────────────────────────────
  function canvasPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    };
  }

  let lastTap = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (state.mode !== 'playing') return;
    canvas.setPointerCapture?.(e.pointerId);
    const p = canvasPoint(e.clientX, e.clientY);
    pointer.active = true;
    pointer.x = p.x;
    pointer.y = p.y;
    const now = performance.now();
    if (now - lastTap < 280) triggerShieldPulse();
    lastTap = now;
  });

  canvas.addEventListener('pointermove', (e) => {
    if (state.mode !== 'playing') return;
    if (e.pointerType === 'mouse' && e.buttons === 0 && !pointer.active) return;
    const p = canvasPoint(e.clientX, e.clientY);
    pointer.active = true;
    pointer.x = p.x;
    pointer.y = p.y;
  });

  canvas.addEventListener('pointerup', () => { pointer.active = false; });
  canvas.addEventListener('pointercancel', () => { pointer.active = false; });

  function togglePause() {
    if (adPaused) return;
    if (state.mode === 'playing') {
      state.mode = 'paused';
      ui.overlayPause.hidden = false;
      syncHud();
    } else if (state.mode === 'paused') {
      state.mode = 'playing';
      ui.overlayPause.hidden = true;
      lastTime = performance.now();
      syncHud();
    }
  }

  function toggleMute() {
    userMuted = !userMuted;
    writeSave({ best: state.best, muted: userMuted });
    if (audioCtx) {
      if (userMuted) audioCtx.suspend().catch(() => {});
      else if (!adMuted) audioCtx.resume().catch(() => {});
    }
    syncHud();
  }

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);
    if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (state.mode === 'playing') triggerShieldPulse();
      else if (state.mode === 'title') resetRun();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      togglePause();
    } else if (e.code === 'KeyM') {
      toggleMute();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  ui.btnStart.addEventListener('click', () => { ensureAudio(); resetRun(); });
  ui.btnRetry.addEventListener('click', () => { ensureAudio(); resetRun(); });
  ui.btnResume.addEventListener('click', () => togglePause());
  ui.btnPause.addEventListener('click', () => togglePause());
  ui.btnMute.addEventListener('click', () => toggleMute());
  ui.btnPulse.addEventListener('click', () => triggerShieldPulse());
  ui.btnRevive.addEventListener('click', () => onReviveClick());

  // ── Boot ──────────────────────────────────────────────────────────────────────────────
  syncHud();
  requestAnimationFrame(frame);
})();
