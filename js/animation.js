// 룰렛 연출: 감속 회전, 축포, 순차 페이드 인.
import { rouletteRows } from './reveal-plan.js?v=6b50fc8441a8';

const CONFETTI_COLORS = ['#e8590c', '#2f9e44', '#fcc419', '#4c6ef5', '#be4bdb', '#f03e3e'];

export const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 카드 뒷면의 세로 룰렛. 취소 시 프레임·타이머·소멸 효과를 함께 정리한다. */
export function cardRoulette(host, { names, plan, sound, onDissolve, signal }) {
  const viewport = document.createElement('div'), track = document.createElement('div');
  viewport.className = 'card-reel'; track.className = 'card-reel-track';
  viewport.setAttribute('aria-hidden', 'true'); viewport.append(track);
  host.querySelector('.back-inner').append(viewport); host.classList.add('reeling');
  const finishIndex = plan.long ? 60 : 55, rowHeight = 44;
  const rows = rouletteRows(names);
  const makeRows = values => track.replaceChildren(...values.map(text => Object.assign(document.createElement('div'), { className: 'card-reel-row', textContent: text })));
  makeRows(rows);
  let frame = 0, fade, questionFade, finishTimer, dissolveTimer, holdTimer, settled = false;
  const startedAt = performance.now(); let previous = -1;
  let resolveDone;
  const done = new Promise(resolve => { resolveDone = resolve; });
  function stop() {
    if (settled) return;
    settled = true; cancelAnimationFrame(frame);
    clearTimeout(finishTimer); clearTimeout(dissolveTimer); clearTimeout(holdTimer);
    fade?.cancel(); signal?.removeEventListener('abort', stop); resolveDone(cleanup);
  }
  function cleanup() { stop(); questionFade?.cancel(); viewport.remove(); host.classList.remove('reeling', 'questioning'); }
  const tick = now => {
    const elapsed = now - startedAt, t = Math.min(1, elapsed / plan.reelDuration);
    const progress = plan.long ? .8*t + .2*(1-Math.pow(1-t,3)) : 1-Math.pow(1-t,3);
    const index = finishIndex * progress;
    track.style.transform = `translateY(${-index*rowHeight}px)`;
    if (Math.floor(index) !== previous) {
      previous = Math.floor(index);
      const volume = .016*Math.max(0,Math.min(1,(plan.reelEnd-elapsed)/plan.fadeDuration));
      sound?.tone(140+previous*2,.035,'triangle',volume);
    }
    if (t < 1) frame = requestAnimationFrame(tick);
  };
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted) stop();
  else {
    frame = requestAnimationFrame(tick);
    dissolveTimer = setTimeout(() => {
      viewport.style.opacity = '0';
      fade = viewport.animate([{ opacity:1,filter:'blur(0px)',transform:'scale(1)' },{ opacity:0,filter:'blur(15px)',transform:'scale(.92) translateY(-12px)' }],{ duration:plan.fadeDuration,easing:'ease-in-out' });
      if (plan.overlay) onDissolve();
    }, plan.fadeAt);
    finishTimer = setTimeout(() => {
      cancelAnimationFrame(frame);
      if (plan.long) stop();
      else {
        viewport.hidden = true;
        const question = host.querySelector('.spin-name');
        question.textContent = '?'; host.classList.add('questioning');
        questionFade = question.animate([{ opacity:0 },{ opacity:1 }],{ duration:plan.questionIn,easing:'ease-out' });
        sound?.tone(330,.5,'sine',.04);
        holdTimer = setTimeout(stop, plan.questionIn + plan.hold);
      }
    }, plan.reelEnd);
  }
  return done;
}

let stopCelebration = null;
const randomBetween = (min, max) => min + Math.random() * (max - min);

/** 카드 공개 후 양쪽 아래 모서리에서 종이 조각을 쏜다. */
export function celebrate(plan) {
  if (!plan || reducedMotion()) return;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  stopCelebration?.();
  const pieces = [];
  const timers = new Set();
  let width, height, last;
  let frame = null;

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function stop() {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    if (frame !== null) cancelAnimationFrame(frame);
    pieces.length = 0;
    window.removeEventListener('resize', resize);
    canvas.remove();
    stopCelebration = null;
  }

  function volley(perSide) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < perSide; i++) {
        const angle = randomBetween(48, 82) * Math.PI / 180;
        const speed = height * randomBetween(1, 2.1);
        pieces.push({
          x: side < 0 ? -8 : width + 8, y: height * 0.98,
          vx: -side * Math.cos(angle) * speed * (plan.narrow ? 0.55 : 0.9),
          vy: -Math.sin(angle) * speed,
          w: randomBetween(6, 10), h: randomBetween(9, 15),
          rot: randomBetween(0, 2 * Math.PI), vr: randomBetween(-9, 9),
          wob: randomBetween(0, 2 * Math.PI), vwob: randomBetween(4, 9),
          color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
          life: randomBetween(3.2, 4.6),
        });
      }
    }
    if (frame === null) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  function tick(now) {
    const dt = Math.max(0, Math.min(0.033, (now - last) / 1000));
    last = now;
    const drag = 0.965 ** (dt * 60);
    ctx.clearRect(0, 0, width, height);
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      p.life -= dt;
      if (p.life <= 0 || p.y > height + 30) {
        pieces[i] = pieces[pieces.length - 1];
        pieces.pop();
        continue;
      }
      p.vx = p.vx * drag + Math.sin(p.wob) * 18 * dt;
      p.vy = p.vy * drag + 430 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.wob += p.vwob * dt;

      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life / 0.5);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.wob));
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    frame = pieces.length ? requestAnimationFrame(tick) : null;
    if (frame === null && timers.size === 0) stop();
  }

  canvas.className = 'celebrate-layer';
  canvas.setAttribute('aria-hidden', 'true');
  resize();
  document.body.append(canvas);
  window.addEventListener('resize', resize);
  stopCelebration = stop;
  for (const { at, perSide } of plan.volleys) {
    if (at === 0) {
      volley(perSide);
    } else {
      const timer = setTimeout(() => {
        timers.delete(timer);
        volley(perSide);
      }, at);
      timers.add(timer);
    }
  }
}

/**
 * els에 .show를 gap 간격으로 붙인다 (CSS가 페이드 인 처리).
 * @param {HTMLElement[]} els
 * @param {number} [gap]
 * @returns {Promise<void>}
 */
export async function revealInOrder(els, gap = 350) {
  for (const el of els) {
    await new Promise((r) => setTimeout(r, gap));
    el.classList.add('show');
  }
}
