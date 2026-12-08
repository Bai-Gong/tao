export type ObjectKind = "cabinet" | "speakers" | "cube" | "sphere" | "cylinder" | "plane";
export type PrimitiveKind = Exclude<ObjectKind, "cabinet" | "speakers">;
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
}

export interface SceneProject {
  version: 1;
  title: string;
  objects: SceneObject[];
}

export const primitiveNames: Record<PrimitiveKind, string> = {
  cube: "立方体", sphere: "球体", cylinder: "圆柱体", plane: "平面",
};

const kinds: ObjectKind[] = ["cabinet", "speakers", "cube", "sphere", "cylinder", "plane"];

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
  const base = primitiveNames[kind];
  let name = base;
  let suffix = 1;
  while (project.objects.some(object => object.name === name)) {
    name = `${base} ${String(suffix++).padStart(2, "0")}`;
  }
  const right = Math.max(-1, ...project.objects.map(object => object.position[0])) + (project.objects.length ? 1.45 : 1);
  return createObject(kind, name, "#bb825f", [clampTransform("position", right), kind === "plane" ? 0.005 : 0.5, 0]);
}

export function clampTransform(key: TransformKey, value: number) {
  if (key === "scale") return Math.max(0.01, Math.min(100, value));
  if (key === "position") return Math.max(-10_000, Math.min(10_000, value));
  return Math.max(-360_000, Math.min(360_000, value));
}

export function parseProject(contents: string): SceneProject {
  const data = JSON.parse(contents) as SceneProject | null;
  if (data?.version !== 1 || typeof data.title !== "string" || !Array.isArray(data.objects)) {
    throw new Error("无法读取此工程文件");
  }
  const known = new Set<string>();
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
    known.add(object.id);
  }
  return data;
}
