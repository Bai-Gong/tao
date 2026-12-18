import { matchesKeybinding, parseKeybinding, type ParsedKeybinding } from "@baigong/fang";
import {
  Box, ChevronDown, ChevronRight, Circle, Cylinder, Download, Eye, EyeOff, FileBox, Focus, Grid2x2,
  Hand, Layers3, Magnet, MousePointer2, Move, Orbit, Plus, RotateCcw, Scale, Search, Square, SwatchBook, X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fileName, openObj, openProject, readLocalFile, saveDocument } from "./desktop";
import {
  addObj, addPrimitive, duplicateObject, clampTransform, defaultScene, newProject, parseProject, primitiveNames,
  type PrimitiveKind, type SceneObject, type SceneProject, type TransformKey,
} from "./model";
import { exportObj } from "./objects";
import { importObj } from "./objImport";
import { Viewport, type Tool, type ViewCommand } from "./Viewport";

type Workspace = "scene" | "model" | "materials";

const tools = [
  { id: "select", label: "选择", icon: MousePointer2, key: "Q" },
  { id: "translate", label: "移动", icon: Move, key: "G" },
  { id: "rotate", label: "旋转", icon: RotateCcw, key: "R" },
  { id: "scale", label: "缩放", icon: Scale, key: "S" },
  { id: "orbit", label: "环绕", icon: Orbit, key: "" },
  { id: "pan", label: "平移视图", icon: Hand, key: "" },
] satisfies { id: Tool; label: string; icon: typeof Box; key: string }[];

const primitiveIcons = { cube: Box, sphere: Circle, cylinder: Cylinder, plane: Square };
const vectors: { key: TransformKey; title: string; unit?: string; step: number }[] = [
  { key: "position", title: "位置", unit: "m", step: 0.05 },
  { key: "rotation", title: "旋转", unit: "°", step: 1 },
  { key: "scale", title: "缩放", step: 0.05 },
];

interface MenuAction {
  label: string;
  action: () => void;
  shortcut?: string;
  disabled?: boolean;
}

const keyNames = ["q", "g", "r", "s", "f", "delete", "backspace", "meta+z", "ctrl+z", "meta+shift+z", "ctrl+shift+z",
  "meta+n", "ctrl+n", "meta+o", "ctrl+o", "meta+s", "ctrl+s"] as const;
const keybindings = keyNames.map(sequence => parseKeybinding(sequence)!).filter(Boolean) as ParsedKeybinding[];

function ToolButton({ label, children, active, disabled, onClick }: {
  label: string; children: ReactNode; active?: boolean; disabled?: boolean; onClick: () => void;
}) {
  return <button type="button" className="icon-button" title={label} aria-label={label} aria-pressed={active}
    disabled={disabled} onClick={onClick}>{children}</button>;
}

function Menu({ actions }: { actions: MenuAction[] }) {
  return <div className="menu-popup">
    {actions.map(item => <button type="button" key={item.label} disabled={item.disabled} onClick={item.action}>
      <span>{item.label}</span>{item.shortcut && <kbd aria-hidden="true">{item.shortcut}</kbd>}
    </button>)}
  </div>;
}

function NumberField({ label, value, step, min, max, onCommit }: {
  label: string; value: number; step: number; min: number; max: number; onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const cancel = useRef(false);
  useEffect(() => { setDraft(String(value)); }, [value]);
  function apply() {
    if (cancel.current) {
      cancel.current = false;
      setDraft(String(value));
      return;
    }
    const numeric = draft.trim() ? Number(draft) : NaN;
    const next = Number.isFinite(numeric) ? Math.max(min, Math.min(max, numeric)) : value;
    setDraft(String(next));
    if (next !== value) onCommit(next);
  }
  return <span className="number-field"><input type="number" aria-label={label} value={draft} step={step} min={min} max={max}
    onBlur={apply} onChange={event => setDraft(event.currentTarget.value)}
    onKeyDown={event => {
      if (event.key === "Enter" || event.key === "Escape") {
        cancel.current = event.key === "Escape";
        event.preventDefault();
        event.currentTarget.blur();
      }
    }} /></span>;
}

export function App() {
  const [project, setProject] = useState(defaultScene);
  const [saved, setSaved] = useState(project);
  const [selectedId, setSelectedId] = useState<string | null>(() => project.objects[0]?.id ?? null);
  const [tool, setTool] = useState<Tool>("translate");
  const [workspace, setWorkspace] = useState<Workspace>("scene");
  const [inspector, setInspector] = useState<"transform" | "material">("transform");
  const [grid, setGrid] = useState(true);
  const [snap, setSnap] = useState(false);
  const [space, setSpace] = useState<"world" | "local">("world");
  const [menu, setMenu] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(true);
  const [request, setRequest] = useState<{ command: ViewCommand } | null>(null);
  const [geometry, setGeometry] = useState({ vertices: 0, triangles: 0 });
  const [path, setPath] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const projectRef = useRef(project);
  const history = useRef<{ undo: SceneProject[]; redo: SceneProject[] }>({ undo: [], redo: [] });
  const sceneFile = useRef<HTMLInputElement>(null);
  const objFile = useRef<HTMLInputElement>(null);
  const selected = project.objects.find(item => item.id === selectedId);
  const dirty = saved !== project;
  const supportsExport = project.objects.some(item => item.visible);

  function view(command: ViewCommand) { setRequest({ command }); }

  function commit(next: SceneProject) {
    history.current.undo = [...history.current.undo.slice(-49), projectRef.current];
    history.current.redo = [];
    projectRef.current = next;
    setProject(next);
  }

  function patchObject(id: string, patch: Partial<Omit<SceneObject, "id" | "kind">>) {
    const current = projectRef.current;
    const before = current.objects.find(item => item.id === id);
    if (!before || Object.entries(patch).every(([key, value]) => JSON.stringify(before[key as keyof SceneObject]) === JSON.stringify(value))) return;
    commit({ ...current, objects: current.objects.map(object => object.id === id ? { ...object, ...patch } : object) });
  }

  function updateAxis(key: TransformKey, axis: number, value: number) {
    if (!selected) return;
    const vector = [...selected[key]] as [number, number, number];
    vector[axis] = clampTransform(key, value);
    patchObject(selected.id, { [key]: vector });
  }

  function add(kind: PrimitiveKind) {
    const current = projectRef.current;
    const object = addPrimitive(current, kind);
    addObject(current, object);
    setNotice(`已添加 ${object.name}`);
  }

  function addObject(current: SceneProject, object: SceneObject) {
    commit({ ...current, objects: [...current.objects, object] });
    setSelectedId(object.id);
    setExpanded(true);
    setQuery("");
    if (tool === "orbit" || tool === "pan") setTool("translate");
    view("frame");
  }

  function removeSelected() {
    if (!selectedId) return;
    const current = projectRef.current;
    const next = current.objects.filter(item => item.id !== selectedId);
    if (next.length === current.objects.length) return;
    commit({ ...current, objects: next });
    setSelectedId(next.find(item => item.visible)?.id ?? null);
    setNotice("已删除对象");
  }

  function undo(redo = false) {
    const source = redo ? history.current.redo : history.current.undo;
    const destination = redo ? history.current.undo : history.current.redo;
    const next = source.pop();
    if (!next) return;
    destination.push(projectRef.current);
    projectRef.current = next;
    setProject(next);
    if (!next.objects.some(item => item.id === selectedId)) setSelectedId(next.objects[0]?.id ?? null);
    setNotice(redo ? "已重做" : "已撤销");
  }

  function chooseWorkspace(next: Workspace) {
    setWorkspace(next);
    setInspector(next === "materials" ? "material" : "transform");
    if (next === "model" && (tool === "orbit" || tool === "pan")) setTool("translate");
  }

  function install(next: SceneProject, newPath: string | null) {
    history.current = { undo: [], redo: [] };
    projectRef.current = next;
    setProject(next);
    setSaved(next);
    setPath(newPath);
    setSelectedId(next.objects.find(item => item.visible)?.id ?? null);
    setTool("translate");
    setExpanded(true);
    setQuery("");
    chooseWorkspace("scene");
    view(newPath ? "scene" : "reset");
  }

  function allowReplace() { return !dirty || window.confirm("当前工程有未保存的更改。继续并放弃这些更改？"); }

  function newDocument() {
    if (!busy && allowReplace()) {
      install(newProject(), null);
      setNotice("已新建工程");
    }
  }

  async function perform(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setProblem("");
    try {
      await action();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function openDocument() {
    if (!allowReplace()) return;
    void perform(async () => {
      const file = await openProject(sceneFile.current);
      if (!file) return;
      install(parseProject(file.contents), file.path);
      setNotice(`已打开 ${fileName(file.path)}`);
    });
  }

  function insertObj(name: string, contents: string) {
    const mesh = importObj(contents);
    const current = projectRef.current;
    const object = addObj(current, name, mesh.geometry, mesh.center);
    addObject(current, object);
    setNotice(`已导入 ${object.name}`);
  }

  function importDocument() {
    void perform(async () => {
      const file = await openObj(objFile.current);
      if (file) insertObj(fileName(file.path), file.contents);
    });
  }

  function saveProject(saveAs = false) {
    void perform(async () => {
      const snapshot = projectRef.current;
      const result = await saveDocument({
        name: snapshot.title, format: "tao", currentPath: saveAs ? null : path, contents: JSON.stringify(snapshot, null, 2),
      });
      if (!result) return;
      setPath(result);
      setSaved(snapshot);
      setNotice(`已保存 ${fileName(result)}`);
    });
  }

  function saveObj() {
    if (!supportsExport) return;
    void perform(async () => {
      const snapshot = projectRef.current;
      const result = await saveDocument({ name: snapshot.title, format: "obj", contents: exportObj(snapshot.objects) });
      if (result) setNotice(`已导出 ${fileName(result)}`);
    });
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { setMenu(null); setProblem(""); }
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName))) return;
      const binding = keybindings.find(item => matchesKeybinding(event, item));
      if (!binding) return;
      const command = binding.modifiers.length > 0;
      if (!command && event.repeat && ["delete", "backspace"].includes(binding.key)) return;
      event.preventDefault();
      if (command) {
        if (binding.key === "z") undo(event.shiftKey);
        else if (binding.key === "n") newDocument();
        else if (binding.key === "o") openDocument();
        else if (binding.key === "s") saveProject();
      } else {
        const activeTool = tools.find(item => item.key.toLowerCase() === binding.key);
        if (activeTool) setTool(activeTool.id);
        else if (binding.key === "f") view("frame");
        else if (binding.key === "delete" || binding.key === "backspace") removeSelected();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  useEffect(() => {
    if (!menu) return;
    function dismissal(event: MouseEvent) {
      if (event.target instanceof HTMLElement && !event.target.closest(".menu-wrapper")) setMenu(null);
    }
    window.addEventListener("mousedown", dismissal);
    return () => window.removeEventListener("mousedown", dismissal);
  }, [menu]);

  const shortcut = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+";
  const menus: [string, MenuAction[]][] = [
    ["文件", [
      { label: "新建工程", shortcut: `${shortcut}N`, action: newDocument, disabled: busy },
      { label: "打开工程", shortcut: `${shortcut}O`, action: openDocument, disabled: busy },
      { label: "导入 OBJ", action: importDocument, disabled: busy },
      { label: "保存工程", shortcut: `${shortcut}S`, action: saveProject, disabled: busy },
      { label: "工程另存为", action: () => saveProject(true), disabled: busy },
      { label: "导出 OBJ", action: saveObj, disabled: busy || !supportsExport },
    ]],
    ["编辑", [
      { label: "撤销", shortcut: `${shortcut}Z`, action: () => undo(), disabled: !history.current.undo.length },
      { label: "重做", shortcut: `⇧${shortcut}Z`, action: () => undo(true), disabled: !history.current.redo.length },
      { label: "复制对象", disabled: !selected, action: () => {
        if (!selected) return;
        try {
          addObject(projectRef.current, duplicateObject(projectRef.current, selected));
          setNotice("已在原位复制对象，可移动副本");
        } catch (error) {
          setNotice(error instanceof Error ? error.message : String(error));
        }
      } },
      { label: "重置变换", disabled: !selected, action: () => {
        if (selected) patchObject(selected.id, { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
      } },
      { label: "删除对象", shortcut: "Delete", action: removeSelected, disabled: !selected },
    ]],
    ["对象", [
      ...(Object.entries(primitiveNames) as [PrimitiveKind, string][]).map(([kind, label]) => ({ label: `添加${label}`, action: () => add(kind) })),
      { label: "移动", shortcut: "G", action: () => setTool("translate") },
      { label: "旋转", shortcut: "R", action: () => setTool("rotate") },
      { label: "缩放", shortcut: "S", action: () => setTool("scale") },
    ]],
    ["视图", [
      { label: "重置视图", action: () => view("reset") },
      { label: "聚焦所选对象", shortcut: "F", action: () => view("frame") },
      { label: "前视图", action: () => view("z") },
      { label: "顶视图", action: () => view("y") },
      { label: grid ? "隐藏网格" : "显示网格", action: () => setGrid(!grid) },
    ]],
    ["窗口", [
      { label: "场景", action: () => chooseWorkspace("scene") },
      { label: "建模", action: () => chooseWorkspace("model") },
      { label: "材质", action: () => chooseWorkspace("materials") },
    ]],
  ];
  const shown = project.objects.filter(item => !query || item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  return <div className="app">
    <header className="shell">
      <div className="menu-bar">
        <div className="brand"><span><Box size={16} /></span><strong>百工·陶</strong></div>
        <nav aria-label="应用菜单">
          {menus.map(([name, actions]) => <div className="menu-wrapper" key={name}>
            <button type="button" className="menu-trigger" aria-expanded={menu === name}
              onClick={() => setMenu(menu === name ? null : name)}
              onMouseEnter={() => { if (menu && menu !== "add") setMenu(name); }}>{name}</button>
            {menu === name && <Menu actions={actions.map(item => ({ ...item, action: () => { setMenu(null); item.action(); } }))} />}
          </div>)}
        </nav>
      </div>
      <div className="workspace-nav">
        <nav aria-label="工作区">
          {([["scene", "场景"], ["model", "建模"], ["materials", "材质"]] as const).map(([id, label]) =>
            <button type="button" key={id} aria-pressed={workspace === id} onClick={() => chooseWorkspace(id)}>{label}</button>)}
        </nav>
        <button className="primary" type="button" onClick={saveObj} disabled={!supportsExport || busy}><Download size={14} />导出模型</button>
      </div>
      <div className="document-bar"><div className="document-tab"><FileBox size={14} /><span>{project.title}{dirty ? " *" : ""}</span></div></div>
    </header>
    <main className="workbench">
      <section className="editor" aria-label="场景编辑器">
        <div className="context-bar">
          <span className="mode-label">对象模式</span>
          <span className="separator" />
          <span className="current-tool">{tools.find(item => item.id === tool)?.label}</span>
          <button type="button" onClick={() => setSpace(space === "world" ? "local" : "world")} className="context-button"
            title="切换变换坐标轴">{space === "world" ? "世界轴" : "局部轴"} <ChevronDown size={11} /></button>
          <span className="separator" />
          <button type="button" className="context-button" aria-pressed={snap} onClick={() => setSnap(!snap)}><Magnet size={13} />吸附</button>
          <button type="button" className="context-button" aria-pressed={grid} onClick={() => setGrid(!grid)}><Grid2x2 size={13} />网格</button>
          <span className="toolbar-space" />
          <button type="button" className="context-button" aria-pressed={inspector === "material"}
            onClick={() => setInspector(inspector === "material" ? "transform" : "material")}><SwatchBook size={13} />材质属性</button>
          <ToolButton label="聚焦对象" onClick={() => view("frame")}><Focus size={16} /></ToolButton>
        </div>
        <div className="viewport-row">
          <nav className="tool-rail" aria-label="视口工具栏">
            {tools.map(item => <ToolButton key={item.id} label={item.key ? `${item.label} (${item.key})` : item.label}
              active={tool === item.id} onClick={() => setTool(item.id)}><item.icon size={17} /></ToolButton>)}
            <span className="tool-divider" />
            <div className="menu-wrapper">
              <ToolButton label="添加对象" active={menu === "add"} onClick={() => setMenu(menu === "add" ? null : "add")}><Plus size={17} /></ToolButton>
              {menu === "add" && <Menu actions={(Object.entries(primitiveNames) as [PrimitiveKind, string][]).map(([kind, label]) =>
                ({ label, action: () => { setMenu(null); add(kind); } }))} />}
            </div>
            <ToolButton label="框选所选对象 (F)" onClick={() => view("frame")}><Focus size={17} /></ToolButton>
          </nav>
          <Viewport objects={project.objects} selectedId={selectedId} tool={tool} grid={grid} snap={snap} space={space} request={request}
            onSelect={setSelectedId} onChange={patchObject} onStats={setGeometry} onRequest={view} />
        </div>
        <footer className="view-status">
          <div><span>几何统计</span><output>{geometry.vertices.toLocaleString("zh-CN")} 顶点 · {geometry.triangles.toLocaleString("zh-CN")} 三角面</output></div>
          <div className="shortcuts"><span>快捷键</span><div>{[["G", "移动"], ["R", "旋转"], ["S", "缩放"], ["F", "聚焦"]].map(([key, label]) =>
            <span key={key}><kbd>{key}</kbd>{label}</span>)}</div></div>
          <button type="button" className="subtle" onClick={() => view("reset")}>重置视图</button>
        </footer>
      </section>

      <aside className="docks" aria-label="场景和属性">
        <section className="scene-tree">
          <div className="pane-title"><strong>场景树</strong><ToolButton label="添加立方体" onClick={() => add("cube")}><Plus size={16} /></ToolButton></div>
          <label className="scene-search"><Search size={13} /><input type="search" aria-label="搜索场景对象"
            placeholder="按名称搜索" value={query} onChange={event => setQuery(event.currentTarget.value)} /></label>
          <button type="button" className="scene-root" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}<Layers3 size={14} />
            <span>{project.title}</span><small>{project.objects.length} 项</small>
          </button>
          {expanded && <div className="object-list">
            {shown.map(item => {
              const Icon = item.kind in primitiveIcons ? primitiveIcons[item.kind as PrimitiveKind] : Box;
              return <div key={item.id} className={`object-row${selectedId === item.id ? " selected" : ""}${item.visible ? "" : " hidden-object"}`}>
                <button type="button" className="object-label" aria-pressed={selectedId === item.id} onClick={() => setSelectedId(item.id)}
                  onDoubleClick={() => view("frame")}><Icon size={14} /><span>{item.name}</span><small>网格</small></button>
                <ToolButton label={`${item.visible ? "隐藏" : "显示"}${item.name}`} active={!item.visible}
                  onClick={() => patchObject(item.id, { visible: !item.visible })}>{item.visible ? <Eye size={13} /> : <EyeOff size={13} />}</ToolButton>
              </div>;
            })}
            {!shown.length && <p className="empty">{query ? "没有匹配的对象" : "添加对象开始建模。"}</p>}
          </div>}
        </section>
        <section className="properties">
          <div className="pane-title object-title"><Box size={15} /><strong>{selected?.name ?? "对象属性"}</strong>
            {selected && <small>对象模式</small>}</div>
          <div className="property-tabs">
            <button type="button" aria-pressed={inspector === "transform"} onClick={() => setInspector("transform")}>变换</button>
            <button type="button" aria-pressed={inspector === "material"} onClick={() => setInspector("material")}>材质</button>
          </div>
          <div className="property-content">
            {!selected ? <p className="empty">选择对象查看属性。</p> : inspector === "transform" ? <>
              <h2><ChevronDown size={13} />对象变换</h2>
              <div className="transform-fields">
                {vectors.map(({ key, title, step, unit }) => <div className="transform-group" key={key}>
                  <h3>{title}{unit ? `（${unit}）` : ""}</h3>
                  <div className="axis-fields">
                    {["X", "Y", "Z"].map((axis, index) => <div key={axis}><span>{axis}</span>
                      <NumberField key={selected.id + axis} label={`${title} ${axis}`} value={selected[key][index]} step={step}
                        min={clampTransform(key, -Infinity)} max={clampTransform(key, Infinity)}
                        onCommit={value => updateAxis(key, index, value)} />
                    </div>)}
                  </div>
                </div>)}
              </div>
              <h2><ChevronDown size={13} />对象</h2>
              <div className="object-fields">
                <label>名称 <input key={selected.id} aria-label="对象名称" defaultValue={selected.name}
                  onBlur={event => { const name = event.currentTarget.value.trim(); if (name) patchObject(selected.id, { name }); else event.currentTarget.value = selected.name; }}
                  onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
                <button type="button" className="subtle" onClick={removeSelected}>删除所选对象</button>
              </div>
              <h2><ChevronDown size={13} />材质槽</h2>
              <button type="button" className="material-slot" onClick={() => setInspector("material")}>
                <i style={{ background: selected.color }} />{selected.kind === "cabinet" ? "箱体饰面" : "表面材质"}<ChevronRight size={14} />
              </button>
            </> : <>
              <h2><ChevronDown size={13} />表面材质</h2>
              <div className="material-fields">
                <label>基础颜色 <input type="color" aria-label="基础颜色" value={selected.color}
                  onChange={event => patchObject(selected.id, { color: event.currentTarget.value })} /></label>
                <div className="material-number"><span>粗糙度</span><NumberField key={selected.id + "roughness"} label="粗糙度"
                  value={selected.roughness} step={0.05} min={0} max={1} onCommit={roughness => patchObject(selected.id, { roughness })} /></div>
                <div className="material-number"><span>金属度</span><NumberField key={selected.id + "metalness"} label="金属度"
                  value={selected.metalness} step={0.05} min={0} max={1} onCommit={metalness => patchObject(selected.id, { metalness })} /></div>
              </div>
            </>}
          </div>
        </section>
      </aside>
    </main>
    <footer className="statusbar"><span><i /> <span role="status">{busy ? "处理中" : notice || (dirty ? "未保存" : path ? "已保存" : "就绪")}</span></span>
      <span>公制单位 · 米</span></footer>
    {problem && <div className="notice" role="alert"><span>{problem}</span><ToolButton label="关闭提示" onClick={() => setProblem("")}><X size={16} /></ToolButton></div>}
    <input ref={sceneFile} type="file" hidden accept=".tao" onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void perform(async () => {
        install(parseProject(await readLocalFile(file, "tao")), file.name);
        setNotice(`已打开 ${file.name}`);
      });
    }} />
    <input ref={objFile} type="file" hidden accept=".obj" onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void perform(async () => insertObj(file.name, await readLocalFile(file, "obj")));
    }} />
  </div>;
}
