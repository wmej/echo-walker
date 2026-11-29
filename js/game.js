/* 回声行者 Echo Walker — 主控
 * 状态机：title / play / dying / clear / win / pause
 * 固定步长模拟 + 可变倍速（回声释放瞬间的慢动作仅影响速率，不影响 tick 序列 → 确定性不受影响）
 */
(function () {
  'use strict';
  var EW = window.EW = window.EW || {};
  var U = EW.util, FX = EW.FX;
  var DT = EW.PHYS.DT;

  var game = {
    state: 'title',
    level: 0,
    world: null,
    timer: 0,
    introT: 0,
    hintTimer: 0, hintAlpha: 1,
    hudFlash: 0,
    deathTimer: 0,
    clearDelay: 0,
    clearShown: false,
    timeScale: 1,
    acc: 0,
    lastTs: 0,
    menuParticle: 0
  };
  EW.game = game;

  var renderer = null;
  var save = { u: 1, best: {} };

  /* ================= 存档 ================= */
  function loadSave() {
    try {
      var raw = localStorage.getItem('ew_save');
      if (raw) {
        var s = JSON.parse(raw);
        if (s && typeof s.u === 'number') save = { u: U.clamp(s.u, 1, EW.LEVELS.length), best: s.best || {} };
      }
    } catch (e) {}
  }
  function writeSave() {
    try { localStorage.setItem('ew_save', JSON.stringify(save)); } catch (e) {}
  }

  /* ================= DOM ================= */
  function $(id) { return document.getElementById(id); }
  var panels = ['titlePanel', 'levelPanel', 'helpPanel', 'pausePanel', 'clearPanel', 'winPanel', 'fsPanel'];

  function showPanel(id) {
    panels.forEach(function (p) {
      var el = $(p);
      if (el) el.classList.toggle('show', p === id);
    });
    var ui = $('ui');
    if (ui) ui.classList.toggle('hidden', !id);
  }

  function buildLevelSelect() {
    var grid = $('levelGrid');
    if (!grid) return;
    grid.innerHTML = '';
    EW.LEVELS.forEach(function (lv, i) {
      var b = document.createElement('button');
      var locked = i >= save.u;
      b.className = 'lv-btn' + (locked ? ' locked' : '');
      b.innerHTML = '<span class="lv-num">' + (i + 1) + '</span><span class="lv-name">' + (locked ? '???' : lv.name) + '</span>' +
        '<span class="lv-sub">' + (locked ? '🔒' : lv.sub) + '</span>';
      if (!locked) {
        b.addEventListener('click', function () { EW.Audio.unlock(); startLevel(i); });
      }
      grid.appendChild(b);
    });
  }

  function updateMuteButtons() {
    var m = EW.Audio.isMuted();
    var els = document.querySelectorAll('.mute-btn');
    els.forEach ? els.forEach(function (el) { el.textContent = m ? '🔇 声音：关' : '🔊 声音：开'; }) : null;
  }

  function showClear() {
    var lv = game.world.level;
    var best = save.best[game.level];
    var isNew = !best || game.timer < best.t;
    $('clearTitle').textContent = (game.level + 1) + ' · ' + lv.name + ' 通关！';
    $('clearStats').innerHTML =
      '<div class="stat"><span>用时</span><b>' + U.fmtTime(game.timer) + (isNew ? ' <i class="new">新纪录</i>' : '') + '</b></div>' +
      '<div class="stat"><span>能量球</span><b>' + game.world.orbsGot + ' / ' + game.world.orbs.length + '</b></div>' +
      '<div class="stat"><span>最佳</span><b>' + (best ? U.fmtTime(best.t) + ' · ' + best.o + '球' : '—') + '</b></div>';
    var isLast = game.level >= EW.LEVELS.length - 1;
    $('btnNext').textContent = isLast ? '🏁 通关结算' : '下一关 ▶';
    save.u = Math.max(save.u, Math.min(EW.LEVELS.length, game.level + 2));
    var b = save.best[game.level] || (save.best[game.level] = { t: Infinity, o: 0 });
    if (game.timer < b.t) b.t = game.timer;
    if (game.world.orbsGot > b.o) b.o = game.world.orbsGot;
    writeSave();
    if (isLast) {
      var total = 0, orbs = 0;
      EW.LEVELS.forEach(function (l, i) {
        if (save.best[i]) { total += save.best[i].t || 0; orbs += save.best[i].o || 0; }
      });
      $('winStats').innerHTML =
        '<div class="stat"><span>总最佳用时</span><b>' + U.fmtTime(total) + '</b></div>' +
        '<div class="stat"><span>总能量球</span><b>' + orbs + ' / ' + (EW.LEVELS.length * 3) + '</b></div>';
    }
    showPanel('clearPanel');
  }

  /* ================= 流程 ================= */
  function startLevel(i) {
    game.level = U.clamp(i, 0, EW.LEVELS.length - 1);
    game.world = new EW.Core.World(game.level);
    game.timer = 0;
    game.introT = 2.2;
    game.hintTimer = 0;
    game.hintAlpha = 1;
    game.hudFlash = 0;
    game.timeScale = 1;
    game.acc = 0;
    FX.clear();
    renderer.buildStatic(game.world);
    game.state = 'play';
    showPanel(null);
  }

  function restartLevel() {
    startLevel(game.level);
  }

  function nextLevel() {
    if (game.level >= EW.LEVELS.length - 1) {
      game.state = 'win';
      showPanel('winPanel');
    } else {
      startLevel(game.level + 1);
    }
  }

  function toTitle() {
    game.state = 'title';
    game.world = null;
    FX.clear();
    renderer.buildStatic(new EW.Core.World(0));
    showPanel('titlePanel');
  }

  game.tryEcho = function () {
    if (game.state !== 'play' || !game.world || game.world.dead || game.world.won) return;
    game.world.spawnEcho();
    processEvents(game.world);
    game.hintAlpha = Math.min(game.hintAlpha, 0.5);
  };

  function togglePause() {
    if (game.state === 'play') {
      game.state = 'pause';
      showPanel('pausePanel');
    } else if (game.state === 'pause') {
      game.state = 'play';
      showPanel(null);
    }
    EW.Input.endTick();
  }

  /* ================= 全屏 ================= */
  function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        var p2 = document.exitFullscreen();
        if (p2 && p2.catch) p2.catch(function () {});
      } else {
        var p = document.documentElement.requestFullscreen();
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) {}
  }
  function updateFullscreenBtn() {
    var b = $('btnFullscreen');
    if (b) b.textContent = document.fullscreenElement ? '▭ 退出全屏（F）' : '⛶ 全屏（F）';
  }

  /* ================= 启动动画 ================= */
  var splashDone = false;
  function startSplash() {
    if (splashDone) return;
    game.state = 'splash';
    showPanel(null);
    var sp = $('splash');
    if (sp) {
      sp.style.display = 'flex';
      sp.classList.remove('hide');
      if (!sp._wired) {
        sp._wired = true;
        sp.addEventListener('pointerdown', function () { EW.Audio.unlock(); endSplash(); });
      }
    }
    setTimeout(endSplash, 5000);
    var splashKey = function () { endSplash(); window.removeEventListener('keydown', splashKey); };
    window.addEventListener('keydown', splashKey);
  }

  function endSplash() {
    if (splashDone) return;
    splashDone = true;
    var sp = $('splash');
    if (sp) {
      sp.classList.add('hide');
      setTimeout(function () { sp.style.display = 'none'; }, 700);
    }
    game.state = 'title';
    showPanel('titlePanel');
  }

  /* ================= 事件 → 音效/特效 ================= */
  function processEvents(world) {
    var evs = world.events;
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      switch (e.t) {
        case 'jump': EW.Audio.sfx.jump(); FX.dust(e.x, e.y, 0); break;
        case 'land':
          EW.Audio.sfx.land(e.v);
          FX.dust(e.x, e.y, 0);
          if (e.v > 700) FX.addShake(2.5);
          break;
        case 'pad':
          EW.Audio.sfx.pad();
          FX.ring(e.x, e.y - 6, '255,210,80', 54, 3.5);
          FX.burst(e.x, e.y - 8, 12, '255,220,110', 260, 0.5, 500);
          FX.addShake(4);
          break;
        case 'echo':
          EW.Audio.sfx.echo();
          FX.ring(e.x, e.y, '90,235,255', 90, 4);
          FX.burst(e.x, e.y, 26, '110,235,255', 320, 0.8, 240);
          FX.addShake(6);
          FX.addFlash(0.22, '120,235,255');
          game.timeScale = 0.3;
          break;
        case 'echoFail':
          EW.Audio.sfx.echoFail();
          game.hudFlash = 0.7;
          break;
        case 'echoDie':
          EW.Audio.sfx.echoDie();
          FX.burst(e.x, e.y, 18, '90,200,255', 240, 0.7, 400);
          FX.ring(e.x, e.y, '90,200,255', 50, 3);
          break;
        case 'plateOn':
          EW.Audio.sfx.plateOn();
          FX.ring(e.x, e.y - 8, '255,180,70', 40, 3);
          FX.burst(e.x, e.y - 8, 8, '255,190,90', 140, 0.45, 300);
          break;
        case 'plateOff': EW.Audio.sfx.plateOff(); break;
        case 'gateOpen':
          EW.Audio.sfx.gateOpen();
          FX.burst(e.x, e.y, 16, '255,100,170', 220, 0.6, 200);
          FX.ring(e.x, e.y, '255,100,170', 46, 3);
          FX.addShake(3);
          break;
        case 'gateClose':
          EW.Audio.sfx.gateClose();
          FX.burst(e.x, e.y, 8, '255,80,150', 160, 0.4, 300);
          break;
        case 'gateBlock': FX.dust(e.x, e.y, 0); break;
        case 'orb':
          EW.Audio.sfx.orb(world.orbsGot);
          FX.burst(e.x, e.y, 14, '120,255,200', 200, 0.6, 150);
          FX.ring(e.x, e.y, '120,255,200', 44, 3);
          break;
        case 'death':
          EW.Audio.sfx.death();
          FX.burst(e.x, e.y, 42, '255,70,90', 380, 0.9, 700);
          FX.ring(e.x, e.y, '255,70,90', 110, 5);
          FX.addShake(14);
          FX.addFlash(0.5, '255,40,70');
          game.state = 'dying';
          game.deathTimer = 0;
          break;
        case 'win':
          EW.Audio.sfx.clear();
          FX.burst(e.x, e.y, 40, '120,235,255', 300, 1.0, 260);
          FX.ring(e.x, e.y, '140,250,255', 130, 5);
          FX.addFlash(0.3, '140,250,255');
          game.state = 'clear';
          game.clearDelay = 0.75;
          game.clearShown = false;
          break;
      }
    }
  }

  /* ================= 模拟 tick ================= */
  function simTick() {
    var w = game.world;
    var Input = EW.Input;
    if (!w) { Input.endTick(); return; }

    if (game.state === 'play') {
      if (Input.consume('KeyE')) game.tryEcho();
      if (Input.consume('KeyR')) { Input.endTick(); restartLevel(); return; }

      var input = Input.state();
      w.tick(input);
      processEvents(w);
      game.timer += DT;
      game.hintTimer += DT;
      if (game.hintTimer > 7 && game.hintAlpha > 0) {
        game.hintAlpha = Math.max(0, game.hintAlpha - DT * 0.7);
      }
    } else if (game.state === 'clear') {
      if (Input.consume('Enter')) { Input.endTick(); nextLevel(); return; }
    }
    Input.endTick();
  }

  /* ================= 主循环 ================= */
  function loop(ts) {
    requestAnimationFrame(loop);
    if (!game.lastTs) game.lastTs = ts;
    var dt = Math.min(0.05, (ts - game.lastTs) / 1000);
    game.lastTs = ts;

    /* 慢动作恢复 */
    if (game.timeScale < 1) game.timeScale = Math.min(1, game.timeScale + dt * 2.4);

    /* 状态推进 */
    if (game.state === 'dying') {
      game.deathTimer += dt;
      if (game.deathTimer > 0.75) {
        game.world = game.world.reset();
        FX.burst(game.world.player.x, game.world.player.y, 14, '140,220,255', 160, 0.5, 200);
        game.state = 'play';
        game.introT = 0;
        game.hintAlpha = Math.max(game.hintAlpha, 0.55);
      }
    }
    if (game.state === 'clear') {
      game.clearDelay -= dt;
      /* 只自动弹一次：否则玩家点“选择关卡”后会被立刻弹回结算面板 */
      if (game.clearDelay <= 0 && !game.clearShown) {
        game.clearShown = true;
        showClear();
      }
      if ($('clearPanel').classList.contains('show')) simTick();
    }
    if (game.state === 'title' || game.state === 'splash') {
      /* 标题氛围粒子 */
      game.menuParticle -= dt;
      if (game.menuParticle <= 0) {
        game.menuParticle = 0.22;
        FX.particles.push({
          x: U.rand(60, LW() - 60), y: LH() + 10,
          vx: U.rand(-12, 12), vy: U.rand(-46, -16),
          life: U.rand(3, 6), max: 6, color: '80,180,255', size: U.rand(1, 2.6), g: -2
        });
      }
    }

    /* 固定步长模拟 */
    if (game.state === 'play' || game.state === 'dying') {
      if (game.state === 'play') {
        game.acc += dt * game.timeScale;
        var steps = 0;
        while (game.acc >= DT && steps < 6) { simTick(); steps++; game.acc -= DT; }
        if (steps >= 6) game.acc = 0;
      }
      if (game.introT > 0) game.introT -= dt;
      if (game.hudFlash > 0) game.hudFlash -= dt;
    }

    FX.update(dt * (game.state === 'pause' ? 0 : 1) * U.lerp(0.35, 1, game.timeScale));
    renderer.render(game.state === 'title' || game.state === 'win' ? null : game.world, game, dt);
  }

  function LW() { return 1200; }
  function LH() { return 672; }

  /* ================= 布局 ================= */
  function fit() {
    var stage = $('stage');
    var sw = stage.clientWidth, sh = stage.clientHeight;
    var aspect = 25 / 14;
    var cw = Math.min(sw, sh * aspect);
    var ch = cw / aspect;
    renderer.resize(cw, ch);
  }

  /* ================= 启动 ================= */
  function boot() {
    var canvas = $('game');
    renderer = new EW.Renderer(canvas);
    loadSave();
    EW.Audio.init();

    /* 按钮事件 */
    document.querySelectorAll('[data-act]').forEach(function (b) {
      b.addEventListener('click', function () {
        EW.Audio.unlock();
        var act = b.getAttribute('data-act');
        switch (act) {
          case 'start': buildLevelSelect(); showPanel('levelPanel'); break;
          case 'continue': startLevel(Math.min(save.u - 1, EW.LEVELS.length - 1)); break;
          case 'levels': buildLevelSelect(); showPanel('levelPanel'); break;
          case 'help': showPanel('helpPanel'); break;
          case 'back': showPanel('titlePanel'); break;
          case 'resume': togglePause(); break;
          case 'retry': restartLevel(); break;
          case 'next': nextLevel(); break;
          case 'title': toTitle(); break;
          case 'restart': toTitle(); startLevel(0); break;
          case 'mute': EW.Audio.toggleMute(); updateMuteButtons(); break;
          case 'fs-go': toggleFullscreen(); startSplash(); break;
          case 'fs-skip': startSplash(); break;
          case 'fullscreen': toggleFullscreen(); break;
        }
      });
    });

    /* 标题上的继续按钮 */
    var cont = $('btnContinue');
    if (cont) cont.style.display = save.u > 1 ? '' : 'none';

    /* 触屏控制 */
    function bindTouch(id, name) {
      var el = $(id);
      if (!el) return;
      var on = function (ev) { ev.preventDefault(); EW.Audio.unlock(); EW.Input.setVirtual(name, true); };
      var off = function (ev) { ev.preventDefault(); EW.Input.setVirtual(name, false); };
      el.addEventListener('pointerdown', on);
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('pointerleave', off);
    }
    bindTouch('tLeft', 'left');
    bindTouch('tRight', 'right');
    bindTouch('tJump', 'jump');
    var tEcho = $('tEcho');
    if (tEcho) {
      tEcho.addEventListener('pointerdown', function (ev) {
        ev.preventDefault(); EW.Audio.unlock(); game.tryEcho();
      });
    }

    /* 全局键 */
    window.addEventListener('keydown', function (e) {
      if (e.code === 'Escape') {
        if (game.state === 'play' || game.state === 'pause') { togglePause(); e.preventDefault(); }
      }
      if (e.code === 'Enter') {
        if (game.state === 'clear' && game.clearDelay <= 0) { nextLevel(); }
      }
      if (e.code === 'KeyF' && !e.repeat) {
        if (game.state === 'fs') {
          toggleFullscreen();
          startSplash();
        } else {
          toggleFullscreen();
        }
      }
    });
    window.addEventListener('blur', function () {
      if (game.state === 'play') togglePause();
    });
    window.addEventListener('resize', fit);
    document.addEventListener('fullscreenchange', updateFullscreenBtn);

    /* 全屏引导（首次进入、在开场动画之前）→ 开场动画 → 标题 */
    var seen = false;
    try { seen = localStorage.getItem('ew_fs_seen') === '1'; } catch (e) {}
    if (!seen) {
      try { localStorage.setItem('ew_fs_seen', '1'); } catch (e) {}
      game.state = 'fs';
      showPanel('fsPanel');
    } else {
      startSplash();
    }

    updateMuteButtons();
    updateFullscreenBtn();
    renderer.buildStatic(new EW.Core.World(0));
    fit();
    requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
