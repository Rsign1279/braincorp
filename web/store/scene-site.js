import * as T from "three";
import { FLOOR } from "./layout.js";
import { canvasTexture } from "./scene-fixtures.js";

export function buildSite(scene, cx, cz, constrained) {
  let seed = 3029;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const width = 247, depth = 202;
  const resolution = constrained ? 1024 : 2048;
  const islands = [54, 73].flatMap(z => [-58, -10, 38, 68].map(x => [x, z]));
  const surface = canvasTexture(resolution, resolution, ctx => {
    ctx.scale(resolution / width, resolution / depth);
    ctx.translate(width / 2 - cx, depth / 2 - cz);
    ctx.fillStyle = "#6a785e";
    ctx.fillRect(cx - width / 2, cz - depth / 2, width, depth);
    ctx.fillStyle = "#515555";
    ctx.fillRect(-69, -57, 139, 101);
    ctx.fillRect(-71, 34, 149, 50);
    ctx.fillStyle = "#b0ada0";
    ctx.strokeStyle = "#b0ada0";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.2;
    for (const outline of [FLOOR.outline, FLOOR.stockroom]) {
      ctx.beginPath();
      outline.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = "#b7a671";
    for (let x = -61; x < 64; x += 8) ctx.fillRect(x, -52.6, 3.2, 0.14);
    ctx.fillStyle = "#bbb9a6";
    for (const x of [-36, -31.8, -26.8]) {
      ctx.fillRect(x - 1.65, -48.4, 0.13, 11.1);
      ctx.fillRect(x - 1.65, -48.4, 3.3, 0.13);
    }
    ctx.strokeStyle = "#c8c8b5";
    ctx.lineWidth = 0.12;
    for (const z of [54, 73]) {
      for (let x = -56.5; x <= 66; x += 3) {
        ctx.beginPath();
        ctx.moveTo(x, z - 5);
        ctx.lineTo(x, z + 5);
        ctx.stroke();
      }
      ctx.fillStyle = "#c8c8b5";
      ctx.fillRect(-56.5, z - 0.06, 123, 0.12);
    }
    for (const [x, z] of islands) {
      ctx.beginPath();
      ctx.roundRect(x - 1.36, z - 5.25, 2.72, 10.5, 1.25);
      ctx.fillStyle = "#827863";
      ctx.fill();
      ctx.strokeStyle = "#c8c2b0";
      ctx.lineWidth = 0.23;
      ctx.stroke();
    }
    const grains = constrained ? 16000 : 64000;
    for (let i = 0; i < grains; i++) {
      ctx.fillStyle = i % 2 ? "#ffffff0d" : "#151a1b12";
      ctx.fillRect(cx + (random() - 0.5) * width, cz + (random() - 0.5) * depth, 0.11 + random() * 0.23, 0.13);
    }
  });
  const ground = new T.Mesh(
    new T.PlaneGeometry(width, depth).rotateX(-Math.PI / 2),
    new T.MeshStandardMaterial({ map: surface, roughness: 0.94 }),
  );
  ground.position.set(cx, -0.39, cz);
  ground.receiveShadow = true;
  scene.add(ground);

  const box = new T.BoxGeometry(),
    trunk = new T.CylinderGeometry(0.38, 0.5, 1, 8);
  const leaves = new T.IcosahedronGeometry(0.5, 1);
  const tyre = new T.CylinderGeometry(0.5, 0.5, 1, 12).rotateZ(Math.PI / 2);
  const cabin = new T.CylinderGeometry(0.46, 0.68, 1, 4).rotateY(Math.PI / 4);
  const batches = new Map();
  const transform = new T.Object3D();
  const add = (geometry, color, x, y, z, w, h, d, yaw = 0) => {
    transform.position.set(x, y - 0.39, z);
    transform.scale.set(w, h, d);
    transform.rotation.set(0, yaw, 0);
    transform.updateMatrix();
    if (!batches.has(geometry)) batches.set(geometry, []);
    batches.get(geometry).push([transform.matrix.clone(), color]);
  };
  for (const x of [-36, -26.8]) {
    add(box, 0x454b50, x, 0.96, -43, 2.24, 0.24, 10.25);
    add(box, 0xd1cec3, x, 2.43, -43, 2.48, 2.78, 10.4);
    for (const side of [-1, 1]) {
      for (let dz = -4.8; dz < 5; dz += 0.83) add(box, 0xb2b4ac, x + 1.246 * side, 2.43, -43 + dz, 0.025, 2.64, 0.056);
      for (const dz of [3.9, 2.97]) add(tyre, 0x282d30, x + side * 1.05, 0.49, -43 + dz, 0.31, 0.96, 0.96);
      add(box, 0x596064, x + side * 0.82, 0.5, -46.1, 0.12, 1, 0.13);
    }
  }
  for (const x of [-58, -10, 38, 68]) {
    add(trunk, 0x93968f, x, 0.34, 60, 0.65, 0.68, 0.65);
    add(trunk, 0x57646a, x, 3.65, 60, 0.15, 6.7, 0.15);
    for (const sign of [-1, 1]) {
      add(box, 0x556168, x + sign * 0.56, 6.94, 60, 1.13, 0.09, 0.13);
      add(box, 0x3c464c, x + sign * 1.1, 6.98, 60, 0.73, 0.14, 0.39);
    }
  }
  const trees = [
    ...islands,
    ...[-45, -26, -6, 17, 39, 58].map(z => [-73, z]),
    ...[-41, -16, 11, 34, 61].map(x => [x, -61]),
  ];
  for (const [x, z] of trees) {
    const h = 3.7 + random();
    add(trunk, 0x65513c, x, h * 0.42, z, 0.31, h * 0.84, 0.31);
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.4,
        spread = i === 8 ? 0 : 1.05 + random() * 0.32;
      const size = 2 + random() * 0.8;
      add(
        leaves,
        [0x637852, 0x536e48, 0x768958, 0x667f4e][i % 4],
        x + Math.cos(angle) * spread,
        h + (i === 8 ? 0.82 : random() * 0.56),
        z + Math.sin(angle) * spread,
        size,
        size * 1.05,
        size,
        angle,
      );
    }
  }
  for (const row of [51.5, 56.5, 70.5, 75.5]) {
    for (let x = -55; x < 67; x += 3) {
      if (random() > 0.39 || islands.some(([u]) => Math.abs(u - x) < 3.4)) continue;
      const paint = [0xa9b8bb, 0x324957, 0xe2ded6, 0x88504b, 0x79878a][Math.floor(random() * 5)];
      const length = 3.95 + random() * 0.75,
        dir = row === 51.5 || row === 70.5 ? 1 : -1;
      add(box, paint, x, 0.58, row, 1.8, 0.58, length);
      add(cabin, 0x354a51, x, 1.04, row - dir * 0.2, 2.25, 0.63, length * 0.62);
      add(box, paint, x, 1.38, row - dir * 0.2, 1.45, 0.08, length * 0.4);
      for (const side of [-1, 1])
        for (const end of [-1, 1]) {
          add(tyre, 0x272c2e, x + side * 0.86, 0.34, row + end * length * 0.31, 0.24, 0.64, 0.64);
          add(
            box,
            end === dir ? 0xdce6e4 : 0x993c39,
            x + side * 0.61,
            0.65,
            row + end * length * 0.5,
            0.38,
            0.14,
            0.035,
          );
        }
    }
  }
  for (const [geometry, instances] of batches) {
    const finish = new T.MeshStandardMaterial({
      roughness: geometry === cabin ? 0.25 : 0.76,
      flatShading: geometry === leaves,
    });
    const mesh = new T.InstancedMesh(geometry, finish, instances.length);
    instances.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new T.Color(color));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
