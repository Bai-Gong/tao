import { maxProjectBytes, maxSceneObjCount, maxSceneObjTriangles, validateGeometryData, validateGeometrySize, type ObjGeometry } from "./objGeometry";

export type ObjectKind = "cabinet" | "speakers" | "cube" | "sphere" | "cylinder" | "plane" | "obj";
export type PrimitiveKind = Exclude<ObjectKind, "cabinet" | "speakers" | "obj">;
export type Vector = [number, number, number];
export type TransformKey = "position" | "rotation" | "scale";

export interface SceneObject {
  id: string;
  name: string;
  kind: ObjectKind;
  visible: boolean;
  position: Vector;
  rotation: Vector;
  scale: Vector;
  color: string;
  roughness: number;
  metalness: number;
  geometry?: ObjGeometry;
}

export interface SceneProject {
  version: 1;
  title: string;
  objects: SceneObject[];
}

export const primitiveNames: Record<PrimitiveKind, string> = {
  cube: "立方体", sphere: "球体", cylinder: "圆柱体", plane: "平面",
};

const kinds: ObjectKind[] = ["cabinet", "speakers", "cube", "sphere", "cylinder", "plane", "obj"];

function createObject(kind: ObjectKind, name: string, color: string, position: Vector): SceneObject {
  return {
    id: crypto.randomUUID(), kind, name, color, position,
    rotation: [0, 0, 0], scale: [1, 1, 1], roughness: 0.44, metalness: 0, visible: true,
  };
}

export function defaultScene(): SceneProject {
  const cabinet = createObject("cabinet", "箱体", "#ad7654", [0, 1.07, 0]);
  cabinet.roughness = 0.63;
  const speakers = createObject("speakers", "扬声单元", "#404748", [0, 1.07, 0.67]);
  return { version: 1, title: "弧箱 A01 · 桌面音箱", objects: [cabinet, speakers] };
}

export function newProject(): SceneProject {
  return { version: 1, title: "未命名场景", objects: [createObject("cube", "立方体", "#bb825f", [0, 0.5, 0])] };
}

export function addPrimitive(project: SceneProject, kind: PrimitiveKind): SceneObject {
  const right = Math.max(-1, ...project.objects.map(object => object.position[0])) + (project.objects.length ? 1.45 : 1);
  return createObject(kind, objectName(project, primitiveNames[kind]), "#bb825f", [clampTransform("position", right), kind === "plane" ? 0.005 : 0.5, 0]);
}

function objectName(project: SceneProject, base: string) {
  let name = base;
  let suffix = 1;
  while (project.objects.some(object => object.name === name)) {
    name = `${base} ${String(suffix++).padStart(2, "0")}`;
  }
  return name;
}

function checkMeshCapacity(project: SceneProject, geometry: ObjGeometry) {
  if (project.objects.filter(object => object.kind === "obj").length >= maxSceneObjCount) {
    throw new Error("陶工程最多可包含 64 个 OBJ 网格");
  }
  const triangles = project.objects.reduce((count, object) => count + (object.geometry?.vertexCount ?? 0) / 3, 0);
  if (triangles + validateGeometrySize(geometry) > maxSceneObjTriangles) {
    throw new Error("工程中的 OBJ 三角面总数不能超过 30 万");
  }
}

export function duplicateObject(project: SceneProject, source: SceneObject): SceneObject {
  if (source.geometry) checkMeshCapacity(project, source.geometry);
  return {
    ...structuredClone(source),
    id: crypto.randomUUID(),
    name: objectName(project, source.name + " 副本"),
  };
}

export function addObj(project: SceneProject, fileName: string, geometry: ObjGeometry, center: Vector): SceneObject {
  checkMeshCapacity(project, geometry);
  const stem = fileName.replace(/\.obj$/i, "").trim() || "导入网格";
  const object = createObject("obj", objectName(project, stem), "#b4a08c", center);
  return { ...object, geometry };
}

export function clampTransform(key: TransformKey, value: number) {
  if (key === "scale") return Math.max(0.01, Math.min(100, value));
  if (key === "position") return Math.max(-10_000, Math.min(10_000, value));
  return Math.max(-360_000, Math.min(360_000, value));
}

export function parseProject(contents: string): SceneProject {
  if (contents.length > maxProjectBytes) throw new Error("陶工程超过 64 MiB，无法打开");
  const data = JSON.parse(contents) as SceneProject | null;
  if (data?.version !== 1 || typeof data.title !== "string" || !Array.isArray(data.objects)) {
    throw new Error("无法读取此工程文件");
  }
  const known = new Set<string>();
  let importedTriangles = 0;
  let importedCount = 0;
  for (const object of data.objects) {
    if (object == null || typeof object.id !== "string" || known.has(object.id) || typeof object.name !== "string" ||
        !kinds.includes(object.kind) || typeof object.visible !== "boolean" ||
        typeof object.color !== "string" || !/^#[0-9a-f]{6}$/i.test(object.color) ||
        ![object.roughness, object.metalness].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
      throw new Error("工程中的对象属性无效");
    }
    for (const key of ["position", "rotation", "scale"] as const) {
      const values = object[key];
      if (!Array.isArray(values) || values.length !== 3 ||
          !values.every(value => Number.isFinite(value) && value === clampTransform(key, value))) {
        throw new Error("工程中的对象变换无效");
      }
    }
    if (object.kind === "obj") {
      importedTriangles += validateGeometrySize(object.geometry);
      importedCount++;
    }
    else if (object.geometry !== undefined) throw new Error("工程中的对象几何类型无效");
    known.add(object.id);
  }
  if (importedCount > maxSceneObjCount) throw new Error("陶工程最多可包含 64 个 OBJ 网格");
  if (importedTriangles > maxSceneObjTriangles) throw new Error("工程中的 OBJ 三角面总数不能超过 30 万");
  for (const object of data.objects) {
    if (object.geometry) validateGeometryData(object.geometry);
  }
  return data;
}
