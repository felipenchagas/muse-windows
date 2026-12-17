// Runs in Electron's isolated world. The globe uses only bundled map coordinates.
function mountGlobe(encodedLand) {
  if (location.origin !== 'https://muse.ai' || globalThis.museGlobeMounted) return;
  globalThis.museGlobeMounted = true;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const contrast = matchMedia('(forced-colors: active)');
  const canvas = document.createElement('canvas');
  canvas.id = 'muse-desktop-globe';
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d', { alpha: true });
  if (!context) return;

  const radians = Math.PI / 180;
  const sphere = (lat, lon) => [
    Math.cos(lat * radians) * Math.sin(lon * radians),
    Math.sin(lat * radians),
    Math.cos(lat * radians) * Math.cos(lon * radians),
  ];
  const landBytes = Uint8Array.from(atob(encodedLand), byte => byte.charCodeAt(0));
  const view = new DataView(landBytes.buffer);
  const land = [];
  for (let offset = 0; offset < view.byteLength; offset += 4) {
    land.push(sphere(view.getInt16(offset, true) / 100, view.getInt16(offset + 2, true) / 100));
  }
  const curitiba = sphere(-25.43, -49.27);
  const cities = [[43.65,-79.38], [38.72,-9.14], [-33.92,18.42], [-34.61,-58.38], [19.43,-99.13]].map(([lat, lon]) => sphere(lat, lon));
  const routes = cities.map(destination => Array.from({ length: 49 }, (_, index) => {
    const t = index / 48;
    const point = curitiba.map((value, axis) => value * (1 - t) + destination[axis] * t);
    const scale = (1 + .22 * Math.sin(t * Math.PI)) / Math.hypot(...point);
    return point.map(value => value * scale);
  }));

  let host, frame, width = 0, height = 0, left = 0, top = 0, lastFrame = -100;
  let messageBounds = [];
  let measurePending = false;
  function cornerRadius(value, width, height) {
    // Chromium retains the percentage cap as min(22px, 60%) in the
    // computed radius. Split the axes without splitting the function.
    const [horizontal = '0px', vertical = horizontal] = value.match(/(?:[^\s()]+|\([^()]*\))+/g) || [];
    const resolve = (part, size) => {
      if (part.startsWith('min(') && part.endsWith(')')) {
        return Math.min(...part.slice(4, -1).split(',').map(length => resolve(length.trim(), size)));
      }
      const length = part.match(/^(\d+(?:\.\d+)?)(px|%)$/);
      if (!length) return 0;
      const number = Number(length[1]);
      return length[2] === '%' ? number * size / 100 : number;
    };
    return { x: resolve(horizontal, width), y: resolve(vertical, height) };
  }

  function measureMessages() {
    measurePending = false;
    const selector = '.bg-chat-user-bubble, .bg-chat-agent-bubble, .bg-hatch-agent-bubble-bg, [data-hatch-single-approval]';
    messageBounds = [];
    for (const node of host?.querySelectorAll(selector) || []) {
      const rect = node.getBoundingClientRect();
      if (rect.width <= 18 || rect.height <= 18 || rect.height >= height * .72 ||
          rect.right <= left || rect.left >= left + width || rect.bottom <= top || rect.top >= top + height) continue;
      const style = getComputedStyle(node);
      const radii = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius]
        .map(value => cornerRadius(value, rect.width, rect.height));
      messageBounds.push({ x: rect.left - left, y: rect.top - top, width: rect.width, height: rect.height, radii });
    }
  }
  function place() {
    const editor = Array.from(document.querySelectorAll('textarea[aria-label="Mensagem"], textarea[aria-label="Message"], [contenteditable="true"][role="textbox"]'))
      .find(element => {
        const box = element.getBoundingClientRect();
        return box.width > 120 && box.height > 0 && box.bottom > innerHeight * .55;
      });
    // Muse's central conversation may omit a main landmark and use a separate
    // scroller for the activity panel. The composer anchors the actual chat.
    let chatPane = null;
    for (let parent = editor?.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const box = parent.getBoundingClientRect();
      if (box.height > Math.min(330, innerHeight * .65) && box.width > 310) {
        chatPane = parent;
        break;
      }
    }
    const panes = Array.from(document.querySelectorAll('[class~="group/scroller"]')).filter(pane => {
      const rect = pane.getBoundingClientRect();
      return rect.width > 310 && rect.height > 260 && rect.left < innerWidth / 2 && rect.right > innerWidth / 2;
    });
    const next = document.querySelector('.landing-hero-content:not([hidden])')
      ? null
      : chatPane || panes.find(pane => pane.querySelector('[role="article"], article, [data-message-author-role]'))
        || panes[0] || document.querySelector('main, [role="main"]');
    if (host !== next) {
      canvas.remove();
      host = next;
    }
    if (!host || contrast.matches) return;
    if (!canvas.isConnected) document.body.append(canvas);
    const rect = host.getBoundingClientRect();
    const composer = editor?.getBoundingClientRect();
    // In compact layouts the entire app may be the first tall ancestor.
    // In that case, keep the globe within the width of the conversation.
    const gutter = 112;
    const chatLeft = composer ? Math.max(rect.left, composer.left - gutter) : rect.left;
    const chatRight = composer ? Math.min(rect.right, composer.right + gutter) : rect.right;
    left = Math.max(0, chatLeft);
    top = Math.max(0, rect.top);
    const w = Math.round(Math.min(innerWidth, chatRight) - left);
    const h = Math.round(Math.min(innerHeight, rect.bottom) - top);
    canvas.style.left = left + 'px';
    canvas.style.top = top + 'px';
    if (width !== w || height !== h) {
      width = w;
      height = h;
      // Cap backing resolution. Geometry is rendered quietly behind the chat.
      const ratio = Math.min(1.25, devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      lastFrame = -100;
    }
    measureMessages();
  }

  function draw(time) {
    if (!canvas.isConnected || width < 310 || height < 230) return;
    const radius = Math.min(width * .40, height * .39, 330);
    const cx = width * .54, cy = height * .50;
    const angle = (49 + 20 * Math.sin(time / 6200)) * radians;
    const cosine = Math.cos(angle), sine = Math.sin(angle);
    const roll = -.18;
    function project([x, y, z]) {
      const horizontal = x * cosine + z * sine;
      return [cx + (horizontal * Math.cos(roll) - y * Math.sin(roll)) * radius,
        cy - (horizontal * Math.sin(roll) + y * Math.cos(roll)) * radius,
        z * cosine - x * sine];
    }
    context.clearRect(0, 0, width, height);
    context.save();
    const glow = context.createRadialGradient(cx - radius * .2, cy - radius * .1, 10, cx, cy, radius * 1.48);
    glow.addColorStop(0, '#214da17a');
    glow.addColorStop(.6, '#5543b245');
    glow.addColorStop(1, '#17214b00');
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);

    context.beginPath();
    context.arc(cx, cy, radius, 0, Math.PI * 2);
    context.strokeStyle = '#5999f26d';
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = '#75bfff9c';
    for (let index = 0; index < land.length; index++) {
      const [x, y, depth] = project(land[index]);
      if (depth < .06) continue;
      const dot = Math.max(1, radius * .0055) * (.68 + depth * .46);
      context.fillRect(x, y, dot, dot);
    }
    routes.forEach((route, index) => {
      const projected = route.map(project);
      context.beginPath();
      let visible = false;
      for (const [x, y, depth] of projected) {
        if (depth < .05) { visible = false; continue; }
        if (visible) context.lineTo(x, y);
        else context.moveTo(x, y);
        visible = true;
      }
      context.strokeStyle = index % 2 ? '#9b8dff85' : '#6edfff85';
      context.stroke();
      const head = projected[Math.floor((time / 110 + index * 13) % projected.length)];
      if (head[2] > .05) {
        context.fillStyle = '#87e8ff9a';
        context.beginPath();
        context.arc(head[0], head[1], 2, 0, Math.PI * 2);
        context.fill();
      }
    });
    const [x, y, depth] = project(curitiba);
    if (depth > .1) {
      const pulse = 8 + 6 * (1 + Math.sin(time / 430));
      context.beginPath();
      context.arc(x, y, pulse, 0, Math.PI * 2);
      context.strokeStyle = '#73dcff4d';
      context.stroke();
      context.beginPath();
      context.arc(x, y, 3.5, 0, Math.PI * 2);
      context.fillStyle = '#9de6ffb3';
      context.fill();
    }
    // Mask the bubble itself, so the scene stays visible through the rounded corners.
    context.globalCompositeOperation = 'destination-out';
    context.fillStyle = '#000';
    context.beginPath();
    for (const { x, y, width, height, radii } of messageBounds) context.roundRect(x, y, width, height, radii);
    context.fill();
    context.restore();
  }

  function animate(time) {
    if (document.hidden || motion.matches || contrast.matches) { frame = null; return; }
    if (time - lastFrame >= 42) {
      draw(time);
      lastFrame = time;
    }
    frame = requestAnimationFrame(animate);
  }
  function sync() {
    place();
    if (frame) cancelAnimationFrame(frame);
    frame = null;
    if (document.hidden || contrast.matches) return;
    if (motion.matches) draw(0);
    else frame = requestAnimationFrame(animate);
  }
  const refresh = setInterval(place, 650);
  addEventListener('pagehide', event => {
    if (!event.persisted) clearInterval(refresh);
  });
  addEventListener('pageshow', sync);
  addEventListener('resize', sync);
  document.addEventListener('visibilitychange', sync);
  document.addEventListener('scroll', () => {
    if (measurePending || document.hidden) return;
    measurePending = true;
    requestAnimationFrame(() => {
      measureMessages();
      if (motion.matches) draw(0);
    });
  }, { capture: true, passive: true });
  motion.addEventListener('change', sync);
  contrast.addEventListener('change', () => {
    if (contrast.matches) {
      canvas.remove();
      host = null;
    }
    sync();
  });
  sync();
}
module.exports = { mountGlobe };
