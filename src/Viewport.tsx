import { useEffect, useRef, useState } from "react";
import {
  Box3, BoxHelper, Color, DirectionalLight, GridHelper, Group, HemisphereLight, MathUtils, MOUSE,
  PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, ShadowMaterial, Vector2, Vector3,
  WebGLRenderer, Mesh, type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { applyObject, disposeObjects, makeObject, stats } from "./objects";
import { clampTransform, type SceneObject, type TransformKey, type Vector } from "./model";

export type Tool = "select" | "translate" | "rotate" | "scale" | "orbit" | "pan";
export type ViewCommand = "reset" | "frame" | "scene" | "x" | "y" | "z";

interface ViewportProps {
  objects: SceneObject[];
  selectedId: string | null;
  tool: Tool;
  grid: boolean;
  snap: boolean;
  space: "world" | "local";
  request: { command: ViewCommand } | null;
  onSelect: (id: string | null) => void;
  onChange: (id: string, next: Pick<SceneObject, TransformKey>) => void;
  onStats: (values: { vertices: number; triangles: number }) => void;
  onRequest: (command: ViewCommand) => void;
}

interface Runtime {
  update: (s: ViewportProps) => void;
  view: (command: ViewCommand) => void;
}

const homeCamera = new Vector3(4.2, 3.6, 5.5);
const homeTarget = new Vector3(0.12, 1.08, 0);
const axisVectors = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) };
const round = (number: number) => Math.round(number * 1000) / 1000;
const tuple = (values: number[], key: TransformKey) => values.map(value => clampTransform(key, round(value))) as Vector;

export function Viewport(props: ViewportProps) {
  const container = useRef<HTMLDivElement>(null);
  const gizmo = useRef<HTMLDivElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const callbacks = useRef(props);
  callbacks.current = props;
  const [error, setError] = useState("");
  const [viewName, setViewName] = useState("用户透视");

  useEffect(() => {
    const host = container.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", "可交互 3D 视口");
    canvas.tabIndex = 0;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    } catch {
      setError("此系统没有可用的 WebGL 2。请检查显卡驱动和系统 WebView 后重新启动陶。");
      return;
    }
    host.append(canvas);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;

    const scene = new Scene();
    scene.background = new Color("#2a2a2a");
    const model = new Group();
    scene.add(model);
    const camera = new PerspectiveCamera(33, 1, 0.05, 200);
    camera.position.copy(homeCamera);
    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(homeTarget);
    controls.minDistance = 0.3;
    controls.maxDistance = 105;
    controls.maxPolarAngle = Math.PI * 0.95;
    controls.mouseButtons.MIDDLE = MOUSE.ROTATE;
    controls.mouseButtons.RIGHT = MOUSE.PAN;
    controls.update();

    const hemisphere = new HemisphereLight("#fff2e8", "#596379", 2.05);
    const key = new DirectionalLight("#ffe2c3", 1.8);
    key.position.set(1.6, 5.0, 4.3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -8;
    key.shadow.bias = -0.00045;
    key.shadow.normalBias = 0.013;
    const fill = new DirectionalLight("#adbfeb", 1.2);
    fill.position.set(-3, 1, -4);
    scene.add(hemisphere, key, fill);
    const plane = new Mesh(new PlaneGeometry(140, 140), new ShadowMaterial({ opacity: 0.32 }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = -0.027;
    plane.receiveShadow = true;
    plane.material.depthWrite = false;
    scene.add(plane);
    const grid = new GridHelper(42, 42, "#5a504e", "#454545");
    grid.position.y = 0.004;
    grid.renderOrder = 1;
    grid.material.transparent = true;
    grid.material.depthWrite = false;
    scene.add(grid);

    const transform = new TransformControls(camera, canvas);
    transform.setSize(0.76);
    scene.add(transform.getHelper());
    let boundingBox: BoxHelper | null = null;
    const items = new Map<string, Group>();
    let requestFrame = 0;
    let dragging = false;
    let disposed = false;

    function updateAxes() {
      const control = gizmo.current;
      if (!control) return;
      const inverse = camera.quaternion.clone().invert();
      for (const [name, axis] of Object.entries(axisVectors)) {
        const item = control.querySelector<HTMLElement>(`[data-axis="${name}"]`);
        if (!item) continue;
        const offset = axis.clone().applyQuaternion(inverse);
        item.style.transform = `translate(${16 * offset.x}px,${-16 * offset.y}px)`;
        item.style.zIndex = offset.z >= 0 ? "2" : "1";
      }
    }

    function render() {
      requestFrame = 0;
      if (disposed) return;
      if (boundingBox?.visible) boundingBox.update();
      renderer.render(scene, camera);
      updateAxes();
    }

    function draw() {
      if (!disposed && !requestFrame) requestFrame = requestAnimationFrame(render);
    }

    function resize() {
      const { clientWidth, clientHeight } = host!;
      if (!clientWidth || !clientHeight) return;
      renderer.setSize(clientWidth, clientHeight);
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
      draw();
    }

    const observer = new ResizeObserver(resize);
    observer.observe(host);
    let viewMode = "用户透视";
    let changedByPreset = false;
    controls.addEventListener("change", () => {
      draw();
      if (!changedByPreset && viewMode !== "用户透视") {
        viewMode = "用户透视";
        setViewName(viewMode);
      }
    });
    transform.addEventListener("change", draw);
    transform.addEventListener("dragging-changed", event => {
      dragging = event.value === true;
      controls.enabled = !dragging;
    });
    transform.addEventListener("mouseUp", () => {
      const item = transform.object;
      if (!item) return;
      const rotation = [item.rotation.x, item.rotation.y, item.rotation.z].map(MathUtils.radToDeg);
      callbacks.current.onChange(item.userData.id as string, {
        position: tuple(item.position.toArray(), "position"),
        rotation: tuple(rotation, "rotation"),
        scale: tuple(item.scale.toArray(), "scale"),
      });
    });

    let down: { x: number; y: number; target: EventTarget | null } | null = null;
    function setMouse(tool: Tool, event?: PointerEvent) {
      const navigate = tool === "orbit" || tool === "pan";
      controls.mouseButtons.LEFT = event?.altKey || tool === "orbit" ? MOUSE.ROTATE : tool === "pan" ? MOUSE.PAN : null;
      transform.enabled = !navigate && !(event?.altKey || (event && event.button !== 0));
    }
    function pointerDown(event: PointerEvent) {
      setMouse(callbacks.current.tool, event);
      down = event.button === 0 && !event.altKey && callbacks.current.tool !== "orbit" && callbacks.current.tool !== "pan"
        ? { x: event.clientX, y: event.clientY, target: event.target }
        : null;
    }

    function pointerUp(event: PointerEvent) {
      const started = down;
      down = null;
      if (!started || started.target !== canvas || Math.hypot(event.clientX - started.x, event.clientY - started.y) > 4 ||
          dragging || transform.axis !== null) return;
      const rect = canvas.getBoundingClientRect();
      const point = new Vector2(
        (event.clientX - rect.left) / rect.width * 2 - 1,
        -(event.clientY - rect.top) / rect.height * 2 + 1,
      );
      const raycaster = new Raycaster();
      raycaster.setFromCamera(point, camera);
      const hit = raycaster.intersectObjects([...items.values()].filter(item => item.visible), true)[0];
      let target: Object3D | undefined = hit?.object;
      while (target && !target.userData.id) target = target.parent ?? undefined;
      callbacks.current.onSelect(target?.userData.id ?? null);
    }

    function cancelPointer() {
      down = null;
      if (dragging) {
        transform.reset();
        transform.pointerUp(null);
      }
    }

    function contextLost(event: Event) {
      event.preventDefault();
      setError("3D 图形上下文中断，正在等待系统恢复。");
    }

    function contextRestored() {
      setError("");
      draw();
    }

    canvas.addEventListener("pointerdown", pointerDown, true);
    canvas.addEventListener("pointerup", pointerUp, true);
    canvas.addEventListener("pointercancel", cancelPointer);
    canvas.addEventListener("webglcontextlost", contextLost);
    canvas.addEventListener("webglcontextrestored", contextRestored);

    function selectBox(item?: Group) {
      if (boundingBox) {
        boundingBox.removeFromParent();
        boundingBox.geometry.dispose();
        boundingBox.material.dispose();
        boundingBox = null;
      }
      if (!item) return;
      boundingBox = new BoxHelper(item, "#d69a6c");
      boundingBox.material.transparent = true;
      boundingBox.material.opacity = 0.55;
      scene.add(boundingBox);
    }

    let lastSelected: Group | undefined;
    let lastObjects: SceneObject[] | undefined;
    function update(next: ViewportProps) {
      if (lastObjects !== next.objects) {
        const present = new Map(next.objects.map(item => [item.id, item]));
        for (const [id, item] of items) {
          const object = present.get(id);
          if (object && object.kind === item.userData.kind && object.geometry === item.userData.geometry) continue;
          if (transform.object === item) transform.detach();
          disposeObjects(item);
          item.removeFromParent();
          items.delete(id);
        }
        for (const data of next.objects) {
          const cached = items.get(data.id);
          if (cached) applyObject(cached, data);
          else {
            const item = makeObject(data);
            items.set(data.id, item);
            model.add(item);
          }
        }
        callbacks.current.onStats(stats(model));
        lastObjects = next.objects;
      }
      const selected = next.selectedId ? items.get(next.selectedId) : undefined;
      const visible = selected?.visible ? selected : undefined;
      if (lastSelected !== visible) {
        selectBox(visible);
        lastSelected = visible;
      }
      if (!dragging) {
        setMouse(next.tool);
        const transformTool = next.tool === "translate" || next.tool === "rotate" || next.tool === "scale";
        if (visible && transformTool) {
          transform.setMode(next.tool as "translate" | "rotate" | "scale");
          transform.setSpace(next.space);
          transform.setTranslationSnap(next.snap ? 0.25 : null);
          transform.setRotationSnap(next.snap ? MathUtils.degToRad(15) : null);
          transform.setScaleSnap(next.snap ? 0.1 : null);
          if (transform.object !== visible) transform.attach(visible);
        } else if (transform.object) {
          transform.detach();
        }
      }
      grid.visible = next.grid;
      draw();
    }

    function view(command: ViewCommand) {
      changedByPreset = true;
      if (command === "reset") {
        camera.position.copy(homeCamera);
        controls.target.copy(homeTarget);
        camera.near = 0.05;
        camera.far = 200;
        controls.minDistance = 0.3;
        controls.maxDistance = 105;
        camera.updateProjectionMatrix();
        viewMode = "用户透视";
      } else if (command === "frame" || command === "scene") {
        const box = new Box3();
        if (command === "frame" && lastSelected) box.expandByObject(lastSelected);
        else for (const item of items.values()) {
          if (item.visible) box.expandByObject(item);
        }
        if (!box.isEmpty()) {
          const center = box.getCenter(new Vector3());
          const size = box.getSize(new Vector3());
          const radius = Math.max(size.length() / 2, 0.0005);
          const verticalHalfFov = MathUtils.degToRad(camera.fov / 2);
          const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * camera.aspect);
          const distance = radius / Math.sin(Math.min(verticalHalfFov, horizontalHalfFov)) * 1.15;
          camera.near = Math.min(0.05, distance / 100);
          camera.far = Math.max(200, distance * 8);
          controls.minDistance = Math.min(0.3, distance / 5);
          controls.maxDistance = Math.max(105, distance * 4);
          camera.updateProjectionMatrix();
          const direction = camera.position.clone().sub(controls.target).normalize();
          controls.target.copy(center);
          camera.position.copy(center).addScaledVector(direction, distance);
        }
        viewMode = "用户透视";
      } else {
        const distance = Math.max(controls.getDistance(), 1.5);
        camera.position.copy(controls.target).addScaledVector(axisVectors[command], distance);
        if (command === "y") camera.position.z += 0.0002;
        viewMode = command === "x" ? "右视图" : command === "y" ? "顶视图" : "前视图";
      }
      controls.update();
      changedByPreset = false;
      setViewName(viewMode);
      draw();
    }

    runtime.current = { update, view };
    resize();
    return () => {
      disposed = true;
      runtime.current = null;
      cancelAnimationFrame(requestFrame);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", pointerDown, true);
      canvas.removeEventListener("pointerup", pointerUp, true);
      canvas.removeEventListener("pointercancel", cancelPointer);
      canvas.removeEventListener("webglcontextlost", contextLost);
      canvas.removeEventListener("webglcontextrestored", contextRestored);
      transform.dispose();
      controls.dispose();
      disposeObjects(model);
      selectBox();
      plane.geometry.dispose();
      plane.material.dispose();
      key.dispose();
      grid.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    runtime.current?.update(props);
  }, [props]);

  useEffect(() => {
    if (props.request) runtime.current?.view(props.request.command);
  }, [props.request]);

  const selected = props.objects.find(item => item.id === props.selectedId);
  return <div className="viewport">
    <div className="viewport-canvas" ref={container} />
    <div className="view-label"><strong>{viewName}</strong><span>{selected ? `${selected.name} / 对象模式` : "对象模式"}</span></div>
    <div className="axis-control" ref={gizmo} role="group" aria-label="坐标轴视角">
      {(["z", "x", "y"] as const).map(axis => <button type="button" key={axis} data-axis={axis}
        aria-label={axis === "x" ? "右视图" : axis === "y" ? "顶视图" : "前视图"}
        onClick={() => props.onRequest(axis)}>{axis.toUpperCase()}</button>)}
    </div>
    {error && <div role="alert" className="viewport-error">{error}</div>}
  </div>;
}
