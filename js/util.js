/* 回声行者 Echo Walker — 工具函数 (纯 JS，无 DOM 依赖) */
(function () {
  'use strict';
  var EW = (typeof window !== 'undefined') ? (window.EW = window.EW || {}) : (global.EW = global.EW || {});

  EW.util = {
    TILE: 48,
    VIEW_W: 25,   // 关卡宽（格）
    VIEW_H: 14,   // 关卡高（格）
    clamp: function (v, a, b) { return v < a ? a : (v > b ? b : v); },
    lerp: function (a, b, t) { return a + (b - a) * t; },
    /* 线性逼近：以固定步长向目标靠近 */
    approach: function (cur, target, step) {
      if (cur < target) return Math.min(cur + step, target);
      if (cur > target) return Math.max(cur - step, target);
      return cur;
    },
    rand: function (min, max) { return min + Math.random() * (max - min); },
    randInt: function (a, b) { return a + Math.floor(Math.random() * (b - a + 1)); },
    choice: function (arr) { return arr[Math.floor(Math.random() * arr.length)]; },
    aabb: function (x1, y1, w1, h1, x2, y2, w2, h2) {
      return x1 < x2 + w2 && x1 + w1 > x2 && y1 < y2 + h2 && y1 + h1 > y2;
    },
    dist: function (ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); },
    fmtTime: function (sec) {
      if (sec < 0 || !isFinite(sec)) sec = 0;
      var m = Math.floor(sec / 60), s = Math.floor(sec % 60), t = Math.floor((sec * 10) % 10);
      return m + ':' + (s < 10 ? '0' : '') + s + '.' + t;
    },
    easeOutCubic: function (t) { return 1 - Math.pow(1 - t, 3); },
    easeOutBack: function (t) { var c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
  };
})();
