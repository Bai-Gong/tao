import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

export const fileName = (path: string) => path.split(/[/\\]/).at(-1) ?? path;
const extensionOf = (path: string) => fileName(path).split(".").at(-1)?.toLowerCase();
const withExtension = (path: string, format: string) => extensionOf(path) === format ? path : `${path}.${format}`;

export async function openProject(input: HTMLInputElement | null) {
  if (!isTauri()) {
    input?.click();
    return null;
  }
  const path = await open({ title: "打开陶工程", filters: [{ name: "百工·陶工程", extensions: ["tao"] }] });
  if (typeof path !== "string") return null;
  const contents = await invoke<string>("read_scene", { path });
  return { path, contents };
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
