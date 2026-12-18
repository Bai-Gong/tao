import { describe, expect, it } from "vitest";
import { addObj, duplicateObject, defaultScene, parseProject, type SceneProject } from "../src/model";
import { decodeFloats, maxObjTriangles } from "../src/objGeometry";
import { importObj } from "../src/objImport";
import { exportObj } from "../src/objects";

const quad = `# A single UV-mapped quad
o 底面
v 2 1 0
v 4 1 0
v 4 3 0
v 2 3 0
vt 0
vt 1 0
vt 1 1
vt 0 1
f -4/1 -3/2 -2/3 -1/4 # negative vertex indices
`;

const triangle = `v 0 0 0
v 1 0 0
v 0 1 0
f 1 2 3
`;

function emptyScene(): SceneProject {
  return { version: 1, title: "几何往返", objects: [] };
}

describe("OBJ 导入", () => {
  it("保留 UV 并将旋转轴放在网格中心", () => {
    const { geometry, center } = importObj(quad);
    expect(center).toEqual([3, 2, 0]);
    expect(geometry.vertexCount).toBe(6);
    expect(decodeFloats(geometry.positions, 18).slice(0, 3)).toEqual(new Float32Array([-1, -1, 0]));
    expect(decodeFloats(geometry.uvs!, 12).slice(0, 2)).toEqual(new Float32Array([0, 0]));
    expect(decodeFloats(geometry.normals, 18).every(Number.isFinite)).toBe(true);
  });

  it("连续导入同名文件，分别变换，重开后导出两个网格", () => {
    const project = emptyScene();
    const firstMesh = importObj(quad);
    const first = addObj(project, "面片.obj", firstMesh.geometry, firstMesh.center);
    project.objects.push(first);
    const secondMesh = importObj(triangle);
    const second = addObj(project, "面片.OBJ", secondMesh.geometry, secondMesh.center);
    project.objects.push(second);
    expect(first.id).not.toBe(second.id);
    expect(second.name).toBe("面片 01");
    first.position[0] += 5;
    second.scale[0] = 2;
    second.position[2] = 4;
    const reopened = parseProject(JSON.stringify(project));
    expect(reopened).toEqual(project);
    const text = exportObj(reopened.objects);
    expect(text.match(/^f /gm)).toHaveLength(3);
    expect(text.match(/^vt /gm)).toHaveLength(6);
    expect(text).toContain("v 7 1 0");
    expect(text).toContain("v -0.5 0 4");
  });

  it("旧陶工程仍可打开", () => {
    const legacy = defaultScene();
    expect(parseProject(JSON.stringify(legacy))).toEqual(legacy);
  });

  it.each([
    ["v 0 0 0\np 1", "没有可导入"],
    [triangle.replace("f 1 2 3", "f 1 2 99"), "索引超出"],
    [triangle.replace("f 1 2 3", "f 0 2 3"), "索引超出"],
    [triangle.replace("f 1 2 3", "f -4 -2 -1"), "索引超出"],
    [triangle.replace("v 0 1 0", "v NaN 1 0"), "无效数值"],
    ["v 0 0 0\nv 1 0 0\nv 2 0 0\nf 1 2 3", "没有可显示"],
    [`v 0 0 0\nv 1 0 0\nv 0 1 0\n${"f 1 2 3\n".repeat(maxObjTriangles + 1)}`, "超过 15 万"],
  ])("拒绝坏文件 %#", (contents, reason) => {
    expect(() => importObj(contents)).toThrow(reason);
  });

  it("拒绝工程内损坏的几何数据", () => {
    const project = emptyScene();
    const { geometry, center } = importObj(triangle);
    const item = addObj(project, "面片.obj", geometry, center);
    item.geometry!.positions = "!".repeat(item.geometry!.positions.length);
    project.objects.push(item);
    expect(() => parseProject(JSON.stringify(project))).toThrow("几何数据不完整");
  });
});

it("复制网格保留几何和独立变换，避免重名并遵守工程容量", () => {
  const project = emptyScene();
  const { geometry, center } = importObj(triangle);
  const source = addObj(project, "面片.obj", geometry, center);
  project.objects.push(source);
  const copy = duplicateObject(project, source);
  expect(copy.id).not.toBe(source.id);
  expect(copy.geometry).toEqual(source.geometry);
  expect(copy.position).not.toBe(source.position);
  project.objects.push(copy);
  expect(duplicateObject(project, source).name).not.toBe(copy.name);
  expect(parseProject(JSON.stringify(project)).objects).toHaveLength(2);
  project.objects = Array(64).fill(source);
  expect(() => duplicateObject(project, source)).toThrow("64");
});
