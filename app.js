/**
 * AI Boxing Coach — MediaPipe HANDS Edition
 * Uses the Hands model (21 landmarks per hand) for reliable real-time knuckle tracking.
 * No pose needed — hands are detected directly even with bent arms or partial occlusion.
 *
 * Key landmarks used:
 *   0  = WRIST
 *   5  = INDEX MCP  (knuckle)
 *   9  = MIDDLE MCP (knuckle)
 *   13 = RING MCP
 *   17 = PINKY MCP
 */

// ==========================================
// SOUND SYNTHESIZER
// ==========================================
class SoundFX {
  constructor() { this.ctx = null; this.enabled = true; }
  init() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  _tone(type, freq, endFreq, dur, vol = 0.6) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain); gain.connect(this.ctx.destination);
    osc.start(t); osc.stop(t + dur);
  }
  playPunch()   { this._tone('triangle', 130, 35, 0.14, 0.8); }
  playBlock()   { this._tone('sine', 320, 120, 0.1, 0.4); }
  playWarning() { this._tone('sawtooth', 220, 180, 0.2, 0.15); }
  playBell()    { [520, 1040, 1560].forEach((f, i) => this._tone('sine', f, null, 1.2, 0.3 / (i + 1))); }
}
const sfx = new SoundFX();

// ==========================================
// MAIN GAME
// ==========================================
class BoxingGame {
  constructor() {
    this.video    = document.getElementById('webcam-video');
    this.canvas   = document.getElementById('game-canvas');
    this.ctx      = this.canvas.getContext('2d');

    // UI refs
    this.loadingModal   = document.getElementById('loading-modal');
    this.modeModal      = document.getElementById('mode-modal');
    this.gameoverModal  = document.getElementById('gameover-modal');
    this.splitDivider   = document.getElementById('split-divider');
    this.p2HudContainer = document.getElementById('p2-hud-container');
    this.matchModeBadge = document.getElementById('match-mode-badge');
    this.roundTimer     = document.getElementById('round-timer');
    this.feedbackBanner = document.getElementById('feedback-banner');
    this.feedbackMain   = document.getElementById('feedback-main-text');
    this.feedbackSub    = document.getElementById('feedback-sub-text');

    this.mode      = 'multiplayer_pvp';
    this.isRunning = false;
    this.timeLeft  = 60;
    this.timerInterval = null;

    // Each player state — left/right hand knuckles are tracked directly
    this.p1 = this._makePlayer();
    this.p2 = this._makePlayer();

    this.p1Targets = [];
    this.p2Targets = [];
    this.projectiles   = [];
    this.particles     = [];
    this.floatingTexts = [];
    this.p1Cooldown = 0;
    this.p2Cooldown = 0;

    this._initEvents();
    this._initHands();
  }

  _makePlayer() {
    return {
      hp: 100, score: 0, combo: 0, maxCombo: 0,
      punchesLanded: 0, peakSpeed: 0, currentSpeed: 0,
      damageDealt: 0, isGuarded: false,
      // Hand knuckle positions (screen pixels)
      leftKnuckle:  null, rightKnuckle: null,
      prevLeftKnuckle: null, prevRightKnuckle: null,
      leftVel: 0, rightVel: 0,
      prevTime: 0,
      totalFrames: 0, guardGoodFrames: 0, guardDropFrames: 0
    };
  }

  // ==========================================
  // UI EVENTS
  // ==========================================
  _initEvents() {
    window.addEventListener('resize', () => this._resize());
    this._resize();

    document.querySelectorAll('.mode-card').forEach(c => {
      c.addEventListener('click', e => {
        document.querySelectorAll('.mode-card').forEach(x => x.classList.remove('selected'));
        e.currentTarget.classList.add('selected');
        this.mode = e.currentTarget.dataset.mode;
      });
    });
    document.querySelector('.mode-card[data-mode="multiplayer_pvp"]').classList.add('selected');

    document.getElementById('btn-start-game').addEventListener('click', () => {
      sfx.init(); sfx.playBell();
      this.modeModal.style.display = 'none';
      this._startRound();
    });
    document.getElementById('btn-play-again').addEventListener('click', () => {
      sfx.init(); sfx.playBell();
      this.gameoverModal.style.display = 'none';
      this._startRound();
    });
    document.getElementById('btn-change-mode').addEventListener('click', () => {
      this.gameoverModal.style.display = 'none';
      this.modeModal.style.display = 'flex';
    });
    document.getElementById('btn-pause-menu').addEventListener('click', () => {
      this.isRunning = false;
      this.modeModal.style.display = 'flex';
    });
    document.getElementById('btn-toggle-sound').addEventListener('click', e => {
      sfx.init(); sfx.enabled = !sfx.enabled;
      e.target.innerText = sfx.enabled ? '🔊 SOUND: ON' : '🔇 SOUND: OFF';
    });
    document.getElementById('btn-recalibrate').addEventListener('click', () => {
      this._showFeedback('CALIBRATED!', 'Pads reset to current position');
    });

    // Mouse/touch fallback for desktop testing
    this.canvas.addEventListener('pointerdown', e => {
      if (!this.isRunning) return;
      sfx.init();
      const rect = this.canvas.getBoundingClientRect();
      const cx = (e.clientX - rect.left) * (this.canvas.width  / rect.width);
      const cy = (e.clientY - rect.top)  * (this.canvas.height / rect.height);
      const isSplit = this.mode.startsWith('multiplayer');
      const isP1 = !isSplit || cx < this.canvas.width / 2;
      this._registerHit(isP1 ? this.p1 : this.p2, isP1 ? 'P1' : 'P2',
        isP1 ? this.p1Targets : this.p2Targets, cx, cy, 'Click', 999);
    });
  }

  _resize() {
    this.canvas.width  = this.canvas.clientWidth  || window.innerWidth;
    this.canvas.height = this.canvas.clientHeight || (window.innerHeight - 120);
  }

  // ==========================================
  // MEDIAPIPE HANDS SETUP
  // ==========================================
  _initHands() {
    // Detect up to 4 hands total so both players can be tracked simultaneously
    this.hands = new Hands({
      locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`
    });

    this.hands.setOptions({
      maxNumHands: 4,          // Track up to 4 hands (2 per player)
      modelComplexity: 1,
      minDetectionConfidence: 0.6,
      minTrackingConfidence: 0.5
    });

    this.hands.onResults(r => {
      this._onHandResults(r);
      if (this._calibrating) this._updateCalibration(r);
    });

    // Calibration canvas (separate from game canvas)
    this.calibCanvas = document.getElementById('calib-canvas');
    this.calibCtx    = this.calibCanvas.getContext('2d');
    this.calibScreen = document.getElementById('calib-screen');
    this._calibrating = false;
    this._calibGoodMs  = 0;
    this._calibLastT   = 0;

    const camera = new Camera(this.video, {
      onFrame: async () => {
        if (this.video && this.video.readyState >= 2) {
          // Mirror video into calibration canvas too
          if (this._calibrating) this._drawCalibFrame();
          await this.hands.send({ image: this.video });
        }
      },
      width: 1280,
      height: 720
    });

    camera.start().then(() => {
      this.loadingModal.style.display = 'none';
      this._startCalibration();
      this._renderLoop();
    }).catch(() => {
      document.getElementById('loading-msg').innerText =
        '❌ Camera blocked. Grant permission and refresh.';
    });
  }

  // ==========================================
  // CALIBRATION SCREEN
  // ==========================================
  _startCalibration() {
    this._calibrating = true;
    this._calibGoodMs = 0;
    this.calibScreen.style.display = 'block';

    // Size the calib canvas to its container
    const resize = () => {
      this.calibCanvas.width  = this.calibCanvas.offsetWidth;
      this.calibCanvas.height = this.calibCanvas.offsetHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    // Ready button proceeds to mode select
    document.getElementById('calib-ready-btn').addEventListener('click', () => {
      this._endCalibration();
    });
    document.getElementById('calib-skip-btn').addEventListener('click', () => {
      this._endCalibration();
    });
  }

  _endCalibration() {
    this._calibrating = false;
    this.calibScreen.style.display = 'none';
    this.modeModal.style.display   = 'flex';
  }

  _drawCalibFrame() {
    const cc = this.calibCtx;
    const W  = this.calibCanvas.width;
    const H  = this.calibCanvas.height;
    if (!W || !H) return;
    cc.save();
    cc.translate(W, 0); cc.scale(-1, 1);
    cc.drawImage(this.video, 0, 0, W, H);
    cc.restore();
    // Dark overlay for readability
    cc.fillStyle = 'rgba(0,0,0,0.35)';
    cc.fillRect(0, 0, W, H);
  }

  _updateCalibration(results) {
    const W = this.calibCanvas.width  || window.innerWidth;
    const H = this.calibCanvas.height || window.innerHeight;

    const arrowEl  = document.getElementById('calib-arrow');
    const textEl   = document.getElementById('calib-text');
    const subEl    = document.getElementById('calib-sub');
    const centerEl = document.getElementById('calib-center-msg');
    const zoneEl   = document.getElementById('calib-zone');
    const readyBtn = document.getElementById('calib-ready-btn');

    const hasHands = results.multiHandLandmarks && results.multiHandLandmarks.length > 0;

    if (!hasHands) {
      arrowEl.innerText  = '🙌';
      textEl.innerText   = 'RAISE BOTH HANDS — camera cannot see them';
      subEl.innerText    = 'Make sure your arms are fully in frame';
      centerEl.innerText = 'No hands detected';
      centerEl.style.color = '#ff4444';
      zoneEl.style.borderColor = 'rgba(255,68,68,0.5)';
      readyBtn.style.display = 'none';
      this._calibGoodMs = 0;
      return;
    }

    // Average wrist position across all detected hands (normalized, pre-mirror)
    let sumX = 0, sumY = 0, count = 0;
    results.multiHandLandmarks.forEach(lm => {
      sumX += lm[0].x; sumY += lm[0].y; count++;
    });
    const avgNormX = sumX / count;  // 0=left raw, 1=right raw
    const avgNormY = sumY / count;  // 0=top, 1=bottom

    // After mirroring: screen X = (1 - normX) * W
    const screenX = (1 - avgNormX) * W;
    const screenY = avgNormY * H;

    // Ideal zone: horizontally centered (35%–65% of W), vertically mid-upper (30%–70% of H)
    const xLo = W * 0.25, xHi = W * 0.75;
    const yLo = H * 0.25, yHi = H * 0.78;

    let arrow = '', msg = '', sub = '', good = true;

    if (screenX < xLo) {
      arrow = '➡️'; msg = 'MOVE RIGHT'; sub = 'You are too far to the left'; good = false;
    } else if (screenX > xHi) {
      arrow = '⬅️'; msg = 'MOVE LEFT'; sub = 'You are too far to the right'; good = false;
    } else if (screenY < yLo) {
      arrow = '⬇️'; msg = 'STEP BACK a little'; sub = 'You are too close — back up'; good = false;
    } else if (screenY > yHi) {
      arrow = '⬆️'; msg = 'STEP CLOSER'; sub = 'You are too far — move forward'; good = false;
    } else {
      arrow = '✅'; msg = 'PERFECT POSITION!'; sub = `${count} hand${count>1?'s':''} detected — hold still`;
    }

    arrowEl.innerText = arrow;
    textEl.innerText  = msg;
    subEl.innerText   = sub;

    if (good) {
      const now = performance.now();
      const dt  = this._calibLastT > 0 ? now - this._calibLastT : 0;
      this._calibGoodMs += dt;
      this._calibLastT   = now;

      const pct = Math.min(100, Math.round(this._calibGoodMs / 20)); // 2s = 100%
      centerEl.innerText = `✅ Hold still… ${pct}%`;
      centerEl.style.color = '#00ff88';
      zoneEl.style.borderColor = 'rgba(0,255,136,0.7)';
      textEl.style.color = '#00ff88';

      // Draw progress arc on calib canvas
      if (this.calibCtx && W && H) {
        const cc = this.calibCtx;
        cc.save();
        cc.beginPath();
        cc.arc(screenX, screenY, 40, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pct / 100));
        cc.strokeStyle = '#00ff88';
        cc.lineWidth   = 5;
        cc.stroke();
        cc.restore();
      }

      if (this._calibGoodMs >= 2000) {
        readyBtn.style.display = 'block';
        centerEl.innerText = '🥊 READY TO FIGHT!';
      }
    } else {
      this._calibGoodMs = 0;
      this._calibLastT   = 0;
      centerEl.innerText = 'Adjusting…';
      centerEl.style.color = '#ffb800';
      zoneEl.style.borderColor = 'rgba(255,184,0,0.5)';
      textEl.style.color = '#ffb800';
      readyBtn.style.display = 'none';
    }

    // Draw hand dots on calib canvas
    if (this.calibCtx && W && H) {
      const cc = this.calibCtx;
      results.multiHandLandmarks.forEach(lm => {
        const kx = (1 - lm[9].x) * W;
        const ky = lm[9].y * H;
        cc.save();
        cc.beginPath();
        cc.arc(kx, ky, 22, 0, Math.PI * 2);
        cc.fillStyle   = good ? '#00ff88' : '#ffb800';
        cc.shadowColor = good ? '#00ff88' : '#ffb800';
        cc.shadowBlur  = 18;
        cc.fill();
        cc.beginPath();
        cc.arc(kx, ky, 9, 0, Math.PI * 2);
        cc.fillStyle  = '#fff';
        cc.shadowBlur = 0;
        cc.fill();
        cc.font = 'bold 10px sans-serif';
        cc.fillStyle = '#fff';
        cc.textAlign = 'center';
        cc.fillText('FIST', kx, ky - 28);
        cc.restore();
      });
    }
  }

  // ==========================================
  // HAND RESULTS — Direct Knuckle Coords
  // ==========================================
  _onHandResults(results) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const isSplit = this.mode.startsWith('multiplayer');

    // Reset each frame
    this.p1.leftKnuckle  = null; this.p1.rightKnuckle = null;
    this.p2.leftKnuckle  = null; this.p2.rightKnuckle = null;

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) return;

    results.multiHandLandmarks.forEach((landmarks, i) => {
      // MediaPipe returns handedness BEFORE mirroring: "Left" label = right hand in mirrored view
      const handednessLabel = results.multiHandedness[i]?.label || 'Left';

      // Wrist landmark (index 0) — determines which player this hand belongs to
      const wristRaw = landmarks[0];
      // Mirrored X: raw x=0 is right edge of screen, x=1 is left
      const wristX = (1 - wristRaw.x) * W;
      const wristY = wristRaw.y * H;

      // Middle knuckle (index 9 = MIDDLE_FINGER_MCP) — most stable, central knuckle
      const knuckleRaw = landmarks[9];
      const knuckleX   = (1 - knuckleRaw.x) * W;
      const knuckleY   = knuckleRaw.y * H;

      // Assign to player based on screen position
      let targetPlayer, side;
      if (!isSplit) {
        // Solo mode: both hands go to P1
        targetPlayer = this.p1;
        // After mirroring: "Left" reported hand appears on screen right = player's right hand
        side = handednessLabel === 'Left' ? 'right' : 'left';
      } else {
        // Split mode: left half = P1, right half = P2
        if (wristX < W / 2) {
          targetPlayer = this.p1;
          side = handednessLabel === 'Left' ? 'right' : 'left';
        } else {
          targetPlayer = this.p2;
          side = handednessLabel === 'Left' ? 'right' : 'left';
        }
      }

      if (side === 'left')  targetPlayer.leftKnuckle  = { x: knuckleX, y: knuckleY };
      else                  targetPlayer.rightKnuckle = { x: knuckleX, y: knuckleY };
    });

    const now = performance.now();

    // Compute velocity and check hits for each player
    [this.p1, this.p2].forEach((player, idx) => {
      const label = idx === 0 ? 'P1' : 'P2';
      const targets = idx === 0 ? this.p1Targets : this.p2Targets;

      // Skip P2 in solo modes
      if (idx === 1 && !isSplit) return;

      const dt = player.prevTime > 0 ? Math.max(0.016, (now - player.prevTime) / 1000) : 0.033;

      // Velocity for each hand
      const computeVel = (cur, prev) => {
        if (!cur || !prev) return 0;
        return Math.hypot(cur.x - prev.x, cur.y - prev.y) / dt;
      };

      player.leftVel  = computeVel(player.leftKnuckle,  player.prevLeftKnuckle);
      player.rightVel = computeVel(player.rightKnuckle, player.prevRightKnuckle);

      const maxVel = Math.max(player.leftVel, player.rightVel);
      player.currentSpeed = maxVel / W * 3.5;
      if (player.currentSpeed > player.peakSpeed) player.peakSpeed = player.currentSpeed;

      // Adaptive pad position: follow wrist Y of detected hand
      const anyKnuckle = player.leftKnuckle || player.rightKnuckle;
      if (anyKnuckle && targets.length > 0) {
        const targetPadY = Math.min(H * 0.85, Math.max(H * 0.2, anyKnuckle.y));
        targets.forEach(t => { t.y += (targetPadY - t.y) * 0.08; });
      }

      if (this.isRunning) {
        player.totalFrames++;

        // Check hits — left hand
        if (player.leftKnuckle) {
          this._checkHits(player, label, targets,
            player.leftKnuckle, player.prevLeftKnuckle || player.leftKnuckle,
            player.leftVel, 'Left');
        }
        // Check hits — right hand
        if (player.rightKnuckle) {
          this._checkHits(player, label, targets,
            player.rightKnuckle, player.prevRightKnuckle || player.rightKnuckle,
            player.rightVel, 'Right');
        }
      }

      player.prevLeftKnuckle  = player.leftKnuckle  ? { ...player.leftKnuckle }  : player.prevLeftKnuckle;
      player.prevRightKnuckle = player.rightKnuckle ? { ...player.rightKnuckle } : player.prevRightKnuckle;
      player.prevTime = now;
    });

    this._updateHUD();
  }

  // ==========================================
  // HIT DETECTION — Velocity + Proximity
  // ==========================================
  _checkHits(player, label, targets, knuckle, prevKnuckle, vel, side) {
    // VELOCITY GATE: must be moving at least 80 px/s (intentional punch motion)
    // Resting/drifting hands move ~10–40 px/s, punches are 100–600+ px/s
    const MIN_VEL = 80;
    if (vel < MIN_VEL) return;

    // COOLDOWN: prevent same punch scoring twice
    const coolKey = label === 'P1' ? 'p1Cooldown' : 'p2Cooldown';
    if (this[coolKey] > 0) return;

    const seg = (px, py, ax, ay, bx, by) => {
      const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
      if (l2 === 0) return Math.hypot(px - ax, py - ay);
      const t = Math.max(0, Math.min(1, ((px-ax)*(bx-ax) + (py-ay)*(by-ay)) / l2));
      return Math.hypot(px - (ax + t*(bx-ax)), py - (ay + t*(by-ay)));
    };

    targets.forEach(t => {
      if (!t.active) return;
      const direct = Math.hypot(knuckle.x - t.x, knuckle.y - t.y);
      const swept  = seg(t.x, t.y, prevKnuckle.x, prevKnuckle.y, knuckle.x, knuckle.y);
      if (Math.min(direct, swept) > t.radius + 55) return;

      // ✅ HIT CONFIRMED
      this._registerHit(player, label, targets, knuckle.x, knuckle.y, side, vel, t);
    });
  }

  _registerHit(player, label, targets, hx, hy, side, vel, specificTarget = null) {
    const coolKey = label === 'P1' ? 'p1Cooldown' : 'p2Cooldown';
    if (this[coolKey] > 0) return;

    const targetList = specificTarget ? [specificTarget] : targets;
    let hit = false;

    targetList.forEach(t => {
      if (!t.active) return;
      if (!specificTarget && Math.hypot(hx - t.x, hy - t.y) > t.radius + 55) return;

      t.active = false;
      this[coolKey] = 20; // ~330ms cooldown at 60fps
      hit = true;

      player.punchesLanded++;
      player.combo++;
      if (player.combo > player.maxCombo) player.maxCombo = player.combo;
      const mult = Math.min(4, 1 + Math.floor(player.combo / 3) * 0.5);
      const pts  = Math.round(100 * mult);
      player.score += pts;

      const punchName = side === 'Left' ? 'JAB' : 'CROSS';
      sfx.playPunch();
      this._particles(t.x, t.y, t.color);
      this._floatText(`+${pts} 🥊 ${punchName}`, t.x, t.y - 30, t.color);

      if (this.mode === 'multiplayer_pvp') {
        this._launchProjectile(label, t.x, t.y, pts);
      }

      this._updateHUD();
      setTimeout(() => { t.active = true; }, 700);
    });

    return hit;
  }

  // ==========================================
  // PROJECTILES (PvP)
  // ==========================================
  _launchProjectile(attackerLabel, sx, sy, power) {
    const isP1 = attackerLabel === 'P1';
    this.projectiles.push({
      x: sx, y: sy,
      vx: isP1 ? 22 : -22,
      targetX: isP1 ? this.canvas.width * 0.75 : this.canvas.width * 0.25,
      color: isP1 ? '#00f0ff' : '#ff2a4b',
      attacker: attackerLabel,
      power: Math.max(4, Math.round(power / 10)),
      active: true
    });
  }

  _updateProjectiles() {
    this.projectiles = this.projectiles.filter(p => p.active);
    this.projectiles.forEach(p => {
      p.x += p.vx;
      const reached = p.vx > 0 ? p.x >= p.targetX : p.x <= p.targetX;
      if (!reached) return;
      p.active = false;

      const defender  = p.attacker === 'P1' ? this.p2 : this.p1;
      const defLabel  = p.attacker === 'P1' ? 'P2' : 'P1';
      const chip = 3, full = p.power;

      if (defender.isGuarded) {
        defender.hp = Math.max(0, defender.hp - chip);
        sfx.playBlock();
        this._particles(p.x, p.y, '#00ff88');
        this._floatText(`🛡️ BLOCKED! -${chip}HP`, p.x, p.y, '#00ff88');
      } else {
        defender.hp = Math.max(0, defender.hp - full);
        defender.combo = 0;
        sfx.playPunch();
        this._particles(p.x, p.y, '#ff2a4b');
        this._floatText(`💥 -${full}HP`, p.x, p.y, '#ff2a4b');
        this._showFeedback(`💥 ${defLabel} HIT!`, `Guard was down! -${full}HP`);
      }

      if (p.attacker === 'P1') this.p1.damageDealt += defender.isGuarded ? chip : full;
      else                     this.p2.damageDealt += defender.isGuarded ? chip : full;

      this._updateHUD();
      if (defender.hp <= 0) {
        const winner = p.attacker === 'P1' ? 'PLAYER 1 (BLUE)' : 'PLAYER 2 (RED)';
        this._endRound(`🏆 ${winner} WINS BY KO!`, 'Dominant striking performance!');
      }
    });
  }

  // ==========================================
  // ROUND MANAGEMENT
  // ==========================================
  _startRound() {
    this.isRunning = true;
    this.timeLeft  = 60;
    this.projectiles = []; this.particles = []; this.floatingTexts = [];
    this.p1Cooldown = 0; this.p2Cooldown = 0;

    const reset = p => Object.assign(p, {
      hp:100, score:0, combo:0, maxCombo:0, punchesLanded:0,
      peakSpeed:0, currentSpeed:0, damageDealt:0, isGuarded:false,
      totalFrames:0, guardGoodFrames:0, guardDropFrames:0,
      leftKnuckle:null, rightKnuckle:null,
      prevLeftKnuckle:null, prevRightKnuckle:null
    });
    reset(this.p1); reset(this.p2);

    const isSplit = this.mode.startsWith('multiplayer');
    this.splitDivider.style.display   = isSplit ? 'block' : 'none';
    this.p2HudContainer.style.display = isSplit ? 'flex'  : 'none';
    this.matchModeBadge.innerText = this.mode.replace('_', ' ').toUpperCase();

    this._initTargets();
    this._updateHUD();

    if (this.timerInterval) clearInterval(this.timerInterval);
    this.timerInterval = setInterval(() => {
      if (!this.isRunning) return;
      this.timeLeft--;
      this.roundTimer.innerText = `${this.timeLeft}s`;
      if (this.timeLeft <= 0) { clearInterval(this.timerInterval); this._evalWinner(); }
    }, 1000);
  }

  _initTargets() {
    const W = this.canvas.width, H = this.canvas.height;
    const isSplit = this.mode.startsWith('multiplayer');
    const y = H * 0.55;
    const mk = (id, x, color, lbl) => ({ id, x, y, radius: 52, color, label: lbl, active: true });

    if (!isSplit) {
      this.p1Targets = [ mk(1, W * 0.34, '#00f0ff', '1 (JAB)'), mk(2, W * 0.66, '#ffb800', '2 (CROSS)') ];
      this.p2Targets = [];
    } else {
      const hw = W / 2;
      this.p1Targets = [ mk(1, hw * 0.34, '#00f0ff', '1 (JAB)'), mk(2, hw * 0.66, '#ffb800', '2 (CROSS)') ];
      this.p2Targets = [ mk(1, hw + hw * 0.34, '#ff2a4b', '1 (JAB)'), mk(2, hw + hw * 0.66, '#ffb800', '2 (CROSS)') ];
    }
  }

  _evalWinner() {
    let title = 'DRAW!', sub = 'Both fighters went the distance!';
    if (this.mode === 'multiplayer_pvp') {
      if (this.p1.hp > this.p2.hp) { title = '🏆 PLAYER 1 WINS!'; sub = `P1 ${this.p1.hp}HP vs P2 ${this.p2.hp}HP`; }
      else if (this.p2.hp > this.p1.hp) { title = '🏆 PLAYER 2 WINS!'; sub = `P2 ${this.p2.hp}HP vs P1 ${this.p1.hp}HP`; }
    } else { title = 'ROUND DONE!'; sub = `Score: ${this.p1.score}`; }
    this._endRound(title, sub);
  }

  _endRound(title, sub) {
    this.isRunning = false;
    if (this.timerInterval) clearInterval(this.timerInterval);

    document.getElementById('match-winner-title').innerText    = title;
    document.getElementById('match-winner-subtitle').innerText = sub;

    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
    fill('res-p1-score',   this.p1.score.toLocaleString());
    fill('res-p1-punches', this.p1.punchesLanded);
    fill('res-p1-combo',   `${this.p1.maxCombo}x`);
    fill('res-p1-speed',   `${this.p1.peakSpeed.toFixed(1)} m/s`);
    fill('res-p1-guard',   `${this.p1.totalFrames > 0 ? Math.round(this.p1.guardGoodFrames/this.p1.totalFrames*100) : 100}%`);
    fill('res-p1-damage',  `${this.p1.damageDealt}HP`);
    fill('res-p2-score',   this.p2.score.toLocaleString());
    fill('res-p2-punches', this.p2.punchesLanded);
    fill('res-p2-combo',   `${this.p2.maxCombo}x`);
    fill('res-p2-speed',   `${this.p2.peakSpeed.toFixed(1)} m/s`);
    fill('res-p2-guard',   `${this.p2.totalFrames > 0 ? Math.round(this.p2.guardGoodFrames/this.p2.totalFrames*100) : 100}%`);
    fill('res-p2-damage',  `${this.p2.damageDealt}HP`);
    this.gameoverModal.style.display = 'flex';
  }

  // ==========================================
  // RENDER LOOP
  // ==========================================
  _renderLoop() {
    const ctx = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Draw mirrored webcam feed
    if (this.video.readyState >= 2) {
      ctx.save();
      ctx.translate(W, 0); ctx.scale(-1, 1);
      ctx.drawImage(this.video, 0, 0, W, H);
      ctx.fillStyle = 'rgba(8,10,14,0.25)';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    if (this.isRunning) {
      const isSplit = this.mode.startsWith('multiplayer');
      this._drawPads(this.p1Targets);
      if (isSplit) this._drawPads(this.p2Targets);
      this._drawKnuckles(this.p1, '#00f0ff');
      if (isSplit) this._drawKnuckles(this.p2, '#ff2a4b');
      this._updateProjectiles();
      this._drawProjectiles();
      this._drawParticles();
      this._drawFloatTexts();
      this._drawDebug();
    }

    requestAnimationFrame(() => this._renderLoop());
  }

  _drawPads(targets) {
    targets.forEach(t => {
      if (!t.active) return;
      this.ctx.save();
      // Glow
      this.ctx.beginPath();
      this.ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
      this.ctx.fillStyle   = t.color;
      this.ctx.shadowColor = t.color;
      this.ctx.shadowBlur  = 32;
      this.ctx.fill();
      // Face
      this.ctx.beginPath();
      this.ctx.arc(t.x, t.y, t.radius * 0.62, 0, Math.PI * 2);
      this.ctx.fillStyle = '#fff';
      this.ctx.shadowBlur = 0;
      this.ctx.fill();
      // Label
      this.ctx.fillStyle    = '#111';
      this.ctx.font         = 'bold 13px sans-serif';
      this.ctx.textAlign    = 'center';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillText(t.label, t.x, t.y);
      this.ctx.restore();
    });
  }

  _drawKnuckles(player, color) {
    [player.leftKnuckle, player.rightKnuckle].forEach(k => {
      if (!k) return;
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.arc(k.x, k.y, 20, 0, Math.PI * 2);
      this.ctx.fillStyle   = color;
      this.ctx.shadowColor = color;
      this.ctx.shadowBlur  = 20;
      this.ctx.globalAlpha = 0.85;
      this.ctx.fill();
      this.ctx.beginPath();
      this.ctx.arc(k.x, k.y, 8, 0, Math.PI * 2);
      this.ctx.fillStyle  = '#fff';
      this.ctx.shadowBlur = 0;
      this.ctx.globalAlpha = 1;
      this.ctx.fill();
      this.ctx.font      = 'bold 10px sans-serif';
      this.ctx.fillStyle = '#fff';
      this.ctx.textAlign = 'center';
      this.ctx.fillText('FIST', k.x, k.y - 24);
      this.ctx.restore();
    });
  }

  _drawProjectiles() {
    this.projectiles.forEach(p => {
      if (!p.active) return;
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
      this.ctx.fillStyle   = p.color;
      this.ctx.shadowColor = p.color;
      this.ctx.shadowBlur  = 26;
      this.ctx.fill();
      this.ctx.restore();
    });
  }

  _particles(x, y, color) {
    for (let i = 0; i < 14; i++) {
      this.particles.push({
        x, y, vx: (Math.random() - 0.5) * 12, vy: (Math.random() - 0.5) * 12,
        r: Math.random() * 5 + 2, color, alpha: 1
      });
    }
  }

  _drawParticles() {
    this.particles = this.particles.filter(p => p.alpha > 0);
    this.particles.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.alpha -= 0.03;
      this.ctx.save();
      this.ctx.globalAlpha = Math.max(0, p.alpha);
      this.ctx.beginPath();
      this.ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      this.ctx.fillStyle = p.color;
      this.ctx.fill();
      this.ctx.restore();
    });
  }

  _floatText(text, x, y, color) {
    this.floatingTexts.push({ text, x, y, color, alpha: 1, vy: -2.2 });
  }

  _drawFloatTexts() {
    this.floatingTexts = this.floatingTexts.filter(f => f.alpha > 0);
    this.floatingTexts.forEach(f => {
      f.y += f.vy; f.alpha -= 0.016;
      this.ctx.save();
      this.ctx.globalAlpha = Math.max(0, f.alpha);
      this.ctx.fillStyle   = f.color;
      this.ctx.font        = 'bold 22px sans-serif';
      this.ctx.textAlign   = 'center';
      this.ctx.shadowColor = '#000';
      this.ctx.shadowBlur  = 6;
      this.ctx.fillText(f.text, f.x, f.y);
      this.ctx.restore();
    });
  }

  // Debug panel: shows live hand tracking status
  _drawDebug() {
    const ctx = this.ctx;
    const H = this.canvas.height;
    const isSplit = this.mode.startsWith('multiplayer');

    const panel = (player, label, px) => {
      const hasL = !!player.leftKnuckle, hasR = !!player.rightKnuckle;
      const detected = hasL || hasR;
      const lv = Math.round(player.leftVel  || 0);
      const rv = Math.round(player.rightVel || 0);

      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(px, H - 90, 238, 82);

      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'left';

      if (!detected) {
        ctx.fillStyle = '#ff4444';
        ctx.fillText(`${label}: ⚠ NO HANDS VISIBLE`, px + 8, H - 68);
        ctx.fillStyle = '#ffaa00';
        ctx.fillText('Move back — show arms in frame!', px + 8, H - 50);
        ctx.fillStyle = '#888';
        ctx.fillText('Hands model needs to see fists', px + 8, H - 32);
      } else {
        ctx.fillStyle = '#00ff88';
        ctx.fillText(`${label}: ✓ HANDS DETECTED`, px + 8, H - 68);
        ctx.fillStyle = lv >= 80 ? '#00ff88' : '#ffffff';
        ctx.fillText(`Left:  ${lv} px/s  ${lv >= 80 ? '⚡ PUNCH!' : '(move faster)'}`, px + 8, H - 50);
        ctx.fillStyle = rv >= 80 ? '#00ff88' : '#ffffff';
        ctx.fillText(`Right: ${rv} px/s  ${rv >= 80 ? '⚡ PUNCH!' : '(move faster)'}`, px + 8, H - 32);
        ctx.fillStyle = '#888';
        ctx.fillText('Snap fist into the pad — fast!', px + 8, H - 14);
      }
      ctx.restore();
    };

    panel(this.p1, 'P1', 8);
    if (isSplit) panel(this.p2, 'P2', this.canvas.width / 2 + 8);
  }

  // ==========================================
  // HUD & FEEDBACK
  // ==========================================
  _updateHUD() {
    const s = (id, v) => { const e = document.getElementById(id); if(e) e.innerText = v; };
    const b = (id, p) => { const e = document.getElementById(id); if(e) e.style.width = `${Math.max(0,p)}%`; };
    s('p1-hp-text', `${Math.round(this.p1.hp)} / 100`); b('p1-hp-bar', this.p1.hp);
    s('p1-score', this.p1.score); s('p1-combo', `${this.p1.combo}x`);
    s('p1-speed', `${this.p1.currentSpeed.toFixed(1)} m/s`);
    s('p2-hp-text', `${Math.round(this.p2.hp)} / 100`); b('p2-hp-bar', this.p2.hp);
    s('p2-score', this.p2.score); s('p2-combo', `${this.p2.combo}x`);
    s('p2-speed', `${this.p2.currentSpeed.toFixed(1)} m/s`);
  }

  _showFeedback(main, sub) {
    this.feedbackMain.innerText = main;
    this.feedbackSub.innerText  = sub;
    this.feedbackBanner.classList.add('show');
    clearTimeout(this._fbTimer);
    this._fbTimer = setTimeout(() => this.feedbackBanner.classList.remove('show'), 1400);
  }
}

window.addEventListener('DOMContentLoaded', () => { window.game = new BoxingGame(); });
