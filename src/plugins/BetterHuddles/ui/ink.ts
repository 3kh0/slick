import type { Annotations } from '../annotations.ts';
import type { Point, Stroke } from '../media/drawing.ts';

export function attachInk(canvas: HTMLCanvasElement, annotations: Annotations, target: string, done: () => void) {
  const context = canvas.getContext('2d')!;
  const view = canvas.ownerDocument.defaultView!;
  const colors = new Map<string, number>();
  type Curve = Extract<Stroke, { segment: unknown }>['segment'];
  const ink: { sender: string; points: Curve; hue: number; time: number }[] = [];
  const cursors = new Map<string, { point: Point; time: number }>();
  let frame = 0;
  function render() {
    frame = 0;
    const now = Date.now();
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    context.clearRect(0, 0, w, h);
    context.lineCap = 'round';
    context.lineWidth = 4;
    context.shadowColor = '#0006';
    context.shadowBlur = 3;
    while (ink.length && now - ink[0].time > 3500) ink.shift();
    for (const {
      points: [a, b, c, d],
      time,
      hue,
    } of ink) {
      context.globalAlpha = Math.min(1, Math.max(0, (3500 - now + time) / 700));
      context.strokeStyle = 'hsl(' + hue + ' 92% 59%)';
      context.beginPath();
      context.moveTo(a[0] * w, a[1] * h);
      context.bezierCurveTo(b[0] * w, b[1] * h, c[0] * w, c[1] * h, d[0] * w, d[1] * h);
      context.stroke();
    }
    context.globalAlpha = 1;
    for (const [
      sender,
      {
        point: [x, y],
        time,
      },
    ] of cursors) {
      if (now - time > 1100) {
        cursors.delete(sender);
        continue;
      }
      context.beginPath();
      context.fillStyle = 'hsl(' + (colors.get(sender) ?? 200) + ' 92% 59%)';
      context.arc(x * w, y * h, 5, 0, Math.PI * 2);
      context.fill();
    }
    if (ink.length || cursors.size) frame = view.requestAnimationFrame(render);
  }
  const unsubscribe = annotations.subscribe(({ target: id, sender, stroke }) => {
    if (id !== target) return;
    switch (stroke.type) {
      case 'hue':
        colors.set(sender, stroke.hue);
        return;
      case 'end':
        cursors.delete(sender);
        break;
      case 'position':
        cursors.set(sender, { point: stroke.point, time: Date.now() });
        break;
      default: {
        if (stroke.type === 'edit') {
          const last = ink.findLastIndex((segment) => segment.sender === sender);
          if (last !== -1) ink.splice(last, 1);
        }
        if (ink.length >= 512) ink.shift();
        ink.push({ points: stroke.segment, hue: colors.get(sender) ?? 200, sender, time: Date.now() });
        break;
      }
    }
    if (!frame) frame = view.requestAnimationFrame(render);
  });

  let previous: Point | undefined;
  let pointer: number | undefined;
  let last = 0;
  function sample(event: PointerEvent) {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const clamp = (n: number) => Math.max(0, Math.min(1, n));
    const point: Point = [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
    const start = previous ?? point;
    annotations.stroke(target, { type: 'new', segment: [start, start, point, point] });
    previous = point;
    last = event.timeStamp;
  }
  function end() {
    if (pointer === undefined) return;
    pointer = undefined;
    previous = undefined;
    annotations.stroke(target, { type: 'end' });
  }
  const controller = new AbortController();
  const options = { signal: controller.signal };
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (pointer !== undefined || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      annotations.stroke(target, { type: 'hue', hue: 198 });
      sample(event);
    },
    options,
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerId === pointer && event.timeStamp - last >= 50) sample(event);
    },
    options,
  );
  canvas.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerId === pointer) {
        sample(event);
        end();
      }
    },
    options,
  );
  canvas.addEventListener('lostpointercapture', end, options);
  canvas.addEventListener(
    'contextmenu',
    (event) => {
      event.preventDefault();
      done();
    },
    options,
  );
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape' && canvas.style.pointerEvents === 'auto') {
      event.preventDefault();
      event.stopPropagation();
      done();
    }
  }
  view.addEventListener('keydown', escape, true);
  return () => {
    unsubscribe();
    end();
    view.cancelAnimationFrame(frame);
    view.removeEventListener('keydown', escape, true);
    controller.abort();
  };
}
