export const maxObjBytes = 8 * 1024 * 1024;
export const maxProjectBytes = 64 * 1024 * 1024;
export const maxObjTriangles = 150_000;
export const maxSceneObjTriangles = 300_000;
export const maxSceneObjCount = 64;
export const maxObjCoordinate = 10_000;

export interface ObjGeometry {
  vertexCount: number;
  positions: string;
  normals: string;
  uvs?: string;
}

const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const base64Size = (bytes: number) => Math.ceil(bytes / 3) * 4;

export function encodeFloats(values: Float32Array): string {
  let bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  if (!littleEndian) {
    const view = new DataView(new ArrayBuffer(values.byteLength));
    values.forEach((value, index) => view.setFloat32(index * 4, value, true));
    bytes = new Uint8Array(view.buffer);
  }
  const chunks: string[] = [];
  // The chunk size is a multiple of three so only the last chunk has padding.
  const size = 12_288;
  for (let offset = 0; offset < bytes.length; offset += size) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + size))));
  }
  return chunks.join("");
}

export function decodeFloats(encoded: string, count: number): Float32Array<ArrayBuffer> {
  const byteCount = count * 4;
  const fail = () => new Error("工程中的 OBJ 几何数据不完整");
  if (typeof encoded !== "string" || encoded.length !== base64Size(byteCount)) throw fail();
  let decoded: string;
  try {
    decoded = atob(encoded);
  } catch {
    throw fail();
  }
  if (decoded.length !== byteCount) throw fail();
  const bytes = new Uint8Array(byteCount);
  for (let index = 0; index < byteCount; index++) bytes[index] = decoded.charCodeAt(index);
  const values = new Float32Array(bytes.buffer);
  if (!littleEndian) {
    const view = new DataView(bytes.buffer);
    for (let index = 0; index < count; index++) values[index] = view.getFloat32(index * 4, true);
  }
  if (!values.every(Number.isFinite)) throw fail();
  return values;
}

export function validateGeometrySize(geometry: ObjGeometry | undefined): number {
  const vertices = geometry?.vertexCount ?? 0;
  if (!Number.isSafeInteger(vertices) || vertices < 3 || vertices % 3 !== 0 || vertices > maxObjTriangles * 3 ||
      !geometry || typeof geometry.positions !== "string" || typeof geometry.normals !== "string" ||
      geometry.positions.length !== base64Size(vertices * 12) || geometry.normals.length !== base64Size(vertices * 12) ||
      (geometry.uvs !== undefined && (typeof geometry.uvs !== "string" || geometry.uvs.length !== base64Size(vertices * 8)))) {
    throw new Error("工程中的 OBJ 几何数据不完整");
  }
  return vertices / 3;
}

export function validateGeometryData(geometry: ObjGeometry) {
  const positions = decodeFloats(geometry.positions, geometry.vertexCount * 3);
  const normals = decodeFloats(geometry.normals, geometry.vertexCount * 3);
  const uvs = geometry.uvs === undefined ? null : decodeFloats(geometry.uvs, geometry.vertexCount * 2);
  if (!positions.every(value => Math.abs(value) <= maxObjCoordinate) ||
      !normals.every(value => Math.abs(value) <= 1_000_000) ||
      (uvs && !uvs.every(value => Math.abs(value) <= 1_000_000))) {
    throw new Error("工程中的 OBJ 几何数值超出范围");
  }
}
