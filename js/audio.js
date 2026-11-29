/* 回声行者 Echo Walker — WebAudio 程序化合成音效（无任何音频文件） */
(function () {
  'use strict';
  var EW = window.EW = window.EW || {};

  var ctx = null, master = null, muted = false;

  function ensure() {
    if (ctx) return true;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
    } catch (e) { return false; }
    return true;
  }

  function unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume();
    startMusic();
  }

  function setMuted(m) {
    muted = m;
    try { if (master) master.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.05); } catch (e) {}
  }

  function osc(type, freq, t0, dur, vol, freqEnd, dest) {
    if (!ctx) return;
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest || master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  function noise(t0, dur, vol, filterFreq, filterEnd) {
    if (!ctx) return;
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    var src = ctx.createBufferSource(); src.buffer = buf;
    var f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(filterFreq, t0);
    if (filterEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, filterEnd), t0 + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  var PENTA = [523.25, 587.33, 698.46, 783.99, 880.00, 1046.5, 1174.7, 1396.9];

  var SFX = {
    jump: function () { if (!ctx) return; var t = ctx.currentTime; osc('square', 340, t, 0.12, 0.06, 620); },
    land: function (v) { if (!ctx) return; var t = ctx.currentTime; noise(t, 0.09, Math.min(0.12, v / 9000), 900, 120); },
    pad: function () { if (!ctx) return; var t = ctx.currentTime; osc('sine', 200, t, 0.28, 0.14, 900); osc('triangle', 400, t + 0.02, 0.22, 0.08, 1400); },
    echo: function () {
      if (!ctx) return; var t = ctx.currentTime;
      [660, 880, 1320, 1760].forEach(function (f, i) { osc('sine', f, t + i * 0.05, 0.5, 0.07, f * 1.02); });
      noise(t, 0.5, 0.03, 6000, 800);
    },
    echoFail: function () { if (!ctx) return; var t = ctx.currentTime; osc('sawtooth', 180, t, 0.18, 0.06, 90); },
    echoDie: function () { if (!ctx) return; var t = ctx.currentTime; noise(t, 0.35, 0.08, 2500, 200); osc('sine', 500, t, 0.3, 0.05, 120); },
    plateOn: function () { if (!ctx) return; var t = ctx.currentTime; osc('triangle', 740, t, 0.09, 0.09, 740); osc('triangle', 1110, t + 0.05, 0.12, 0.06, 1110); },
    plateOff: function () { if (!ctx) return; var t = ctx.currentTime; osc('triangle', 500, t, 0.1, 0.06, 400); },
    gateOpen: function () { if (!ctx) return; var t = ctx.currentTime; osc('sawtooth', 90, t, 0.35, 0.07, 380); osc('sine', 1200, t + 0.05, 0.25, 0.04, 1800); },
    gateClose: function () { if (!ctx) return; var t = ctx.currentTime; osc('sawtooth', 380, t, 0.2, 0.07, 90); noise(t, 0.12, 0.05, 1500, 300); },
    death: function () {
      if (!ctx) return; var t = ctx.currentTime;
      noise(t, 0.5, 0.15, 3000, 100);
      osc('sawtooth', 300, t, 0.45, 0.1, 40);
    },
    orb: function (n) { if (!ctx) return; var t = ctx.currentTime; var f = PENTA[(n || 0) % PENTA.length]; osc('sine', f, t, 0.35, 0.1, f); osc('sine', f * 2, t + 0.03, 0.25, 0.04, f * 2); },
    dash: function () { if (!ctx) return; var t = ctx.currentTime; noise(t, 0.15, 0.05, 4000, 800); },
    clear: function () {
      if (!ctx) return; var t = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        osc('triangle', f, t + i * 0.11, 0.5, 0.09, f);
        osc('sine', f / 2, t + i * 0.11, 0.5, 0.05, f / 2);
      });
    },
    win: function () {
      if (!ctx) return; var t = ctx.currentTime;
      [392, 523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
        osc('triangle', f, t + i * 0.13, 0.8, 0.09, f);
        osc('sine', f * 1.5, t + i * 0.13 + 0.05, 0.6, 0.04, f * 1.5);
      });
    }
  };

  /* ================= 背景音乐 =================
   * 柔和琶音 + 低音 + 延迟混响（程序化环境乐，安静不干扰思考）
   * 四小节循环：Am → F → C → G，约 21 秒一轮回，每次琶音有细微随机变化
   */
  var music = { started: false, next: 0, beat: 0, bus: null };
  var BEAT = 0.66; /* 约 91 BPM，舒缓 */
  var CHORDS = [
    { root: 110.00, tones: [220.00, 261.63, 329.63, 440.00] }, /* Am */
    { root: 87.31, tones: [174.61, 220.00, 261.63, 349.23] },  /* F  */
    { root: 130.81, tones: [261.63, 329.63, 392.00, 523.25] }, /* C  */
    { root: 98.00, tones: [196.00, 246.94, 293.66, 392.00] }   /* G  */
  ];
  var ARP = [0, 2, 1, 3, 2, 0, 1, 2];

  function startMusic() {
    if (!ctx || music.started) return;
    music.started = true;
    try {
      /* 延迟总线：营造空间感 */
      var delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.42;
      var fb = ctx.createGain(); fb.gain.value = 0.34;
      delay.connect(fb); fb.connect(delay);
      var wet = ctx.createGain(); wet.gain.value = 0.4;
      delay.connect(wet); wet.connect(master);
      var bus = ctx.createGain(); bus.gain.value = 0.6;
      bus.connect(master); bus.connect(delay);
      music.bus = bus;
      music.next = ctx.currentTime + 0.2;
      scheduleMusic();
    } catch (e) { music.started = false; }
  }

  function scheduleMusic() {
    if (!ctx || !music.started) return;
    while (music.next < ctx.currentTime + 1.6) {
      playMusicBeat(music.next, music.beat);
      music.next += BEAT;
      music.beat++;
    }
    setTimeout(scheduleMusic, 500);
  }

  function playMusicBeat(t, beat) {
    var bar = Math.floor(beat / 8) % 4;
    var ch = CHORDS[bar];
    /* 低音：每小节第一拍，柔和正弦 */
    if (beat % 8 === 0) {
      osc('sine', ch.root, t, BEAT * 7.6, 0.055, ch.root, music.bus);
    }
    /* 琶音：每拍一音（三角波软拨弦），力度与八度轻微随机 */
    var deg = ARP[beat % 8];
    var f = ch.tones[deg] * (Math.random() < 0.2 ? 2 : 1);
    var v = 0.026 + Math.random() * 0.013;
    var t0 = t + (Math.random() - 0.5) * 0.022;
    osc('triangle', f, t0, 1.0, v, f * 0.997, music.bus);
    /* 偶发高音闪烁 */
    if (Math.random() < 0.15) {
      osc('sine', ch.tones[3] * 2, t0 + BEAT * 0.5, 1.6, 0.018, ch.tones[3] * 2, music.bus);
    }
  }

  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  EW.Audio = {
    unlock: unlock,
    sfx: SFX,
    toggleMute: function () {
      muted = !muted;
      setMuted(muted);
      store('ew_muted', muted ? '1' : '0');
      return muted;
    },
    isMuted: function () { return muted; },
    init: function () {
      muted = load('ew_muted') === '1';
      ensure();
      setMuted(muted);
    }
  };
})();
