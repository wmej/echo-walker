/* 回声行者 Echo Walker — 实体（玩家/回声共用物理）
 * 纯模拟层：无 DOM 依赖，固定步长 1/60，完全确定性。
 * 回声 = 同一 Entity 类 + 录制的输入序列重放。
 */
(function () {
  'use strict';
  var EW = (typeof window !== 'undefined') ? (window.EW = window.EW || {}) : (global.EW = global.EW || {});

  EW.PHYS = {
    DT: 1 / 60,
    GRAV: 1800, MAXFALL: 900,
    MOVE: 300, ACC_G: 2600, ACC_A: 1800, FRIC_G: 2200, FRIC_A: 400,
    JUMP: 640, CUT: 2400, COYOTE: 6, BUFFER: 7,
    PAD: 950,
    W: 30, H: 42
  };

  function Entity(x, y, isEcho) {
    this.x = x; this.y = y;
    this.w = EW.PHYS.W; this.h = EW.PHYS.H;
    this.vx = 0; this.vy = 0;
    this.onGround = false;
    this.coyote = 0; this.jbuf = 0; this.prevJ = false;
    this.input = { l: false, r: false, j: false };
    this.facing = 1;
    this.isEcho = !!isEcho;
    this.alive = true;
    this.padTick = -999;
    this.jumpRise = false;   // 当前上升是否由跳跃产生（弹簧弹射不受松手减速影响）
    this.inputs = null; this.idx = 0;   // 回声专用
    this.trail = [];
    this.landSquash = 0;
  }

  Entity.prototype.setInput = function (i) {
    this.input = i || { l: false, r: false, j: false };
  };

  Entity.prototype.step = function (world) {
    if (!this.alive) return;
    var P = EW.PHYS, DT = P.DT;
    var i = this.input;

    /* ---- 水平移动 ---- */
    var dir = (i.r ? 1 : 0) - (i.l ? 1 : 0);
    var acc = this.onGround ? P.ACC_G : P.ACC_A;
    var fric = this.onGround ? P.FRIC_G : P.FRIC_A;
    if (dir !== 0) { this.vx += dir * acc * DT; this.facing = dir; }
    else {
      var s = Math.sign(this.vx);
      this.vx -= s * Math.min(Math.abs(this.vx), fric * DT);
    }
    if (this.vx > P.MOVE) this.vx = P.MOVE;
    if (this.vx < -P.MOVE) this.vx = -P.MOVE;

    /* ---- 跳跃：边沿检测 + 土狼时间 + 输入缓冲 ---- */
    var jp = i.j && !this.prevJ;
    this.prevJ = i.j;
    if (jp) this.jbuf = P.BUFFER;
    else if (this.jbuf > 0) this.jbuf--;
    if (this.onGround) this.coyote = P.COYOTE;
    else if (this.coyote > 0) this.coyote--;
    if (this.jbuf > 0 && this.coyote > 0) {
      this.vy = -P.JUMP;
      this.jbuf = 0; this.coyote = 0; this.onGround = false;
      this.jumpRise = true;
      world.events.push({ t: 'jump', x: this.x, y: this.y + this.h / 2, e: this });
    }

    /* ---- 重力 + 可变跳跃高度（提前松手 = 短跳；仅对跳跃生效，弹簧弹射全高度） ---- */
    this.vy += P.GRAV * DT;
    if (!i.j && this.vy < 0 && this.jumpRise) this.vy += P.CUT * DT;
    if (this.vy > P.MAXFALL) this.vy = P.MAXFALL;

    /* ---- 位移与碰撞：二分推进（对任意固体形状稳定且确定） ---- */
    var impact = this.vy;
    var blockedX = this.moveAxis(world, 'x', this.vx * DT);
    if (blockedX) this.vx = 0;
    var blockedY = this.moveAxis(world, 'y', this.vy * DT);
    if (blockedY) {
      if (this.vy > 0) {
        this.onGround = true;
        this.jumpRise = false;
        if (impact > 380) {
          world.events.push({ t: 'land', x: this.x, y: this.y + this.h / 2, v: impact, e: this });
          this.landSquash = 1;
        }
      }
      this.vy = 0;
    } else if (this.vy > 30) {
      this.onGround = false;
    }

    /* 站立探针（vy 恰为 0 时确认贴地） */
    this.onGround = world.solidRect(this.x - this.w / 2 + 3, this.y + this.h / 2 + 1, this.w - 6, 2);

    if (this.landSquash > 0) this.landSquash = Math.max(0, this.landSquash - DT * 6);

    /* 回声轨迹（渲染层使用） */
    if (this.isEcho) {
      this.trail.push({ x: this.x, y: this.y });
      if (this.trail.length > 24) this.trail.shift();
    }
  };

  Entity.prototype.collides = function (world, axis, d) {
    var nx = this.x + (axis === 'x' ? d : 0);
    var ny = this.y + (axis === 'y' ? d : 0);
    return world.solidRect(nx - this.w / 2, ny - this.h / 2, this.w, this.h);
  };

  /* 尝试沿轴移动 d；返回是否被阻挡。二分保证确定性（无浮点噪声累积差异） */
  Entity.prototype.moveAxis = function (world, axis, d) {
    if (d === 0) return false;
    if (!this.collides(world, axis, d)) {
      if (axis === 'x') this.x += d; else this.y += d;
      return false;
    }
    var lo = 0, hi = d, k, mid;
    for (k = 0; k < 14; k++) {
      mid = (lo + hi) / 2;
      if (this.collides(world, axis, mid)) hi = mid; else lo = mid;
    }
    if (axis === 'x') this.x += lo; else this.y += lo;
    return true;
  };

  EW.Entity = Entity;
})();
