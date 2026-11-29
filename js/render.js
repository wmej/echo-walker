/* 回声行者 Echo Walker — 渲染层
 * 霓虹剪影风格：程序化绘制，零外部素材。
 * FX（粒子/震屏/闪光）仅属视觉层，不参与模拟，保证确定性。
 */
(function () {
  'use strict';
  var EW = window.EW = window.EW || {};
  var U = EW.util;
  var T = 48;
  var LW = 1200, LH = 672;

  /* ================= FX 粒子系统 ================= */
  var particles = [], rings = [];
  var shake = 0, flash = 0, flashColor = '255,255,255';

  EW.FX = {
    burst: function (x, y, n, color, speed, life, gravity) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2;
        var v = speed * (0.35 + Math.random() * 0.65);
        particles.push({
          x: x, y: y,
          vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.25,
          life: life * (0.6 + Math.random() * 0.4), max: life,
          color: color, size: 1.5 + Math.random() * 2.5,
          g: gravity == null ? 600 : gravity
        });
      }
    },
    dust: function (x, y, dir) {
      for (var i = 0; i < 6; i++) {
        particles.push({
          x: x + U.rand(-8, 8), y: y + U.rand(-3, 2),
          vx: U.rand(-40, 40) + dir * 30, vy: U.rand(-90, -20),
          life: U.rand(0.25, 0.5), max: 0.5,
          color: '150,180,220', size: U.rand(1.5, 3), g: 300
        });
      }
    },
    ring: function (x, y, color, maxR, width) {
      rings.push({ x: x, y: y, r: 6, maxR: maxR || 60, w: width || 3, color: color, life: 1 });
    },
    addShake: function (v) { shake = Math.min(shake + v, 16); },
    addFlash: function (a, color) { flash = Math.max(flash, a); flashColor = color || '255,255,255'; },
    update: function (dt) {
      for (var i = particles.length - 1; i >= 0; i--) {
        var p = particles[i];
        p.life -= dt;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        p.vy += p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      for (var j = rings.length - 1; j >= 0; j--) {
        var rg = rings[j];
        rg.life -= dt * 2.2;
        rg.r += (rg.maxR - rg.r) * Math.min(1, dt * 9);
        if (rg.life <= 0) rings.splice(j, 1);
      }
      shake = Math.max(0, shake - 42 * dt);
      flash = Math.max(0, flash - dt * 2.4);
    },
    clear: function () { particles.length = 0; rings.length = 0; shake = 0; flash = 0; }
  };

  // 供主循环在标题界面生成氛围粒子（与内部数组共享同一引用）
  EW.FX.particles = particles;
  EW.FX.rings = rings;

  /* ================= 工具 ================= */
  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  /* ================= 渲染器 ================= */
  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scale = 1;
    this.time = 0;
    this.staticCv = null;
    this.camX = 0; this.camY = 0;
    this.levelW = LW; this.levelH = LH;
  }

  Renderer.prototype.resize = function (cssW, cssH) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.canvas.width = Math.max(320, Math.round(cssW * dpr));
    this.canvas.height = Math.max(180, Math.round(cssH * dpr));
    this.scale = this.canvas.width / LW;
    if (this.world) this.buildStatic(this.world);
  };

  /* 确定性杂散（砖块微差异） */
  function tileHash(c, r) {
    var h = (c * 73856093) ^ (r * 19349663);
    h = (h ^ (h >> 13)) * 1274126177;
    return ((h >>> 0) % 1000) / 1000;
  }

  /* ---- 静态层：背景 + 砖块 + 墙体 + 尖刺（每关预渲染一次，全关卡尺寸） ---- */
  Renderer.prototype.buildStatic = function (world) {
    this.world = world;
    this.levelW = world.w * T;
    this.levelH = world.h * T;
    this.camX = 0; this.camY = 0;
    var cv = document.createElement('canvas');
    cv.width = Math.round(this.levelW * this.scale);
    cv.height = Math.round(this.levelH * this.scale);
    var c = cv.getContext('2d');
    var s = this.scale;
    c.setTransform(s, 0, 0, s, 0, 0);
    var LWl = this.levelW, LHl = this.levelH;

    /* 背景渐变 */
    var bg = c.createLinearGradient(0, 0, 0, LHl);
    bg.addColorStop(0, '#04060e');
    bg.addColorStop(0.55, '#080d1c');
    bg.addColorStop(1, '#0b1226');
    c.fillStyle = bg;
    c.fillRect(0, 0, LWl, LHl);

    /* 远景网格 */
    c.strokeStyle = 'rgba(70,120,255,0.055)';
    c.lineWidth = 1;
    for (var gx = 0; gx <= LWl; gx += T) { c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, LHl); c.stroke(); }
    for (var gy = 0; gy <= LHl; gy += T) { c.beginPath(); c.moveTo(0, gy); c.lineTo(LWl, gy); c.stroke(); }
    /* 远景光柱 */
    var nCols = Math.max(6, Math.ceil(LWl / 210));
    for (var i = 0; i < nCols; i++) {
      var lx = 80 + i * 210 + 40;
      var lg = c.createLinearGradient(lx, 0, lx + 60, 0);
      lg.addColorStop(0, 'rgba(40,80,200,0)');
      lg.addColorStop(0.5, 'rgba(40,90,220,0.05)');
      lg.addColorStop(1, 'rgba(40,80,200,0)');
      c.fillStyle = lg;
      c.fillRect(lx, 0, 60, LHl);
    }

    /* 实心砖与墙体 */
    for (var r = 0; r < world.h; r++) {
      for (var col = 0; col < world.w; col++) {
        if (!world.solid[r][col]) continue;
        var x = col * T, y = r * T;
        var isWall = col === 0 || col === world.w - 1;
        var v = tileHash(col, r);
        var g = c.createLinearGradient(x, y, x, y + T);
        if (isWall) {
          g.addColorStop(0, '#223458');
          g.addColorStop(1, '#0c1428');
        } else {
          g.addColorStop(0, v > 0.5 ? '#1c2b4d' : '#1a2947');
          g.addColorStop(1, v > 0.5 ? '#0d1730' : '#0f1932');
        }
        rr(c, x + 1.5, y + 1.5, T - 3, T - 3, isWall ? 3 : 5);
        c.fillStyle = g; c.fill();
        c.strokeStyle = isWall ? 'rgba(110,175,255,0.4)' : 'rgba(96,160,255,0.30)';
        c.lineWidth = 1.2; c.stroke();

        /* 墙体竖向能量棱纹 */
        if (isWall) {
          var wx = (col === 0) ? x + 7 : x + T - 11;
          c.save();
          c.shadowColor = 'rgba(110,200,255,0.55)';
          c.shadowBlur = 5;
          c.strokeStyle = 'rgba(130,205,255,0.5)';
          c.lineWidth = 2.2;
          c.beginPath();
          c.moveTo(wx, y + 5);
          c.lineTo(wx + (v - 0.5) * 4, y + T - 5);
          c.stroke();
          c.restore();
        } else if (v > 0.72) {
          /* 砖内嵌电路点缀 */
          c.fillStyle = 'rgba(120,190,255,0.18)';
          c.beginPath(); c.arc(x + T / 2 + (v - 0.5) * 14, y + T / 2 + (0.5 - v) * 10, 2.2, 0, Math.PI * 2); c.fill();
        }

        /* 顶缘霓虹高光（上方为空才画） */
        if (r === 0 || !world.solid[r - 1][col]) {
          c.save();
          c.shadowColor = 'rgba(120,220,255,0.9)';
          c.shadowBlur = 7;
          c.strokeStyle = 'rgba(150,230,255,0.85)';
          c.lineWidth = 2;
          c.beginPath(); c.moveTo(x + 6, y + 2.4); c.lineTo(x + T - 6, y + 2.4); c.stroke();
          c.restore();
        }
        /* 内侧缘发光（左右任一侧为空） */
        if (col === 0 || !world.solid[r][col - 1]) {
          c.fillStyle = 'rgba(130,210,255,0.28)';
          c.fillRect(x + 2, y + 6, 2.5, T - 12);
        }
        if (col === world.w - 1 || !world.solid[r][col + 1]) {
          c.fillStyle = 'rgba(130,210,255,0.28)';
          c.fillRect(x + T - 4.5, y + 6, 2.5, T - 12);
        }
      }
    }

    /* 尖刺 */
    world.spikes.forEach(function (sp) {
      var x = sp.c * T, y = sp.r * T;
      c.save();
      c.shadowColor = 'rgba(255,45,95,0.8)';
      c.shadowBlur = 9;
      var g2 = c.createLinearGradient(0, y + 14, 0, y + T);
      g2.addColorStop(0, '#ff5d7e');
      g2.addColorStop(1, '#b3123d');
      c.fillStyle = g2;
      c.beginPath();
      c.moveTo(x + 2, y + T);
      for (var k = 0; k < 3; k++) {
        var sx = x + 2 + k * ((T - 4) / 3);
        c.lineTo(sx + (T - 4) / 6, y + 12);
        c.lineTo(sx + (T - 4) / 3, y + T);
      }
      c.closePath(); c.fill();
      c.restore();
    });

    /* 坑底尖刺（无底坑的视觉警示，坠落致死） */
    for (var pc = 0; pc < world.w; pc++) {
      if (world.solid[world.h - 1][pc] || world.solid[world.h - 2][pc]) continue;
      var px = pc * T, py = (world.h - 1) * T;
      c.save();
      c.shadowColor = 'rgba(255,45,95,0.75)';
      c.shadowBlur = 10;
      var pg = c.createLinearGradient(0, py + 20, 0, py + T);
      pg.addColorStop(0, '#e84a6f');
      pg.addColorStop(1, '#7d0e2c');
      c.fillStyle = pg;
      c.beginPath();
      c.moveTo(px + 1, py + T);
      c.lineTo(px + 1, py + T - 4);
      c.lineTo(px + T / 2, py + 22);
      c.lineTo(px + T - 1, py + T - 4);
      c.lineTo(px + T - 1, py + T);
      c.closePath(); c.fill();
      c.restore();
    }

    this.staticCv = cv;
  };

  /* ---- 每帧渲染 ---- */
  Renderer.prototype.render = function (world, game, dt) {
    this.time += dt;
    var c = this.ctx, s = this.scale;
    c.setTransform(s, 0, 0, s, 0, 0);
    c.clearRect(0, 0, LW, LH);

    /* 菜单态：仅画背景 */
    if (!world) {
      if (this.staticCv) {
        c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
        /* 只取静态层左上角一屏作为标题背景，不再把整关压扁 */
        var mw = Math.min(this.staticCv.width, Math.round(LW * s));
        var mh = Math.min(this.staticCv.height, Math.round(LH * s));
        c.drawImage(this.staticCv, 0, 0, mw, mh, 0, 0, mw, mh);
        c.restore();
      }
      this.drawParticles(c);
      this.drawVignette(c);
      return;
    }

    /* 摄像机：跟随玩家并钳制在关卡内（平滑，仅视觉层，不影响模拟） */
    var tx = U.clamp(world.player.x - LW / 2, 0, Math.max(0, this.levelW - LW));
    var ty = U.clamp(world.player.y - LH / 2, 0, Math.max(0, this.levelH - LH));
    var ck = Math.min(1, dt * 7);
    this.camX = U.lerp(this.camX, tx, ck);
    this.camY = U.lerp(this.camY, ty, ck);

    /* 屏幕震动 */
    var shx = 0, shy = 0;
    if (shake > 0.05) {
      shx = U.rand(-1, 1) * shake; shy = U.rand(-1, 1) * shake;
    }
    c.save();
    c.translate(-Math.round(this.camX) + shx, -Math.round(this.camY) + shy);

    if (this.staticCv) {
      /* 静态层（墙体/地板/尖刺）必须画在世界坐标系里，跟着摄像机滚动 */
      c.drawImage(this.staticCv, 0, 0, this.levelW, this.levelH);
    }

    this.drawExit(c, world);
    this.drawPlates(c, world);
    this.drawPads(c, world);
    this.drawOrbs(c, world);
    this.drawGates(c, world);
    this.drawEchoes(c, world);
    if (world.player.alive) this.drawPlayer(c, world.player, world);
    this.drawParticles(c);

    c.restore();
    this.drawVignette(c);
    if (flash > 0.01) {
      c.fillStyle = 'rgba(' + flashColor + ',' + (flash * 0.55).toFixed(3) + ')';
      c.fillRect(0, 0, LW, LH);
    }
    this.drawHUD(c, world, game);
  };

  Renderer.prototype.drawParticles = function (c) {
    for (var i = 0; i < rings.length; i++) {
      var rg = rings[i];
      c.strokeStyle = 'rgba(' + rg.color + ',' + (0.7 * Math.max(0, rg.life)).toFixed(3) + ')';
      c.lineWidth = rg.w * Math.max(0.2, rg.life);
      c.beginPath(); c.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2); c.stroke();
    }
    for (var j = 0; j < particles.length; j++) {
      var p = particles[j];
      var a = Math.max(0, Math.min(1, p.life / (p.max * 0.7)));
      c.fillStyle = 'rgba(' + p.color + ',' + a.toFixed(3) + ')';
      c.beginPath(); c.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, Math.PI * 2); c.fill();
    }
  };

  Renderer.prototype.drawExit = function (c, world) {
    var x = world.exit.c * T + T / 2, y = world.exit.r * T + T / 2;
    var t = this.time;
    c.save();
    c.translate(x, y);
    /* 底座光晕 */
    var halo = c.createRadialGradient(0, 6, 4, 0, 6, 46);
    halo.addColorStop(0, 'rgba(80,240,255,0.30)');
    halo.addColorStop(1, 'rgba(80,240,255,0)');
    c.fillStyle = halo;
    c.fillRect(-48, -48, 96, 96);
    /* 旋转弧环 */
    c.shadowColor = 'rgba(90,240,255,0.95)';
    c.shadowBlur = 14;
    c.strokeStyle = 'rgba(140,250,255,0.9)';
    c.lineWidth = 3;
    c.beginPath(); c.arc(0, 0, 15, t * 2.1, t * 2.1 + Math.PI * 1.2); c.stroke();
    c.beginPath(); c.arc(0, 0, 10, -t * 3.3, -t * 3.3 + Math.PI * 1.4); c.stroke();
    /* 核心 */
    var pulse = 0.75 + Math.sin(t * 4) * 0.25;
    c.fillStyle = 'rgba(220,255,255,' + (0.85 * pulse).toFixed(3) + ')';
    c.beginPath(); c.arc(0, 0, 4.5 + pulse * 2, 0, Math.PI * 2); c.fill();
    c.restore();
  };

  Renderer.prototype.drawPlates = function (c, world) {
    var self = this;
    world.plates.forEach(function (p) {
      var x = p.c * T + T / 2, y = p.r * T + T;
      c.save();
      c.translate(x, y);
      c.shadowBlur = p.on ? 16 : 6;
      c.shadowColor = p.on ? 'rgba(255,170,60,0.95)' : 'rgba(255,170,60,0.35)';
      /* 底座 */
      c.fillStyle = p.on ? '#ffba42' : '#8a5a1e';
      rr(c, -16, -7, 32, 6, 3); c.fill();
      /* 圆盘 */
      c.fillStyle = p.on ? '#ffd27a' : '#6b4517';
      c.beginPath(); c.ellipse(0, p.on ? -9 : -12, 12, 4.5, 0, 0, Math.PI * 2); c.fill();
      if (p.on) {
        /* 激活光柱 */
        var g = c.createLinearGradient(0, -60, 0, -2);
        g.addColorStop(0, 'rgba(255,180,70,0)');
        g.addColorStop(1, 'rgba(255,180,70,0.25)');
        c.fillStyle = g;
        c.fillRect(-10, -60, 20, 58);
        if (Math.random() < 0.3) {
          particles.push({
            x: x + U.rand(-12, 12), y: y - 4, vx: U.rand(-10, 10), vy: U.rand(-60, -25),
            life: U.rand(0.3, 0.7), max: 0.7, color: '255,190,90', size: U.rand(1, 2), g: -60
          });
        }
      }
      c.restore();
    });
    void self;
  };

  Renderer.prototype.drawPads = function (c, world) {
    var t = this.time;
    world.pads.forEach(function (p) {
      var x = p.c * T + T / 2, y = p.r * T + T;
      c.save();
      c.translate(x, y);
      c.shadowColor = 'rgba(255,210,60,0.85)';
      c.shadowBlur = 12;
      /* 弹簧底座 */
      c.fillStyle = '#3a2c08';
      rr(c, -17, -10, 34, 10, 3); c.fill();
      c.strokeStyle = '#ffcf3d';
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(-10, -10); c.lineTo(10, -14); c.lineTo(-10, -18); c.lineTo(10, -22);
      c.stroke();
      /* 顶部面板 */
      c.fillStyle = '#ffe063';
      rr(c, -16, -26, 32, 5, 2.5); c.fill();
      /* 上升箭头 */
      var a = 0.45 + 0.35 * Math.sin(t * 5);
      c.shadowBlur = 8;
      c.fillStyle = 'rgba(255,224,99,' + a.toFixed(3) + ')';
      c.beginPath();
      c.moveTo(-6, -34 - Math.sin(t * 5) * 3); c.lineTo(0, -42 - Math.sin(t * 5) * 3); c.lineTo(6, -34 - Math.sin(t * 5) * 3);
      c.closePath(); c.fill();
      c.restore();
    });
  };

  Renderer.prototype.drawOrbs = function (c, world) {
    var t = this.time;
    world.orbs.forEach(function (o) {
      if (o.got) return;
      var x = o.c * T + T / 2, y = o.r * T + T / 2 + Math.sin(t * 2.4 + o.i * 1.3) * 4;
      c.save();
      c.translate(x, y);
      var halo = c.createRadialGradient(0, 0, 2, 0, 0, 20);
      halo.addColorStop(0, 'rgba(120,255,190,0.5)');
      halo.addColorStop(1, 'rgba(120,255,190,0)');
      c.fillStyle = halo; c.fillRect(-22, -22, 44, 44);
      c.shadowColor = 'rgba(110,255,200,1)';
      c.shadowBlur = 12;
      c.fillStyle = '#aeffe0';
      c.beginPath(); c.arc(0, 0, 7.5 + Math.sin(t * 5 + o.i) * 1.2, 0, Math.PI * 2); c.fill();
      /* 环绕火花 */
      var a = t * 3.2 + o.i * 2;
      c.fillStyle = 'rgba(200,255,240,0.9)';
      c.beginPath(); c.arc(Math.cos(a) * 13, Math.sin(a) * 13, 1.8, 0, Math.PI * 2); c.fill();
      c.restore();
    });
  };

  Renderer.prototype.drawGates = function (c, world) {
    var t = this.time;
    world.gates.forEach(function (g) {
      var x = g.c * T + T / 2, yTop = g.r * T, gh = g.h * T;
      var open = g.open;
      c.save();
      c.translate(x, 0);
      /* 上下发射器（常驻） */
      c.shadowColor = 'rgba(255,60,150,0.9)';
      c.shadowBlur = 10;
      c.fillStyle = '#ff3d96';
      rr(c, -10, yTop - 4, 20, 9, 3); c.fill();
      rr(c, -10, yTop + gh - 5, 20, 9, 3); c.fill();
      /* 激光束 */
      var beamH = gh * (1 - open);
      if (beamH > 2) {
        var y0 = yTop + 2, y1 = yTop + 2 + beamH - 4;
        var flick = 0.75 + 0.25 * Math.sin(t * 26);
        var grad = c.createLinearGradient(-12, 0, 12, 0);
        grad.addColorStop(0, 'rgba(255,60,150,0)');
        grad.addColorStop(0.5, 'rgba(255,90,170,' + (0.55 * flick).toFixed(3) + ')');
        grad.addColorStop(1, 'rgba(255,60,150,0)');
        c.fillStyle = grad;
        c.fillRect(-12, y0, 24, y1 - y0);
        c.shadowColor = 'rgba(255,60,150,0.9)';
        c.shadowBlur = 14;
        c.strokeStyle = 'rgba(255,190,225,' + flick.toFixed(3) + ')';
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(0, y0);
        /* 能量波纹 */
        var segs = Math.max(3, Math.floor(beamH / 26));
        for (var i = 1; i <= segs; i++) {
          var yy = y0 + (y1 - y0) * (i / segs);
          var wob = Math.sin(t * 9 + i * 2.4) * 3.4;
          c.lineTo(wob, yy);
        }
        c.stroke();
        /* 扫描亮块 */
        var scan = (t * 220) % Math.max(1, beamH);
        c.fillStyle = 'rgba(255,230,245,0.5)';
        c.fillRect(-6, y0 + scan, 12, 3);
      } else {
        /* 开启态：点状导轨 */
        c.fillStyle = 'rgba(255,120,190,0.16)';
        for (var d = yTop + 8; d < yTop + gh - 6; d += 12) c.fillRect(-1.2, d, 2.4, 4);
      }
      c.restore();
    });
  };

  Renderer.prototype.drawEchoes = function (c, world) {
    var self = this;
    world.echoes.forEach(function (e) {
      if (!e.alive) return;
      /* 残影轨迹 */
      for (var i = 0; i < e.trail.length; i++) {
        var tr = e.trail[i];
        var a = (i / e.trail.length) * 0.24;
        c.fillStyle = 'rgba(70,225,255,' + a.toFixed(3) + ')';
        c.beginPath(); c.arc(tr.x, tr.y, 4 + i * 0.12, 0, Math.PI * 2); c.fill();
      }
      self.drawBody(c, e, {
        glow: 'rgba(70,225,255,0.95)',
        bodyA: 0.55,
        c1: 'rgba(160,245,255,0.85)',
        c2: 'rgba(30,150,210,0.55)'
      });
    });
  };

  Renderer.prototype.drawPlayer = function (c, pl, world) {
    this.drawBody(c, pl, {
      glow: 'rgba(190,255,255,1)',
      bodyA: 1,
      c1: '#ffffff',
      c2: '#7fd8ff'
    });
    void world;
  };

  /* 共用身体绘制（玩家/回声） */
  Renderer.prototype.drawBody = function (c, b, style) {
    var sy = 1, sx = 1;
    if (b.landSquash > 0) { sy = 1 - 0.28 * b.landSquash; sx = 1 + 0.28 * b.landSquash; }
    else {
      var f = U.clamp(b.vy / 1100, -0.45, 0.55);
      sy = 1 + Math.abs(f) * 0.22; sx = 1 - Math.abs(f) * 0.16;
    }
    c.save();
    c.translate(b.x, b.y);
    c.scale(sx, sy);
    c.globalAlpha = style.bodyA;
    c.shadowColor = style.glow;
    c.shadowBlur = 16;
    var w = 27, h = 41;
    var g = c.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, style.c1);
    g.addColorStop(1, style.c2);
    rr(c, -w / 2, -h / 2, w, h, 11);
    c.fillStyle = g; c.fill();
    c.shadowBlur = 0;
    /* 眼睛 */
    c.fillStyle = 'rgba(8,15,30,0.95)';
    var ex = b.facing * 3.2;
    c.beginPath(); c.arc(ex - 4.6, -8, 2.5, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(ex + 4.6, -8, 2.5, 0, Math.PI * 2); c.fill();
    /* 胸口能量点 */
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.beginPath(); c.arc(0, 4, 2, 0, Math.PI * 2); c.fill();
    c.restore();
    c.globalAlpha = 1;
  };

  Renderer.prototype.drawVignette = function (c) {
    var v = c.createRadialGradient(LW / 2, LH / 2, LH * 0.42, LW / 2, LH / 2, LH * 0.85);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,8,0.42)');
    c.fillStyle = v;
    c.fillRect(0, 0, LW, LH);
  };

  /* ================= HUD ================= */
  Renderer.prototype.drawHUD = function (c, world, game) {
    var lv = world.level;
    c.save();
    c.textBaseline = 'middle';

    /* 左：关卡名 */
    c.font = '700 19px "Segoe UI", system-ui, "Microsoft YaHei", sans-serif';
    c.shadowColor = 'rgba(120,220,255,0.8)'; c.shadowBlur = 8;
    c.fillStyle = '#dff4ff';
    c.textAlign = 'left';
    c.fillText((game.level + 1) + ' · ' + lv.name, 22, 28);
    c.font = '600 11px "Segoe UI", system-ui, sans-serif';
    c.fillStyle = 'rgba(150,200,255,0.75)';
    c.fillText(lv.sub, 24, 48);
    c.shadowBlur = 0;

    /* 中：回声水晶 */
    if (lv.echoes > 0) {
      var total = lv.echoes, left = world.echoesLeft;
      var cx = LW / 2 - total * 14 + 7;
      for (var i = 0; i < total; i++) {
        var on = i < left;
        var fail = game.hudFlash > 0 && !on;
        c.save();
        c.translate(cx + i * 28, 30);
        c.rotate(Math.PI / 4);
        c.shadowColor = fail ? 'rgba(255,80,90,0.9)' : (on ? 'rgba(90,235,255,0.95)' : 'rgba(90,150,180,0.4)');
        c.shadowBlur = on ? 12 : 3;
        c.strokeStyle = fail ? '#ff6070' : (on ? '#9df1ff' : 'rgba(110,160,190,0.5)');
        c.lineWidth = 2.4;
        c.strokeRect(-7, -7, 14, 14);
        if (on) { c.fillStyle = 'rgba(120,235,255,0.35)'; c.fillRect(-7, -7, 14, 14); }
        c.restore();
      }
      c.font = '600 11px "Segoe UI", system-ui, "Microsoft YaHei", sans-serif';
      c.textAlign = 'center';
      c.fillStyle = 'rgba(160,210,255,0.7)';
      c.fillText('回声 E', LW / 2, 50);
    }

    /* 右：能量球 + 计时 */
    c.textAlign = 'right';
    c.font = '700 20px "Consolas", "Segoe UI", monospace';
    c.shadowColor = 'rgba(120,220,255,0.8)'; c.shadowBlur = 6;
    c.fillStyle = '#cfeeff';
    c.fillText(U.fmtTime(game.timer), LW - 22, 28);
    c.shadowBlur = 0;
    for (var j = 0; j < world.orbs.length; j++) {
      var ox = LW - 100 + j * 20;
      var got = world.orbs[j].got;
      c.save();
      c.shadowColor = got ? 'rgba(110,255,200,0.9)' : 'rgba(90,140,170,0.4)';
      c.shadowBlur = got ? 9 : 2;
      c.fillStyle = got ? '#a6ffd9' : 'rgba(100,150,180,0.35)';
      c.beginPath(); c.arc(ox, 49, 6, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    /* 底部提示 */
    if (game.hintAlpha > 0.02) {
      c.textAlign = 'center';
      c.font = '600 15px "Segoe UI", system-ui, "Microsoft YaHei", sans-serif';
      var ha = Math.min(1, game.hintAlpha);
      c.fillStyle = 'rgba(10,16,30,0.55)';
      var tw = c.measureText(lv.hint).width;
      rr(c, LW / 2 - tw / 2 - 16, LH - 72, tw + 32, 30, 8);
      c.fill();
      c.fillStyle = 'rgba(200,230,255,' + (0.92 * ha).toFixed(3) + ')';
      c.fillText(lv.hint, LW / 2, LH - 57);
    }

    /* 开场横幅 */
    if (game.introT > 0) {
      var a = Math.min(1, game.introT / 0.4) * Math.min(1, (2.2 - game.introT) / 0.3 + 0.15);
      c.fillStyle = 'rgba(4,8,18,' + (0.72 * a).toFixed(3) + ')';
      c.fillRect(0, LH / 2 - 66, LW, 132);
      c.textAlign = 'center';
      c.font = '800 46px "Segoe UI", system-ui, "Microsoft YaHei", sans-serif';
      c.shadowColor = 'rgba(120,230,255,0.95)'; c.shadowBlur = 22;
      c.fillStyle = 'rgba(235,250,255,' + a.toFixed(3) + ')';
      c.fillText(lv.name, LW / 2, LH / 2 - 12);
      c.font = '700 16px "Segoe UI", system-ui, sans-serif';
      c.shadowBlur = 8;
      c.fillStyle = 'rgba(150,210,255,' + (0.85 * a).toFixed(3) + ')';
      c.fillText('— ' + lv.sub + ' —', LW / 2, LH / 2 + 24);
      c.shadowBlur = 0;
    }

    /* 死亡红闪 */
    if (game.state === 'dying') {
      c.fillStyle = 'rgba(255,30,60,' + (0.14 * Math.min(1, game.deathTimer * 3)).toFixed(3) + ')';
      c.fillRect(0, 0, LW, LH);
    }
    c.restore();
  };

  EW.Renderer = Renderer;
})();
