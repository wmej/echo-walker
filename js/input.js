/* 回声行者 Echo Walker — 输入系统（键盘 + 触屏虚拟按键） */
(function () {
  'use strict';
  var EW = window.EW = window.EW || {};

  var down = {};      // 当前按住（逻辑名或 code）
  var pressed = {};   // 本 tick 内新按下（在 tick 结束时清除）
  var virtual = { left: false, right: false, jump: false }; // 触屏虚拟键

  var KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'jump', KeyW: 'jump', Space: 'jump'
  };

  function onKeyDown(e) {
    var k = KEYMAP[e.code] || e.code;
    if (!down[k]) pressed[k] = true;
    down[k] = true;
    if (KEYMAP[e.code] || e.code === 'Space') e.preventDefault();
    EW.Audio && EW.Audio.unlock && EW.Audio.unlock();
  }
  function onKeyUp(e) {
    var k = KEYMAP[e.code] || e.code;
    down[k] = false;
  }

  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', function () { down = {}; virtual.left = virtual.right = virtual.jump = false; });

  EW.Input = {
    /* 模拟层使用的数字输入：每 tick 采样一次 */
    state: function () {
      return {
        l: !!(down['left'] || virtual.left),
        r: !!(down['right'] || virtual.right),
        j: !!(down['jump'] || virtual.jump)
      };
    },
    /* 元操作（E/R/Esc 等）：tick 内消费，避免丢键 */
    consume: function (code) {
      if (pressed[code]) { pressed[code] = false; return true; }
      return false;
    },
    /* 每个模拟 tick 结束时调用 */
    endTick: function () { pressed = {}; },
    setVirtual: function (name, v) {
      if (name in virtual) virtual[name] = v;
    },
    isVirtual: function (name) { return !!virtual[name]; }
  };
})();
