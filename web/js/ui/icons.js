// The drawing data for every icon, shared by the React Icon and the plain-DOM overlay.
export const ICONS = {
  mic: [['rect', { x: 9, y: 3, width: 6, height: 11, rx: 3 }], ['path', { d: 'M5 11a7 7 0 0 0 14 0M12 18v3' }]],
  micOff: [['rect', { x: 9, y: 3, width: 6, height: 11, rx: 3 }], ['path', { d: 'M5 11a7 7 0 0 0 11.5 5.3M19 11a7 7 0 0 1-.6 2.8M12 18v3M3 3l18 18' }]],
  torch: [['path', { d: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z' }]],
  back: [['path', { d: 'M15 5l-7 7 7 7' }]],
  warning: [['path', { d: 'M12 3l10 18H2L12 3z' }], ['path', { d: 'M12 10v5M12 18v.5' }]],
  up: [['path', { d: 'M12 19V5M5 12l7-7 7 7' }]],
  down: [['path', { d: 'M12 5v14M5 12l7 7 7-7' }]],
  left: [['path', { d: 'M19 12H5M12 5l-7 7 7 7' }]],
  right: [['path', { d: 'M5 12h14M12 5l7 7-7 7' }]],
  flip: [['path', { d: 'M12 3v18M16 7l5 5-5 5V7zM8 7l-5 5 5 5V7z' }]],
  rotate: [['path', { d: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5' }]],
  pause: [['rect', { x: 6, y: 5, width: 4, height: 14, rx: 1 }], ['rect', { x: 14, y: 5, width: 4, height: 14, rx: 1 }]],
};

const SVG = 'http://www.w3.org/2000/svg';

// The same icon as a DOM node, for the parts of the page that React does not draw.
export function iconNode(name, size = 24, className = '') {
  const svg = document.createElementNS(SVG, 'svg');
  const set = { class: className, width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
  for (const [key, value] of Object.entries(set)) svg.setAttribute(key, value);
  for (const [tag, attributes] of ICONS[name]) {
    const part = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) part.setAttribute(key, value);
    svg.append(part);
  }
  return svg;
}
