'use strict';
/**
 * 液态粒子玻璃视觉引擎（Liquid Particle Glass Engine）
 * - 底层极光液态流体球 + 悬浮虹彩微粒子画布，支持鼠标柔性力场与柔光连线
 * - 鼠标跟随液态高光折射光斑（驱动 .panel / .hero 的 --mx, --my 镜面反射）
 * - 窗口隐藏或关闭特效时自动停止帧循环，后台 0% CPU 占用
 */
(function initLiquidEngine() {
  const canvas = document.getElementById('liquidBg');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  let w = 0, h = 0, dpr = 1;
  let raf = 0;
  let enabled = true;
  const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999, active: false };

  const LIGHT_BLOBS = [
    [99, 102, 241, 0.22],   // 靛蓝
    [14, 165, 233, 0.20],   // 冰青
    [168, 85, 247, 0.16],   // 鸢尾紫
    [56, 189, 248, 0.18],   // 天青
    [244, 114, 182, 0.12],  // 柔粉
  ];
  const DARK_BLOBS = [
    [99, 102, 241, 0.30],   // 极光靛
    [14, 165, 233, 0.25],   // 极光青
    [139, 92, 246, 0.24],   // 极光紫
    [16, 185, 129, 0.15],   // 翡翠微光
    [236, 72, 153, 0.14],   // 玫紫微光
  ];

  const blobs = Array.from({ length: 5 }, (_, i) => ({
    i,
    phase: i * 1.35 + 0.4,
    speed: 0.00024 + i * 0.00005,
    rx: 0.24 + (i % 3) * 0.09,
    ry: 0.22 + ((i + 1) % 3) * 0.08,
    cx: 0.2 + (i * 0.16) % 0.72,
    cy: 0.18 + ((i * 0.27) % 0.68),
    r: 230 + (i % 3) * 75,
  }));

  const particles = Array.from({ length: 44 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    vx: (Math.random() - 0.5) * 0.28,
    vy: (Math.random() - 0.5) * 0.24 - 0.06,
    r: 1.6 + Math.random() * 2.8,
    alpha: 0.28 + Math.random() * 0.42,
    hue: [232, 198, 265, 174][i % 4],
  }));

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of particles) {
      if (p.x <= 1 && p.y <= 1) { p.x *= w; p.y *= h; }
    }
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });

  // 鼠标位置 + 液态玻璃卡片高光折射追踪
  let lastCard = null;
  window.addEventListener('pointermove', (e) => {
    mouse.tx = e.clientX;
    mouse.ty = e.clientY;
    mouse.active = true;
    if (!enabled) return;
    const target = e.target && e.target.closest ? e.target.closest('.panel, .hero') : null;
    if (lastCard && lastCard !== target) lastCard.style.removeProperty('--sheen');
    lastCard = target;
    if (target) {
      const rect = target.getBoundingClientRect();
      target.style.setProperty('--mx', `${Math.round(e.clientX - rect.left)}px`);
      target.style.setProperty('--my', `${Math.round(e.clientY - rect.top)}px`);
      target.style.setProperty('--sheen', '1');
    }
  }, { passive: true });

  window.addEventListener('pointerleave', () => {
    mouse.active = false;
    if (lastCard) { lastCard.style.removeProperty('--sheen'); lastCard = null; }
  }, { passive: true });

  function draw(t) {
    if (!enabled || document.hidden) { raf = 0; return; }
    ctx.clearRect(0, 0, w, h);
    const dark = document.documentElement.dataset.theme === 'dark';
    const pal = dark ? DARK_BLOBS : LIGHT_BLOBS;

    // 鼠标平滑阻尼
    if (mouse.active) {
      if (mouse.x < -1000) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
      mouse.x += (mouse.tx - mouse.x) * 0.08;
      mouse.y += (mouse.ty - mouse.y) * 0.08;
    }

    // 1. 极光液态流体球
    ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
    for (const b of blobs) {
      let x = (b.cx + Math.sin(t * b.speed + b.phase) * b.rx) * w;
      let y = (b.cy + Math.cos(t * b.speed * 0.85 + b.phase * 1.3) * b.ry) * h;
      if (mouse.active) {
        x += (mouse.x - x) * 0.05;
        y += (mouse.y - y) * 0.05;
      }
      const [r, g, bl, a] = pal[b.i];
      const grad = ctx.createRadialGradient(x, y, 0, x, y, b.r);
      grad.addColorStop(0, `rgba(${r},${g},${bl},${a})`);
      grad.addColorStop(0.55, `rgba(${r},${g},${bl},${a * 0.42})`);
      grad.addColorStop(1, `rgba(${r},${g},${bl},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. 液态悬浮微粒子 + 鼠标柔光力场连线
    ctx.globalCompositeOperation = 'source-over';
    const maxDist = 115;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      if (p.x < -12) p.x = w + 12;
      if (p.x > w + 12) p.x = -12;
      if (p.y < -12) p.y = h + 12;
      if (p.y > h + 12) p.y = -12;

      if (mouse.active) {
        const dx = p.x - mouse.x, dy = p.y - mouse.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 140 * 140 && d2 > 1) {
          const d = Math.sqrt(d2);
          const f = (1 - d / 140) * 0.35;
          p.x += (dx / d) * f * 2.2;
          p.y += (dy / d) * f * 2.2;
        }
      }

      // 粒子柔光液滴
      const sat = dark ? '88%' : '76%';
      const lit = dark ? '74%' : '58%';
      const al = dark ? p.alpha * 0.72 : p.alpha * 0.55;
      const g2 = ctx.createRadialGradient(p.x - p.r * 0.3, p.y - p.r * 0.3, 0, p.x, p.y, p.r * 2.4);
      g2.addColorStop(0, `hsla(${p.hue}, 100%, 96%, ${Math.min(1, al * 1.4)})`);
      g2.addColorStop(0.45, `hsla(${p.hue}, ${sat}, ${lit}, ${al})`);
      g2.addColorStop(1, `hsla(${p.hue}, ${sat}, ${lit}, 0)`);
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 2.4, 0, Math.PI * 2);
      ctx.fill();

      // 邻近粒子极细微光丝线
      for (let j = i + 1; j < particles.length; j++) {
        const q = particles[j];
        const dx = p.x - q.x, dy = p.y - q.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < maxDist * maxDist) {
          const k = 1 - Math.sqrt(d2) / maxDist;
          ctx.strokeStyle = dark
            ? `rgba(148, 163, 255, ${k * 0.16})`
            : `rgba(99, 102, 241, ${k * 0.12})`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.stroke();
        }
      }
    }

    raf = requestAnimationFrame(draw);
  }

  function kick() {
    if (enabled && !document.hidden && !raf) raf = requestAnimationFrame(draw);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; }
    else kick();
  });

  window.setLiquidFx = (on) => {
    enabled = on !== false;
    document.documentElement.dataset.glass = enabled ? 'on' : 'off';
    canvas.hidden = !enabled;
    if (!enabled) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      ctx.clearRect(0, 0, w, h);
    } else {
      kick();
    }
  };

  window.setLiquidFx(true);
  // 首帧立即绘制，保证截图模式下也能看到液态粒子玻璃质感
  draw(performance.now());
})();
