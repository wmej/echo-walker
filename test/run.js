/* 回声行者 Echo Walker — 自动化测试（Node 无头运行纯模拟层）
 * 覆盖：关卡数据校验 / 物理确定性 / 回声重放一致性 / 脚本通关（可解性）/ 物理量纲
 * 运行：node test/run.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* 加载纯模拟层（不含 DOM 的四个模块） */
['util', 'levels', 'entities', 'core'].forEach(function (f) {
  const code = fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8');
  vm.runInThisContext(code, { filename: 'js/' + f + '.js' });
});
const EW = global.EW;
const U = EW.util;

let pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  — ' + detail : '')); }
}
function section(t) { console.log('\n== ' + t + ' =='); }

/* 确定性随机（LCG） */
function lcg(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* ================= 1. 关卡数据校验 ================= */
section('关卡数据校验');
{
  const errors = EW.validateLevels();
  ok(errors.length === 0, '18 个关卡全部通过结构校验', errors.join(' | '));
  ok(EW.LEVELS.length === 18, '关卡数量 = 18', '实际 ' + EW.LEVELS.length);
}

/* ================= 2. 物理确定性（随机输入双重运行） ================= */
section('模拟确定性（随机输入 x 2 次运行）');
function traceRun(levelIdx, seed, ticks, echoAt) {
  const rnd = lcg(seed);
  const w = new EW.Core.World(levelIdx);
  const trace = [];
  for (let t = 1; t <= ticks; t++) {
    if (echoAt && echoAt.indexOf(t) >= 0) w.spawnEcho();
    const i = { l: rnd() < 0.35, r: rnd() < 0.5, j: rnd() < 0.12 };
    w.tick(i);
    trace.push(w.player.x, w.player.y, w.player.vx, w.player.vy, w.dead ? 1 : 0, w.won ? 1 : 0);
    w.echoes.forEach(e => trace.push(e.x, e.y, e.alive ? 1 : 0));
    if (w.dead || w.won) break;
  }
  return trace;
}
EW.LEVELS.forEach(function (lv, i) {
  const a = traceRun(i, 12345 + i, 900, [250, 500]);
  const b = traceRun(i, 12345 + i, 900, [250, 500]);
  let same = a.length === b.length;
  if (same) for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) { same = false; break; }
  ok(same, 'L' + (i + 1) + ' ' + lv.name + '：两次运行轨迹完全一致 (' + a.length + ' 点)');
});

/* ================= 3. 回声重放一致性 ================= */
section('回声重放一致性（回声 vs 原始玩家轨迹）');
{
  /* L1：纯地形，长会话 + 跳跃，E 在第 300 tick */
  const seed = 777, T = 300, TOTAL = 700;
  const rnd = lcg(seed);
  const script = [];
  for (let t = 1; t <= TOTAL; t++) script.push({ l: rnd() < 0.35, r: rnd() < 0.5, j: rnd() < 0.12 });

  const w1 = new EW.Core.World(0);
  const trace1 = [];
  for (let t = 0; t < T; t++) { w1.tick(script[t]); trace1.push(w1.player.x, w1.player.y); }

  const w3 = new EW.Core.World(0);
  for (let t = 0; t < T; t++) w3.tick(script[t]);
  w3.spawnEcho(); // 回声从起点重演前 T 步
  let maxD = 0;
  for (let k = 0; k < T; k++) {
    w3.tick({ l: false, r: false, j: false });
    const e = w3.echoes[0];
    if (!e || !e.alive) break;
    const dx = Math.abs(e.x - trace1[k * 2]);
    const dy = Math.abs(e.y - trace1[k * 2 + 1]);
    maxD = Math.max(maxD, dx, dy);
  }
  ok(maxD < 1e-6, 'L1：回声逐帧复现玩家轨迹（最大偏差 ' + maxD + '）');
}
{
  /* L2：结构化操作（跑→站板），E 在板上 → 回声应重演整段且永久站板 */
  const w = new EW.Core.World(1);
  const T_ECHO = 122;
  let phase = 0, stand = 0;
  const trace1 = [];
  const w1 = new EW.Core.World(1);
  for (let t = 1; t <= 400; t++) {
    let i = { l: false, r: false, j: false };
    if (phase === 0) { if (w1.player.x < 264) i.r = true; else { phase = 1; stand = 0; } }
    if (phase === 1) { stand++; if (stand > 80) phase = 2; }
    if (phase === 2) i.r = true;
    w1.tick(i);
    if (t <= T_ECHO) trace1.push(w1.player.x, w1.player.y);
  }
  /* 第二次运行：同样输入，在 T_ECHO 时释放回声 */
  const w2 = new EW.Core.World(1);
  phase = 0; stand = 0;
  let maxD = 0;
  for (let t = 1; t <= 400; t++) {
    if (t === T_ECHO + 1) w2.spawnEcho();
    let i = { l: false, r: false, j: false };
    if (phase === 0) { if (w2.player.x < 264) i.r = true; else { phase = 1; stand = 0; } }
    if (phase === 1) { stand++; if (stand > 80) phase = 2; }
    if (phase === 2) i.r = true;
    w2.tick(i);
    if (t > T_ECHO && t <= T_ECHO * 2) {
      const e = w2.echoes[0];
      if (e && e.alive) {
        const k = t - T_ECHO - 1;
        maxD = Math.max(maxD, Math.abs(e.x - trace1[k * 2]), Math.abs(e.y - trace1[k * 2 + 1]));
      }
    }
  }
  ok(maxD < 1e-6, 'L2：回声逐帧复现（含机关世界，最大偏差 ' + maxD + '）');
  const e = w2.echoes[0];
  ok(e && e.alive && w2.plates[0].on, 'L2：回声重演结束后永久站在压力板上');
}

/* ================= 4. 脚本通关（可解性） ================= */
section('脚本通关验证（机器人按设计解法通关）');

function runBot(levelIdx, botFn, maxTicks, label) {
  const w = new EW.Core.World(levelIdx);
  let won = false, ticks = 0, minY = 1e9;
  for (let t = 1; t <= maxTicks; t++) {
    const i = botFn(w, t);
    w.tick(i);
    minY = Math.min(minY, w.player.y);
    ticks = t;
    if (w.won) { won = true; break; }
    if (w.dead) break;
  }
  ok(won, label, won ? '' : ('未通关：tick=' + ticks + ' pos=(' + w.player.x.toFixed(0) + ',' + w.player.y.toFixed(0) + ') dead=' + w.dead));
  return { w, minY, ticks };
}

/* L1：跑 + 两段跳 */
{
  let jumpT = 0;
  runBot(0, function (w) {
    const x = w.player.x;
    const i = { l: false, r: true, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    else if (w.player.onGround && ((x > 238 && x < 260) || (x > 698 && x < 720))) jumpT = 42;
    return i;
  }, 700, 'L1 初醒：纯移动跳跃通关');
}

/* L2：站板 → E → 过门 */
{
  let phase = 0, stand = 0;
  runBot(1, function (w) {
    const x = w.player.x;
    const i = { l: false, r: false, j: false };
    if (phase === 0) { if (x < 258) i.r = true; else { phase = 1; stand = 0; } }
    else if (phase === 1) { stand++; if (stand === 80) { w.spawnEcho(); phase = 2; } }
    else i.r = true;
    return i;
  }, 700, 'L2 回声：站板释放回声 → 激光门常开 → 通关');
}

/* L3：跳尖刺 → 弹簧上高台 → 站板 E → 下台过门 */
{
  let phase = 0, stand = 0, jumpT = 0;
  const r = runBot(2, function (w) {
    const p = w.player, x = p.x;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    switch (phase) {
      case 0:
        i.r = true;
        if (p.onGround && x >= 326 && x < 350) { jumpT = 42; phase = 1; }
        break;
      case 1:
        i.r = true;
        if (p.onGround && x > 500) phase = 2;
        break;
      case 2: /* 跑向弹簧（自动弹射） */
        i.r = true;
        if (p.y < 320) phase = 3;
        break;
      case 3: /* 落台后走到压力板 */
        if (x > 806) i.l = true;
        else if (x < 795) i.r = true;
        else { phase = 4; stand = 0; }
        break;
      case 4:
        stand++;
        if (stand === 90) { w.spawnEcho(); phase = 5; }
        break;
      case 5: /* 走向出口（下落后导航到传送门） */
        if (p.onGround) {
          if (x < 1078) i.r = true;
          else if (x > 1082) i.l = true;
        } else i.r = true;
        break;
    }
    return i;
  }, 900, 'L3 险径：跳尖刺 + 弹簧 + 回声守高台 → 通关');
  ok(r.minY < 320, 'L3：弹簧弹射高度达标（最高点 y=' + r.minY.toFixed(0) + ' < 320）');
}

/* L6：双板常开 + 冲门窗口（等门时站定，避免录制撞门造成回声失同步） */
{
  let phase = 0, stand = 0;
  const r = runBot(5, function (w) {
    const x = w.player.x;
    const i = { l: false, r: false, j: false };
    switch (phase) {
      case 0: /* 走到 P1 */
        i.r = true;
        if (x >= 252) { phase = 1; stand = 0; }
        break;
      case 1:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 2; }
        break;
      case 2: /* 走到 G1 门前停下 */
        i.r = true;
        if (x >= 390) { phase = 3; }
        break;
      case 3: /* 站等 G1 开 */
        if (w.gates[0].open > 0.95) phase = 4;
        break;
      case 4: /* 走到 P2 */
        i.r = true;
        if (x >= 636) { phase = 5; stand = 0; }
        break;
      case 5:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 6; }
        break;
      case 6: /* 走到 P3 */
        i.r = true;
        if (x >= 780) { phase = 7; }
        break;
      case 7: /* 站住 P3（B+C 双板）→ 等门全开 */
        if (w.gates[1].open > 0.95) phase = 8;
        break;
      case 8: /* 冲门 → 出口 */
        if (x < 1078) i.r = true;
        else if (x > 1082) i.l = true;
        break;
    }
    return i;
  }, 1200, 'L6 迷阵：双回声守板 + 松手冲门 → 通关');
  ok(r.w.echoes.length === 2, 'L6：恰好释放 2 个回声', '实际 ' + r.w.echoes.length);
}

/* L4：双子 —— 双回声接力守板 */
{
  let phase = 0, stand = 0, jumpT = 0;
  runBot(3, function (w) {
    const p = w.player, x = p.x;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    switch (phase) {
      case 0:
        i.r = true;
        if (x >= 210) { phase = 1; stand = 0; }
        break;
      case 1:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 2; }
        break;
      case 2: /* 走到 G1 门前停下（站等，避免回声失同步） */
        i.r = true;
        if (x >= 390) { phase = 3; }
        break;
      case 3: /* 站等 G1 开 */
        if (w.gates[0].open > 0.95) phase = 4;
        break;
      case 4: /* 穿门 → 跳尖刺 */
        i.r = true;
        if (p.onGround && x >= 442 && x <= 465) { jumpT = 42; phase = 5; }
        break;
      case 5:
        i.r = true;
        if (p.onGround && x > 600) { phase = 6; }
        break;
      case 6: /* 走到 P2 */
        i.r = true;
        if (x >= 700) { phase = 7; stand = 0; }
        break;
      case 7:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 8; }
        break;
      case 8: /* 穿 G2 到出口 */
        if (p.onGround) {
          if (x < 1078) i.r = true;
          else if (x > 1082) i.l = true;
        } else i.r = true;
        break;
    }
    return i;
  }, 1100, 'L4 双子：双回声接力守板 → 通关');
}

/* L5：高塔 —— 三层弹射攀爬（J1 在一层、J2 在二层，均无头顶遮挡） */
{
  let phase = 0, stand = 0;
  runBot(4, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    switch (phase) {
      case 0:
        i.r = true;
        if (x >= 210) { phase = 1; stand = 0; }
        break;
      case 1:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 2; }
        break;
      case 2: /* 走到 G1 门前停下 */
        i.r = true;
        if (x >= 250) { phase = 3; }
        break;
      case 3: /* 站等 G1 开 */
        if (w.gates[0].open > 0.95) phase = 4;
        break;
      case 4: /* 穿 G1 → J1 弹射 → 撞 G2 → 落二层 */
        i.r = true;
        if (p.onGround && Math.abs(y - 411) < 14) { phase = 5; }
        break;
      case 5: /* 走向二层 P2 */
        i.l = true;
        if (x <= 600) { phase = 6; stand = 0; }
        break;
      case 6:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 7; }
        break;
      case 7: /* 等 G2 开（回声落板）→ J2 弹射 → 落三层 */
        if (w.gates[1].open > 0.95) i.r = true;
        if (p.onGround && Math.abs(y - 219) < 14) { phase = 8; }
        break;
      case 8: /* 走向三层 P3（弹射落点已在板上） */
        if (x > 860) i.l = true;
        else { phase = 9; stand = 0; }
        break;
      case 9:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 10; }
        break;
      case 10: /* 穿 G3 到出口 */
        if (p.onGround) {
          if (x < 1030) i.r = true;
          else if (x > 1034) i.l = true;
        } else i.r = true;
        break;
    }
    return i;
  }, 1600, 'L5 高塔：三回声逐层开门 + 弹射飞越 → 通关');
}

/* L7：合奏 —— 三回声各守其位 + 冲门 */
{
  let phase = 0, stand = 0, jumpT = 0, air = false;
  runBot(6, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    switch (phase) {
      case 0:
        i.r = true;
        if (x >= 210) { phase = 1; stand = 0; }
        break;
      case 1:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 2; }
        break;
      case 2: /* 走到 G1 门前停下 */
        i.r = true;
        if (x >= 340) { phase = 3; }
        break;
      case 3: /* 站等 G1 开 */
        if (w.gates[0].open > 0.95) phase = 4;
        break;
      case 4: /* 穿 G1 → 跳尖刺（落高台再下地） */
        i.r = true;
        if (p.onGround && x >= 440 && x <= 465) { jumpT = 42; phase = 5; air = false; }
        break;
      case 5: /* 必须先离地，再判落地（起跳 tick 前玩家仍贴地） */
        i.r = true;
        if (!p.onGround) air = true;
        if (air && p.onGround && y > 500) { phase = 6; }
        break;
      case 6: /* 落地后左移上 P2（下落漂移会越过板） */
        i.l = true;
        if (x <= 725) { phase = 7; stand = 0; }
        break;
      case 7:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 8; }
        break;
      case 8: /* 左移 → 跳上高台（E3 顺序：先高台后冲门） */
        i.l = true;
        if (x <= 700) { jumpT = 42; phase = 9; }
        break;
      case 9:
        i.l = true;
        if (p.onGround && y < 500) { phase = 10; }
        break;
      case 10: /* 高台走向 P4 */
        if (x < 598) i.r = true;
        else if (x > 602) i.l = true;
        else { phase = 11; stand = 0; }
        break;
      case 11:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 12; }
        break;
      case 12: /* 下高台 → 走到 P3 */
        i.r = true;
        if (x >= 800) { phase = 13; }
        break;
      case 13: /* 站 P3（B+C 双板）→ 等门全开再冲 */
        if (w.gates[1].open > 0.95) phase = 14;
        break;
      case 14: /* 冲门 + 穿 G3 → 出口 */
        if (p.onGround) {
          if (x < 1126) i.r = true;
          else if (x > 1130) i.l = true;
        } else i.r = true;
        break;
    }
    return i;
  }, 1600, 'L7 合奏：三回声合奏 + 最后一冲 → 通关');
}

/* L8：终章 —— 双弹射飞行（J1 在门后一层，J2 在走廊，顶层平台在 19-23 列） */
{
  let phase = 0, stand = 0;
  runBot(7, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    switch (phase) {
      case 0:
        i.r = true;
        if (x >= 210) { phase = 1; stand = 0; }
        break;
      case 1:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 2; }
        break;
      case 2: /* 走到 G1 门前停下 */
        i.r = true;
        if (x >= 340) { phase = 3; }
        break;
      case 3: /* 站等 G1 开 */
        if (w.gates[0].open > 0.95) phase = 4;
        break;
      case 4: /* 穿 G1 → J1 自动弹射（飞跃尖刺）→ 落走廊 */
        i.r = true;
        if (p.onGround && Math.abs(y - 315) < 14) { phase = 5; }
        break;
      case 5: /* 走廊上向右走到 P2 */
        i.r = true;
        if (x >= 725) { phase = 6; stand = 0; }
        break;
      case 6:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 7; }
        break;
      case 7: /* 等 G2 开 → J2 弹射飞越激光墙 → 落顶层 */
        if (w.gates[1].open > 0.95) i.r = true;
        if (p.onGround && y < 200) { phase = 8; }
        break;
      case 8: /* 顶层左移到 P3 */
        i.l = true;
        if (x <= 950) { phase = 9; stand = 0; }
        break;
      case 9:
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = 10; }
        break;
      case 10: /* 穿 G3 → 出口 */
        if (p.onGround) {
          if (x < 1126) i.r = true;
          else if (x > 1130) i.l = true;
        } else i.r = true;
        break;
    }
    return i;
  }, 1800, 'L8 终章：三回声 + 双弹射飞行 → 通关');
}

/* L9：连锁 —— 四段尖刺 + 等回声落板 + 全速冲刺跳穿合奏门 */
{
  let phase = 0, stand = 0, jumpT = 0;
  runBot(8, function (w) {
    const p = w.player, x = p.x;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    switch (phase) {
      case 0: i.r = true; if (x >= 205) { phase = 1; stand = 0; } break;
      case 1: stand++; if (stand === 70) { w.spawnEcho(); phase = 2; stand = 0; } break;
      case 2: /* 等 echo 落板（G_A 常开），避免起跳撞关闭的门落回尖刺 */
        stand++; if (stand > 45) phase = 3;
        break;
      case 3: /* 跳尖刺 6-7，穿 G_A 落地 */
        i.r = true;
        if (p.onGround && x >= 212 && x <= 232) { jumpT = 42; phase = 4; }
        break;
      case 4:
        i.r = true;
        if (p.onGround && x > 430) phase = 5;
        break;
      case 5: /* 跳尖刺 10-11，落 P_B */
        i.r = true;
        if (p.onGround && x >= 440 && x <= 455) { jumpT = 42; phase = 6; }
        break;
      case 6:
        i.r = true;
        if (p.onGround && x > 600) phase = 7;
        break;
      case 7: /* 落点在板上，左移到板心 */
        i.l = true;
        if (x <= 655) { phase = 8; stand = 0; }
        break;
      case 8: stand++; if (stand === 70) { w.spawnEcho(); phase = 9; } break;
      case 9: /* 等 echo_B 重放完成（真正踩住 P_B），再起跳 */
        if (w.echoes.length >= 2 && w.echoes[1].idx >= w.echoes[1].inputs.length) phase = 10;
        break;
      case 10: /* 跳尖刺 15-16，飞越 G_B 落地保持全速 */
        i.r = true;
        if (p.onGround && x >= 648 && x <= 676) { jumpT = 42; phase = 11; }
        break;
      case 11:
        i.r = true;
        if (p.onGround && x > 840) phase = 12;
        break;
      case 12: /* 全速冲刺：借 C 板起跳飞越尖刺穿过合奏门 */
        i.r = true;
        if (p.onGround && x >= 928 && x <= 952) { jumpT = 42; phase = 13; }
        break;
      case 13:
        i.r = true;
        break;
    }
    return i;
  }, 1300, 'L9 连锁：四段尖刺 + 冲刺跳穿合奏门 → 通关');
}

/* L10：竖井 —— 四层阶梯塔 + 四回声双飞 J3 */
{
  let phase = 0, stand = 0, escT = 0;
  runBot(9, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    switch (phase) {
      case 0: i.r = true; if (x >= 210) { phase = 1; stand = 0; } break;
      case 1: stand++; if (stand === 70) { w.spawnEcho(); phase = 2; } break;
      case 2: i.r = true; if (x >= 250) phase = 3; break;
      case 3: if (w.gates[0].open > 0.95) phase = 4; break;
      case 4: /* 穿 G1 → J1 弹射 → 落二层 */
        i.r = true;
        if (p.onGround && Math.abs(y - 411) < 14) phase = 5;
        break;
      case 5: /* 左移上 P2 */
        i.l = true;
        if (x <= 525) { phase = 6; stand = 0; }
        break;
      case 6: stand++; if (stand === 70) { w.spawnEcho(); phase = 7; } break;
      case 7: if (w.gates[1].open > 0.95) phase = 8; break;
      case 8: /* 穿 G2 → J2 弹射 → 落三层（落点偏右，需左移上 P3） */
        i.r = true;
        if (p.onGround && Math.abs(y - 267) < 14) { phase = 9; stand = 0; }
        break;
      case 9: /* 左移上 P3 */
        i.l = true;
        if (x <= 900) { phase = 10; stand = 0; }
        break;
      case 10: stand++; if (stand === 70) { w.spawnEcho(); phase = 11; } break;
      case 11: /* 左移踩 J3 → 检测弹射 */
        i.l = true;
        if (!p.onGround && p.vy < -200) phase = 12;
        break;
      case 12: /* 右漂：撞 G4（col20）→ 落回三层（或悬停顶层 2px 边缘） */
        i.r = true;
        if (p.onGround && Math.abs(y - 267) < 14 && x > 900) { phase = 13; escT = 0; }
        else if (Math.abs(y - 123) < 4 && Math.abs(p.vy) < 60 && x > 900) { phase = 13; escT = 0; }
        break;
      case 13: /* 短促左移脱离 2px 边缘后松手垂直落（避开 J3 弹簧区） */
        if (escT < 2) { i.l = true; escT++; }
        if (p.onGround && Math.abs(y - 267) < 14) phase = 14;
        break;
      case 14: /* 等 echo3 重放完成（守住 P3 → G4 常开） */
        if (w.echoes.length >= 3 && w.echoes[2].idx >= w.echoes[2].inputs.length) phase = 15;
        break;
      case 15: /* 走回 J3 再弹一次（穿开的 G4） */
        i.l = true;
        if (!p.onGround && p.vy < -200) phase = 16;
        break;
      case 16: i.r = true; if (p.onGround && y < 200) phase = 17; break;
      case 17:
        if (p.onGround) { if (x < 1078) i.r = true; else if (x > 1082) i.l = true; }
        else i.r = true;
        break;
    }
    return i;
  }, 2200, 'L10 竖井：四回声逐层登塔 + 双飞 J3 → 通关');
}

/* L11：独木 —— 尖刺海三段浮台 + 全程回声重演 */
{
  let phase = 0, stand = 0, jumpT = 0;
  runBot(10, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    switch (phase) {
      case 0: /* 起跳上第一段浮台 */
        i.r = true;
        if (p.onGround && x >= 195 && x <= 212) { jumpT = 42; phase = 1; }
        break;
      case 1: /* 落地即清零残余跳跃键（高台落点弧线短于按键时长） */
        i.r = true;
        if (p.onGround && Math.abs(y - 459) < 10) { jumpT = 0; phase = 2; }
        break;
      case 2: i.r = true; if (x >= 380) phase = 3; break;
      case 3: /* 跳向第二段浮台 */
        i.r = true;
        if (p.onGround && x >= 400 && x <= 460) { jumpT = 42; phase = 4; }
        break;
      case 4:
        i.r = true;
        if (p.onGround && Math.abs(y - 459) < 10 && x > 550) { jumpT = 0; phase = 5; }
        break;
      case 5: i.r = true; if (x >= 620) phase = 6; break;
      case 6: /* 跳向第三段浮台 */
        i.r = true;
        if (p.onGround && x >= 640 && x <= 700) { jumpT = 42; phase = 7; }
        break;
      case 7:
        i.r = true;
        if (p.onGround && Math.abs(y - 459) < 10 && x > 800) { jumpT = 0; phase = 8; }
        break;
      case 8: i.r = true; if (x >= 900) phase = 9; break;
      case 9: /* 终跳：撞关闭的门落回地面（然后走回压力板） */
        i.r = true;
        if (p.onGround && x >= 915 && x <= 950) { jumpT = 42; phase = 10; }
        break;
      case 10:
        i.r = true;
        if (p.onGround && y > 500) { jumpT = 0; phase = 11; }
        break;
      case 11: /* 左移上 P1 */
        i.l = true;
        if (x <= 1005) { phase = 12; stand = 0; }
        break;
      case 12: stand++; if (stand === 70) { w.spawnEcho(); phase = 13; } break;
      case 13: /* 等回声重演全程 → 穿门 */
        if (x < 1126 && w.gates[0].open > 0.95) i.r = true;
        else if (x > 1130) i.l = true;
        break;
    }
    return i;
  }, 1400, 'L11 独木：尖刺海浮台 + 回声重演全程 → 通关');
}

/* L12：终焉 —— 三幕结构 + 最终回声重演全程 */
{
  let phase = 0, stand = 0, jumpT = 0;
  runBot(11, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    switch (phase) {
      case 0: i.r = true; if (x >= 205) { phase = 1; stand = 0; } break;
      case 1: stand++; if (stand === 70) { w.spawnEcho(); phase = 2; stand = 0; } break;
      case 2: /* 等 echo_A 落板再跳尖刺（门在飞行中开启） */
        stand++; if (stand > 45) phase = 3;
        break;
      case 3:
        i.r = true;
        if (p.onGround && x >= 212 && x <= 232) { jumpT = 42; phase = 4; }
        break;
      case 4: /* 落穿 G_A → 走向 J1 弹射 */
        i.r = true;
        if (p.onGround && x > 430) phase = 5;
        break;
      case 5: /* J1 弹射 → 落中层 */
        i.r = true;
        if (p.onGround && Math.abs(y - 411) < 14) phase = 6;
        break;
      case 6: i.r = true; if (x >= 820) { phase = 7; stand = 0; } break;
      case 7: stand++; if (stand === 70) { w.spawnEcho(); phase = 8; } break;
      case 8: /* 走向 J2（col 18）弹射 → 撞 G_C 落高层 P_C */
        i.r = true;
        if (p.onGround && Math.abs(y - 219) < 14) { phase = 9; stand = 0; }
        break;
      case 9: stand++; if (stand === 70) { w.spawnEcho(); phase = 10; } break;
      case 10: /* 等最终回声重演全程（G_C = B+C） */
        if (w.gates[1].open > 0.95) phase = 11;
        break;
      case 11:
        if (p.onGround) { if (x < 1126) i.r = true; else if (x > 1130) i.l = true; }
        else i.r = true;
        break;
    }
    return i;
  }, 2400, 'L12 终焉：三幕结构 + 全程回声重演 → 通关');
}

/* ================= 4b. 第三部 · 深渊（L13–L18） ================= */

/* L13：长路 —— 四段连锁 + 终局四重合奏之门（50×14） */
{
  const segs = [
    { p: 4, s: 6 },
    { p: 13, s: 15 },
    { p: 22, s: 24 },
    { p: 31, s: 33 }
  ];
  let phase = 0, stand = 0, jumpT = 0;
  runBot(12, function (w) {
    const p = w.player, x = p.x;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    if (phase < 40) {
      const k = Math.floor(phase / 10), st = segs[k], sub = phase % 10;
      if (sub === 0) { /* 对准压力板中心并站稳 */
        const tx = st.p * 48 + 24;
        if (x < tx - 6) i.r = true;
        else if (x > tx + 6) i.l = true;
        else if (p.onGround && Math.abs(p.vx) < 40) { phase = k * 10 + 1; stand = 0; }
      }
      else if (sub === 1) { stand++; if (stand === 70) { w.spawnEcho(); phase = k * 10 + 2; } }
      else if (sub === 2) { if (w.echoes[k] && w.echoes[k].idx >= w.echoes[k].inputs.length) phase = k * 10 + 3; }
      else if (sub === 3) { /* 右行，在尖刺前起跳 */
        i.r = true;
        if (p.onGround && x >= st.p * 48 + 30 && x <= st.p * 48 + 78) { jumpT = 42; phase = k * 10 + 7; }
      }
      else if (sub === 7) {
        if (k < 3) { phase = (k + 1) * 10; } else { phase = 40; }
      }
    } else if (phase === 40) { /* 走上终局压力板 E 并站定 */
      i.r = true;
      if (p.onGround && x >= 1978) { phase = 41; stand = 0; }
    } else if (phase === 41) { /* 站定 → 四重合奏之门开启 */
      stand++;
      if (stand > 30 && w.gates[4].open > 0.95) phase = 42;
    } else if (phase === 42) { /* 全速冲过开启的四重门 → 出口 */
      if (x < 2278) i.r = true; else if (x > 2282) i.l = true;
    }
    return i;
  }, 3600, 'L13 长路：四段连锁 + 四重合奏之门 → 通关');
}

/* L14：断崖 —— 尖刺海七段浮台 + 全程回声重演（50×14） */
{
  const plats = [7, 12, 17, 22, 27, 32, 37];
  let phase = 0, stand = 0, jumpT = 0;
  runBot(13, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    if (phase === 0) { /* 地面起跳上第一段浮台 */
      i.r = true;
      if (p.onGround && x >= 195 && x <= 212) { jumpT = 42; phase = 1; }
    } else if (phase <= 14) {
      if (phase % 2 === 1) { /* 飞行中：按住→保持水平速度；落地清零残余跳跃键 */
        i.r = true;
        const c0 = plats[(phase - 1) / 2];
        if (p.onGround && Math.abs(y - 459) < 10 && x > c0 * 48 - 30) { jumpT = 0; phase = phase + 1; }
      } else { /* 平台右侧行进至起跳窗口 */
        const c0 = plats[(phase - 2) / 2];
        i.r = true;
        if (p.onGround && x >= c0 * 48 + 64 && x <= c0 * 48 + 124) { jumpT = 42; phase = phase + 1; }
      }
    } else if (phase === 15) { /* 终跳落地 → 走向 P1 */
      i.r = true;
      if (p.onGround && y > 500) { jumpT = 0; phase = 16; stand = 0; }
    } else if (phase === 16) {
      i.r = true;
      if (x >= 2130) { phase = 17; stand = 0; }
    } else if (phase === 17) {
      stand++;
      if (stand === 70) { w.spawnEcho(); phase = 18; }
    } else if (phase === 18) {
      if (w.echoes[0] && w.echoes[0].idx >= w.echoes[0].inputs.length) phase = 19;
    } else if (phase === 19) {
      if (p.onGround) { if (x < 2326) i.r = true; else if (x > 2330) i.l = true; }
      else i.r = true;
    }
    return i;
  }, 2400, 'L14 断崖：尖刺海七段浮台长征 → 通关');
}

/* L15：天梯 —— 阶梯塔（25×28，L10 布局模式，y 值整体 +14 行） */
{
  let phase = 0, stand = 0, escT = 0;
  runBot(14, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    switch (phase) {
      case 0: i.r = true; if (x >= 210) { phase = 1; stand = 0; } break;
      case 1: stand++; if (stand === 70) { w.spawnEcho(); phase = 2; } break;
      case 2: i.r = true; if (x >= 250) phase = 3; break;
      case 3: if (w.gates[0].open > 0.95) phase = 4; break;
      case 4: /* 穿 G1 → J1 弹射 → 落二层 */
        i.r = true;
        if (p.onGround && Math.abs(y - 1083) < 14) phase = 5;
        break;
      case 5: /* 左移上 P2 */
        i.l = true;
        if (x <= 525) { phase = 6; stand = 0; }
        break;
      case 6: stand++; if (stand === 70) { w.spawnEcho(); phase = 7; } break;
      case 7: if (w.gates[1].open > 0.95) phase = 8; break;
      case 8: /* 穿 G2 → J2 弹射 → 落三层 */
        i.r = true;
        if (p.onGround && Math.abs(y - 939) < 14) { phase = 9; stand = 0; }
        break;
      case 9: /* 左移上 P3 */
        i.l = true;
        if (x <= 900) { phase = 10; stand = 0; }
        break;
      case 10: stand++; if (stand === 70) { w.spawnEcho(); phase = 11; } break;
      case 11: /* 左移踩 J3 → 检测弹射 */
        i.l = true;
        if (!p.onGround && p.vy < -200) phase = 12;
        break;
      case 12: /* 右漂：撞 G3 → 落回三层（或悬停边缘） */
        i.r = true;
        if (p.onGround && Math.abs(y - 939) < 14 && x > 900) { phase = 13; escT = 0; }
        else if (Math.abs(y - 795) < 4 && Math.abs(p.vy) < 60 && x > 900) { phase = 13; escT = 0; }
        break;
      case 13: /* 短促左移脱离边缘后松手垂直落（避开 J3 弹簧区） */
        if (escT < 2) { i.l = true; escT++; }
        if (p.onGround && Math.abs(y - 939) < 14) phase = 14;
        break;
      case 14: /* 等 echo3 重放完成（守住 P3 → G3 常开） */
        if (w.echoes.length >= 3 && w.echoes[2].idx >= w.echoes[2].inputs.length) phase = 15;
        break;
      case 15: /* 走回 J3 再弹一次（穿开的 G3） */
        i.l = true;
        if (!p.onGround && p.vy < -200) phase = 16;
        break;
      case 16: i.r = true; if (p.onGround && y < 850) phase = 17; break;
      case 17:
        if (p.onGround) { if (x < 1078) i.r = true; else if (x > 1082) i.l = true; }
        else i.r = true;
        break;
    }
    return i;
  }, 2200, 'L15 天梯：阶梯塔登顶 → 通关');
}

/* L16：潮汐 —— 去程地面三连环，回程高台逆行（50×14） */
{
  const go = [
    { p: 4, s: 6 },
    { p: 13, s: 15 },
    { p: 22, s: 24 }
  ];
  const back = [ /* 逆行段：跳过尖刺 → 压力板 → 门 */
    { sp: 34, p: 30 },
    { sp: 26, p: 22 },
    { sp: 18, p: 14 }
  ];
  let phase = 0, stand = 0, jumpT = 0;
  runBot(15, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    if (phase < 30) { /* 去程：三段连锁（每段一组尖刺，起跳窗口宽裕） */
      const k = Math.floor(phase / 10), st = go[k], sub = phase % 10;
      if (sub === 0) { /* 对准压力板中心并站稳 */
        const tx = st.p * 48 + 24;
        if (x < tx - 6) i.r = true;
        else if (x > tx + 6) i.l = true;
        else if (p.onGround && Math.abs(p.vx) < 40) { phase = k * 10 + 1; stand = 0; }
      }
      else if (sub === 1) { stand++; if (stand === 70) { w.spawnEcho(); phase = k * 10 + 2; } }
      else if (sub === 2) { if (w.echoes[k] && w.echoes[k].idx >= w.echoes[k].inputs.length) phase = k * 10 + 3; }
      else if (sub === 3) { /* 右行，在尖刺前起跳 */
        i.r = true;
        if (p.onGround && x >= st.p * 48 + 30 && x <= st.p * 48 + 78) { jumpT = 42; phase = k * 10 + 7; }
      }
      else if (sub === 7) {
        if (k < 2) { phase = (k + 1) * 10; }
        else { phase = 30; } /* 第三段落地 → 途中尖刺 → 弹簧 */
      }
    } else if (phase === 30) { /* 途中尖刺 (33,34) */
      i.r = true;
      if (p.onGround && x >= 1490 && x <= 1560) { jumpT = 42; phase = 32; }
    } else if (phase === 32) { /* 走向弹簧（右行）→ 弹簧弹射检测（vy=-950 区别于跳跃 vy=-640） */
      i.r = true;
      if (!p.onGround && p.vy < -800) phase = 33;
    } else if (phase === 33) { /* 弹射后左漂上高台 */
      i.l = true;
      if (p.onGround && Math.abs(y - 315) < 14) { phase = 34; }
    } else if (phase === 34) { /* 高台回程：跳过 (34,35) */
      i.l = true;
      if (p.onGround && x >= 1740 && x <= 1830) { jumpT = 42; phase = 35; }
    } else if (phase === 35) { /* 走回压力板 D（col30） */
      const tx = 30 * 48 + 24;
      if (x < tx - 6) i.r = true; else if (x > tx + 6) i.l = true;
      else if (p.onGround) { phase = 36; stand = 0; }
    } else if (phase === 36) {
      stand++;
      if (stand === 70) { w.spawnEcho(); phase = 37; }
    } else if (phase === 37) { /* 等 echo4 落板 → 出口门常开 */
      if (w.echoes[3] && w.echoes[3].idx >= w.echoes[3].inputs.length) phase = 38;
    } else if (phase === 38) { /* 跳过 (26,27) */
      i.l = true;
      if (p.onGround && x >= 1360 && x <= 1440) { jumpT = 42; phase = 39; }
    } else if (phase === 39) { /* 跳过 (18,19) */
      i.l = true;
      if (p.onGround && x >= 975 && x <= 1060) { jumpT = 42; phase = 50; }
    } else if (phase === 50) { /* 跳过 (10,11) */
      i.l = true;
      if (p.onGround && x >= 545 && x <= 640) { jumpT = 42; phase = 51; }
    } else if (phase === 51) { /* 穿出口门 → 出口 (6,6) */
      if (x > 340) i.l = true;
    }
    return i;
  }, 3200, 'L16 潮汐：去程连锁 + 回程高台逆行 → 通关');
}

/* L17：连击 —— 四段单板连锁（50×14）：踩板留回声守门 → 冲门跳刺 → 下一段 */
{
  let phase = 0, stand = 0, jumpT = 0;
  const pcols = [4, 15, 26, 37];
  const spcols = [13, 24, 35]; /* 前三段尖刺起点列 */
  runBot(16, function (w) {
    const p = w.player, x = p.x;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    if (phase < 40) {
      const k = Math.floor(phase / 10), sub = phase % 10;
      if (sub === 0) { /* 右行到压力板 */
        i.r = true;
        if (x >= pcols[k] * 48 + 13) { phase = k * 10 + 1; stand = 0; }
      } else if (sub === 1) { /* 站板留回声 */
        stand++;
        if (stand === 70) { w.spawnEcho(); phase = k * 10 + 2; }
      } else if (sub === 2) { /* 等回声落板（门常开） */
        if (w.echoes[k] && w.echoes[k].idx >= w.echoes[k].inputs.length) phase = k * 10 + 3;
      } else if (sub === 3) { /* 冲门 + 跳跃窗口 */
        i.r = true;
        if (k < 3) {
          const sp = spcols[k];
          if (p.onGround && x >= (sp - 2) * 48 + 16 && x <= (sp - 1) * 48) { jumpT = 42; phase = k * 10 + 4; }
        } else {
          if (x >= 2260) phase = 40;
        }
      } else if (sub === 4) { /* 落地后走向下一块板 */
        const tx = pcols[k + 1] * 48 + 24;
        if (x < tx - 6) i.r = true; else if (x > tx + 6) i.l = true;
        else if (p.onGround) { phase = (k + 1) * 10; stand = 0; }
      }
    } else { /* 出口 (47,11) */
      const tx = 47 * 48 + 24;
      if (x < tx - 6) i.r = true; else if (x > tx + 6) i.l = true;
    }
    return i;
  }, 2400, 'L17 连击：四段单板连锁 → 通关');
}

/* L18：终极 —— 三幕纵贯（50×14）：两段连锁 → 弹射中层 → 高台冲刺 */
{
  let phase = 0, stand = 0, jumpT = 0, air = false;
  runBot(17, function (w) {
    const p = w.player, x = p.x, y = p.y;
    const i = { l: false, r: false, j: false };
    if (jumpT > 0) { i.j = true; jumpT--; }
    switch (phase) {
      /* —— 第一幕：两段连锁 —— */
      case 0: i.r = true; if (x >= 205) { phase = 1; stand = 0; } break;
      case 1: stand++; if (stand === 70) { w.spawnEcho(); phase = 2; stand = 0; } break;
      case 2: stand++; if (stand > 45) phase = 3; break;
      case 3:
        i.r = true;
        if (p.onGround && x >= 212 && x <= 232) { jumpT = 42; phase = 4; }
        break;
      case 4: /* 落穿 G1（9） → 跳 (10,11) 落 P2 */
        i.r = true;
        if (p.onGround && x >= 438 && x <= 468) { jumpT = 42; phase = 5; }
        break;
      case 5: /* 飞跃 (10,11) 落 P2（空中守卫，落地左移板心） */
        i.r = true;
        if (!p.onGround) air = true;
        if (air && p.onGround) {
          if (x > 655) i.l = true;
          else { phase = 6; stand = 0; }
        }
        break;
      case 6: stand++; if (stand === 70) { w.spawnEcho(); phase = 7; } break;
      case 7: /* 等 echo_2 落板（G2=B 开） */
        if (w.echoes[1] && w.echoes[1].idx >= w.echoes[1].inputs.length) phase = 8;
        break;
      case 8: /* 跳 (15,16) 穿 G2（18） */
        i.r = true;
        if (p.onGround && x >= 678 && x <= 708) { jumpT = 42; phase = 9; }
        break;
      case 9: /* 落 G2 门内 → 跳 (19,20) 落 J1 弹簧 */
        i.r = true;
        if (p.onGround && x >= 870 && x <= 900) { jumpT = 42; phase = 10; }
        break;
      /* —— 第二幕：J1 弹射 → 中层 → P3 → G3 → J2 弹射 → 高台 —— */
      case 10:
        i.r = true;
        if (p.onGround && Math.abs(y - 363) < 14) { phase = 11; stand = 0; }
        break;
      case 11: /* 中层走到 P3（28） */
        i.r = true;
        if (x >= 1360) { phase = 12; stand = 0; }
        break;
      case 12: stand++; if (stand === 70) { w.spawnEcho(); phase = 13; } break;
      case 13: /* 等回声 → 穿 G3（30）→ 踩 J2 弹射上高台 */
        if (w.echoes[2] && w.echoes[2].idx >= w.echoes[2].inputs.length) phase = 14;
        break;
      case 14:
        i.r = true;
        if (p.onGround && Math.abs(y - 171) < 14) { phase = 15; stand = 0; }
        break;
      /* —— 第三幕：高台 P4 → G4 → 冲刺 —— */
      case 15: /* 高台走到 P4（38） */
        i.r = true;
        if (x >= 1840) { phase = 16; stand = 0; }
        break;
      case 16: stand++; if (stand === 70) { w.spawnEcho(); phase = 17; } break;
      case 17: /* 等 echo_4 → 穿 G4（40）→ 冲刺起跳 */
        if (w.echoes[3] && w.echoes[3].idx >= w.echoes[3].inputs.length) phase = 18;
        break;
      case 18: /* 走上终局压力板 E（41）并站定 */
        i.r = true;
        if (p.onGround && x >= 1978) { phase = 20; stand = 0; }
        break;
      case 20: /* 站定 → 终焉之门（B+C+D+E）开启 */
        stand++;
        if (stand > 30 && w.gates[4].open > 0.95) phase = 21;
        break;
      case 21: /* 全速冲过开启的终焉之门 → 出口 */
        if (x < 2278) i.r = true; else if (x > 2282) i.l = true;
        break;
    }
    return i;
  }, 3600, 'L18 终极：三幕纵贯 + 终焉冲刺 → 通关');
}

/* ================= 5. 物理量纲 ================= */
section('物理量纲');
{
  /* 满跳 vs 短跳：可变跳跃高度 */
  const wFull = new EW.Core.World(1);
  let minFull = wFull.player.y, base = wFull.player.y;
  for (let t = 0; t < 90; t++) {
    wFull.tick({ l: false, r: false, j: true });
    minFull = Math.min(minFull, wFull.player.y);
  }
  const wShort = new EW.Core.World(1);
  let minShort = wShort.player.y;
  for (let t = 0; t < 90; t++) {
    wShort.tick({ l: false, r: false, j: t < 5 });
    minShort = Math.min(minShort, wShort.player.y);
  }
  const riseFull = base - minFull, riseShort = base - minShort;
  ok(riseFull > 105 && riseFull < 122, '满跳高度 ≈ 114px（实测 ' + riseFull.toFixed(1) + '）');
  ok(riseShort < riseFull - 25, '短跳明显更低（' + riseShort.toFixed(1) + ' < ' + riseFull.toFixed(1) + '）');
}

console.log('\n———————————————');
console.log('通过 ' + pass + ' / 失败 ' + fail);
process.exitCode = fail ? 1 : 0;
