/**
 * Anti-Gravity Physics, Floating Targets, Particles & VFX
 */

export class Target {
  constructor(id, canvasWidth, canvasHeight, type = 'standard') {
    this.id = id;
    this.type = type; // 'standard' | 'power' | 'speed'
    
    // Base radius according to target type
    this.baseRadius = type === 'power' ? 48 : type === 'speed' ? 36 : 42;
    this.radius = this.baseRadius;
    
    // Spawn within safe margins (avoid immediate edge stickiness)
    const margin = 80;
    this.x = margin + Math.random() * (canvasWidth - margin * 2);
    this.y = margin + Math.random() * (canvasHeight * 0.65 - margin); // Keep mostly in upper 65% for punch reach
    
    // Linear drift velocity (px/sec)
    const speedScale = type === 'speed' ? 1.8 : 1.0;
    const angle = Math.random() * Math.PI * 2;
    const speed = (25 + Math.random() * 35) * speedScale;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;

    // Harmonic zero-gravity floating oscillation parameters
    this.freqX = 0.8 + Math.random() * 0.8;
    this.freqY = 0.6 + Math.random() * 0.8;
    this.ampX = 15 + Math.random() * 20;
    this.ampY = 15 + Math.random() * 25;
    this.phaseX = Math.random() * Math.PI * 2;
    this.phaseY = Math.random() * Math.PI * 2;

    // Timers & Life
    this.createdAt = performance.now();
    this.duration = type === 'speed' ? 5500 : 7500; // Lifespan in ms
    this.isHit = false;
    this.pulsePhase = Math.random() * Math.PI;

    // Visual theme
    this.colors = {
      standard: { primary: '#00f0ff', secondary: 'rgba(0, 240, 255, 0.25)', glow: 'rgba(0, 240, 255, 0.8)' },
      power: { primary: '#ff0055', secondary: 'rgba(255, 0, 85, 0.25)', glow: 'rgba(255, 0, 85, 0.8)' },
      speed: { primary: '#ffe600', secondary: 'rgba(255, 230, 0, 0.25)', glow: 'rgba(255, 230, 0, 0.8)' }
    }[type];
  }

  update(dt, canvasWidth, canvasHeight, now) {
    const elapsed = now - this.createdAt;
    if (elapsed > this.duration) {
      return false; // Expired
    }

    // 1. Move linear position
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // 2. Anti-gravity bounce off screen boundaries
    const boundMargin = this.radius + 15;
    if (this.x < boundMargin) {
      this.x = boundMargin;
      this.vx = Math.abs(this.vx) * 0.95;
    } else if (this.x > canvasWidth - boundMargin) {
      this.x = canvasWidth - boundMargin;
      this.vx = -Math.abs(this.vx) * 0.95;
    }

    if (this.y < boundMargin) {
      this.y = boundMargin;
      this.vy = Math.abs(this.vy) * 0.95;
    } else if (this.y > canvasHeight * 0.72 - boundMargin) { // Don't drift into bottom guard zone
      this.y = canvasHeight * 0.72 - boundMargin;
      this.vy = -Math.abs(this.vy) * 0.95;
    }

    // 3. Smooth Zero-G Pulse & harmonic float
    this.pulsePhase += dt * 3.5;
    this.radius = this.baseRadius * (1 + 0.08 * Math.sin(this.pulsePhase));

    return true; // Still active
  }

  // Get current effective render coordinates including harmonic drift
  getRenderPos(now) {
    const t = (now - this.createdAt) / 1000;
    const ox = this.ampX * Math.sin(t * this.freqX + this.phaseX);
    const oy = this.ampY * Math.cos(t * this.freqY + this.phaseY);
    return {
      x: this.x + ox,
      y: this.y + oy,
      radius: this.radius
    };
  }

  draw(ctx, now) {
    const { x, y, radius } = this.getRenderPos(now);
    const progress = Math.max(0, 1 - (now - this.createdAt) / this.duration);

    ctx.save();

    // 1. Outer Glow Aura
    ctx.shadowBlur = 20;
    ctx.shadowColor = this.colors.glow;

    // 2. Outer Holographic Ring with Countdown Arc
    ctx.strokeStyle = this.colors.primary;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, radius + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();

    // 3. Semi-transparent Target Core
    ctx.fillStyle = this.colors.secondary;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = this.colors.primary;
    ctx.stroke();

    // 4. Concentric Inner Rings & Bullseye
    ctx.fillStyle = this.colors.primary;
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.45, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, radius * 0.2, 0, Math.PI * 2);
    ctx.fill();

    // 5. Crosshair Ticks
    const tickLen = 8;
    ctx.beginPath();
    // Top tick
    ctx.moveTo(x, y - radius - 4);
    ctx.lineTo(x, y - radius - 4 - tickLen);
    // Bottom tick
    ctx.moveTo(x, y + radius + 4);
    ctx.lineTo(x, y + radius + 4 + tickLen);
    // Left tick
    ctx.moveTo(x - radius - 4, y);
    ctx.lineTo(x - radius - 4 - tickLen, y);
    // Right tick
    ctx.moveTo(x + radius + 4, y);
    ctx.lineTo(x + radius + 4 + tickLen, y);
    ctx.stroke();

    // 6. Label / Type Indicator
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px "Orbitron", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = this.type === 'power' ? 'POWER' : this.type === 'speed' ? 'SPEED' : 'PUNCH';
    ctx.fillText(label, x, y + radius + 22);

    ctx.restore();
  }
}

export class Particle {
  constructor(x, y, color = '#00f0ff', speed = 1.0) {
    this.x = x;
    this.y = y;
    this.color = color;
    
    const angle = Math.random() * Math.PI * 2;
    const velocity = (60 + Math.random() * 180) * speed;
    this.vx = Math.cos(angle) * velocity;
    this.vy = Math.sin(angle) * velocity;
    
    this.size = 2.5 + Math.random() * 4.5;
    this.maxLife = 0.4 + Math.random() * 0.5; // seconds
    this.life = this.maxLife;
  }

  update(dt) {
    this.life -= dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    // Micro-drag in anti-gravity
    this.vx *= 0.95;
    this.vy *= 0.95;
    return this.life > 0;
  }

  draw(ctx) {
    const alpha = Math.max(0, this.life / this.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.shadowBlur = 10;
    ctx.shadowColor = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size * alpha, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export class Shockwave {
  constructor(x, y, color = '#00f0ff', maxRadius = 90) {
    this.x = x;
    this.y = y;
    this.color = color;
    this.radius = 10;
    this.maxRadius = maxRadius;
    this.life = 0.35; // seconds
    this.maxLife = 0.35;
  }

  update(dt) {
    this.life -= dt;
    const progress = 1 - (this.life / this.maxLife);
    this.radius = 10 + (this.maxRadius - 10) * Math.sin(progress * Math.PI / 2);
    return this.life > 0;
  }

  draw(ctx) {
    const alpha = Math.max(0, this.life / this.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 4 * alpha;
    ctx.shadowBlur = 15;
    ctx.shadowColor = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

export class FloatingText {
  constructor(text, x, y, color = '#ffe600') {
    this.text = text;
    this.x = x;
    this.y = y;
    this.color = color;
    this.life = 0.75;
    this.maxLife = 0.75;
    this.vy = -60; // float upwards
  }

  update(dt) {
    this.life -= dt;
    this.y += this.vy * dt;
    return this.life > 0;
  }

  draw(ctx) {
    const alpha = Math.max(0, this.life / this.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '900 20px "Orbitron", sans-serif';
    ctx.fillStyle = this.color;
    ctx.shadowBlur = 12;
    ctx.shadowColor = this.color;
    ctx.textAlign = 'center';
    ctx.fillText(this.text, this.x, this.y);
    ctx.restore();
  }
}
