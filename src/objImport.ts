import { Box3, Mesh, Vector3, type BufferAttribute, type Group } from "three";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import type { Vector } from "./model";
import { encodeFloats, maxObjBytes, maxObjCoordinate, maxObjTriangles, type ObjGeometry } from "./objGeometry";

const maxFields = 1_024;
const maxGroups = 1_024;
const maxLineLength = 65_536;
const decimal = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const indexToken = /^[-+]?\d+$/;

function sanitizeObj(source: string) {
  if (source.length > maxObjBytes) throw new Error("OBJ 超过 8 MiB，无法导入");
  const sanitized: string[] = [];
  let vertices = 0;
  let normals = 0;
  let uvs = 0;
  let groups = 0;
  let triangles = 0;
  // The same newline and continuation conventions as OBJLoader.
  const lines = source.replace(/\r\n?/g, "\n").replace(/\\\n/g, " ").split("\n");
  for (const [index, raw] of lines.entries()) {
    const fail = (reason: string): never => { throw new Error(`OBJ 第 ${index + 1} 行：${reason}`); };
    if (raw.length > maxLineLength) fail("内容过长");
    const content = raw.split("#", 1)[0].trim();
    if (!content) continue;
    const [kind, ...fields] = content.split(/\s+/);
    if (kind === "v" || kind === "vn" || kind === "vt") {
      const count = kind === "vt" ? 2 : 3;
      const limit = kind === "v" ? maxObjCoordinate : 1_000_000;
      const required = kind === "vt" && fields.length === 1 ? [...fields, "0"] : fields.slice(0, count);
      if (required.length !== count || required.some(field => !decimal.test(field) || Math.abs(Number(field)) > limit)) {
        fail("顶点、法线或 UV 含无效数值");
      }
      if (kind === "v") vertices++;
      else if (kind === "vn") normals++;
      else uvs++;
      sanitized.push(`${kind} ${required.join(" ")}`);
    } else if (kind === "f") {
      if (fields.length < 3 || fields.length > maxFields) fail("面必须包含 3 到 1024 个顶点");
      triangles += fields.length - 2;
      if (triangles > maxObjTriangles) fail("三角面超过 15 万");
      const limits = [vertices, uvs, normals];
      for (const field of fields) {
        const parts = field.split("/");
        if (!parts[0] || parts.length > 3) fail("面索引格式错误");
        for (const [partIndex, part] of parts.entries()) {
          if (!part && partIndex > 0) continue;
          const value = Number(part);
          if (!indexToken.test(part) || !Number.isSafeInteger(value) || value === 0 || Math.abs(value) > limits[partIndex]) {
            fail("面索引超出已定义的顶点、UV 或法线");
          }
        }
      }
      sanitized.push(`f ${fields.join(" ")}`);
    } else if (kind === "g" || kind === "o") {
      if (++groups > maxGroups) fail("分组超过 1024 个");
      sanitized.push(content);
    } else if (kind === "s") {
      sanitized.push(content);
    }
  }
  if (!triangles) throw new Error("OBJ 中没有可导入的多边形");
  return { text: sanitized.join("\n"), vertexCount: triangles * 3 };
}

function disposeSource(root: Group) {
  root.traverse(item => {
    if (!(item instanceof Mesh)) return;
    item.geometry.dispose();
    const materials = Array.isArray(item.material) ? item.material : [item.material];
    for (const material of materials) material.dispose();
  });
}

export function importObj(source: string): { geometry: ObjGeometry; center: Vector } {
  const input = sanitizeObj(source);
  const parsed = new OBJLoader().parse(input.text);
  try {
    const positions = new Float32Array(input.vertexCount * 3);
    const normals = new Float32Array(input.vertexCount * 3);
    const uvs = new Float32Array(input.vertexCount * 2);
    const bounds = new Box3();
    const vertex = new Vector3();
    const side = new Vector3();
    const other = new Vector3();
    const boundsStart = new Vector3();
    let anyUvs = false;
    let anyFace = false;
    let vertexOffset = 0;
    parsed.traverse(item => {
      if (!(item instanceof Mesh)) return;
      const position = item.geometry.getAttribute("position") as BufferAttribute;
      const normal = item.geometry.getAttribute("normal") as BufferAttribute;
      const uv = item.geometry.getAttribute("uv") as BufferAttribute | undefined;
      if (vertexOffset + position.count > input.vertexCount || position.count !== normal.count || (uv && position.count !== uv.count)) {
        throw new Error("OBJ 网格的数据长度不一致");
      }
      positions.set(position.array, vertexOffset * 3);
      normals.set(normal.array, vertexOffset * 3);
      if (uv) {
        anyUvs = true;
        uvs.set(uv.array, vertexOffset * 2);
      }
      for (let index = 0; index < position.count; index++) {
        vertex.fromBufferAttribute(position, index);
        bounds.expandByPoint(vertex);
        if (anyFace) continue;
        if (index % 3 === 0) boundsStart.copy(vertex);
        else if (index % 3 === 1) side.subVectors(vertex, boundsStart);
        else anyFace = other.subVectors(vertex, boundsStart).cross(side).lengthSq() > 0;
      }
      vertexOffset += position.count;
    });
    if (vertexOffset !== input.vertexCount || !positions.every(Number.isFinite) || !normals.every(Number.isFinite) ||
        !uvs.every(Number.isFinite)) {
      throw new Error("OBJ 网格含无效数据");
    }
    if (!anyFace || bounds.isEmpty()) throw new Error("OBJ 没有可显示的多边形");
    const center = bounds.getCenter(new Vector3());
    for (let index = 0; index < positions.length; index += 3) {
      positions[index] -= center.x;
      positions[index + 1] -= center.y;
      positions[index + 2] -= center.z;
    }
    return {
      center: center.toArray(),
      geometry: {
        vertexCount: vertexOffset, positions: encodeFloats(positions), normals: encodeFloats(normals),
        ...(anyUvs ? { uvs: encodeFloats(uvs) } : {}),
      },
    };
  } finally {
    disposeSource(parsed);
  }
}
