/** A segment is visible if its closest point to Earth's centre is above the
 * surface and its length fits the optical budget. All inputs share one unit. */
export function visibleLink(ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number, range: number) {
  const x = bx - ax, y = by - ay, z = bz - az;
  const d2 = x * x + y * y + z * z;
  if (d2 <= 0 || d2 > range * range) return false;
  const t = Math.max(0, Math.min(1, -(ax*x + ay*y + az*z) / d2));
  const px = ax + x*t, py = ay + y*t, pz = az + z*t;
  return px*px + py*py + pz*pz > radius*radius;
}
