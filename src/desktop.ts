import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { maxObjBytes, maxProjectBytes } from "./objGeometry";

export const fileName = (path: string) => path.split(/[/\\]/).at(-1) ?? path;
const extensionOf = (path: string) => fileName(path).split(".").at(-1)?.toLowerCase();
const withExtension = (path: string, format: string) => extensionOf(path) === format ? path : `${path}.${format}`;

async function openFile(input: HTMLInputElement | null, format: "tao" | "obj") {
  if (!isTauri()) {
    input?.click();
    return null;
  }
  const isProject = format === "tao";
  const path = await open({
    title: isProject ? "打开陶工程" : "导入 OBJ",
    filters: [{ name: isProject ? "百工·陶工程" : "Wavefront OBJ", extensions: [format] }],
  });
  if (typeof path !== "string") return null;
  const contents = await invoke<string>(isProject ? "read_scene" : "read_obj", { path });
  return { path, contents };
}

export const openProject = (input: HTMLInputElement | null) => openFile(input, "tao");
export const openObj = (input: HTMLInputElement | null) => openFile(input, "obj");

export async function readLocalFile(file: File, format: "tao" | "obj") {
  const isProject = format === "tao";
  if (extensionOf(file.name) !== format) throw new Error(isProject ? "请选择 .tao 工程文件" : "请选择 .obj 文件");
  if (file.size > (isProject ? maxProjectBytes : maxObjBytes)) {
    throw new Error(isProject ? "陶工程超过 64 MiB，无法打开" : "OBJ 超过 8 MiB，无法导入");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error("无法读取文件，请确认它使用 UTF-8 编码");
  }
}

export async function saveDocument({ name, format, contents, currentPath }: {
  name: string;
  format: "tao" | "obj";
  contents: string;
  currentPath?: string | null;
}) {
  if (isTauri()) {
    const requested = currentPath ?? await save({
      defaultPath: withExtension(name, format), title: format === "tao" ? "保存陶工程" : "导出 OBJ",
      filters: [{ name: format === "tao" ? "百工·陶工程" : "Wavefront OBJ", extensions: [format] }],
    });
    if (!requested) return null;
    const path = withExtension(requested, format);
    await invoke("write_scene", { path, contents });
    return path;
  }
  const download = document.createElement("a");
  const url = URL.createObjectURL(new Blob([contents], { type: format === "tao" ? "application/json" : "text/plain" }));
  download.download = withExtension(name, format);
  download.href = url;
  download.click();
  // WebKit reads the blob asynchronously after the click.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return download.download;
}
