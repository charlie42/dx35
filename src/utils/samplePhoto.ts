/**
 * Generates a synthetic, slightly flat HDR-like sunlit architectural + still-life test photo
 * (complete with neutral whites, deep shadow regions, emerald green, cobalt sky, warm terracotta,
 * and specular highlights) so users can test adaptive looks & WB immediately before dropping a file.
 */
export function createSampleTestPhoto(): HTMLCanvasElement {
  const w = 1400;
  const h = 1050;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Slightly washed daylight sky (simulating phone HDR look)
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.58);
  sky.addColorStop(0, '#5a88c8');
  sky.addColorStop(0.65, '#8db2dd');
  sky.addColorStop(1, '#c8d6e4');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h * 0.6);

  // Soft clouds
  const cloud = ctx.createRadialGradient(w * 0.72, h * 0.16, 20, w * 0.72, h * 0.16, 280);
  cloud.addColorStop(0, 'rgba(255,252,245,0.92)');
  cloud.addColorStop(0.6, 'rgba(244,244,242,0.45)');
  cloud.addColorStop(1, 'rgba(244,244,242,0)');
  ctx.fillStyle = cloud;
  ctx.fillRect(0, 0, w, h * 0.5);

  // Concrete courtyard floor (slightly warm muddy cast like phone AWB)
  const floor = ctx.createLinearGradient(0, h * 0.56, 0, h);
  floor.addColorStop(0, '#cfc8be');
  floor.addColorStop(1, '#a9a29a');
  ctx.fillStyle = floor;
  ctx.fillRect(0, h * 0.56, w, h * 0.44);

  // Emerald green corrugated metal warehouse wall on right
  ctx.fillStyle = '#2d8d58';
  ctx.fillRect(w * 0.48, h * 0.18, w * 0.52, h * 0.44);
  // Subtle corrugation ribs
  for (let x = Math.floor(w * 0.48); x < w; x += 14) {
    ctx.fillStyle = x % 28 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, h * 0.18, 6, h * 0.44);
  }

  // Sunlit white plaster column on left (great neutral white / WB target!)
  const wallGrad = ctx.createLinearGradient(0, 0, w * 0.34, 0);
  wallGrad.addColorStop(0, '#ebe7de');
  wallGrad.addColorStop(0.75, '#f2eee6');
  wallGrad.addColorStop(1, '#c8c4bc');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, h * 0.08, w * 0.34, h * 0.62);

  // Warm terracotta ceramic vase + lush green foliage in sunlight
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(w * 0.38, h * 0.66, 85, 22, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(40, 44, 52, 0.35)';
  ctx.fill();

  // Terracotta pot
  const potGrad = ctx.createLinearGradient(w * 0.30, 0, w * 0.46, 0);
  potGrad.addColorStop(0, '#d8764a');
  potGrad.addColorStop(0.55, '#bd5c34');
  potGrad.addColorStop(1, '#7a3c26');
  ctx.fillStyle = potGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.31, h * 0.52);
  ctx.lineTo(w * 0.45, h * 0.52);
  ctx.lineTo(w * 0.43, h * 0.66);
  ctx.lineTo(w * 0.33, h * 0.66);
  ctx.closePath();
  ctx.fill();

  // Olive/emerald leaves
  const leaves = [
    [0.37, 0.46, -0.5, 58, 18],
    [0.41, 0.44, 0.4, 62, 19],
    [0.35, 0.40, -0.9, 52, 16],
    [0.43, 0.39, 0.85, 54, 16],
    [0.38, 0.36, -0.1, 60, 18],
    [0.32, 0.48, -1.2, 48, 15],
  ];
  for (const [lx, ly, ang, rx, ry] of leaves) {
    ctx.save();
    ctx.translate(w * lx, h * ly);
    ctx.rotate(ang);
    ctx.fillStyle = '#4e7743';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // Red bollard / accent & bright specular chrome highlight (tests halation & primary density)
  const redGrad = ctx.createLinearGradient(w * 0.58, 0, w * 0.64, 0);
  redGrad.addColorStop(0, '#e35548');
  redGrad.addColorStop(0.5, '#c63b32');
  redGrad.addColorStop(1, '#7b2520');
  ctx.fillStyle = redGrad;
  ctx.fillRect(w * 0.585, h * 0.47, w * 0.048, h * 0.22);

  // Specular sun glint on metal trim
  const glint = ctx.createRadialGradient(w * 0.60, h * 0.48, 2, w * 0.60, h * 0.48, 36);
  glint.addColorStop(0, 'rgba(255,255,255,1.0)');
  glint.addColorStop(0.4, 'rgba(255,248,232,0.75)');
  glint.addColorStop(1, 'rgba(255,248,232,0)');
  ctx.fillStyle = glint;
  ctx.beginPath();
  ctx.arc(w * 0.60, h * 0.48, 36, 0, Math.PI * 2);
  ctx.fill();

  // Diagonal architectural shadow across foreground (lifted like phone HDR so anti-HDR shines!)
  ctx.fillStyle = 'rgba(46, 52, 62, 0.38)';
  ctx.beginPath();
  ctx.moveTo(w * 0.36, h);
  ctx.lineTo(w, h * 0.66);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Subtle warm-amber wooden table accent in bottom-left
  const wood = ctx.createLinearGradient(0, h * 0.72, w * 0.35, h);
  wood.addColorStop(0, '#966c49');
  wood.addColorStop(1, '#68482f');
  ctx.fillStyle = wood;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.76);
  ctx.lineTo(w * 0.26, h * 0.76);
  ctx.lineTo(w * 0.32, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // White ceramic cup on table (another clean white reference)
  ctx.fillStyle = '#f0ece4';
  ctx.beginPath();
  ctx.ellipse(w * 0.14, h * 0.85, 58, 42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5c3c28';
  ctx.beginPath();
  ctx.ellipse(w * 0.14, h * 0.85, 44, 30, 0, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}
