'use strict';
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

/**
 * 碎片时间侦测器。发出 'gap' / 'suspend' / 'resume' 事件：
 *   idle   ：用户停下手（键鼠静止超过 idleSeconds，但还没到“离开”）
 *   back   ：离开电脑一段时间后回来 / 解锁 / 从睡眠唤醒
 *   switch ：在一个应用里专注了一段时间后切换到另一个应用（任务边界）
 *   boot   ：开机自启后不久
 *
 * 电脑休眠/睡眠（suspend）时彻底暂停全部后台计时（轮询、发呆、专注、延迟队列及前台监控进程），
 * 唤醒（resume）时重置专注与发呆计时，避免把休眠时长误算作专注或离开时间。
 */
class GapWatcher extends EventEmitter {
  constructor({ powerMonitor, getSettings, log }) {
    super();
    this.pm = powerMonitor;
    this.getSettings = getSettings;
    this.log = log || (() => {});
    this.fg = { proc: 'unknown', pid: 0, fullscreen: false };
    this.session = { proc: null, start: Date.now() };
    this.idleState = 'active';
    this.awayStarted = 0;
    this.timers = [];
    this.child = null;
    this.idleTimer = null;
    this.stopped = false;
    this.suspended = false;
    this.suspendedAt = 0;
    this.locked = false;
    this.lastBackEmitAt = 0;
    this._bound = null;
  }

  start() {
    this.stopped = false;
    this.startMonitor();
    this.startIdleTimer();
    this._bound = {
      suspend: () => this.onSuspend(),
      resume: () => this.onResume(),
      lock: () => this.onLock(),
      unlock: () => this.onUnlock(),
    };
    this.pm.on('suspend', this._bound.suspend);
    this.pm.on('resume', this._bound.resume);
    this.pm.on('lock-screen', this._bound.lock);
    this.pm.on('unlock-screen', this._bound.unlock);
  }

  stop() {
    this.stopped = true;
    this.clearIdleTimer();
    this.clearTimers();
    this.stopMonitor();
    if (this._bound && this.pm && typeof this.pm.removeListener === 'function') {
      this.pm.removeListener('suspend', this._bound.suspend);
      this.pm.removeListener('resume', this._bound.resume);
      this.pm.removeListener('lock-screen', this._bound.lock);
      this.pm.removeListener('unlock-screen', this._bound.unlock);
      this._bound = null;
    }
  }

  startIdleTimer() {
    this.clearIdleTimer();
    this.idleTimer = setInterval(() => this.pollIdle(), 2000);
  }

  clearIdleTimer() {
    if (this.idleTimer) { clearInterval(this.idleTimer); this.idleTimer = null; }
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  later(ms, fn) {
    if (this.stopped || this.suspended) return;
    const t = setTimeout(() => {
      this.timers = this.timers.filter((x) => x !== t);
      if (!this.stopped && !this.suspended) fn();
    }, ms);
    this.timers.push(t);
  }

  context() {
    return { ...this.fg, idleSeconds: this.pm.getSystemIdleTime() };
  }

  emitGap(trigger, detail = {}) {
    if (this.stopped || this.suspended || this.locked) return;
    if (trigger === 'back') {
      const now = Date.now();
      if (now - this.lastBackEmitAt < 15000) return; // 防止 resume + unlock + pollIdle 连续重复触发
      this.lastBackEmitAt = now;
    }
    const s = this.getSettings();
    if (trigger !== 'manual' && s.triggers && s.triggers[trigger] === false) return;
    this.emit('gap', { trigger, detail, ctx: this.context() });
  }

  // ---------- 休眠 / 睡眠 / 锁屏电源状态 ----------
  onSuspend() {
    if (this.stopped || this.suspended) return;
    this.suspended = true;
    this.suspendedAt = Date.now();
    this.clearIdleTimer();
    this.clearTimers();
    this.stopMonitor();
    this.log('power suspend: paused all background timers');
    this.emit('suspend', { at: this.suspendedAt });
  }

  onResume() {
    if (this.stopped) return;
    const now = Date.now();
    const sleepMs = this.suspendedAt ? Math.max(0, now - this.suspendedAt) : 0;
    const suspendedAt = this.suspendedAt;
    this.suspended = false;
    this.suspendedAt = 0;
    // 重置专注与发呆基准，休眠时长不计入专注或发呆
    this.idleState = 'active';
    this.awayStarted = 0;
    this.session = { proc: this.fg.proc === 'unknown' ? null : this.fg.proc, start: now };
    this.startMonitor();
    this.startIdleTimer();
    this.log('power resume', { sleepSec: Math.round(sleepMs / 1000) });
    this.emit('resume', { sleepMs, suspendedAt, resumedAt: now });
    // 唤醒后等待用户真正开始操作，且未处于锁屏状态，再温和发出一次 back
    if (!this.locked) {
      this.later(10000, () => {
        if (!this.locked && this.pm.getSystemIdleTime() < 15) {
          this.emitGap('back', { reason: 'resume' });
        }
      });
    }
  }

  onLock() {
    if (this.stopped) return;
    this.locked = true;
    this.idleState = 'away';
    this.awayStarted = Date.now();
    this.clearTimers();
  }

  onUnlock() {
    if (this.stopped) return;
    const awayMin = this.awayStarted ? Math.round((Date.now() - this.awayStarted) / 60000) : 0;
    this.locked = false;
    this.idleState = 'active';
    this.awayStarted = 0;
    this.session = { proc: this.fg.proc === 'unknown' ? null : this.fg.proc, start: Date.now() };
    if (!this.suspended) {
      this.later(5000, () => {
        if (!this.locked && !this.suspended) this.emitGap('back', { reason: 'unlock', awayMin });
      });
    }
  }

  // ---------- 前台应用 ----------
  startMonitor() {
    if (process.platform !== 'win32') return;
    if (this.stopped || this.suspended || this.child) return;
    const script = path.join(__dirname, 'fg-monitor.ps1').replace('app.asar', 'app.asar.unpacked');
    let child;
    try {
      child = spawn('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
        '-File', script, '-ParentPid', String(process.pid),
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      this.log('fg monitor spawn failed', e);
      return;
    }
    this.child = child;
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      if (this.suspended || this.stopped) return;
      try { this.onForeground(JSON.parse(line)); } catch { /* ignore */ }
    });
    child.stderr.on('data', (d) => this.log('fg-monitor:', String(d).trim()));
    child.on('exit', (code) => {
      if (this.child === child) this.child = null;
      this.log('fg monitor exited', code);
      if (!this.stopped && !this.suspended) this.later(10000, () => this.startMonitor());
    });
  }

  stopMonitor() {
    const child = this.child;
    this.child = null;
    if (child) try { child.kill(); } catch { /* ignore */ }
  }

  onForeground(info) {
    if (this.suspended || this.locked) return;
    const prev = this.fg;
    this.fg = { proc: info.proc || 'unknown', pid: info.pid || 0, fullscreen: !!info.fullscreen };
    if (this.fg.pid === process.pid) return;             // 自己的窗口
    if (prev.proc === this.fg.proc) return;              // 只是全屏状态变化
    if (!this.session.proc) { this.session = { proc: this.fg.proc, start: Date.now() }; return; }
    const target = this.fg.proc;
    // 停留 2.5 秒以上才算真正切换，过滤 Alt+Tab 一闪而过
    this.later(2500, () => {
      if (this.fg.proc !== target || target === this.session.proc) return;
      const focusedMin = (Date.now() - this.session.start) / 60000;
      const from = this.session.proc;
      this.session = { proc: target, start: Date.now() };
      const need = this.getSettings().switchFocusMinutes;
      if (focusedMin >= need && this.idleState === 'active') {
        this.emitGap('switch', { from, to: target, focusedMin: Math.round(focusedMin) });
      }
    });
  }

  // ---------- 键鼠静止 ----------
  pollIdle() {
    if (this.stopped || this.suspended || this.locked) return;
    const s = this.getSettings();
    const idle = this.pm.getSystemIdleTime();
    const prev = this.idleState;
    if (idle >= s.awaySeconds) {
      if (prev !== 'away') { this.idleState = 'away'; this.awayStarted = Date.now() - idle * 1000; }
    } else if (idle >= s.idleSeconds) {
      if (prev === 'active') {
        this.idleState = 'idle';
        this.emitGap('idle', { idle });
      }
    } else if (idle < 3) {
      if (prev === 'away') {
        const awayMin = Math.round((Date.now() - this.awayStarted) / 60000);
        this.idleState = 'active';
        this.session.start = Date.now();     // 回来后重新计算专注时长
        this.later(4000, () => {
          if (this.pm.getSystemIdleTime() < 10) this.emitGap('back', { awayMin });
        });
      } else {
        this.idleState = 'active';
      }
    }
  }
}

module.exports = { GapWatcher };
