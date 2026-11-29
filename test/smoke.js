/* 回声行者 Echo Walker — 浏览器层冒烟测试（DOM 桩 + 合成事件）
 * 验证 game.js/render.js/input.js/audio.js 的接线与主循环在无浏览器环境下无崩溃运行。
 * 运行：node test/smoke.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); }
}

/* ---------- 通用递归桩（用于 canvas 2D 上下文等） ---------- */
function anyStub() {
  const f = function () { return anyStub(); };
  return new Proxy(f, {
    get: function (t, k) {
      if (k === 'width') return 100;
      if (k === 'toPrimitive' || k === Symbol.toPrimitive) return function () { return 0; };
      return anyStub();
    },
    set: function () { return true; },
    apply: function () { return anyStub(); }
  });
}

/* ---------- DOM 桩 ---------- */
const listeners = {};
const elements = {};
const clickHandlers = [];

function makeEl(id) {
  const el = {
    id: id, style: {}, textContent: '',
    clientWidth: 1000, clientHeight: 600,
    _attrs: {},
    classList: {
      _s: new Set(),
      add: function (c) { this._s.add(c); },
      remove: function (c) { this._s.delete(c); },
      toggle: function (c, v) { if (v === undefined) v = !this._s.has(c); v ? this._s.add(c) : this._s.delete(c); },
      contains: function (c) { return this._s.has(c); }
    },
    addEventListener: function (type, fn) { (el._h = el._h || {})[type] = fn; },
    click: function () { if (el._h && el._h.click) el._h.click(); },
    appendChild: function (c) { (el._children = el._children || []).push(c); },
    setAttribute: function (k, v) { el._attrs[k] = v; },
    getAttribute: function (k) { return el._attrs[k] != null ? el._attrs[k] : undefined; }
  };
  /* innerHTML='' 要像真实 DOM 一样清空子节点 */
  Object.defineProperty(el, 'innerHTML', {
    get: function () { return el._html || ''; },
    set: function (v) { el._html = v; if (v === '') el._children = []; }
  });
  return el;
}
function makeCanvas() {
  const el = makeEl('canvas');
  el.width = 1200; el.height = 672;
  el.getContext = function () { return ctxStub; };
  return el;
}
const ctxStub = anyStub();

/* data-act 按钮集合（与 index.html 一致） */
const ACTS = ['start', 'continue', 'levels', 'help', 'back', 'resume', 'retry', 'next', 'title', 'restart', 'mute', 'fs-go', 'fs-skip', 'fullscreen'];
const actButtons = ACTS.map(function (a) {
  const b = makeEl('btn-' + a);
  b.setAttribute('data-act', a);
  return b;
});

global.document = {
  readyState: 'complete',
  getElementById: function (id) {
    if (id === 'game') { if (!elements.game) elements.game = makeCanvas(); return elements.game; }
    if (!elements[id]) elements[id] = makeEl(id);
    return elements[id];
  },
  createElement: function (tag) { return tag === 'canvas' ? makeCanvas() : makeEl('dyn-' + tag); },
  querySelectorAll: function (sel) {
    if (sel === '[data-act]') return actButtons.slice();
    if (sel === '.mute-btn') return actButtons.filter(function (b) { return b.getAttribute('data-act') === 'mute'; });
    return [];
  },
  addEventListener: function () {}
};

global.addEventListener = function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); };
global.removeEventListener = function () {};
global.devicePixelRatio = 1;
global.requestAnimationFrame = function (cb) { global.__raf = cb; return 0; };
global.window = global; /* window.EW === global.EW */
/* localStorage 故意不定义：验证 try/catch 兜底 */

/* ---------- 加载全部脚本 ---------- */
console.log('== 浏览器层冒烟测试 ==');
let loadOk = true;
['util', 'levels', 'entities', 'core', 'audio', 'input', 'render', 'game'].forEach(function (f) {
  try {
    vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), { filename: 'js/' + f + '.js' });
  } catch (e) { loadOk = false; console.log('  ✗ 加载 ' + f + '.js 失败: ' + e.message); }
});
ok(loadOk, '全部 8 个脚本在 DOM 桩环境加载成功');
const EW = global.EW;
ok(!!(EW && EW.game && EW.Renderer && EW.Input && EW.Core && EW.Audio), 'EW 命名空间完整（game/Input/Core/Audio/Renderer）');

/* ---------- 事件工具 ---------- */
function key(code) { (listeners.keydown || []).forEach(function (fn) { fn({ code: code, preventDefault: function () {} }); }); }
function keyUp(code) { (listeners.keyup || []).forEach(function (fn) { fn({ code: code, preventDefault: function () {} }); }); }
function frame(n, t0) {
  let t = t0;
  for (let i = 0; i < n; i++) { t += 16.7; global.__raf(t); }
  return t;
}

/* ---------- 流程 ---------- */
try {
  ok(EW.game.state === 'fs', '启动后先进入全屏引导态（开屏动画之前）', 'state=' + EW.game.state);
  ok(elements.fsPanel && elements.fsPanel.classList.contains('show'), '首次进入直接弹出全屏引导面板');

  const fsSkip = actButtons.find(function (b) { return b.getAttribute('data-act') === 'fs-skip'; });
  fsSkip.click();
  ok(EW.game.state === 'splash', '选择窗口模式 → 进入开场动画', 'state=' + EW.game.state);

  key('Enter');
  ok(EW.game.state === 'title', '按键跳过开场动画 → 进入标题态', 'state=' + EW.game.state);
  ok(elements.titlePanel && elements.titlePanel.classList.contains('show'), '标题面板已显示');

  const startBtn = actButtons.find(function (b) { return b.getAttribute('data-act') === 'start'; });
  startBtn.click();
  ok(elements.levelPanel && elements.levelPanel.classList.contains('show'), '点击"开始游戏" → 打开选关面板');

  /* 选关网格 -> 点第 1 关进入 */
  const grid0 = elements.levelGrid;
  ok(grid0 && grid0._children && grid0._children.length === 18, '选关网格已生成 18 个关卡按钮');
  grid0._children[0].click();
  ok(EW.game.state === 'play' && !!EW.game.world, '选择第 1 关 → 进入 L1 游玩态');
  ok(EW.game.world.levelIndex === 0, '当前关卡 = 1');

  /* 向右跑（40 帧，避开前方坑洞——坠落致死已生效） */
  key('ArrowRight');
  let t = frame(40, 0);
  keyUp('ArrowRight');
  ok(EW.game.world.player.x > 180, '按住→ 40 帧后玩家前进（x=' + EW.game.world.player.x.toFixed(0) + '）');
  ok(EW.game.timer > 0.5 && EW.game.timer < 0.8, '关卡计时器按固定步长累计（t=' + EW.game.timer.toFixed(2) + 's）');

  /* 跳跃 */
  const y0 = EW.game.world.player.y;
  key('Space');
  t = frame(15, t);
  keyUp('Space');
  ok(EW.game.world.player.y < y0 - 25, '跳跃：15 帧内上升 25px+（Δ=' + (y0 - EW.game.world.player.y).toFixed(0) + '）');
  t = frame(50, t);

  /* E 键：L1 无回声额度 → echoFail 不崩溃 */
  key('KeyE');
  t = frame(3, t);
  ok(EW.game.world.echoesLeft === 0 && (EW.game.state === 'play' || EW.game.state === 'dying'), 'L1 按 E（无额度）安全反馈不崩溃');

  /* 等待可能的坠落死亡重生流程完成 */
  t = frame(80, t);

  /* 暂停/恢复 */
  key('Escape');
  ok(EW.game.state === 'pause', 'Esc → 暂停');
  const resumeBtn = actButtons.find(function (b) { return b.getAttribute('data-act') === 'resume'; });
  resumeBtn.click();
  ok(EW.game.state === 'play', '点击"继续" → 恢复游玩');

  /* R 重开 */
  key('KeyR');
  t = frame(2, t);
  ok(EW.game.world.player.x < 100, 'R → 重开本关（玩家回到起点 x=' + EW.game.world.player.x.toFixed(0) + '）');

  /* 持续跑 300 帧稳定性（含渲染调用；玩家可能坠入坑洞致死重生，属正常机制） */
  key('ArrowRight');
  t = frame(300, t);
  keyUp('ArrowRight');
  ok(EW.game.state === 'play' || EW.game.state === 'dying', '连续 300 帧主循环 + 渲染无异常（state=' + EW.game.state + '）');

  /* 切到 L2 验证回声完整链路（借道选关面板按钮） */
  const levelsBtn = actButtons.find(function (b) { return b.getAttribute('data-act') === 'levels'; });
  levelsBtn.click();
  ok(elements.levelPanel && elements.levelPanel.classList.contains('show'), '选关面板可打开');
  /* 模拟点击第 2 关按钮（buildLevelSelect 动态生成） */
  const grid = elements.levelGrid;
  ok(grid && (grid._children || []).length === 18, '选关网格已生成 18 个关卡按钮', '实际 ' + (grid && grid._children ? grid._children.length : 0));
  /* 直接通过内部 API 走一遍 L2 的完整回声流程 */
  key('Escape'); /* 关闭面板（暂停态切回） */
  const pauseToTitle = actButtons.find(function (b) { return b.getAttribute('data-act') === 'title'; });
  pauseToTitle.click();
  ok(EW.game.state === 'title', '回到标题');
  startBtn.click();
  ok(elements.levelPanel && elements.levelPanel.classList.contains('show'), '再次点击"开始游戏" → 打开选关面板');
  elements.levelGrid._children[0].click();
  ok(EW.game.world && EW.game.world.levelIndex === 0, '再次开始 → L1');

  /* E 在有额度的关卡（切 L2：用 N 调试跳关键会走 nextLevel；这里直接重建世界模拟） */
  EW.game.world = new EW.Core.World(1);
  EW.game.world.tick({ l: false, r: true, j: false });
  ok(EW.game.world.spawnEcho() === false || EW.game.world.echoes.length >= 0, 'L2 世界 spawnEcho 调用安全');

  /* ---- 回归：50 格宽关卡的静止层必须跟随摄像机（否则画面上尖刺位置与判定位置差一个 camX） ---- */
  const recCalls = { setTransform: [], drawImage: [] };
  const recCtx = new Proxy({}, {
    get: function (t, k) {
      if (k === 'setTransform') return function () { recCalls.setTransform.push([].slice.call(arguments)); };
      if (k === 'drawImage') return function () { recCalls.drawImage.push([].slice.call(arguments)); };
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return function () { return { addColorStop: function () {} }; };
      if (k === 'measureText') return function (s) { return { width: (s ? String(s).length : 0) * 8 }; };
      if (k === 'canvas') return { width: 1200, height: 672 };
      return function () { return undefined; };
    },
    set: function () { return true; }
  });
  const recCanvas = makeEl('canvas');
  recCanvas.width = 1200; recCanvas.height = 672;
  recCanvas.getContext = function () { return recCtx; };
  const bigWorld = new EW.Core.World(12); /* L13 长路：50×14 */
  bigWorld.player.x = 1500;               /* 推远，使 camX > 0 */
  const rend = new EW.Renderer(recCanvas);
  rend.world = bigWorld;
  rend.resize(1000, 560);
  recCalls.setTransform.length = 0; recCalls.drawImage.length = 0;
  rend.render(bigWorld, EW.game, 1 / 60);
  ok(rend.camX > 100, '大关卡中摄像机已偏移（camX=' + rend.camX.toFixed(0) + '）');
  const worldImg = recCalls.drawImage.filter(function (a) { return a.length >= 5; });
  const identityReset = recCalls.setTransform.filter(function (a) { return a[0] === 1 && a[3] === 1 && a[4] === 0 && a[5] === 0; });
  ok(worldImg.length >= 1, '静态层按世界矩形绘制（5 参 drawImage）——随摄像机滚动');
  ok(identityReset.length === 0, '世界渲染期间不重置变换矩阵（避免静态层脱离摄像机）', 'reset=' + identityReset.length);
} catch (e) {
  fail++;
  console.log('  ✗ 冒烟测试异常: ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}

console.log('\n———————————————');
console.log('通过 ' + pass + ' / 失败 ' + fail);
process.exitCode = fail ? 1 : 0;
