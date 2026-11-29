/* 回声行者 Echo Walker — 核心模拟世界（纯逻辑，无 DOM）
 * World.tick(input) 推进一个固定步长；所有玩法逻辑都在这里。
 * game.js 负责 DOM/渲染/音效的接线。
 */
(function () {
  'use strict';
  var EW = (typeof window !== 'undefined') ? (window.EW = window.EW || {}) : (global.EW = global.EW || {});
  var U = EW.util;
  var T = 48;

  function World(levelIdx) {
    this.levelIndex = levelIdx;
    var lv = this.level = EW.LEVELS[levelIdx];
    this.w = lv.tiles[0].length;   /* 关卡实际宽度（25 或 50） */
    this.h = lv.tiles.length;      /* 关卡实际高度（14 或 28） */
    this.tickCount = 0;
    this.events = [];

    this.solid = []; this.spikes = []; this.pads = [];
    for (var r = 0; r < this.h; r++) {
      var row = [];
      for (var c = 0; c < this.w; c++) {
        var ch = lv.tiles[r][c];
        row.push(ch === '#');
        if (ch === '^') this.spikes.push({ c: c, r: r });
        if (ch === 'J') this.pads.push({ c: c, r: r });
      }
      this.solid.push(row);
    }

    this.plates = (lv.plates || []).map(function (p) {
      return { c: p.c, r: p.r, id: p.id, on: false };
    });
    this.gates = (lv.gates || []).map(function (g) {
      return { c: g.c, r: g.r, h: g.h, ids: g.ids, open: 0, delay: 0 };
    });
    this.orbs = (lv.orbs || []).map(function (o, i) {
      return { c: o[0], r: o[1], i: i, got: false };
    });
    this.exit = { c: lv.exit[0], r: lv.exit[1] };
    this.startPos = { x: lv.start[0] * T + T / 2, y: lv.start[1] * T + T / 2 };

    this.player = new EW.Entity(this.startPos.x, this.startPos.y, false);
    this.echoes = [];
    this.echoesLeft = lv.echoes;
    this.recorder = { x: this.startPos.x, y: this.startPos.y, inputs: [] };

    this.dead = false;
    this.won = false;
    this.orbsGot = 0;
  }

  /* ---- 固体检测：瓦片 + 关闭中的激光门 ---- */
  World.prototype.solidRect = function (x, y, w, h) {
    var c0 = Math.floor(x / T), c1 = Math.floor((x + w - 0.001) / T);
    var r0 = Math.floor(y / T), r1 = Math.floor((y + h - 0.001) / T);
    if (c0 < 0 || c1 >= this.w) return true;
    if (r1 >= this.h) return true;
    if (r0 < 0) r0 = 0;
    if (c0 < 0) c0 = 0;
    for (var r = r0; r <= r1; r++)
      for (var c = c0; c <= c1; c++)
        if (this.solid[r][c]) return true;
    for (var i = 0; i < this.gates.length; i++) {
      var g = this.gates[i];
      if (g.open >= 0.55) continue;
      var gx = g.c * T + 2, gw = T - 4, gy = g.r * T, gh = g.h * T;
      if (x < gx + gw && x + w > gx && y < gy + gh && y + h > gy) return true;
    }
    return false;
  };

  /* ---- 弹簧跳板 ---- */
  World.prototype.updatePads = function () {
    var bodies = this.bodies();
    var self = this;
    this.pads.forEach(function (p) {
      var px = p.c * T + 4, py = p.r * T + 20, pw = T - 8, ph = T - 20;
      bodies.forEach(function (b) {
        if (!b.alive || b.vy < -100) return;
        if (self.tickCount - b.padTick < 12) return;
        if (U.aabb(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, px, py, pw, ph)) {
          b.vy = -EW.PHYS.PAD;
          b.padTick = self.tickCount;
          b.onGround = false;
          b.jbuf = 0; b.coyote = 0;
          b.jumpRise = false;
          self.events.push({ t: 'pad', x: b.x, y: p.r * T + T, e: b });
        }
      });
    });
  };

  /* ---- 压力板：玩家或回声踩住即激活 ---- */
  World.prototype.updatePlates = function () {
    var bodies = this.bodies();
    var self = this;
    this.plates.forEach(function (p) {
      var px = p.c * T + 6, py = p.r * T + 36, pw = T - 12, ph = 12;
      var on = false;
      bodies.forEach(function (b) {
        if (!b.alive) return;
        if (U.aabb(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, px, py, pw, ph)) on = true;
      });
      if (on !== p.on) {
        p.on = on;
        self.events.push({ t: on ? 'plateOn' : 'plateOff', x: p.c * T + T / 2, y: p.r * T + T, id: p.id });
      }
    });
  };

  /* ---- 激光门：关联压力板全部激活才开启；松板有 0.6s 宽限（冲门窗口） ---- */
  World.prototype.updateGates = function () {
    var on = {};
    this.plates.forEach(function (p) { on[p.id] = p.on; });
    var self = this;
    this.gates.forEach(function (g) {
      var want = true;
      g.ids.forEach(function (id) { if (!on[id]) want = false; });
      if (want) {
        g.delay = 36; // 0.6s 关门宽限
        if (g.open < 1) {
          var was = g.open;
          g.open = Math.min(1, g.open + 0.125);
          if (was === 0) self.events.push({ t: 'gateOpen', c: g.c, x: g.c * T + T / 2, y: (g.r + g.h / 2) * T });
        }
      } else if (g.open > 0) {
        if (g.delay > 0) { g.delay--; }
        else {
          var was2 = g.open;
          g.open = Math.max(0, g.open - 0.15);
          if (g.open === 0 && was2 > 0) self.events.push({ t: 'gateClose', c: g.c, x: g.c * T + T / 2, y: (g.r + g.h / 2) * T });
        }
      }
    });
  };

  /* ---- 关闭的门把夹住的实体横向推出 ---- */
  World.prototype.gatePush = function () {
    var bodies = this.bodies();
    var self = this;
    this.gates.forEach(function (g) {
      if (g.open >= 0.55) return;
      var gx = g.c * T + 2, gw = T - 4, gy = g.r * T, gh = g.h * T;
      var cx = g.c * T + T / 2;
      bodies.forEach(function (b) {
        if (!b.alive) return;
        var bx = b.x - b.w / 2, by = b.y - b.h / 2;
        if (!(bx < gx + gw && bx + b.w > gx && by < gy + gh && by + b.h > gy)) return;
        if (b.x < cx) b.x = gx - b.w / 2 - 0.1;
        else b.x = gx + gw + b.w / 2 + 0.1;
        b.vx = 0;
        self.events.push({ t: 'gateBlock', x: b.x, y: b.y });
      });
    });
  };

  /* ---- 尖刺：玩家死亡、回声消散 ---- */
  World.prototype.checkHazards = function () {
    var self = this;
    this.spikes.forEach(function (s) {
      var sx = s.c * T + 8, sy = s.r * T + 26, sw = T - 16, sh = T - 26;
      var pl = self.player;
      if (pl.alive && U.aabb(pl.x - pl.w / 2, pl.y - pl.h / 2, pl.w, pl.h, sx, sy, sw, sh)) {
        pl.alive = false;
        self.dead = true;
        self.events.push({ t: 'death', x: pl.x, y: pl.y });
      }
      self.echoes.forEach(function (e) {
        if (e.alive && U.aabb(e.x - e.w / 2, e.y - e.h / 2, e.w, e.h, sx, sy, sw, sh)) {
          e.alive = false;
          self.events.push({ t: 'echoDie', x: e.x, y: e.y });
        }
      });
    });
  };

  /* ---- 收集与出口（仅玩家） ---- */
  World.prototype.checkPickups = function () {
    var pl = this.player;
    var self = this;
    this.orbs.forEach(function (o) {
      if (o.got) return;
      var ox = o.c * T + T / 2, oy = o.r * T + T / 2;
      if (U.dist(ox, oy, pl.x, pl.y) < 30) {
        o.got = true;
        self.orbsGot++;
        self.events.push({ t: 'orb', i: o.i, x: ox, y: oy });
      }
    });
    var ex = this.exit.c * T + T / 2, ey = this.exit.r * T + T / 2;
    if (!this.won && U.dist(ex, ey, pl.x, pl.y) < 38) {
      this.won = true;
      this.events.push({ t: 'win' });
    }
  };

  /* ---- 释放回声：当前录制段从头重演 ---- */
  World.prototype.spawnEcho = function () {
    if (this.echoesLeft <= 0) {
      this.events.push({ t: 'echoFail' });
      return false;
    }
    var e = new EW.Entity(this.recorder.x, this.recorder.y, true);
    e.inputs = this.recorder.inputs.slice();
    e.idx = 0;
    this.echoes.push(e);
    this.echoesLeft--;
    this.recorder = { x: this.player.x, y: this.player.y, inputs: [] };
    this.events.push({ t: 'echo', x: e.x, y: e.y });
    return true;
  };

  World.prototype.bodies = function () {
    return [this.player].concat(this.echoes);
  };

  /* ---- 主推进：一个固定步长 ---- */
  World.prototype.tick = function (input) {
    if (this.dead || this.won) return;
    this.tickCount++;
    this.events.length = 0;

    var pl = this.player;
    pl.setInput(input);
    pl.step(this);

    // 录制当前输入（供下一个回声重放）
    this.recorder.inputs.push({ l: !!input.l, r: !!input.r, j: !!input.j });

    var self = this;
    this.echoes.forEach(function (e) {
      if (!e.alive) return;
      var i = e.inputs[e.idx];
      e.idx++;
      e.setInput(i); // undefined → 中性输入（站定）
      e.step(self);
    });

    this.updatePads();
    this.updatePlates();
    this.updateGates();
    this.gatePush();
    this.checkHazards();

    /* 无底坑：坠出行走区域即视为坠落（玩家死亡、回声消散） */
    var pitY = (this.h - 1) * T + 24;
    if (this.player.alive && this.player.y > pitY) {
      this.player.alive = false;
      this.dead = true;
      this.events.push({ t: 'death', x: this.player.x, y: this.player.y });
    }
    this.echoes.forEach(function (e) {
      if (e.alive && e.y > pitY) {
        e.alive = false;
        self.events.push({ t: 'echoDie', x: e.x, y: e.y });
      }
    });

    if (!this.dead) this.checkPickups();
  };

  World.prototype.reset = function () {
    return new World(this.levelIndex);
  };

  EW.Core = { World: World };
})();
