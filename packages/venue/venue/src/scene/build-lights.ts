// Floodlight masts: a tapered pole, a head with lamp heads, a real SpotLight and a glow sprite.
// Lamps start off; the view turns them on from the time of day and the schedule (never stored).
import { Batch, type BuildCtx, type Lamp } from "./geo";
import { mergeGeometries, THREE } from "./three";

export interface MastOpts {
  x: number;
  z: number;
  y0?: number;
  h: number;
  aim: [number, number, number];
  spaceId: string;
  number: number;
  power: number;
  angle: number;
  penumbra?: number;
  cols?: number;
  rows?: number;
}

export function floodMast(ctx: BuildCtx, parent: THREE.Object3D, o: MastOpts): Lamp {
  const M = ctx.M;
  const base = o.y0 ?? 0;
  const b = new Batch();
  b.cyl("galv", 0.1, 0.2, o.h, o.x, base + o.h / 2, o.z, 10);
  b.cyl("kerb", 0.34, 0.4, 0.3, o.x, base + 0.15, o.z, 10);
  b.flush(parent, (k) => M.get(k), { cast: true, receive: false, name: "mast" });

  const dx = o.aim[0] - o.x;
  const dz = o.aim[2] - o.z;
  const horiz = Math.hypot(dx, dz);
  const head = new THREE.Group();
  head.position.set(o.x, base + o.h, o.z);
  head.rotation.order = "YXZ";
  head.rotation.y = Math.atan2(dx, dz);
  head.rotation.x = Math.atan2(base + o.h - o.aim[1], horiz) * 0.55 + 0.12;
  head.name = `lamp:${o.spaceId}:${o.number}`;
  parent.add(head);

  const cols = o.cols ?? 3;
  const rows = o.rows ?? 2;
  const body = new Batch();
  body.box("steelDark", cols * 0.62 + 0.2, rows * 0.5 + 0.2, 0.1, 0, 0, -0.1);
  body.box("steelDark", 0.16, 0.16, 0.5, 0, 0, -0.34);
  body.flush(head, (k) => M.get(k), { cast: true, receive: false, name: "head" });
  const fronts: THREE.BufferGeometry[] = [];
  const lenses: THREE.BufferGeometry[] = [];
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const px = (i - (cols - 1) / 2) * 0.62;
      const py = (j - (rows - 1) / 2) * 0.5;
      fronts.push(new THREE.BoxGeometry(0.54, 0.42, 0.22).translate(px, py, 0.08));
      lenses.push(new THREE.PlaneGeometry(0.46, 0.34).translate(px, py, 0.195));
    }
  const bodyMesh = new THREE.Mesh(mergeGeometries(fronts), M.get("steelDark"));
  bodyMesh.castShadow = true;
  head.add(bodyMesh);
  const lampMat = M.register(
    new THREE.MeshStandardMaterial({
      color: 0x20242a,
      roughness: 0.12,
      metalness: 0.4,
      emissive: 0xfff0d2,
      emissiveIntensity: 0,
    }),
  );
  head.add(new THREE.Mesh(mergeGeometries(lenses), lampMat));

  const spot = new THREE.SpotLight(0xfff1d8, 0, 0, o.angle, o.penumbra ?? 0.75, 1.7);
  spot.position.set(o.x, base + o.h, o.z);
  spot.target.position.set(o.aim[0], o.aim[1], o.aim[2]);
  spot.visible = false;
  parent.add(spot, spot.target);

  const sprite = new THREE.Sprite(
    M.register(
      new THREE.SpriteMaterial({
        map: ctx.shared.tex.radial,
        color: 0xfff0d4,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        fog: false,
      }),
    ),
  );
  sprite.scale.setScalar(1.9);
  sprite.position.set(0, 0, 0.4);
  sprite.visible = false;
  head.add(sprite);

  const lamp: Lamp = {
    spaceId: o.spaceId,
    number: o.number,
    mat: lampMat,
    spot,
    sprite,
    power: o.power,
    level: 0,
    pos: new THREE.Vector3(),
  };
  ctx.lamps.push(lamp);
  return lamp;
}
