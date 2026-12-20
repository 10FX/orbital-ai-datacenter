import * as THREE from "three";

// Put the central Mediterranean in the forward field of view, looking north
// from North Africa. The station frame has +Y up, the camera starts in +X/+Z.
export function earthAttitude(latitude: number, longitude: number, heading: number) {
  const rad = THREE.MathUtils.degToRad;
  const lat = rad(latitude), lon = rad(longitude), a = rad(heading);
  const up = new THREE.Vector3(-Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat));
  const east = new THREE.Vector3(Math.sin(lon), 0, Math.cos(lon));
  const local = new THREE.Matrix4().makeBasis(east, up.clone().cross(east), up);
  const world = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)),
    new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a)),
    new THREE.Vector3(0, 1, 0),
  );
  return new THREE.Quaternion().setFromRotationMatrix(world.multiply(local.transpose()));
}

// HYG 4.1 (Astronexus). Layout and licence in scripts/make_stars.py and
// public/textures/ATTRIBUTION.txt. Magnitude order makes each LOD a prefix.
export function starGeometry(buffer: ArrayBuffer) {
  const data = new DataView(buffer);
  const count = data.byteLength / 6;
  const position = new Float32Array(count * 3);
  const photometry = new Float32Array(count * 2);
  const direction = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const off = i * 6;
    const ra = data.getUint16(off, true) * (2 * Math.PI / 65535);
    const dec = (data.getUint16(off + 2, true) / 65535 - 0.5) * Math.PI;
    direction.set(-Math.cos(ra) * Math.cos(dec), Math.sin(dec), Math.sin(ra) * Math.cos(dec))
      .toArray(position, i * 3);
    photometry[i * 2] = data.getUint8(off + 4) * (10 / 255) - 2;
    photometry[i * 2 + 1] = data.getUint8(off + 5) * (3 / 255) - 0.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geo.setAttribute("photometry", new THREE.BufferAttribute(photometry, 2));
  return geo;
}
