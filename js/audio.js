/* StarPop Match-3 - Procedural Web Audio Sound Engine (window.Match3Audio) */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'starpop_match3_muted';

  // C major pentatonic scale spanning C5..C7 for joyful ascending combo chimes
  var PENTATONIC_HZ = [
    523.25, // C5
    587.33, // D5
    659.25, // E5
    783.99, // G5
    880.00, // A5
    1046.50, // C6
    1174.66, // D6
    1318.51, // E6
    1567.98, // G6
    1760.00, // A6
    2093.00  // C7
  ];

  function safeReadMuted() {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(STORAGE_KEY) === '1';
      }
    } catch (_) {
      // ignore storage restrictions
    }
    return false;
  }

  function safeWriteMuted(muted) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, muted ? '1' : '0');
      }
    } catch (_) {
      // ignore storage restrictions
    }
  }

  function AudioEngine() {
    this._ctx = null;
    this._master = null;
    this._compressor = null;
    this._noiseBuffer = null;
    this._muted = safeReadMuted();
    this._unlockBound = false;
    this._setupAutoUnlock();
  }

  AudioEngine.prototype._setupAutoUnlock = function () {
    if (this._unlockBound || typeof document === 'undefined') return;
    this._unlockBound = true;
    var self = this;
    var onGesture = function () {
      self.unlock();
      document.removeEventListener('pointerdown', onGesture, true);
      document.removeEventListener('touchstart', onGesture, true);
      document.removeEventListener('keydown', onGesture, true);
    };
    document.addEventListener('pointerdown', onGesture, true);
    document.addEventListener('touchstart', onGesture, true);
    document.addEventListener('keydown', onGesture, true);
  };

  AudioEngine.prototype.init = function () {
    if (this._ctx) return this._ctx;
    var AudioCtx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return null;
    try {
      var ctx = new AudioCtx();
      var compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-16, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(4, ctx.currentTime);
      compressor.attack.setValueAtTime(0.005, ctx.currentTime);
      compressor.release.setValueAtTime(0.12, ctx.currentTime);

      var master = ctx.createGain();
      master.gain.setValueAtTime(this._muted ? 0 : 0.65, ctx.currentTime);

      master.connect(compressor);
      compressor.connect(ctx.destination);

      this._ctx = ctx;
      this._master = master;
      this._compressor = compressor;
      return ctx;
    } catch (_) {
      return null;
    }
  };

  AudioEngine.prototype.unlock = function () {
    var ctx = this.init();
    if (!ctx) return;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        ctx.resume();
      } catch (_) {
        // ignore resume promise errors
      }
    }
  };

  AudioEngine.prototype.isMuted = function () {
    return !!this._muted;
  };

  AudioEngine.prototype.setMuted = function (bool) {
    this._muted = !!bool;
    safeWriteMuted(this._muted);
    if (this._ctx && this._master) {
      var now = this._ctx.currentTime;
      this._master.gain.cancelScheduledValues(now);
      this._master.gain.setTargetAtTime(this._muted ? 0 : 0.65, now, 0.015);
    }
  };

  AudioEngine.prototype._ready = function () {
    if (this._muted) return null;
    var ctx = this.init();
    if (!ctx) return null;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try { ctx.resume(); } catch (_) {}
    }
    return ctx;
  };

  AudioEngine.prototype._getNoiseBuffer = function (ctx) {
    if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
      return this._noiseBuffer;
    }
    var length = Math.floor(ctx.sampleRate * 0.5);
    var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buffer;
    return buffer;
  };

  AudioEngine.prototype._tone = function (opts) {
    var ctx = this._ready();
    if (!ctx) return;
    var start = ctx.currentTime + (opts.delay || 0);
    var dur = opts.duration || 0.12;
    var attack = opts.attack != null ? opts.attack : 0.008;
    var peak = opts.gain != null ? opts.gain : 0.22;

    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.freq || 440, start);
    if (opts.freqEnd != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), start + dur);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    if (opts.filterFreq) {
      var filter = ctx.createBiquadFilter();
      filter.type = opts.filterType || 'lowpass';
      filter.frequency.setValueAtTime(opts.filterFreq, start);
      if (opts.filterEnd != null) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.filterEnd), start + dur);
      }
      if (opts.Q) filter.Q.setValueAtTime(opts.Q, start);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(this._master);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  };

  AudioEngine.prototype._noise = function (opts) {
    var ctx = this._ready();
    if (!ctx) return;
    var start = ctx.currentTime + (opts.delay || 0);
    var dur = opts.duration || 0.15;
    var peak = opts.gain != null ? opts.gain : 0.16;

    var src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer(ctx);

    var filter = ctx.createBiquadFilter();
    filter.type = opts.filterType || 'bandpass';
    filter.frequency.setValueAtTime(opts.filterFreq || 1200, start);
    if (opts.filterEnd != null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, opts.filterEnd), start + dur);
    }
    if (opts.Q != null) filter.Q.setValueAtTime(opts.Q, start);

    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + (opts.attack || 0.005));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this._master);
    src.start(start);
    src.stop(start + dur + 0.02);
  };

  AudioEngine.prototype.playClick = function () {
    this._tone({ type: 'sine', freq: 760, freqEnd: 520, duration: 0.055, attack: 0.003, gain: 0.16 });
  };

  AudioEngine.prototype.playSelect = function () {
    this._tone({ type: 'sine', freq: 660, freqEnd: 740, duration: 0.085, attack: 0.005, gain: 0.18 });
    this._tone({ type: 'triangle', freq: 1320, freqEnd: 1480, duration: 0.07, attack: 0.005, gain: 0.07, delay: 0.01 });
  };

  AudioEngine.prototype.playSwap = function () {
    this._tone({ type: 'triangle', freq: 340, freqEnd: 540, duration: 0.09, attack: 0.008, gain: 0.15 });
    this._noise({ filterType: 'bandpass', filterFreq: 1400, filterEnd: 2200, Q: 2.2, duration: 0.075, gain: 0.05 });
  };

  AudioEngine.prototype.playInvalid = function () {
    this._tone({ type: 'triangle', freq: 240, freqEnd: 175, duration: 0.09, attack: 0.005, gain: 0.18 });
    this._tone({ type: 'triangle', freq: 195, freqEnd: 135, duration: 0.11, attack: 0.005, gain: 0.16, delay: 0.075 });
  };

  AudioEngine.prototype.playMatch = function (combo) {
    var c = Math.max(1, Math.floor(combo || 1));
    var idx = Math.min(c - 1, PENTATONIC_HZ.length - 1);
    var base = PENTATONIC_HZ[idx];
    // Warm crystalline bell + soft fifth/octave sparkle
    this._tone({ type: 'sine', freq: base, duration: 0.24, attack: 0.006, gain: 0.24 });
    this._tone({ type: 'triangle', freq: base * 1.5, duration: 0.18, attack: 0.008, gain: 0.09, delay: 0.025 });
    this._tone({ type: 'sine', freq: base * 2, duration: 0.22, attack: 0.006, gain: 0.08, delay: 0.045 });
    if (c >= 3) {
      var top = PENTATONIC_HZ[Math.min(idx + 2, PENTATONIC_HZ.length - 1)];
      this._tone({ type: 'sine', freq: top, duration: 0.26, attack: 0.005, gain: 0.12, delay: 0.07 });
    }
  };

  AudioEngine.prototype.playSpecialSpawn = function () {
    var notes = [783.99, 1046.50, 1318.51, 1567.98];
    for (var i = 0; i < notes.length; i++) {
      this._tone({
        type: i === notes.length - 1 ? 'sine' : 'triangle',
        freq: notes[i],
        duration: 0.22,
        attack: 0.005,
        gain: 0.14,
        delay: i * 0.038
      });
    }
  };

  AudioEngine.prototype.playLaser = function () {
    this._tone({
      type: 'sawtooth',
      freq: 1480,
      freqEnd: 320,
      duration: 0.24,
      attack: 0.008,
      gain: 0.14,
      filterType: 'bandpass',
      filterFreq: 2200,
      filterEnd: 600,
      Q: 2.5
    });
    this._tone({
      type: 'sine',
      freq: 1760,
      freqEnd: 880,
      duration: 0.20,
      attack: 0.005,
      gain: 0.12,
      delay: 0.015
    });
  };

  AudioEngine.prototype.playBomb = function () {
    this._tone({ type: 'sine', freq: 155, freqEnd: 36, duration: 0.34, attack: 0.006, gain: 0.36 });
    this._tone({ type: 'triangle', freq: 240, freqEnd: 55, duration: 0.22, attack: 0.005, gain: 0.18 });
    this._noise({
      filterType: 'lowpass',
      filterFreq: 1100,
      filterEnd: 160,
      Q: 0.9,
      duration: 0.32,
      attack: 0.004,
      gain: 0.24
    });
  };

  AudioEngine.prototype.playRainbow = function () {
    var notes = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98, 2093.00];
    for (var i = 0; i < notes.length; i++) {
      this._tone({
        type: 'sine',
        freq: notes[i],
        duration: 0.32,
        attack: 0.006,
        gain: 0.14,
        delay: i * 0.042
      });
      this._tone({
        type: 'triangle',
        freq: notes[i] * 1.5,
        duration: 0.20,
        attack: 0.006,
        gain: 0.05,
        delay: i * 0.042 + 0.015
      });
    }
  };

  AudioEngine.prototype.playIceCrack = function () {
    this._noise({
      filterType: 'highpass',
      filterFreq: 2600,
      filterEnd: 4200,
      Q: 1.5,
      duration: 0.09,
      attack: 0.002,
      gain: 0.16
    });
    this._tone({ type: 'sine', freq: 2650, freqEnd: 1950, duration: 0.08, attack: 0.002, gain: 0.10 });
    this._tone({ type: 'sine', freq: 3420, freqEnd: 2480, duration: 0.07, attack: 0.002, gain: 0.08, delay: 0.025 });
  };

  AudioEngine.prototype.playShuffle = function () {
    var notes = [440, 587.33, 523.25, 659.25, 783.99];
    for (var i = 0; i < notes.length; i++) {
      this._tone({
        type: 'triangle',
        freq: notes[i],
        duration: 0.11,
        attack: 0.005,
        gain: 0.13,
        delay: i * 0.045
      });
    }
  };

  AudioEngine.prototype.playWin = function () {
    var melody = [
      { f: 523.25, d: 0.00, dur: 0.24, g: 0.20 },
      { f: 659.25, d: 0.09, dur: 0.24, g: 0.20 },
      { f: 783.99, d: 0.18, dur: 0.26, g: 0.22 },
      { f: 1046.50, d: 0.28, dur: 0.55, g: 0.26 },
      { f: 1318.51, d: 0.34, dur: 0.55, g: 0.16 },
      { f: 1567.98, d: 0.40, dur: 0.62, g: 0.14 }
    ];
    for (var i = 0; i < melody.length; i++) {
      var n = melody[i];
      this._tone({ type: 'sine', freq: n.f, duration: n.dur, attack: 0.008, gain: n.g, delay: n.d });
      this._tone({ type: 'triangle', freq: n.f * 2, duration: n.dur * 0.65, attack: 0.008, gain: n.g * 0.25, delay: n.d + 0.01 });
    }
  };

  AudioEngine.prototype.playLose = function () {
    var melody = [
      { f: 440.00, d: 0.00, dur: 0.24 },
      { f: 392.00, d: 0.18, dur: 0.24 },
      { f: 329.63, d: 0.36, dur: 0.28 },
      { f: 261.63, d: 0.54, dur: 0.50 }
    ];
    for (var i = 0; i < melody.length; i++) {
      this._tone({
        type: 'triangle',
        freq: melody[i].f,
        freqEnd: melody[i].f * 0.985,
        duration: melody[i].dur,
        attack: 0.01,
        gain: 0.17,
        delay: melody[i].d
      });
    }
  };

  var instance = new AudioEngine();
  instance.AudioEngine = AudioEngine;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = instance;
  }
  if (root) {
    root.Match3Audio = instance;
  }
})(typeof window !== 'undefined' ? window : globalThis);
