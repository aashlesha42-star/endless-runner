/* ==========================================================================
   TEMPLE RAILS — an endless runner in the spirit of Temple Run / Subway Surfers
   Pure HTML5 canvas, pseudo-3D projection, no external assets.
   ========================================================================== */
'use strict';

(function () {

  /* ------------------------------------------------------------------ *
   *  Constants
   * ------------------------------------------------------------------ */
  var LANE_W    = 1.1;      // distance between lane centres (world units)
  var TRACK_HW  = 2.0;      // half width of the track
  var PLAYER_Z  = 4.2;      // player is pinned at this depth
  var CAM_Y     = 2.35;     // camera height above the ground
  var FAR_Z     = 240;      // spawn depth
  var NEAR_Z    = 0.8;      // nearest rendered depth
  var GRAV      = 26;       // gravity
  var JUMP_V    = 7.6;      // jump impulse
  var SLIDE_T   = 0.55;     // slide duration (s)
  var SPEED0    = 20;
  var SPEED_MAX = 44;
  var BLOCK_H   = 0.78;     // height of a jumpable crate

  var BEST_KEY = 'templerails.best';

  var OB = { BLOCK: 'block', BARRIER: 'barrier', PILLAR: 'pillar', CART: 'cart' };

  /* ------------------------------------------------------------------ *
   *  Small helpers
   * ------------------------------------------------------------------ */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function randInt(a, b) { return Math.floor(rand(a, b + 1)); }

  function rr(c, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  function store(key, val) {
    try { localStorage.setItem(key, String(val)); } catch (e) { /* ignore */ }
  }
  function load(key, def) {
    try {
      var v = localStorage.getItem(key);
      return v === null ? def : v;
    } catch (e) { return def; }
  }

  /* ------------------------------------------------------------------ *
   *  Canvas & projection
   * ------------------------------------------------------------------ */
  var cv = document.getElementById('game');
  var ctx = cv.getContext('2d', { alpha: false });

  var W = 0, H = 0, DPR = 1, F = 1, HORIZON = 0;
  var skyGrad = null, groundGrad = null, vignette = null;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = cv.clientWidth || window.innerWidth;
    H = cv.clientHeight || window.innerHeight;
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    // Focal length: keep the character a sensible size on any aspect ratio
    F = (W < H) ? Math.min(W * 1.6, H * 0.95) : H * 0.62;
    HORIZON = H * 0.36;

    buildGradients();
  }

  function buildGradients() {
    skyGrad = ctx.createLinearGradient(0, 0, 0, HORIZON);
    skyGrad.addColorStop(0.00, '#08202e');
    skyGrad.addColorStop(0.42, '#164a52');
    skyGrad.addColorStop(0.74, '#4e8a72');
    skyGrad.addColorStop(1.00, '#c9a06a');

    groundGrad = ctx.createLinearGradient(0, HORIZON, 0, H);
    groundGrad.addColorStop(0.00, '#4e7a5f');
    groundGrad.addColorStop(0.16, '#2a4c3a');
    groundGrad.addColorStop(0.60, '#152a20');
    groundGrad.addColorStop(1.00, '#0b1a14');

    vignette = ctx.createRadialGradient(W / 2, H * 0.52, Math.min(W, H) * 0.32,
                                        W / 2, H * 0.52, Math.max(W, H) * 0.78);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
  }

  function sx(x, z) { return W * 0.5 + x * (F / z); }
  function sy(y, z) { return HORIZON + (CAM_Y - y) * (F / z); }
  function scaleAt(z) { return F / z; }

  // Draw a world-space polygon. pts = [[x,y,z], ...]
  function poly(pts, fill, stroke) {
    ctx.beginPath();
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      var s = F / p[2];
      var X = W * 0.5 + p[0] * s;
      var Y = HORIZON + (CAM_Y - p[1]) * s;
      if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
    }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }

  function laneX(i) { return (i - 1) * LANE_W; }

  /* ------------------------------------------------------------------ *
   *  Audio (tiny synth, no asset files)
   * ------------------------------------------------------------------ */
  var Sfx = (function () {
    var ac = null, muted = false;

    function ctxOn() {
      if (!ac) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) { try { ac = new AC(); } catch (e) { ac = null; } }
      }
      if (ac && ac.state === 'suspended') { try { ac.resume(); } catch (e) {} }
      return ac;
    }

    function tone(f0, dur, type, vol, f1) {
      if (muted) return;
      var a = ctxOn();
      if (!a) return;
      var t = a.currentTime;
      var o = a.createOscillator();
      var g = a.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t);
      if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(a.destination);
      o.start(t); o.stop(t + dur + 0.02);
    }

    return {
      unlock: function () { ctxOn(); },
      coin:  function () { tone(1046, 0.09, 'triangle', 0.10, 1568); },
      jump:  function () { tone(320, 0.14, 'sine', 0.09, 680); },
      slide: function () { tone(520, 0.18, 'sawtooth', 0.035, 160); },
      hit:   function () { tone(180, 0.34, 'square', 0.14, 55); },
      over:  function () { tone(420, 0.5, 'sine', 0.10, 110); },
      toggle: function () { muted = !muted; return muted; },
      isMuted: function () { return muted; }
    };
  })();

  /* ------------------------------------------------------------------ *
   *  Game state
   * ------------------------------------------------------------------ */
  var mode = 'menu';           // menu | play | paused | dying | over
  var dist = 0;                // metres travelled (world units)
  var speed = SPEED0;
  var coins = 0;
  var best = parseInt(load(BEST_KEY, '0'), 10) || 0;
  var ents = [];               // obstacles + coins
  var fx = [];                 // particles (screen space)
  var nextRowIn = 30;          // distance until the next obstacle row
  var nextCoinIn = 18;
  var dyingT = 0;
  var shake = 0;
  var flash = 0;
  var lastFreeLanes = [0, 1, 2];

  var player = {
    lane: 1, x: 0, y: 0, vy: 0,
    jumping: false, sliding: false, slideT: 0,
    runPhase: 0, tilt: 0
  };

  /* ------------------------------------------------------------------ *
   *  Reset / start / end
   * ------------------------------------------------------------------ */
  function resetGame() {
    dist = 0; speed = SPEED0; coins = 0;
    ents.length = 0; fx.length = 0;
    nextRowIn = 26; nextCoinIn = 14;
    dyingT = 0; shake = 0; flash = 0;
    lastFreeLanes = [0, 1, 2];
    player.lane = 1; player.x = 0; player.y = 0; player.vy = 0;
    player.jumping = false; player.sliding = false; player.slideT = 0;
    player.runPhase = 0; player.tilt = 0;
  }

  function startGame() {
    Sfx.unlock();
    resetGame();
    mode = 'play';
    hide(startScreen); hide(overScreen); hide(pauseScreen);
    show(hud); show(topbar);
    updateHud(true);
  }

  function showGameOver() {
    mode = 'over';
    var score = scoreOf();
    var isBest = score > best;
    if (isBest) { best = score; store(BEST_KEY, best); }

    overScore.textContent = score;
    overCoins.textContent = coins;
    overDist.textContent = Math.floor(dist);
    overBest.textContent = best;
    newBest.classList.toggle('hidden', !isBest);
    overKicker.textContent = isBest ? 'Personal best' : 'Run ended';

    hide(hud); hide(topbar);
    show(overScreen);
  }

  function toMenu() {
    mode = 'menu';
    resetGame();
    hide(overScreen); hide(pauseScreen); hide(hud); hide(topbar);
    show(startScreen);
  }

  function pauseGame() {
    if (mode !== 'play') return;
    mode = 'paused';
    show(pauseScreen);
    hide(topbar);
  }

  function resumeGame() {
    if (mode !== 'paused') return;
    mode = 'play';
    hide(pauseScreen);
    show(topbar);
  }

  function scoreOf() {
    return Math.floor(dist) + coins * 10;
  }

  /* ------------------------------------------------------------------ *
   *  Spawning
   * ------------------------------------------------------------------ */
  function pickType() {
    var r = Math.random();
    if (r < 0.34) return OB.BLOCK;
    if (r < 0.66) return OB.BARRIER;
    if (r < 0.86) return OB.PILLAR;
    return OB.CART;
  }

  function spawnRow() {
    var lanes = [0, 1, 2];
    // shuffle
    for (var i = lanes.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = lanes[i]; lanes[i] = lanes[j]; lanes[j] = t;
    }

    var count = Math.random() < 0.46 ? 1 : 2;
    var blocked = lanes.slice(0, count);

    // Fairness: with two blocked lanes, the surviving lane must be reachable
    if (count === 2) {
      var free = lanes.slice(2);
      var reachable = false;
      for (var k = 0; k < lastFreeLanes.length; k++) {
        if (Math.abs(lastFreeLanes[k] - free[0]) <= 1) { reachable = true; break; }
      }
      if (!reachable) blocked = blocked.slice(0, 1);
    }

    for (var b = 0; b < blocked.length; b++) {
      var lane = blocked[b];
      var type = pickType();
      // never stack a barrier and a full blocker in the same row in a way
      // that leaves only a jump-or-slide lane
      ents.push({
        kind: 'obs', type: type, lane: lane,
        z: FAR_Z * 0.86 + rand(0, 6),
        pz: FAR_Z,
        dead: false
      });
    }

    var freeLanes = [0, 1, 2].filter(function (l) { return blocked.indexOf(l) === -1; });
    lastFreeLanes = freeLanes;
  }

  function spawnCoinRun() {
    var lane = randInt(0, 2);
    var n = randInt(4, 6);
    var z0 = FAR_Z * 0.88;
    var arc = Math.random() < 0.3;
    for (var i = 0; i < n; i++) {
      var z = z0 + i * 1.7;
      var clash = false;
      for (var e = 0; e < ents.length; e++) {
        var o = ents[e];
        if (o.kind === 'obs' && o.lane === lane && Math.abs(o.z - z) < 3.2) { clash = true; break; }
      }
      if (clash) continue;
      var y = 0.85;
      if (arc) y = 0.85 + Math.sin((i / (n - 1)) * Math.PI) * 0.9;
      ents.push({ kind: 'coin', lane: lane, z: z, y: y, dead: false, spin: Math.random() * 6.28 });
    }
  }

  /* ------------------------------------------------------------------ *
   *  Input actions
   * ------------------------------------------------------------------ */
  function moveLane(dir) {
    if (mode !== 'play') return;
    var nl = clamp(player.lane + dir, 0, 2);
    if (nl !== player.lane) {
      player.lane = nl;
      player.tilt = dir * 0.35;
    }
  }

  function doJump() {
    if (mode !== 'play') return;
    if (player.jumping) return;
    player.sliding = false;
    player.slideT = 0;
    player.jumping = true;
    player.vy = JUMP_V;
    Sfx.jump();
  }

  function doSlide() {
    if (mode !== 'play') return;
    if (player.jumping) {          // fast-fall into a slide
      player.vy = Math.min(player.vy, -14);
    }
    if (!player.sliding) Sfx.slide();
    player.sliding = true;
    player.slideT = SLIDE_T;
  }

  /* ------------------------------------------------------------------ *
   *  Update
   * ------------------------------------------------------------------ */
  function stepIdle(dt) {
    dist += 13 * dt;
    player.runPhase += dt * 6.5;
    player.x += (0 - player.x) * Math.min(1, dt * 6);
  }

  function step(dt) {
    if (mode === 'dying') {
      dyingT += dt;
      shake = Math.max(0, shake - dt * 2.2);
      if (dyingT > 0.7) { showGameOver(); Sfx.over(); }
      return;
    }

    speed = Math.min(SPEED_MAX, SPEED0 + dist * 0.018);
    var dz = speed * dt;
    dist += dz;

    /* --- player motion --- */
    var targetX = laneX(player.lane);
    player.x += (targetX - player.x) * Math.min(1, dt * 19);
    player.tilt += (0 - player.tilt) * Math.min(1, dt * 8);

    if (player.jumping) {
      player.y += player.vy * dt;
      player.vy -= GRAV * dt;
      if (player.y <= 0) {
        player.y = 0; player.vy = 0; player.jumping = false;
        puff(player.x, 0);
      }
    }

    if (player.sliding) {
      player.slideT -= dt;
      if (player.slideT <= 0) player.sliding = false;
    }

    player.runPhase += dt * (5.5 + speed * 0.32);

    /* --- spawning --- */
    nextRowIn -= dz;
    if (nextRowIn <= 0) {
      spawnRow();
      nextRowIn = Math.max(16, speed * 0.85 + 6) + rand(-1.5, 2.5);
    }
    nextCoinIn -= dz;
    if (nextCoinIn <= 0) {
      spawnCoinRun();
      nextCoinIn = rand(16, 30);
    }

    /* --- move entities & collide --- */
    for (var i = ents.length - 1; i >= 0; i--) {
      var e = ents[i];
      e.pz = e.z;
      e.z -= dz;

      if (e.kind === 'coin') {
        e.spin += dt * 4.2;
        if (!e.dead && e.z < PLAYER_Z + 0.8 && e.z > PLAYER_Z - 0.8) {
          if (Math.abs(player.x - laneX(e.lane)) < 0.75 &&
              Math.abs((player.y + 0.75) - e.y) < 1.15) {
            e.dead = true;
            coins++;
            Sfx.coin();
            sparkle(laneX(e.lane), e.y, e.z);
            updateHud();
          }
        }
      } else if (!e.dead) {
        // swept crossing of the player plane
        if (e.pz > PLAYER_Z && e.z <= PLAYER_Z) {
          var myLane = Math.round(player.x / LANE_W) + 1;
          if (myLane === e.lane) {
            var hit = false;
            if (e.type === OB.BLOCK)      hit = player.y < BLOCK_H * 0.82;
            else if (e.type === OB.BARRIER) hit = !player.sliding;
            else                          hit = true;

            if (hit) {
              crash(e);
              return;
            }
          }
        }
      }

      if (e.z < PLAYER_Z - 2.5) { ents.splice(i, 1); continue; }
      if (e.dead && e.kind === 'coin') { ents.splice(i, 1); }
    }

    /* --- effects --- */
    if (flash > 0) flash = Math.max(0, flash - dt * 3);
    updateFx(dt);
    updateHud();
  }

  function crash(e) {
    mode = 'dying';
    dyingT = 0;
    shake = 1;
    flash = 0.55;
    Sfx.hit();
    console.log('HIT type=' + e.type + ' lane=' + e.lane + ' px=' + player.x.toFixed(2) +
                ' pl=' + player.lane + ' y=' + player.y.toFixed(2) +
                ' sliding=' + player.sliding + ' speed=' + speed.toFixed(1));
    burst(player.x, 0.7);
    e.dead = true;
  }

  /* ------------------------------------------------------------------ *
   *  Particles (screen space)
   * ------------------------------------------------------------------ */
  function puff(worldX, worldY) {
    var s = scaleAt(PLAYER_Z);
    var X = W * 0.5 + worldX * s;
    var Y = HORIZON + (CAM_Y - worldY) * s;
    for (var i = 0; i < 7; i++) {
      fx.push({
        x: X + rand(-12, 12), y: Y + rand(-4, 4),
        vx: rand(-40, 40), vy: rand(-60, -10),
        life: 0.45, max: 0.45, r: rand(2, 6),
        col: '210,215,200'
      });
    }
  }

  function sparkle(worldX, worldY, z) {
    var s = scaleAt(Math.max(z, 1));
    var X = W * 0.5 + worldX * s;
    var Y = HORIZON + (CAM_Y - worldY) * s;
    for (var i = 0; i < 9; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = rand(50, 190);
      fx.push({
        x: X, y: Y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
        life: 0.5, max: 0.5, r: rand(1.5, 3.5),
        col: '245,196,81'
      });
    }
  }

  function burst(worldX, worldY) {
    var s = scaleAt(PLAYER_Z);
    var X = W * 0.5 + worldX * s;
    var Y = HORIZON + (CAM_Y - worldY) * s;
    for (var i = 0; i < 22; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = rand(60, 320);
      fx.push({
        x: X, y: Y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        life: 0.8, max: 0.8, r: rand(2, 5),
        col: i % 3 === 0 ? '245,196,81' : '190,90,60'
      });
    }
  }

  function updateFx(dt) {
    for (var i = fx.length - 1; i >= 0; i--) {
      var p = fx[i];
      p.life -= dt;
      if (p.life <= 0) { fx.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      p.vx *= 0.98;
    }
  }

  /* ------------------------------------------------------------------ *
   *  Rendering — backdrop
   * ------------------------------------------------------------------ */
  function drawSky() {
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, HORIZON + 2);

    // sun glow
    var sunX = W * 0.5 - player.x * 6;
    var sunY = HORIZON - H * 0.075;
    var g = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, H * 0.30);
    g.addColorStop(0, 'rgba(255,224,170,0.85)');
    g.addColorStop(0.28, 'rgba(255,196,120,0.34)');
    g.addColorStop(1, 'rgba(255,180,110,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sunX, sunY, H * 0.30, 0, 6.2832);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,232,190,0.92)';
    ctx.beginPath();
    ctx.arc(sunX, sunY, H * 0.045, 0, 6.2832);
    ctx.fill();
  }

  function drawTemple() {
    // stepped temple silhouette on the horizon, with parallax
    var par = -player.x * 14;
    var cx = W * 0.5 + par;
    var baseY = HORIZON + 3;
    var bw = Math.min(W * 0.58, H * 0.78);
    var tiers = 6;
    var th = H * 0.045;

    for (var i = 0; i < tiers; i++) {
      var t = i / tiers;
      var w = bw * (1 - t * 0.66);
      var y = baseY - (i + 1) * th;
      ctx.fillStyle = i % 2 ? 'rgba(21,47,49,0.92)' : 'rgba(26,56,58,0.92)';
      ctx.fillRect(cx - w / 2, y, w, th + 1);
    }

    var topW = bw * 0.34;
    var topY = baseY - tiers * th;

    // shrine on top
    ctx.fillStyle = 'rgba(30,62,64,0.95)';
    ctx.fillRect(cx - topW * 0.42, topY - H * 0.032, topW * 0.84, H * 0.032);
    ctx.beginPath();
    ctx.moveTo(cx - topW * 0.5, topY - H * 0.032);
    ctx.lineTo(cx + topW * 0.5, topY - H * 0.032);
    ctx.lineTo(cx, topY - H * 0.085);
    ctx.closePath();
    ctx.fill();

    // central stairway
    var sw = bw * 0.12;
    ctx.fillStyle = 'rgba(14,34,36,0.9)';
    ctx.fillRect(cx - sw / 2, baseY - H * 0.14, sw, H * 0.14);

    // doorway glow
    var dg = ctx.createRadialGradient(cx, baseY - H * 0.055, 0, cx, baseY - H * 0.055, sw * 1.4);
    dg.addColorStop(0, 'rgba(255,180,90,0.55)');
    dg.addColorStop(1, 'rgba(255,160,70,0)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(cx, baseY - H * 0.055, sw * 1.4, 0, 6.2832);
    ctx.fill();

    // flanking towers
    ctx.fillStyle = 'rgba(18,42,44,0.92)';
    ctx.fillRect(cx - bw * 0.68, baseY - H * 0.10, bw * 0.12, H * 0.10);
    ctx.fillRect(cx + bw * 0.56, baseY - H * 0.10, bw * 0.12, H * 0.10);
    ctx.beginPath();
    ctx.moveTo(cx - bw * 0.70, baseY - H * 0.10);
    ctx.lineTo(cx - bw * 0.54, baseY - H * 0.10);
    ctx.lineTo(cx - bw * 0.62, baseY - H * 0.135);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + bw * 0.54, baseY - H * 0.10);
    ctx.lineTo(cx + bw * 0.70, baseY - H * 0.10);
    ctx.lineTo(cx + bw * 0.62, baseY - H * 0.135);
    ctx.closePath();
    ctx.fill();
  }

  function drawCanopy(yBase, radius, color, parallax, step) {
    var off = (dist * parallax) % (radius * 2.4);
    ctx.fillStyle = color;
    for (var x = -radius * 3; x < W + radius * 3; x += step) {
      ctx.beginPath();
      ctx.arc(x - off, yBase, radius, Math.PI, 0);
      ctx.fill();
    }
  }

  function drawBackdrop() {
    drawCanopy(HORIZON - H * 0.028, H * 0.055, 'rgba(18,44,42,0.55)', 1.1, H * 0.075);
    drawTemple();
    drawCanopy(HORIZON - H * 0.012, H * 0.045, 'rgba(12,32,30,0.9)', 2.2, H * 0.06);
  }

  /* ------------------------------------------------------------------ *
   *  Rendering — ground, track, props
   * ------------------------------------------------------------------ */
  function drawGround() {
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, HORIZON, W, H - HORIZON);

    // track slab
    poly([
      [-TRACK_HW, 0, NEAR_Z], [TRACK_HW, 0, NEAR_Z],
      [TRACK_HW, 0, 130], [-TRACK_HW, 0, 130]
    ], '#4b5546');

    // ballast shoulder
    poly([
      [-TRACK_HW, 0, NEAR_Z], [-TRACK_HW + 0.22, 0, NEAR_Z],
      [-TRACK_HW + 0.22, 0, 130], [-TRACK_HW, 0, 130]
    ], '#39402f');
    poly([
      [TRACK_HW - 0.22, 0, NEAR_Z], [TRACK_HW, 0, NEAR_Z],
      [TRACK_HW, 0, 130], [TRACK_HW - 0.22, 0, 130]
    ], '#39402f');

    // sleepers
    var gap = 1.9;
    var phase = dist % gap;
    ctx.fillStyle = '#3a2f24';
    for (var i = 0; i < 44; i++) {
      var z = NEAR_Z + i * gap - phase;
      if (z < NEAR_Z) continue;
      var z2 = z + 0.5;
      if (z > 120) break;
      var a = clamp(1.4 - z / 110, 0.05, 1);
      ctx.globalAlpha = a;
      poly([
        [-TRACK_HW + 0.18, 0.012, z], [TRACK_HW - 0.18, 0.012, z],
        [TRACK_HW - 0.18, 0.012, z2], [-TRACK_HW + 0.18, 0.012, z2]
      ], '#3a2f24');
    }
    ctx.globalAlpha = 1;

    // rails
    var railX = TRACK_HW - 0.3;
    var rw = 0.075;
    poly([
      [-railX - rw, 0.06, NEAR_Z], [-railX + rw, 0.06, NEAR_Z],
      [-railX + rw, 0.06, 130], [-railX - rw, 0.06, 130]
    ], '#9aa3a6');
    poly([
      [railX - rw, 0.06, NEAR_Z], [railX + rw, 0.06, NEAR_Z],
      [railX + rw, 0.06, 130], [railX - rw, 0.06, 130]
    ], '#9aa3a6');

    // lane seams
    ctx.strokeStyle = 'rgba(20,30,24,0.30)';
    ctx.lineWidth = 1;
    for (var s = -1; s <= 1; s += 2) {
      var x = s * (LANE_W / 2);
      ctx.beginPath();
      ctx.moveTo(sx(x, NEAR_Z), sy(0.01, NEAR_Z));
      ctx.lineTo(sx(x, 110), sy(0.01, 110));
      ctx.stroke();
    }

    // haze at the horizon
    var fg = ctx.createLinearGradient(0, HORIZON - H * 0.015, 0, HORIZON + H * 0.085);
    fg.addColorStop(0, 'rgba(138,166,144,0.72)');
    fg.addColorStop(1, 'rgba(128,156,136,0)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, HORIZON - H * 0.015, W, H * 0.10);
  }

  function drawBush(x, z, seed) {
    var s = F / z;
    var X = W * 0.5 + x * s;
    var baseY = HORIZON + CAM_Y * s;
    var r = 0.62 * s;
    var a = clamp(1.5 - z / 90, 0.1, 1);
    ctx.globalAlpha = a;

    var shades = ['#1d3a2b', '#234632', '#16301f'];
    for (var i = 0; i < 3; i++) {
      var ox = (i - 1) * r * 0.62 + Math.sin(seed + i) * r * 0.12;
      var oy = -r * (0.42 + (i % 2) * 0.22);
      ctx.fillStyle = shades[(i + seed) % 3];
      ctx.beginPath();
      ctx.ellipse(X + ox, baseY + oy, r * 0.62, r * 0.55, 0, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawProps() {
    // foliage lining the line
    var bGap = 6.4;
    var bPhase = dist % bGap;
    for (var b = 26; b >= 0; b--) {
      var bz = NEAR_Z + b * bGap - bPhase;
      if (bz < NEAR_Z + 0.5 || bz > 165) continue;
      drawBush(-(TRACK_HW + 1.15), bz, b);
      drawBush(TRACK_HW + 1.15, bz + 2.1, b + 7);
    }

    // torch posts
    var spacing = 9;
    var phase = dist % spacing;
    for (var i = 12; i >= 0; i--) {
      var z = NEAR_Z + i * spacing - phase;
      if (z < NEAR_Z + 0.4 || z > 150) continue;
      var a = clamp(1.45 - z / 95, 0.1, 1);
      ctx.globalAlpha = a;
      drawTorchPost(-(TRACK_HW + 0.62), z);
      drawTorchPost(TRACK_HW + 0.62, z);
    }
    ctx.globalAlpha = 1;
  }

  function drawTorchPost(x, z) {
    var s = F / z;
    var baseY = HORIZON + CAM_Y * s;
    var topY = HORIZON + (CAM_Y - 2.6) * s;
    var w = Math.max(1.2, 0.22 * s);

    // column
    var g = ctx.createLinearGradient(x * s + W / 2 - w, 0, x * s + W / 2 + w, 0);
    g.addColorStop(0, '#3b4a3c');
    g.addColorStop(0.5, '#5b6b52');
    g.addColorStop(1, '#2c3830');
    ctx.fillStyle = g;
    ctx.fillRect(W * 0.5 + x * s - w, topY, w * 2, baseY - topY);

    // capital
    ctx.fillStyle = '#66755a';
    ctx.fillRect(W * 0.5 + x * s - w * 1.7, topY - w * 0.9, w * 3.4, w * 1.1);

    // flame
    if (z < 90) {
      var flick = 0.8 + Math.sin(dist * 0.7 + z) * 0.2;
      var fx0 = W * 0.5 + x * s;
      var fy0 = topY - w * 1.2;
      var r = Math.max(2, 0.34 * s) * flick;
      var fg = ctx.createRadialGradient(fx0, fy0, 0, fx0, fy0, r * 3.4);
      fg.addColorStop(0, 'rgba(255,214,140,0.85)');
      fg.addColorStop(0.4, 'rgba(255,150,60,0.35)');
      fg.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.arc(fx0, fy0, r * 3.4, 0, 6.2832); ctx.fill();

      ctx.fillStyle = '#ffd88a';
      ctx.beginPath();
      ctx.ellipse(fx0, fy0, r * 0.5, r * 0.9, 0, 0, 6.2832);
      ctx.fill();
    }
  }

  /* ------------------------------------------------------------------ *
   *  Rendering — obstacles & coins
   * ------------------------------------------------------------------ */
  function fogAlpha(z) { return clamp(1.5 - z / 100, 0.12, 1); }

  function drawObstacle(e) {
    var x = laneX(e.lane);
    var z = e.z;
    if (z < NEAR_Z) return;
    var dz = z - PLAYER_Z;
    if (dz < 0.7) return;                       // already passed the runner
    var fade = clamp(dz / 2.2, 0, 1);
    var s = F / z;
    ctx.globalAlpha = fogAlpha(z) * fade;

    if (e.type === OB.BLOCK) {
      // stone crate / fallen log you jump over
      var hw = 0.46, h = BLOCK_H;
      poly([
        [x - hw, 0, z], [x + hw, 0, z], [x + hw, h, z], [x - hw, h, z]
      ], '#6a6350');
      poly([
        [x - hw, h, z], [x + hw, h, z], [x + hw, h, z + 0.85], [x - hw, h, z + 0.85]
      ], '#8a8266');
      // straps
      var X0 = W * 0.5 + (x - hw) * s, X1 = W * 0.5 + (x + hw) * s;
      var Y0 = HORIZON + (CAM_Y - h) * s, Y1 = HORIZON + CAM_Y * s;
      ctx.fillStyle = 'rgba(40,34,24,0.55)';
      ctx.fillRect(X0 + (X1 - X0) * 0.18, Y0, Math.max(1, (X1 - X0) * 0.12), Y1 - Y0);
      ctx.fillRect(X0 + (X1 - X0) * 0.70, Y0, Math.max(1, (X1 - X0) * 0.12), Y1 - Y0);
      // moss
      ctx.fillStyle = 'rgba(86,124,72,0.5)';
      ctx.fillRect(X0, Y0, X1 - X0, Math.max(1, (Y1 - Y0) * 0.14));

    } else if (e.type === OB.BARRIER) {
      // hanging stone beam with vines — slide under
      var bw = 0.52, yTop = 1.62, yBot = 1.02;
      poly([
        [x - bw, yBot, z], [x + bw, yBot, z], [x + bw, yTop, z], [x - bw, yTop, z]
      ], '#7c7360');
      poly([
        [x - bw, yTop, z], [x + bw, yTop, z], [x + bw, yTop, z + 0.5], [x - bw, yTop, z + 0.5]
      ], '#9a9077');
      // vines
      ctx.strokeStyle = 'rgba(74,116,64,0.9)';
      ctx.lineWidth = Math.max(1, 0.045 * s);
      for (var v = 0; v < 6; v++) {
        var vx = x - bw + (v + 0.5) * (2 * bw / 6);
        ctx.beginPath();
        ctx.moveTo(W * 0.5 + vx * s, HORIZON + (CAM_Y - yBot) * s);
        ctx.lineTo(W * 0.5 + vx * s + Math.sin(dist + v) * 0.03 * s,
                   HORIZON + (CAM_Y - (yBot - 0.34 - (v % 2) * 0.12)) * s);
        ctx.stroke();
      }
      // side posts
      ctx.fillStyle = '#5d5545';
      var pw = Math.max(1, 0.09 * s);
      ctx.fillRect(W * 0.5 + (x - bw) * s - pw, HORIZON + (CAM_Y - yTop) * s, pw, (CAM_Y) * s - (CAM_Y - yTop) * s);
      ctx.fillRect(W * 0.5 + (x + bw) * s, HORIZON + (CAM_Y - yTop) * s, pw, (CAM_Y) * s - (CAM_Y - yTop) * s);

    } else if (e.type === OB.PILLAR) {
      // stone statue column — change lane
      var pw2 = 0.44, ph = 2.35;
      poly([
        [x - pw2, 0, z], [x + pw2, 0, z], [x + pw2, ph, z], [x - pw2, ph, z]
      ], '#6d6552');
      poly([
        [x - pw2, ph, z], [x + pw2, ph, z], [x + pw2, ph, z + 0.7], [x - pw2, ph, z + 0.7]
      ], '#8b8268');
      // carved face
      var cx0 = W * 0.5 + x * s;
      var eyeY = HORIZON + (CAM_Y - (ph - 0.45)) * s;
      ctx.fillStyle = 'rgba(24,20,14,0.8)';
      ctx.fillRect(cx0 - 0.22 * s, eyeY, Math.max(1, 0.13 * s), Math.max(1, 0.07 * s));
      ctx.fillRect(cx0 + 0.09 * s, eyeY, Math.max(1, 0.13 * s), Math.max(1, 0.07 * s));
      ctx.fillStyle = 'rgba(24,20,14,0.35)';
      ctx.fillRect(cx0 - 0.03 * s, eyeY + 0.10 * s, Math.max(1, 0.06 * s), Math.max(1, 0.18 * s));

    } else {
      // rail cart — change lane
      var cw = 0.5, ch = 0.95;
      poly([
        [x - cw, 0.12, z], [x + cw, 0.12, z], [x + cw, ch, z], [x - cw, ch, z]
      ], '#5d4530');
      poly([
        [x - cw, ch, z], [x + cw, ch, z], [x + cw, ch, z + 1.0], [x - cw, ch, z + 1.0]
      ], '#7a5b3d');
      // metal band
      ctx.fillStyle = '#8f9a9d';
      ctx.fillRect(W * 0.5 + (x - cw) * s, HORIZON + (CAM_Y - ch * 0.62) * s,
                   (2 * cw) * s, Math.max(1, 0.07 * s));
      // wheels
      ctx.fillStyle = '#232a2c';
      ctx.beginPath();
      ctx.arc(W * 0.5 + (x - cw * 0.55) * s, HORIZON + (CAM_Y - 0.1) * s, Math.max(1, 0.1 * s), 0, 6.2832);
      ctx.arc(W * 0.5 + (x + cw * 0.55) * s, HORIZON + (CAM_Y - 0.1) * s, Math.max(1, 0.1 * s), 0, 6.2832);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
  }

  function drawCoin(e) {
    var z = e.z;
    if (z < NEAR_Z) return;
    var dzc = z - PLAYER_Z;
    if (dzc < 0.5) return;
    var fadeC = clamp(dzc / 1.4, 0, 1);
    var s = F / z;
    var X = W * 0.5 + laneX(e.lane) * s;
    var Y = HORIZON + (CAM_Y - e.y) * s;
    var r = 0.17 * s;
    var w = Math.abs(Math.cos(e.spin)) * r + r * 0.12;

    ctx.globalAlpha = fogAlpha(z) * fadeC;

    // glow
    var g = ctx.createRadialGradient(X, Y, 0, X, Y, r * 3);
    g.addColorStop(0, 'rgba(255,214,120,0.42)');
    g.addColorStop(1, 'rgba(255,200,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(X, Y, r * 3, 0, 6.2832); ctx.fill();

    ctx.beginPath();
    ctx.ellipse(X, Y, Math.max(1, w), Math.max(1, r), 0, 0, 6.2832);
    var cg = ctx.createLinearGradient(X - w, Y - r, X + w, Y + r);
    cg.addColorStop(0, '#fff0b8');
    cg.addColorStop(0.5, '#f5c451');
    cg.addColorStop(1, '#b8791a');
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,74,10,0.65)';
    ctx.lineWidth = Math.max(1, 0.02 * s);
    ctx.stroke();

    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   *  Rendering — the runner
   * ------------------------------------------------------------------ */
  function drawRunner() {
    var s = scaleAt(PLAYER_Z);
    var feetX = W * 0.5 + player.x * s;
    var groundY = HORIZON + CAM_Y * s;
    var feetY = groundY - player.y * s;
    var u = s * 0.84;

    // contact shadow
    var shA = clamp(1 - player.y * 0.5, 0.15, 1);
    ctx.fillStyle = 'rgba(0,0,0,' + (0.36 * shA).toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(feetX, groundY + u * 0.03, 0.34 * u * (1 + player.y * 0.18),
                0.10 * u * (1 + player.y * 0.15), 0, 0, 6.2832);
    ctx.fill();

    ctx.save();
    ctx.translate(feetX, feetY);
    if (player.tilt) ctx.rotate(player.tilt * 0.28);
    if (player.sliding) { ctx.scale(1.14, 0.52); ctx.rotate(-0.05); }

    var swing = Math.sin(player.runPhase);
    var swing2 = -swing;

    var C_SKIN    = '#d99b6c';
    var C_SHIRT   = '#3f6f57';
    var C_SHIRT_D = '#2f5744';
    var C_PACK    = '#8a5a30';
    var C_PACK_D  = '#6d4525';
    var C_PANT    = '#c2a077';
    var C_BOOT    = '#33251a';
    var C_HAT     = '#e8c884';
    var C_SCARF   = '#b8442f';

    var HIP_Y = -0.72 * u;
    var SH_Y  = -1.34 * u;

    function limb(x0, y0, ang, len, w, col) {
      ctx.save();
      ctx.translate(x0, y0);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      rr(ctx, -w / 2, 0, w, len, w / 2);
      ctx.fill();
      ctx.restore();
    }

    // ---- legs
    var legA, legB;
    if (player.jumping)      { legA = -0.78; legB = 0.42; }
    else if (player.sliding) { legA = -1.25; legB = -0.55; }
    else                     { legA = swing * 0.19; legB = swing2 * 0.19; }

    limb(-0.105 * u, HIP_Y, legA, 0.70 * u, 0.16 * u, C_PANT);
    limb( 0.105 * u, HIP_Y, legB, 0.70 * u, 0.16 * u, C_PANT);

    // boots
    [-0.105, 0.105].forEach(function (hx, i) {
      var a = i ? legB : legA;
      ctx.save();
      ctx.translate(hx * u, HIP_Y);
      ctx.rotate(a);
      ctx.fillStyle = C_BOOT;
      rr(ctx, -0.10 * u, 0.62 * u, 0.20 * u, 0.15 * u, 0.06 * u);
      ctx.fill();
      ctx.restore();
    });

    // ---- torso
    ctx.fillStyle = C_SHIRT;
    rr(ctx, -0.235 * u, -1.42 * u, 0.47 * u, 0.74 * u, 0.14 * u);
    ctx.fill();

    // ---- arms
    var armA = player.jumping ? -2.30 : (player.sliding ? -1.05 : -0.16 - swing2 * 0.42);
    var armB = player.jumping ? -2.30 : (player.sliding ? -1.05 :  0.16 - swing * 0.42);
    limb(-0.255 * u, SH_Y, armA, 0.50 * u, 0.115 * u, C_SHIRT_D);
    limb( 0.255 * u, SH_Y, armB, 0.50 * u, 0.115 * u, C_SHIRT_D);

    ctx.fillStyle = C_SKIN;
    [[-0.255 * u, SH_Y, armA], [0.255 * u, SH_Y, armB]].forEach(function (a) {
      ctx.save();
      ctx.translate(a[0], a[1]); ctx.rotate(a[2]);
      ctx.beginPath(); ctx.arc(0, 0.51 * u, 0.062 * u, 0, 6.2832); ctx.fill();
      ctx.restore();
    });

    // ---- backpack (we watch the runner from behind)
    ctx.fillStyle = C_PACK;
    rr(ctx, -0.175 * u, -1.32 * u, 0.35 * u, 0.48 * u, 0.10 * u);
    ctx.fill();
    ctx.fillStyle = C_PACK_D;
    rr(ctx, -0.145 * u, -1.10 * u, 0.29 * u, 0.16 * u, 0.05 * u);
    ctx.fill();
    ctx.fillStyle = 'rgba(52,36,22,0.5)';
    ctx.fillRect(-0.205 * u, -1.40 * u, 0.05 * u, 0.16 * u);
    ctx.fillRect( 0.155 * u, -1.40 * u, 0.05 * u, 0.16 * u);

    // ---- neck & head
    ctx.fillStyle = C_SKIN;
    ctx.fillRect(-0.05 * u, -1.50 * u, 0.10 * u, 0.10 * u);
    ctx.beginPath();
    ctx.arc(0, -1.60 * u, 0.155 * u, 0, 6.2832);
    ctx.fill();

    // hair under the brim
    ctx.fillStyle = '#3b2a1d';
    ctx.beginPath();
    ctx.arc(0, -1.615 * u, 0.155 * u, 0.18, Math.PI - 0.18);
    ctx.fill();

    // ---- pith helmet
    ctx.fillStyle = C_HAT;
    ctx.beginPath();
    ctx.ellipse(0, -1.685 * u, 0.245 * u, 0.062 * u, 0, 0, 6.2832);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -1.70 * u, 0.155 * u, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = 'rgba(150,110,58,0.45)';
    ctx.fillRect(-0.155 * u, -1.715 * u, 0.31 * u, 0.028 * u);

    // ---- scarf
    var fl = Math.sin(player.runPhase * 2) * 0.05;
    ctx.fillStyle = C_SCARF;
    ctx.beginPath();
    ctx.moveTo(-0.085 * u, -1.46 * u);
    ctx.lineTo( 0.085 * u, -1.46 * u);
    ctx.lineTo( 0.12 * u + fl * u, -1.20 * u);
    ctx.lineTo( 0.00 * u, -1.24 * u);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  /* ------------------------------------------------------------------ *
   *  Autopilot (used by the headless playtest only)
   * ------------------------------------------------------------------ */
  var botActs = 0, botSeen = 0;

  function lanePressure(L) {
    // distance to the nearest obstacle sitting in lane L
    var minD = 1e9;
    for (var i = 0; i < ents.length; i++) {
      var e = ents[i];
      if (e.kind !== 'obs' || e.dead || e.lane !== L) continue;
      var d = e.z - PLAYER_Z;
      if (d > -1 && d < minD) minD = d;
    }
    return minD;
  }

  function botThink() {
    var myLane = Math.round(player.x / LANE_W) + 1;
    var near = null, nearD = 1e9;
    for (var i = 0; i < ents.length; i++) {
      var e = ents[i];
      if (e.kind !== 'obs' || e.dead || e.lane !== myLane) continue;
      var d = e.z - PLAYER_Z;
      if (d > 0 && d < nearD) { nearD = d; near = e; }
    }
    if (!near) return;
    botSeen++;

    if (near.type === OB.BLOCK) {
      if (nearD < 0.26 * speed) { doJump(); botActs++; }
      return;
    }
    if (near.type === OB.BARRIER) {
      if (nearD < 0.42 * speed) { doSlide(); botActs++; }
      return;
    }
    if (nearD > 15) return;

    // full blocker: hop to the emptiest neighbouring lane
    var bestL = myLane, bestScore = lanePressure(myLane);
    for (var L = 0; L <= 2; L++) {
      if (L === myLane) continue;
      var sc = lanePressure(L);
      if (sc > bestScore + 1) { bestScore = sc; bestL = L; }
    }
    if (bestL !== myLane) { moveLane(bestL > myLane ? 1 : -1); botActs++; }
  }

  /* ------------------------------------------------------------------ *
   *  Render entry point
   * ------------------------------------------------------------------ */
  function render() {
    ctx.save();

    // camera shake
    if (shake > 0) {
      var m = shake * shake * 16;
      ctx.translate(rand(-m, m), rand(-m, m));
    }

    drawSky();
    drawBackdrop();

    ctx.save();
    // slight vertical bob while running
    var bob = Math.sin(player.runPhase * 2) * (mode === 'play' ? 1.4 : 0.6);
    ctx.translate(0, bob);

    drawGround();
    drawProps();

    // entities far -> near, player inserted at its depth
    var far = [], near = [];
    for (var i = 0; i < ents.length; i++) {
      (ents[i].z > PLAYER_Z + 0.15 ? far : near).push(ents[i]);
    }
    far.sort(function (a, b) { return b.z - a.z; });
    near.sort(function (a, b) { return b.z - a.z; });

    for (var f = 0; f < far.length; f++) {
      if (far[f].kind === 'coin') drawCoin(far[f]); else drawObstacle(far[f]);
    }

    drawRunner();

    for (var n = 0; n < near.length; n++) {
      if (near[n].kind === 'coin') drawCoin(near[n]); else drawObstacle(near[n]);
    }

    // particles
    for (var p = 0; p < fx.length; p++) {
      var q = fx[p];
      var a = clamp(q.life / q.max, 0, 1);
      ctx.fillStyle = 'rgba(' + q.col + ',' + a.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(q.x, q.y, q.r * (0.4 + a * 0.6), 0, 6.2832);
      ctx.fill();
    }

    ctx.restore();

    // vignette
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);

    // hit flash
    if (flash > 0) {
      ctx.fillStyle = 'rgba(190,60,40,' + (flash * 0.55).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }

    // speed streaks at high velocity
    if (mode === 'play' && speed > 30) {
      var k = (speed - 30) / 14;
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.05 * k).toFixed(3) + ')';
      ctx.lineWidth = 1;
      for (var st = 0; st < 7; st++) {
        var ang = (st / 7) * Math.PI * 2 + dist * 0.01;
        var r1 = Math.min(W, H) * 0.30, r2 = Math.min(W, H) * 0.62;
        ctx.beginPath();
        ctx.moveTo(W / 2 + Math.cos(ang) * r1, H * 0.52 + Math.sin(ang) * r1);
        ctx.lineTo(W / 2 + Math.cos(ang) * r2, H * 0.52 + Math.sin(ang) * r2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  /* ------------------------------------------------------------------ *
   *  HUD
   * ------------------------------------------------------------------ */
  var hud = document.getElementById('hud');
  var topbar = document.getElementById('topbar');
  var hudScore = document.getElementById('hudScore');
  var hudCoins = document.getElementById('hudCoins');

  var lastScore = -1, lastCoins = -1;

  function updateHud(force) {
    var sc = scoreOf();
    if (force || sc !== lastScore) { hudScore.textContent = sc; lastScore = sc; }
    if (force || coins !== lastCoins) { hudCoins.textContent = coins; lastCoins = coins; }
  }

  function show(el) { el.classList.remove('hidden'); if (el === hud || el === topbar) el.classList.add('show'); }
  function hide(el) { el.classList.add('hidden'); if (el === hud || el === topbar) el.classList.remove('show'); }

  /* ------------------------------------------------------------------ *
   *  Screens & buttons
   * ------------------------------------------------------------------ */
  var startScreen = document.getElementById('startScreen');
  var overScreen = document.getElementById('overScreen');
  var pauseScreen = document.getElementById('pauseScreen');
  var overScore = document.getElementById('overScore');
  var overCoins = document.getElementById('overCoins');
  var overDist = document.getElementById('overDist');
  var overBest = document.getElementById('overBest');
  var overKicker = document.getElementById('overKicker');
  var newBest = document.getElementById('newBest');
  var btnSound = document.getElementById('btnSound');

  document.getElementById('btnPlay').addEventListener('click', startGame);
  document.getElementById('btnAgain').addEventListener('click', startGame);
  document.getElementById('btnHome').addEventListener('click', toMenu);
  document.getElementById('btnResume').addEventListener('click', resumeGame);
  document.getElementById('btnQuit').addEventListener('click', toMenu);
  document.getElementById('btnPause').addEventListener('click', pauseGame);

  btnSound.addEventListener('click', function () {
    var muted = Sfx.toggle();
    btnSound.classList.toggle('off', muted);
    Sfx.unlock();
  });

  /* ------------------------------------------------------------------ *
   *  Input
   * ------------------------------------------------------------------ */
  var SWIPE_MIN = 26;
  var touchStart = null;

  function onDown(x, y) { touchStart = { x: x, y: y, t: performance.now() }; }

  function onUp(x, y) {
    if (!touchStart) return;
    var dx = x - touchStart.x;
    var dy = y - touchStart.y;
    var adx = Math.abs(dx), ady = Math.abs(dy);
    touchStart = null;

    if (adx < SWIPE_MIN && ady < SWIPE_MIN) return;

    if (adx > ady) {
      moveLane(dx > 0 ? 1 : -1);
    } else if (dy < 0) {
      doJump();
    } else {
      doSlide();
    }
  }

  window.addEventListener('touchstart', function (ev) {
    Sfx.unlock();
    var t = ev.changedTouches[0];
    onDown(t.clientX, t.clientY);
  }, { passive: true });

  window.addEventListener('touchend', function (ev) {
    var t = ev.changedTouches[0];
    onUp(t.clientX, t.clientY);
  }, { passive: true });

  window.addEventListener('mousedown', function (ev) {
    if (ev.target.tagName === 'BUTTON') return;
    Sfx.unlock();
    onDown(ev.clientX, ev.clientY);
  });

  window.addEventListener('mouseup', function (ev) {
    if (ev.target.tagName === 'BUTTON') return;
    onUp(ev.clientX, ev.clientY);
  });

  window.addEventListener('keydown', function (ev) {
    var k = ev.key;
    if (k === ' ' || k === 'Enter') {
      ev.preventDefault();
      if (mode === 'menu' || mode === 'over') { startGame(); return; }
      if (mode === 'paused') { resumeGame(); return; }
      if (mode === 'play') { doJump(); return; }
    }
    if (mode !== 'play') {
      if (k === 'Escape') { if (mode === 'paused') resumeGame(); else pauseGame(); }
      return;
    }
    switch (k) {
      case 'ArrowLeft': case 'a': case 'A': ev.preventDefault(); moveLane(-1); break;
      case 'ArrowRight': case 'd': case 'D': ev.preventDefault(); moveLane(1); break;
      case 'ArrowUp': case 'w': case 'W': ev.preventDefault(); doJump(); break;
      case 'ArrowDown': case 's': case 'S': ev.preventDefault(); doSlide(); break;
      case 'p': case 'P': case 'Escape': pauseGame(); break;
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && mode === 'play') pauseGame();
  });

  window.addEventListener('resize', function () {
    resize();
  });

  window.addEventListener('orientationchange', function () {
    setTimeout(resize, 120);
  });

  /* ------------------------------------------------------------------ *
   *  Main loop
   * ------------------------------------------------------------------ */
  var last = 0;

  function frame(ts) {
    if (!last) last = ts;
    var dt = (ts - last) / 1000;
    last = ts;
    if (dt > 0.05) dt = 0.05;      // clamp after tab switches / hitches
    if (dt < 0) dt = 0;

    if (mode === 'play' || mode === 'dying') step(dt);
    else if (mode === 'menu' || mode === 'over') { stepIdle(dt); updateFx(dt); }

    render();
    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ *
   *  Boot
   * ------------------------------------------------------------------ */
  resize();
  resetGame();
  updateHud(true);
  requestAnimationFrame(frame);

  /* --- headless test hook: ?auto=1&ff=<seconds> --- */
  (function testHook() {
    var q = window.location.search;
    if (!q) return;
    var p = new URLSearchParams(q);
    if (!p.get('auto')) return;
    startGame();
    var ff = parseFloat(p.get('ff') || '0');
    if (ff > 0 && !p.get('bot')) {
      var steps = Math.round(ff * 60);
      for (var i = 0; i < steps; i++) {
        if (mode !== 'play') break;
        step(1 / 60);
      }
    }
    var hideUI = p.get('ui');
    if (hideUI === '0') { hide(hud); hide(topbar); }

    if (p.get('bot')) {
      var secs = parseFloat(p.get('ff') || '60');
      var frames = Math.round(secs * 60);
      var peak = 0;
      for (var f = 0; f < frames && mode === 'play'; f++) {
        botThink();
        step(1 / 60);
        peak = Math.max(peak, speed);
      }
      console.log('BOT seen=' + botSeen + ' acts=' + botActs + ' mode=' + mode + ' dist=' + Math.floor(dist) +
                  ' score=' + scoreOf() + ' coins=' + coins +
                  ' speed=' + peak.toFixed(1));
      return;
    }

    if (p.get('over')) { dist = 842; coins = 37; showGameOver(); return; }

    if (p.get('demo')) {
      // stage every obstacle type at a readable depth, plus a coin run
      ents.length = 0;
      ents.push({ kind: 'obs', type: 'block',   lane: 0, z: 9.5,  pz: 9.5,  dead: false });
      ents.push({ kind: 'obs', type: 'barrier', lane: 1, z: 13.0, pz: 13.0, dead: false });
      ents.push({ kind: 'obs', type: 'pillar',  lane: 2, z: 17.0, pz: 17.0, dead: false });
      ents.push({ kind: 'obs', type: 'cart',    lane: 1, z: 24.0, pz: 24.0, dead: false });
      for (var c = 0; c < 5; c++) {
        ents.push({ kind: 'coin', lane: 2, z: 7 + c * 1.7, y: 0.85, dead: false, spin: c * 1.1 });
      }
      mode = 'paused';
    }
  })();

  // expose a little state for debugging / automation
  window.TempleRails = {
    get mode() { return mode; },
    get score() { return scoreOf(); },
    get coins() { return coins; },
    get dist() { return Math.floor(dist); },
    start: startGame,
    step: step
  };

})();
