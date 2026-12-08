import {
  BoxGeometry, BufferGeometry, CircleGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute,
  Group, MathUtils, Mesh, MeshStandardMaterial, PlaneGeometry, Shape, SphereGeometry, type Material, type Object3D,
} from "three";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import type { SceneObject } from "./model";
import { decodeFloats } from "./objGeometry";

function surface(color: string, roughness = 0.5, metalness = 0) {
  return new MeshStandardMaterial({ color, roughness, metalness });
}

function roundedBox(width: number, height: number, depth: number, radius: number, bevel: number) {
  const x = width / 2;
  const y = height / 2;
  const shape = new Shape();
  shape.moveTo(-x + radius, -y);
  shape.lineTo(x - radius, -y);
  shape.quadraticCurveTo(x, -y, x, -y + radius);
  shape.lineTo(x, y - radius);
  shape.quadraticCurveTo(x, y, x - radius, y);
  shape.lineTo(-x + radius, y);
  shape.quadraticCurveTo(-x, y, -x, y - radius);
  shape.lineTo(-x, -y + radius);
  shape.quadraticCurveTo(-x, -y, -x + radius, -y);
  const geometry = new ExtrudeGeometry(shape, { depth, curveSegments: 5, bevelEnabled: true, bevelSegments: 2, bevelThickness: bevel, bevelSize: bevel, steps: 1 });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

function mesh(group: Group, geometry: BufferGeometry, material: MeshStandardMaterial, x = 0, y = 0, z = 0) {
  const item = new Mesh(geometry, material);
  item.position.set(x, y, z);
  item.castShadow = true;
  item.receiveShadow = true;
  group.add(item);
  return item;
}

function cabinetGroup(wood: MeshStandardMaterial): Group {
  const result = new Group();
  mesh(result, roundedBox(2.86, 1.91, 1.18, 0.07, 0.045), wood);
  mesh(result, roundedBox(2.67, 1.73, 0.09, 0.06, 0.024), surface("#292c2e", 0.73), 0, 0, 0.63);
  mesh(result, roundedBox(2.59, 1.65, 0.045, 0.055, 0.012), surface("#3b4040", 0.72), 0, 0, 0.677);
  const feet = surface("#292522", 0.89);
  for (const x of [-1.02, 1.02]) {
    for (const z of [-0.38, 0.4]) {
      mesh(result, new BoxGeometry(0.24, 0.15, 0.25), feet, x, -1.01, z);
    }
  }
  const thread = surface("#946346", 0.8);
  for (let grain = -3; grain <= 3; grain++) {
    const running = mesh(result, new BoxGeometry(2.76, 0.002, 0.004), thread, 0, 1.0003, grain * 0.126);
    running.castShadow = false;
    const side = mesh(result, new BoxGeometry(0.003, 0.004, 1.12), thread, 1.4753, grain * 0.196, 0);
    side.castShadow = false;
  }
  return result;
}

function disk(group: Group, radius: number, depth: number, base: MeshStandardMaterial, x: number, y: number, z: number, inner = radius) {
  const driver = mesh(group, new CylinderGeometry(inner, radius, depth, 48), base, x, y, z);
  driver.rotation.x = Math.PI / 2;
  return driver;
}

function driverGroup(center: MeshStandardMaterial): Group {
  const group = new Group();
  const dark = surface("#232b2e", 0.65);
  const ring = surface("#747c77", 0.49, 0.05);
  const rubber = surface("#3f494a", 0.8);
  const dome = surface("#606e6d", 0.61);
  const screw = surface("#c3aa8e", 0.55, 0.25);
  const speakers = [
    { x: -0.43, y: 0.05, radius: 0.70 },
    { x: 0.86, y: 0.26, radius: 0.29 },
    { x: 0.86, y: -0.38, radius: 0.12 },
  ];
  speakers.forEach(({ x, y, radius }) => {
    disk(group, radius, 0.035, dark, x, y, 0.045);
    disk(group, radius * 0.94, 0.034, ring, x, y, 0.056, radius * 0.91);
    disk(group, radius * 0.88, 0.046, rubber, x, y, 0.072, radius * 0.82);
    disk(group, radius * 0.78, 0.048, center, x, y, 0.09, radius * 0.65);
    disk(group, radius * 0.64, 0.022, dark, x, y, 0.118);
    disk(group, radius * 0.49, 0.028, center, x, y, 0.133);
    const cap = mesh(group, new SphereGeometry(radius * 0.265, 32, 12), dome, x, y, 0.151);
    cap.scale.z = 0.31;
    if (radius > 0.4) {
      for (const angle of [0.7, 2.3, 3.9, 5.44]) {
        disk(group, 0.023, 0.01, screw, x + Math.cos(angle) * radius * 0.93, y + Math.sin(angle) * radius * 0.93, 0.079);
      }
    }
  });
  const indicator = surface("#a4c4a4", 0.6);
  indicator.emissive.set("#355238");
  mesh(group, new CircleGeometry(0.022, 16), indicator, 0.94, -0.63, 0.045);
  return group;
}

export function applyObject(item: Object3D, data: SceneObject) {
  item.name = data.name;
  item.position.fromArray(data.position);
  item.rotation.set(...data.rotation.map(MathUtils.degToRad) as [number, number, number]);
  item.scale.fromArray(data.scale);
  item.visible = data.visible;
  const tint = item.userData.tint as MeshStandardMaterial;
  tint.color.set(data.color);
  tint.roughness = data.roughness;
  tint.metalness = data.metalness;
}

export function makeObject(data: SceneObject): Group {
  const tint = surface(data.color, data.roughness, data.metalness);
  let object: Group;
  if (data.kind === "cabinet") object = cabinetGroup(tint);
  else if (data.kind === "speakers") object = driverGroup(tint);
  else if (data.kind === "obj" && data.geometry) {
    const { vertexCount, positions, normals, uvs } = data.geometry;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(decodeFloats(positions, vertexCount * 3), 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(decodeFloats(normals, vertexCount * 3), 3));
    if (uvs) geometry.setAttribute("uv", new Float32BufferAttribute(decodeFloats(uvs, vertexCount * 2), 2));
    geometry.computeBoundingBox();
    tint.side = DoubleSide;
    object = new Group();
    mesh(object, geometry, tint).name = data.name;
  }
  else {
    object = new Group();
    const geometry = data.kind === "cube" ? new BoxGeometry(1, 1, 1) :
      data.kind === "sphere" ? new SphereGeometry(0.5, 48, 24) :
        data.kind === "cylinder" ? new CylinderGeometry(0.5, 0.5, 1, 48) : new PlaneGeometry(1.25, 1.25);
    const primitive = mesh(object, geometry, tint);
    if (data.kind === "plane") primitive.rotation.x = -Math.PI / 2;
  }
  object.userData.id = data.id;
  object.userData.kind = data.kind;
  object.userData.geometry = data.geometry;
  object.userData.tint = tint;
  applyObject(object, data);
  return object;
}

export function stats(root: Object3D) {
  let vertices = 0;
  let triangles = 0;
  root.traverseVisible(item => {
    if (!(item instanceof Mesh)) return;
    const count = item.geometry.getAttribute("position").count;
    vertices += count;
    triangles += (item.geometry.getIndex()?.count ?? count) / 3;
  });
  return { vertices, triangles };
}

export function disposeObjects(root: Object3D) {
  const materials = new Set<Material>();
  root.traverse(item => {
    if (!(item instanceof Mesh)) return;
    item.geometry.dispose();
    if (Array.isArray(item.material)) item.material.forEach(material => materials.add(material));
    else materials.add(item.material);
  });
  materials.forEach(material => material.dispose());
}

export function exportObj(objects: SceneObject[]) {
  const meshGroup = new Group();
  objects.filter(item => item.visible).forEach(item => meshGroup.add(makeObject(item)));
  try {
    meshGroup.updateMatrixWorld(true);
    return new OBJExporter().parse(meshGroup);
  } finally {
    disposeObjects(meshGroup);
  }
}
