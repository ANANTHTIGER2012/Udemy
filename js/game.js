'use strict';

// ─── Constants ────────────────────────────────────────────────────────────────
const W = 960, H = 540;
const GROUND = 430;
const GRAVITY = 0.65;
const JUMP_V = -16;

const STATE = { TITLE: 0, INTRO: 1, FIGHT: 2, ROUND_END: 3, GAME_OVER: 4 };

// ─── Audio ────────────────────────────────────────────────────────────────────
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;

function getAudio() {
  if (!audioCtx) audioCtx = new AudioCtx();
  return audioCtx;
}

function playTone(freq, type, duration, vol = 0.18) {
  try {
    const ctx = getAudio();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.5, ctx.currentTime + duration);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + duration);
  } catch (_) {}
}

function sfxPunch()  { playTone(180, 'sawtooth', 0.08, 0.22); }
function sfxBlast()  { playTone(440, 'sine', 0.25, 0.15); playTone(220, 'triangle', 0.25, 0.08); }
function sfxHit()    { playTone(120, 'sawtooth', 0.12, 0.25); }
function sfxSuper()  {
  playTone(110, 'sawtooth', 0.5, 0.2);
  setTimeout(() => playTone(220, 'sine', 0.5, 0.15), 100);
  setTimeout(() => playTone(440, 'sine', 0.6, 0.12), 250);
}
function sfxKO() {
  playTone(80, 'sawtooth', 0.8, 0.3);
  setTimeout(() => playTone(60, 'sawtooth', 1.2, 0.4), 200);
}

// ─── Particle ─────────────────────────────────────────────────────────────────
class Particle {
  constructor(x, y, vx, vy, color, life, size) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.color = color;
    this.life = life; this.maxLife = life;
    this.size = size || 4;
  }
  update() {
    this.x += this.vx; this.y += this.vy;
    this.vy += 0.18;
    this.vx *= 0.96;
    this.life--;
  }
  draw(ctx) {
    const a = this.life / this.maxLife;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.shadowBlur = 8;
    ctx.shadowColor = this.color;
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size * a, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ─── Projectile ───────────────────────────────────────────────────────────────
class Projectile {
  constructor(x, y, vx, vy, color, dmg, owner, radius = 12) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.color = color; this.dmg = dmg; this.owner = owner;
    this.radius = radius;
    this.active = true;
    this.trail = [];
    this.age = 0;
  }
  update() {
    this.trail.unshift({ x: this.x, y: this.y });
    if (this.trail.length > 9) this.trail.pop();
    this.x += this.vx; this.y += this.vy;
    this.age++;
    if (this.x < -80 || this.x > W + 80 || this.age > 200) this.active = false;
  }
  draw(ctx) {
    for (let i = 0; i < this.trail.length; i++) {
      const a = (1 - i / this.trail.length) * 0.35;
      const r = this.radius * (1 - i / this.trail.length) * 0.8;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.shadowBlur = 12;
      ctx.shadowColor = this.color;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.arc(this.trail[i].x, this.trail[i].y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.shadowBlur = 24;
    ctx.shadowColor = this.color;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ─── Fighter ──────────────────────────────────────────────────────────────────
class Fighter {
  constructor(isGoku) {
    this.isGoku = isGoku;
    this.wins = 0;
    this.reset();
  }

  reset() {
    this.x  = this.isGoku ? 200 : 760;
    this.y  = GROUND;
    this.vx = 0; this.vy = 0;
    this.facing = this.isGoku ? 1 : -1;
    this.maxHp  = 220;
    this.hp     = this.maxHp;
    this.maxEn  = 100;
    this.energy = this.maxEn;
    this.grounded = true;

    this.attackCd = 0; this.attackTimer = 0;
    this.blastCd  = 0;
    this.superCd  = 0;
    this.hurtTimer = 0; this.hitFlash = 0;
    this.stunTimer = 0;
    this.blocking  = false;
    this.superActive = false; this.superTimer = 0;

    this.projectiles = [];
    this.particles   = [];
    this.hitFx       = [];

    this.state      = 'idle';
    this.animFrame  = 0;
    this.animTimer  = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
  }

  dead() { return this.hp <= 0; }

  get left()   { return this.x - 30; }
  get right()  { return this.x + 30; }
  get top()    { return this.y - 120; }
  get bottom() { return this.y; }

  meleeRange(other) {
    return Math.abs(this.x - other.x) < 90 && Math.abs(this.y - other.y) < 80;
  }

  takeDamage(amount, srcX) {
    if (this.hurtTimer > 8) return 0;
    let dmg = this.blocking ? Math.max(1, Math.floor(amount * 0.12)) : amount;
    this.hp = Math.max(0, this.hp - dmg);
    this.hitFlash  = 14;
    this.hurtTimer = 22;
    this.stunTimer = this.blocking ? 4 : 14;
    const dir = this.x > srcX ? 1 : -1;
    this.vx = dir * 5; this.vy = -4;
    for (let i = 0; i < 10; i++) {
      this.hitFx.push(new Particle(
        this.x + (Math.random() - .5) * 44,
        this.y - 55 + (Math.random() - .5) * 44,
        (Math.random() - .5) * 9, -(Math.random() * 5 + 2),
        this.isGoku ? '#FF8800' : '#BB44FF',
        18 + Math.random() * 14, 3 + Math.random() * 3
      ));
    }
    sfxHit();
    return dmg;
  }

  update(keys, other) {
    // energy regen
    if (this.energy < this.maxEn) this.energy = Math.min(this.maxEn, this.energy + 0.09);

    // timers
    if (this.attackCd  > 0) this.attackCd--;
    if (this.attackTimer > 0) this.attackTimer--;
    if (this.blastCd   > 0) this.blastCd--;
    if (this.superCd   > 0) this.superCd--;
    if (this.hitFlash  > 0) this.hitFlash--;
    if (this.hurtTimer > 0) this.hurtTimer--;
    if (this.stunTimer > 0) this.stunTimer--;
    if (this.superTimer > 0) { this.superTimer--; if (!this.superTimer) this.superActive = false; }
    if (this.comboTimer > 0) { this.comboTimer--; if (!this.comboTimer) this.comboCount = 0; }

    if (this.stunTimer <= 0 && !this.dead()) {
      // movement
      if (keys.left)  { this.vx = -5.2; this.facing = -1; }
      else if (keys.right) { this.vx =  5.2; this.facing =  1; }
      else this.vx *= 0.65;

      if (keys.jump && this.grounded) { this.vy = JUMP_V; this.grounded = false; }

      this.blocking = !!(keys.block && this.grounded);

      // melee
      if (keys.punch && this.attackCd <= 0) {
        this.attackCd = 30; this.attackTimer = 12; this.state = 'punch';
        if (this.meleeRange(other) && !other.dead()) {
          const dmg = other.takeDamage(12 + (this.superActive ? 9 : 0), this.x);
          if (dmg > 0) { this.comboCount++; this.comboTimer = 90; }
        }
        sfxPunch();
      }

      // ki blast
      if (keys.blast && this.blastCd <= 0 && this.energy >= 15) {
        this.blastCd = 52; this.energy -= 15; this.state = 'blast';
        const col = this.isGoku ? '#44AAFF' : '#FF44FF';
        this.projectiles.push(new Projectile(
          this.x + this.facing * 42, this.y - 65,
          this.facing * 14, 0, col,
          18 + (this.superActive ? 9 : 0), this.isGoku ? 'goku' : 'frieza'
        ));
        sfxBlast();
      }

      // super move
      if (keys.super && this.superCd <= 0 && this.energy >= 60) {
        this.superCd = 380; this.energy -= 60;
        this.superActive = true; this.superTimer = 320;
        this.state = 'super';
        const col = this.isGoku ? '#AADDFF' : '#EE88FF';
        for (let i = -1; i <= 1; i++) {
          const p = new Projectile(
            this.x + this.facing * 55, this.y - 65 + i * 20,
            this.facing * 17 + (Math.random() - .5),
            i * 0.6, col,
            48, this.isGoku ? 'goku' : 'frieza', 18
          );
          this.projectiles.push(p);
        }
        sfxSuper();
      }
    }

    // physics
    if (!this.grounded) this.vy += GRAVITY;
    this.x += this.vx; this.y += this.vy;
    if (this.y >= GROUND) { this.y = GROUND; this.vy = 0; this.grounded = true; }
    this.x = Math.max(45, Math.min(W - 45, this.x));

    // auto-face
    if (this.stunTimer <= 0 && !this.dead() && !keys.left && !keys.right) {
      this.facing = other.x > this.x ? 1 : -1;
    }

    // projectiles
    this.projectiles = this.projectiles.filter(p => p.active);
    for (const p of this.projectiles) {
      p.update();
      if (p.active && !other.dead() &&
          p.x > other.left && p.x < other.right &&
          p.y > other.top  && p.y < other.bottom) {
        other.takeDamage(p.dmg, this.x);
        for (let i = 0; i < 14; i++) {
          other.hitFx.push(new Particle(
            p.x, p.y,
            (Math.random() - .5) * 11, -(Math.random() * 7 + 1),
            p.color, 28 + Math.random() * 18, 4 + Math.random() * 4
          ));
        }
        p.active = false;
      }
    }

    // hit effects
    this.hitFx = this.hitFx.filter(p => p.life > 0);
    this.hitFx.forEach(p => p.update());

    // aura particles
    if (this.superActive) {
      for (let i = 0; i < 4; i++) {
        const col = this.isGoku ? '#FFD700' : '#CC66FF';
        this.particles.push(new Particle(
          this.x + (Math.random() - .5) * 72,
          this.y - Math.random() * 125,
          (Math.random() - .5) * 3, -(Math.random() * 4 + 1),
          col, 40 + Math.random() * 20, 3 + Math.random() * 4
        ));
      }
    } else if (this.energy > 78) {
      if (Math.random() < 0.35) {
        const col = this.isGoku ? '#66AAFF' : '#AA66FF';
        this.particles.push(new Particle(
          this.x + (Math.random() - .5) * 52,
          this.y - Math.random() * 105,
          (Math.random() - .5) * 2, -(Math.random() * 2.5 + .5),
          col, 28 + Math.random() * 14, 2 + Math.random() * 2
        ));
      }
    }
    this.particles = this.particles.filter(p => p.life > 0);
    this.particles.forEach(p => p.update());

    // state
    if (this.stunTimer <= 0 && this.attackTimer <= 0) {
      if (this.dead())             this.state = 'dead';
      else if (!this.grounded)     this.state = 'jump';
      else if (this.blocking)      this.state = 'block';
      else if (Math.abs(this.vx) > .8) this.state = 'walk';
      else                         this.state = 'idle';
    }

    this.animTimer++;
    if (this.animTimer >= 6) { this.animTimer = 0; this.animFrame = (this.animFrame + 1) % 4; }
  }

  draw(ctx) {
    // aura particles
    this.particles.forEach(p => p.draw(ctx));

    // body glow when super active
    if (this.superActive) {
      ctx.save();
      ctx.shadowBlur = 55;
      ctx.shadowColor = this.isGoku ? '#FFD700' : '#CC44FF';
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = this.isGoku ? '#FFE066' : '#CC44FF';
      ctx.beginPath();
      ctx.ellipse(this.x, this.y - 58, 52, 78, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // flash on hit
    ctx.save();
    if (this.hitFlash > 0 && Math.floor(this.hitFlash / 2) % 2 === 0) ctx.globalAlpha = 0.25;
    if (this.isGoku) this._drawGoku(ctx);
    else             this._drawFrieza(ctx);
    ctx.restore();

    this.projectiles.forEach(p => p.draw(ctx));
    this.hitFx.forEach(p => p.draw(ctx));
  }

  // ── Draw Goku ──────────────────────────────────────────────────────────────
  _drawGoku(ctx) {
    const ss = this.superActive;
    const s  = this.state;
    const breathe = Math.sin(this.animFrame * Math.PI / 2) * 1.5;

    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.facing < 0) ctx.scale(-1, 1);
    if (ss) { ctx.shadowBlur = 22; ctx.shadowColor = '#FFD700'; }

    // boots
    ctx.fillStyle = '#1A1A3A';
    ctx.beginPath(); ctx.roundRect(-27, -18, 23, 18, [0,0,5,5]); ctx.fill();
    ctx.beginPath(); ctx.roundRect( 4,  -18, 23, 18, [0,0,5,5]); ctx.fill();
    ctx.fillStyle = '#2A2A4A';
    ctx.fillRect(-26,-18,21,5); ctx.fillRect(5,-18,21,5);

    // dark-blue pants / legs
    ctx.fillStyle = '#1A4A8A';
    ctx.fillRect(-27,-52,22,36); ctx.fillRect(5,-52,22,36);
    ctx.fillStyle = '#0A3070';
    ctx.fillRect(-27,-52,6,36);  ctx.fillRect(5,-52,6,36);

    // belt
    ctx.fillStyle = '#CC3300';
    ctx.fillRect(-30,-58,60,10);
    ctx.fillStyle = '#FF5500';
    ctx.fillRect(-30,-58,60,4);
    // knot
    ctx.fillStyle = '#FF6600';
    ctx.beginPath(); ctx.arc(0,-53,8,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = '#FF9900';
    ctx.beginPath(); ctx.arc(0,-53,4.5,0,Math.PI*2); ctx.fill();

    // torso (orange gi)
    const ty = -96 + breathe;
    ctx.fillStyle = '#FF6600';
    ctx.beginPath(); ctx.roundRect(-28,ty,56,42,4); ctx.fill();
    ctx.fillStyle = '#DD4400';
    ctx.fillRect(-28,ty,10,42);
    // blue undershirt stripe
    ctx.fillStyle = '#1A4A8A';
    ctx.beginPath();
    ctx.moveTo(-8,ty); ctx.lineTo(8,ty); ctx.lineTo(5,ty+42); ctx.lineTo(-5,ty+42);
    ctx.closePath(); ctx.fill();

    // arms
    let laX=-28, laY=ty+3, laW=18, laH=38;
    let raX= 10, raY=ty+3, raW=18, raH=38;
    if (s==='punch') {
      laX=-68; laY=ty+8; laW=52; laH=14;
    } else if (s==='blast'||s==='super') {
      laX=-60; laY=ty+10; laW=44; laH=13;
      raX=laX+laW; raY=laY; raW=18; raH=13;
    }
    ctx.fillStyle = '#FF6600';
    ctx.beginPath(); ctx.roundRect(laX,laY,laW,laH,4); ctx.fill();
    ctx.fillStyle = '#FFB870';
    ctx.beginPath(); ctx.arc(laX,laY+laH/2,10,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = '#FF6600';
    ctx.beginPath(); ctx.roundRect(raX,raY,raW,raH,4); ctx.fill();
    ctx.fillStyle = '#FFB870';
    ctx.beginPath(); ctx.arc(raX+raW,raY+raH/2,10,0,Math.PI*2); ctx.fill();
    // wristbands
    ctx.fillStyle = '#1A4A8A';
    ctx.fillRect(laX,    laY+laH/2-6, 10,12);
    ctx.fillRect(raX+raW-10,raY+raH/2-6,10,12);

    // head
    const hy = ty - 28;
    ctx.fillStyle = '#FFB870';
    ctx.beginPath(); ctx.arc(0,hy,22,0,Math.PI*2); ctx.fill();
    ctx.fillRect(-8,hy+18,16,10);

    // hair
    const hCol = ss ? '#FFD700' : '#111111';
    ctx.fillStyle = hCol;
    if (ss) {
      // Super Saiyan – swept-up golden spikes
      ctx.shadowBlur = 18; ctx.shadowColor = '#FFE066';
      ctx.beginPath();
      ctx.moveTo(-22,hy+4);
      ctx.lineTo(-26,hy-18); ctx.lineTo(-14,hy-10); ctx.lineTo(-10,hy-32);
      ctx.lineTo(-2,hy-20);  ctx.lineTo(2, hy-44);  ctx.lineTo(8, hy-28);
      ctx.lineTo(16,hy-46);  ctx.lineTo(20,hy-26);  ctx.lineTo(24,hy-12);
      ctx.lineTo(22,hy+3);   ctx.lineTo(-22,hy+3);
      ctx.closePath(); ctx.fill();
    } else {
      // Normal black spiky hair
      ctx.beginPath();
      ctx.moveTo(-22,hy+4);
      ctx.lineTo(-26,hy-16); ctx.lineTo(-15,hy-8);  ctx.lineTo(-10,hy-26);
      ctx.lineTo(-2, hy-16); ctx.lineTo(2,  hy-28); ctx.lineTo(9,  hy-16);
      ctx.lineTo(15, hy-24); ctx.lineTo(19, hy-10); ctx.lineTo(22, hy+3);
      ctx.lineTo(-22,hy+3);
      ctx.closePath(); ctx.fill();
      // side spike
      ctx.beginPath();
      ctx.moveTo(-22,hy); ctx.lineTo(-32,hy-20); ctx.lineTo(-16,hy-6);
      ctx.closePath(); ctx.fill();
    }

    // eyebrows
    ctx.fillStyle = hCol;
    ctx.fillRect(-12,hy-10,8,3); ctx.fillRect(4,hy-10,8,3);

    // eyes
    ctx.fillStyle = ss ? '#44DDAA' : '#2A1A0A';
    ctx.beginPath(); ctx.ellipse(-7,hy-4,4,4,0,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse( 7,hy-4,4,4,0,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(-7,hy-5,2,2.5,0,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse( 7,hy-5,2,2.5,0,0,Math.PI*2); ctx.fill();

    // mouth
    ctx.strokeStyle = '#8B5A2B'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-6,hy+8); ctx.lineTo(6,hy+8); ctx.stroke();

    ctx.restore();
  }

  // ── Draw Frieza ────────────────────────────────────────────────────────────
  _drawFrieza(ctx) {
    const fp = this.superActive;
    const s  = this.state;
    const breathe = Math.sin(this.animFrame * Math.PI / 2) * 1.2;

    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.facing > 0) ctx.scale(-1, 1);
    if (fp) { ctx.shadowBlur = 28; ctx.shadowColor = '#CC44FF'; }

    // tail
    ctx.strokeStyle = fp ? '#AA66EE' : '#8855AA'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6,-28);
    ctx.quadraticCurveTo(-44,-8,-54,6);
    ctx.stroke();
    ctx.fillStyle = fp ? '#8833BB' : '#6633AA';
    ctx.beginPath(); ctx.ellipse(-54,6,10,7,-0.3,0,Math.PI*2); ctx.fill();

    // legs
    ctx.fillStyle = fp ? '#CC88FF' : '#9966BB';
    ctx.beginPath(); ctx.roundRect(-23,-42,20,42,[0,0,6,6]); ctx.fill();
    ctx.beginPath(); ctx.roundRect( 3, -42,20,42,[0,0,6,6]); ctx.fill();
    ctx.fillStyle = fp ? '#AA66DD' : '#7744AA';
    ctx.fillRect(-23,-22,20,6); ctx.fillRect(3,-22,20,6);
    ctx.beginPath(); ctx.roundRect(-25,-9,25,11,[0,0,4,4]); ctx.fill();
    ctx.beginPath(); ctx.roundRect( 0, -9,25,11,[0,0,4,4]); ctx.fill();

    // torso
    const by = -92 + breathe;
    ctx.fillStyle = '#F0F0F8';
    ctx.beginPath(); ctx.roundRect(-30,by,60,56,[11,11,6,6]); ctx.fill();
    // chest plates
    ctx.fillStyle = fp ? '#AA55EE' : '#8844BB';
    ctx.beginPath(); ctx.moveTo(-30,by+6); ctx.lineTo(-9,by); ctx.lineTo(-9,by+30); ctx.lineTo(-30,by+36); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo( 30,by+6); ctx.lineTo( 9,by); ctx.lineTo( 9,by+30); ctx.lineTo( 30,by+36); ctx.closePath(); ctx.fill();
    // center gem
    ctx.fillStyle = '#FFE0FF';
    ctx.beginPath(); ctx.arc(0,by+22,8,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = fp ? '#DD88FF' : '#CC66EE';
    ctx.beginPath(); ctx.arc(0,by+22,5,0,Math.PI*2); ctx.fill();

    // arms
    let laX=-48, laY=by+4, laW=20, laH=15;
    let raX= 28, raY=by+4, raW=20, raH=15;
    if (s==='punch') {
      laX=-80; laY=by+7; laW=55; laH=13;
    } else if (s==='blast'||s==='super') {
      laX=-72; laY=by+8; laW=46; laH=12;
      raX=laX+laW; raY=laY; raW=16; raH=12;
    } else {
      laY=by+6; laH=42; raY=by+6; raH=42;
    }
    ctx.fillStyle = '#F0F0F8';
    ctx.beginPath(); ctx.roundRect(laX,laY,laW,laH,4); ctx.fill();
    ctx.fillStyle = fp ? '#AA55EE' : '#8844BB';
    ctx.beginPath(); ctx.roundRect(laX,laY,Math.min(laW,12),laH,4); ctx.fill();
    ctx.fillStyle = '#F0F0F8';
    ctx.beginPath(); ctx.roundRect(raX,raY,raW,raH,4); ctx.fill();
    ctx.fillStyle = fp ? '#AA55EE' : '#8844BB';
    ctx.beginPath(); ctx.roundRect(raX,raY,Math.min(raW,12),raH,4); ctx.fill();
    // hands
    ctx.fillStyle = '#E8E8F8';
    ctx.beginPath(); ctx.arc(laX,        laY+laH/2,9,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(raX+raW,    raY+raH/2,9,0,Math.PI*2); ctx.fill();

    // neck
    ctx.fillStyle = '#F0F0F8'; ctx.fillRect(-8,by-12,16,14);

    // head
    const hy = by - 36;
    ctx.fillStyle = '#F0F0F8';
    ctx.beginPath(); ctx.ellipse(0,hy,28,36,0,0,Math.PI*2); ctx.fill();
    // side sections
    ctx.save();
    ctx.beginPath(); ctx.ellipse(-14,hy,18,30,0,0,Math.PI*2); ctx.clip();
    ctx.fillStyle = fp ? '#AA55EE' : '#8844BB'; ctx.fillRect(-32,hy-36,20,72);
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.ellipse(14,hy,18,30,0,0,Math.PI*2); ctx.clip();
    ctx.fillStyle = fp ? '#AA55EE' : '#8844BB'; ctx.fillRect(12,hy-36,20,72);
    ctx.restore();
    // top crest
    ctx.fillStyle = '#F0F0F8';
    ctx.beginPath(); ctx.ellipse(0,hy-20,12,22,0,0,Math.PI*2); ctx.fill();

    // horns
    ctx.fillStyle = '#E0D0F0';
    ctx.beginPath(); ctx.moveTo(-20,hy-22); ctx.lineTo(-30,hy-52); ctx.lineTo(-10,hy-27); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo( 20,hy-22); ctx.lineTo( 30,hy-52); ctx.lineTo( 10,hy-27); ctx.closePath(); ctx.fill();

    // eyes
    ctx.fillStyle = '#FF0000';
    ctx.beginPath(); ctx.ellipse(-9,hy-5,5,4,0,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse( 9,hy-5,5,4,0,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = '#660000';
    ctx.beginPath(); ctx.ellipse(-9,hy-5,3,2.5,0,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse( 9,hy-5,3,2.5,0,0,Math.PI*2); ctx.fill();

    // eyebrows
    ctx.fillStyle = fp ? '#9933BB' : '#6622AA';
    ctx.fillRect(-14,hy-13,10,3); ctx.fillRect(4,hy-13,10,3);

    // evil smirk
    ctx.strokeStyle = fp ? '#9933BB' : '#7722AA'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-7,hy+9); ctx.quadraticCurveTo(0,hy+14,9,hy+7); ctx.stroke();

    ctx.restore();
  }
}

// ─── AI Controller (Frieza) ────────────────────────────────────────────────
class FriezaAI {
  constructor() { this.timer = 0; this.action = 'idle'; }

  keys(frieza, goku) {
    const k = { left:false, right:false, jump:false, punch:false, blast:false, super:false, block:false };
    this.timer--;
    const dx   = goku.x - frieza.x;
    const dist = Math.abs(dx);
    const hpR  = frieza.hp / frieza.maxHp;
    const agg  = hpR < 0.3 ? 0.88 : 0.62;

    if (this.timer <= 0) {
      const r = Math.random();
      if (dist > 320 && r < 0.72)                       { this.action = 'chase';  this.timer = 38 + Math.random()*28; }
      else if (dist < 100 && r < agg)                   { this.action = 'melee';  this.timer = 18; }
      else if (dist < 380 && frieza.energy >= 15 && r < 0.45) { this.action = 'blast'; this.timer = 14; }
      else if (dist < 380 && frieza.energy >= 60 && r < 0.22) { this.action = 'super';  this.timer = 10; }
      else if (r < 0.18)                                { this.action = 'jump';   this.timer = 28; }
      else if (r < 0.28)                                { this.action = 'block';  this.timer = 22; }
      else                                              { this.action = 'idle';   this.timer = 18 + Math.random()*18; }
    }

    // dodge incoming projectile
    const threat = goku.projectiles.find(p =>
      Math.abs(p.y - (frieza.y - 62)) < 64 &&
      ((p.vx > 0 && p.x < frieza.x) || (p.vx < 0 && p.x > frieza.x))
    );
    if (threat) { if (Math.random() < .55) k.jump = true; else k.block = true; return k; }

    switch (this.action) {
      case 'chase': k.right = dx>0; k.left = dx<0; if (dist<95) k.punch=true; break;
      case 'melee': k.punch=true; k.right=dx>0; k.left=dx<0; break;
      case 'blast': k.blast=true; break;
      case 'super':  k.super=true; break;
      case 'jump':  k.jump=true; k.right=dx>0; k.left=dx<0; break;
      case 'block': k.block=true; break;
    }
    return k;
  }
}

// ─── Background ───────────────────────────────────────────────────────────────
function drawBG(ctx, frame) {
  // sky gradient – Namek purple dusk
  const sky = ctx.createLinearGradient(0,0,0,GROUND);
  sky.addColorStop(0,'#0E0320'); sky.addColorStop(.55,'#250840'); sky.addColorStop(1,'#3C1258');
  ctx.fillStyle = sky; ctx.fillRect(0,0,W,GROUND);

  // large orange sun
  ctx.save();
  ctx.shadowBlur = 90; ctx.shadowColor = '#FF8800';
  ctx.fillStyle = '#FFAA22';
  ctx.beginPath(); ctx.arc(760,72,52,0,Math.PI*2); ctx.fill();
  for (let i=1;i<=3;i++) {
    ctx.globalAlpha = .12/i; ctx.fillStyle='#FF7700';
    ctx.beginPath(); ctx.arc(760,72,52+i*28,0,Math.PI*2); ctx.fill();
  }
  ctx.restore();

  // small blue sun
  ctx.save();
  ctx.shadowBlur=38; ctx.shadowColor='#4488FF';
  ctx.fillStyle='#6699FF';
  ctx.beginPath(); ctx.arc(110,46,26,0,Math.PI*2); ctx.fill();
  ctx.restore();

  // distant planet
  ctx.save();
  ctx.globalAlpha=.38; ctx.fillStyle='#5533AA';
  ctx.beginPath(); ctx.arc(480,-28,175,0,Math.PI*2); ctx.fill();
  ctx.globalAlpha=.16; ctx.strokeStyle='#7755CC'; ctx.lineWidth=8;
  ctx.beginPath(); ctx.ellipse(480,-28,244,56,0,0,Math.PI*2); ctx.stroke();
  ctx.restore();

  // twinkling stars
  const starData=[[45,18],[110,38],[195,14],[295,32],[395,9],[595,22],[695,42],[815,12],[895,28],[945,18],[75,98],[175,76],[345,58],[545,88],[745,72],[845,98],[28,128],[448,118],[648,108],[875,84]];
  ctx.fillStyle='#ffffff';
  starData.forEach(([sx,sy]) => {
    const tw = .45+.55*Math.sin(frame*.022+sx*.07);
    ctx.globalAlpha = tw*.85;
    ctx.beginPath(); ctx.arc(sx,sy,1.4,0,Math.PI*2); ctx.fill();
  });
  ctx.globalAlpha=1;

  // background mountains
  ctx.fillStyle='#1E0830';
  ctx.beginPath();
  ctx.moveTo(0,GROUND);
  const mts=[[0,280],[75,198],[145,248],[245,176],[315,228],[415,158],[495,198],[595,148],[695,198],[795,168],[895,208],[960,178],[960,GROUND]];
  mts.forEach(([mx,my])=>ctx.lineTo(mx,my));
  ctx.closePath(); ctx.fill();

  // ground
  const gGrad = ctx.createLinearGradient(0,GROUND,0,H);
  gGrad.addColorStop(0,'#182808'); gGrad.addColorStop(.35,'#0D1A06'); gGrad.addColorStop(1,'#040804');
  ctx.fillStyle=gGrad; ctx.fillRect(0,GROUND,W,H-GROUND);

  // ground line glow
  ctx.strokeStyle='#2A4A1A'; ctx.lineWidth=3;
  ctx.beginPath(); ctx.moveTo(0,GROUND); ctx.lineTo(W,GROUND); ctx.stroke();

  // rocks
  ctx.fillStyle='#1E3212';
  [[95,GROUND,22,9],[295,GROUND,36,13],[495,GROUND,18,7],[695,GROUND,30,11],[848,GROUND,20,8]].forEach(([rx,ry,rw,rh])=>{
    ctx.beginPath(); ctx.ellipse(rx,ry,rw,rh,0,Math.PI,Math.PI*2); ctx.fill();
  });

  // water patches
  ctx.fillStyle='rgba(55,110,175,0.28)';
  ctx.fillRect(0,GROUND+5,195,18); ctx.fillRect(395,GROUND+4,295,14); ctx.fillRect(745,GROUND+4,148,16);

  // floating energy motes
  for (let i=0;i<4;i++) {
    const px=((frame*(i+1)*2.5)%W);
    const py=GROUND-18-Math.sin(frame*.05+i)*28;
    ctx.globalAlpha=.18; ctx.fillStyle='#8888FF';
    ctx.beginPath(); ctx.arc(px,py,2.5,0,Math.PI*2); ctx.fill();
  }
  ctx.globalAlpha=1;
}

// ─── HUD ──────────────────────────────────────────────────────────────────────
function drawHUD(ctx, goku, frieza, timer, round) {
  const BW=300, BH=24, EH=12, MX=28, Y=18;
  const FX=W-MX-BW;

  function bar(x,y,w,h,ratio,c1,c2,border) {
    ctx.fillStyle='#0A0A18'; ctx.fillRect(x,y,w,h);
    if (ratio>0) {
      const g=ctx.createLinearGradient(x,y,x+w*ratio,y+h);
      g.addColorStop(0,c1); g.addColorStop(1,c2);
      ctx.fillStyle=g; ctx.fillRect(x,y,w*ratio,h);
    }
    ctx.strokeStyle=border; ctx.lineWidth=2; ctx.strokeRect(x,y,w,h);
  }

  // ── Goku ──
  const gHr = goku.hp/goku.maxHp;
  const gHC = gHr>.5?'#00DD44':gHr>.25?'#DDAA00':'#DD2200';
  bar(MX,Y,BW,BH,gHr,gHC,'#003316','#FF6600');
  // energy
  bar(MX,Y+BH+4,BW,EH,goku.energy/goku.maxEn,'#4488FF','#001A66','#1A3A88');
  // name
  ctx.fillStyle='#FF9900'; ctx.font='bold 16px "Arial Black",Arial';
  ctx.textAlign='left'; ctx.fillText('GOKU',MX,Y-5);
  // KI label
  ctx.fillStyle='#4488FF'; ctx.font='11px Arial';
  ctx.fillText('KI',MX,Y+BH+EH+16);
  // win dots
  for (let i=0;i<3;i++) {
    ctx.fillStyle=i<goku.wins?'#FFD700':'#2A2A2A';
    ctx.beginPath(); ctx.arc(MX+6+i*19,Y+BH+EH+28,6,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle='#555'; ctx.lineWidth=1; ctx.stroke();
  }
  // Super label
  if (goku.superActive) {
    ctx.save(); ctx.shadowBlur=18; ctx.shadowColor='#FFD700';
    ctx.fillStyle='#FFD700'; ctx.font='bold 13px "Arial Black",Arial';
    ctx.textAlign='left'; ctx.fillText('★ SUPER SAIYAN ★',MX,Y+BH+EH+46);
    ctx.restore();
  }

  // ── Frieza ──
  const fHr = frieza.hp/frieza.maxHp;
  const fHC = fHr>.5?'#00DD44':fHr>.25?'#DDAA00':'#DD2200';
  // HP bar grows left from right edge
  ctx.fillStyle='#0A0A18'; ctx.fillRect(FX,Y,BW,BH);
  if (fHr>0) {
    const g=ctx.createLinearGradient(FX+BW*(1-fHr),Y,FX+BW,Y+BH);
    g.addColorStop(0,'#002A0D'); g.addColorStop(1,fHC);
    ctx.fillStyle=g; ctx.fillRect(FX+BW*(1-fHr),Y,BW*fHr,BH);
  }
  ctx.strokeStyle='#AA44FF'; ctx.lineWidth=2; ctx.strokeRect(FX,Y,BW,BH);
  // energy bar
  ctx.fillStyle='#0A0A18'; ctx.fillRect(FX,Y+BH+4,BW,EH);
  if (frieza.energy>0) {
    const fEr=frieza.energy/frieza.maxEn;
    const eg=ctx.createLinearGradient(FX+BW*(1-fEr),0,FX+BW,0);
    eg.addColorStop(0,'#220066'); eg.addColorStop(1,'#AA44FF');
    ctx.fillStyle=eg; ctx.fillRect(FX+BW*(1-fEr),Y+BH+4,BW*fEr,EH);
  }
  ctx.strokeStyle='#6622AA'; ctx.lineWidth=1; ctx.strokeRect(FX,Y+BH+4,BW,EH);
  ctx.fillStyle='#CC66FF'; ctx.font='bold 16px "Arial Black",Arial';
  ctx.textAlign='right'; ctx.fillText('FRIEZA',W-MX,Y-5);
  ctx.fillStyle='#AA44FF'; ctx.font='11px Arial';
  ctx.textAlign='right'; ctx.fillText('POWER',W-MX,Y+BH+EH+16);
  for (let i=0;i<3;i++) {
    ctx.fillStyle=i<frieza.wins?'#FFD700':'#2A2A2A';
    ctx.beginPath(); ctx.arc(W-MX-6-i*19,Y+BH+EH+28,6,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle='#555'; ctx.lineWidth=1; ctx.stroke();
  }
  if (frieza.superActive) {
    ctx.save(); ctx.shadowBlur=18; ctx.shadowColor='#CC44FF';
    ctx.fillStyle='#CC44FF'; ctx.font='bold 13px "Arial Black",Arial';
    ctx.textAlign='right'; ctx.fillText('★ 100% FULL POWER ★',W-MX,Y+BH+EH+46);
    ctx.restore();
  }

  // ── Timer ──
  const secs=Math.ceil(timer/60);
  ctx.fillStyle='#0A0A18'; ctx.fillRect(W/2-38,Y,76,50);
  ctx.strokeStyle='#666'; ctx.lineWidth=2; ctx.strokeRect(W/2-38,Y,76,50);
  ctx.fillStyle=secs<=10?'#FF4444':'#FFFFFF';
  ctx.font='bold 34px "Arial Black",Arial'; ctx.textAlign='center';
  ctx.fillText(String(secs).padStart(2,'0'),W/2,Y+38);
  ctx.fillStyle='#999'; ctx.font='12px Arial';
  ctx.fillText(`ROUND ${round}`,W/2,Y-5);

  // combo
  if (goku.comboCount>=2) {
    ctx.save(); ctx.shadowBlur=14; ctx.shadowColor='#FF8800';
    ctx.fillStyle='#FFAA00';
    ctx.font=`bold ${18+goku.comboCount*2}px "Arial Black",Arial`;
    ctx.textAlign='left';
    ctx.fillText(`${goku.comboCount} HIT COMBO!`,MX,GROUND-14);
    ctx.restore();
  }
}

// ─── Title Screen ─────────────────────────────────────────────────────────────
function drawTitle(ctx, frame) {
  const g=ctx.createRadialGradient(W/2,H/2,0,W/2,H/2,520);
  g.addColorStop(0,'#150030'); g.addColorStop(1,'#000000');
  ctx.fillStyle=g; ctx.fillRect(0,0,W,H);

  // orbiting dragon balls
  for (let i=0;i<7;i++) {
    const ang=(frame*.012+i*Math.PI/3.5)%(Math.PI*2);
    const ox=W/2+Math.cos(ang)*330, oy=H/2+Math.sin(ang*.7)*130;
    ctx.save();
    ctx.globalAlpha=.62; ctx.shadowBlur=28; ctx.shadowColor='#FF8800';
    ctx.fillStyle='#FFD700';
    ctx.beginPath(); ctx.arc(ox,oy,14+4*Math.sin(frame*.06+i),0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#FF4400'; ctx.font='bold 12px Arial'; ctx.textAlign='center';
    ctx.fillText(String(i+1),ox,oy+4.5);
    ctx.restore();
  }

  // flash lightning effect
  const lt=Math.sin(frame*.11)*.5+.5;
  ctx.save(); ctx.globalAlpha=.07*lt; ctx.fillStyle='#FFFFFF'; ctx.fillRect(0,0,W,H); ctx.restore();

  // GOKU / VS / FRIEZA
  ctx.save();
  ctx.shadowBlur=44; ctx.shadowColor='#FF6600';
  ctx.fillStyle='#FF9900'; ctx.font='bold 82px "Arial Black",Impact,Arial';
  ctx.textAlign='right'; ctx.fillText('GOKU',W/2-16,H/2-24);
  ctx.shadowColor='#ffffff'; ctx.fillStyle='#FFFFFF';
  ctx.font='bold 52px "Arial Black",Impact,Arial'; ctx.textAlign='center';
  ctx.fillText('VS',W/2,H/2+16);
  ctx.shadowColor='#AA00FF'; ctx.fillStyle='#CC66FF';
  ctx.font='bold 82px "Arial Black",Impact,Arial'; ctx.textAlign='left';
  ctx.fillText('FRIEZA',W/2+16,H/2-24);
  ctx.restore();

  ctx.fillStyle='#CCCCCC'; ctx.font='17px Arial'; ctx.textAlign='center';
  ctx.fillText('THE BATTLE ON PLANET NAMEK',W/2,H/2+60);

  ctx.fillStyle='#999'; ctx.font='13px Arial';
  ctx.fillText('A/D – Move  |  W – Jump  |  F – Punch  |  G – Ki Blast  |  H – Super Move  |  S – Block',W/2,H-72);

  if (Math.floor(frame/30)%2===0) {
    ctx.save(); ctx.shadowBlur=12; ctx.shadowColor='#FFFFFF';
    ctx.fillStyle='#FFFFFF'; ctx.font='bold 21px "Arial Black",Arial';
    ctx.fillText('PRESS ENTER TO START',W/2,H-36);
    ctx.restore();
  }
}

// ─── Round Intro ──────────────────────────────────────────────────────────────
function drawIntro(ctx, round) {
  ctx.fillStyle='rgba(0,0,0,0.55)'; ctx.fillRect(0,0,W,H);
  ctx.save();
  ctx.shadowBlur=38; ctx.shadowColor='#FFFFFF';
  ctx.fillStyle='#FFFFFF'; ctx.font='bold 88px "Arial Black",Impact,Arial'; ctx.textAlign='center';
  ctx.fillText(`ROUND ${round}`,W/2,H/2-14);
  ctx.shadowColor='#FFD700'; ctx.fillStyle='#FFD700';
  ctx.font='bold 52px "Arial Black",Impact,Arial';
  ctx.fillText('FIGHT!',W/2,H/2+55);
  ctx.restore();
}

// ─── Round End ────────────────────────────────────────────────────────────────
function drawRoundEnd(ctx, winner) {
  ctx.fillStyle='rgba(0,0,0,0.62)'; ctx.fillRect(0,0,W,H);
  ctx.save();
  ctx.shadowBlur=55; ctx.shadowColor='#FFFF00';
  ctx.fillStyle='#FFFFFF'; ctx.font='bold 112px "Arial Black",Impact,Arial'; ctx.textAlign='center';
  ctx.fillText('K.O.!',W/2,H/2-16);
  ctx.restore();
  ctx.fillStyle=winner==='goku'?'#FF9900':'#CC66FF';
  ctx.font='bold 36px "Arial Black",Arial'; ctx.textAlign='center';
  ctx.fillText(winner==='goku'?'GOKU WINS!':winner==='draw'?'DRAW!':'FRIEZA WINS!',W/2,H/2+62);
}

// ─── Game Over ────────────────────────────────────────────────────────────────
function drawGameOver(ctx, winner) {
  const g=ctx.createRadialGradient(W/2,H/2,0,W/2,H/2,440);
  if (winner==='goku') { g.addColorStop(0,'rgba(255,140,0,.82)'); g.addColorStop(1,'rgba(0,0,0,.96)'); }
  else                 { g.addColorStop(0,'rgba(140,0,255,.82)'); g.addColorStop(1,'rgba(0,0,0,.96)'); }
  ctx.fillStyle=g; ctx.fillRect(0,0,W,H);

  ctx.save();
  ctx.shadowBlur=64; ctx.shadowColor=winner==='goku'?'#FFD700':'#CC00FF';
  ctx.fillStyle=winner==='goku'?'#FFD700':'#DD88FF';
  ctx.font='bold 85px "Arial Black",Impact,Arial'; ctx.textAlign='center';
  ctx.fillText(winner==='goku'?'GOKU WINS!':'FRIEZA WINS!',W/2,H/2-28);
  ctx.restore();

  ctx.fillStyle='#DDDDDD'; ctx.font='22px Arial'; ctx.textAlign='center';
  ctx.fillText(
    winner==='goku'
      ? '"I am the Super Saiyan... Son Goku!"'
      : '"You fool... My power is ABSOLUTE!"',
    W/2,H/2+38
  );
  if (Math.floor(Date.now()/500)%2===0) {
    ctx.fillStyle='#AAAAAA'; ctx.font='18px Arial';
    ctx.fillText('Press ENTER to play again',W/2,H/2+88);
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('gameCanvas');
  const ctx    = canvas.getContext('2d');

  // responsive scaling
  function resize() {
    const scaleX = window.innerWidth  / W;
    const scaleY = window.innerHeight / H;
    const scale  = Math.min(scaleX, scaleY);
    canvas.style.width  = Math.floor(W * scale) + 'px';
    canvas.style.height = Math.floor(H * scale) + 'px';
  }
  window.addEventListener('resize', resize); resize();

  let gameState  = STATE.TITLE;
  let frame      = 0;
  let roundNum   = 1;
  let fightTimer = 60 * 60;
  let roundEndT  = 0;
  let matchWinner= null;
  let roundWinner= null;
  let shake      = 0;

  let goku   = new Fighter(true);
  let frieza = new Fighter(false);
  const ai   = new FriezaAI();
  const held = {};

  document.addEventListener('keydown', e => {
    held[e.code] = true;
    if (e.code === 'Enter') {
      getAudio(); // unlock audio on first user gesture
      if (gameState === STATE.TITLE)    { startRound(); }
      else if (gameState === STATE.GAME_OVER) { fullReset(); startRound(); }
      e.preventDefault();
    }
    if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
  });
  document.addEventListener('keyup', e => { held[e.code] = false; });

  function gokuKeys() {
    return {
      left:  !!(held['KeyA'] || held['ArrowLeft']),
      right: !!(held['KeyD'] || held['ArrowRight']),
      jump:  !!(held['KeyW'] || held['ArrowUp']),
      punch: !!(held['KeyF']),
      blast: !!(held['KeyG']),
      super: !!(held['KeyH']),
      block: !!(held['KeyS'])
    };
  }

  function startRound() {
    gameState  = STATE.INTRO;
    roundNum   = Math.max(goku.wins, frieza.wins) + 1;
    fightTimer = 60 * 60;
    roundWinner= null;
    goku.reset(); goku.wins = goku.wins; // keep wins
    frieza.reset(); frieza.wins = frieza.wins;
    ai.timer = 0; ai.action = 'idle';
    setTimeout(() => { if (gameState === STATE.INTRO) gameState = STATE.FIGHT; }, 2000);
  }

  function fullReset() {
    goku   = new Fighter(true);
    frieza = new Fighter(false);
    roundNum = 1;
  }

  function checkRoundEnd() {
    if (!goku.dead() && !frieza.dead() && fightTimer > 0) return;

    let w;
    if (goku.hp  <= 0 && frieza.hp <= 0) w = 'draw';
    else if (goku.hp > frieza.hp)         { w = 'goku';   goku.wins++;   }
    else if (frieza.hp > goku.hp)         { w = 'frieza'; frieza.wins++; }
    else                                   w = 'draw';

    roundWinner = w;
    gameState   = STATE.ROUND_END;
    shake       = 35;
    sfxKO();

    if (goku.wins >= 2 || frieza.wins >= 2) {
      matchWinner = goku.wins >= 2 ? 'goku' : 'frieza';
      setTimeout(() => { gameState = STATE.GAME_OVER; }, 3600);
    } else {
      setTimeout(() => startRound(), 3600);
    }
  }

  function update() {
    frame++;
    if (gameState === STATE.FIGHT) {
      fightTimer = Math.max(0, fightTimer - 1);
      const fk = ai.keys(frieza, goku);
      goku.update(gokuKeys(), frieza);
      frieza.update(fk, goku);
      if (shake > 0) shake--;
      if ((goku.state === 'super' || frieza.state === 'super') && shake < 12) shake = 12;
      checkRoundEnd();
    } else if (gameState === STATE.ROUND_END) {
      if (shake > 0) shake--;
    }
  }

  function render() {
    ctx.clearRect(0,0,W,H);
    if (shake > 0) {
      ctx.save();
      ctx.translate((Math.random()-.5)*shake,(Math.random()-.5)*shake*.5);
    }

    switch (gameState) {
      case STATE.TITLE:
        drawTitle(ctx, frame); break;

      case STATE.INTRO:
        drawBG(ctx, frame);
        drawIntro(ctx, roundNum); break;

      case STATE.FIGHT:
      case STATE.ROUND_END:
        drawBG(ctx, frame);
        // ground shadows
        [goku, frieza].forEach(f => {
          ctx.save(); ctx.globalAlpha=.28;
          ctx.fillStyle='#000000';
          ctx.beginPath(); ctx.ellipse(f.x,GROUND+4,34,8,0,0,Math.PI*2); ctx.fill();
          ctx.restore();
        });
        goku.draw(ctx);
        frieza.draw(ctx);
        drawHUD(ctx, goku, frieza, fightTimer, roundNum);
        if (gameState === STATE.ROUND_END) drawRoundEnd(ctx, roundWinner);
        break;

      case STATE.GAME_OVER:
        drawBG(ctx, frame);
        goku.draw(ctx);
        frieza.draw(ctx);
        drawGameOver(ctx, matchWinner);
        break;
    }

    if (shake > 0) ctx.restore();
  }

  (function loop() { update(); render(); requestAnimationFrame(loop); })();
});
