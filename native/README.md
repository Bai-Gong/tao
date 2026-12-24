# 百工·陶原生预览

需要 Qt 6.10 Quick、QuickControls2、Concurrent、Test 和已安装的 Fang 0.1.0。把安装前缀加入 CMAKE_PREFIX_PATH，在陶仓库执行以下命令。

```sh
cmake -S native -B build-native -DCMAKE_BUILD_TYPE=Release
cmake --build build-native
ctest --test-dir build-native --output-on-failure
cmake --install build-native --prefix "$HOME/BaiGongPreview"
```

## 工作流

- 打开 .tao 工程，或将 UTF-8 OBJ 拖入场景。每次导入成为一个独立对象，工程以 v1 的小端 Float32 和 Base64 内嵌坐标、法线与 UV。另存前重新解析并原子写入。导出 OBJ 仅包含可见对象，写入变换后的坐标与法线。
- 左键拾取，中键环绕，右键或 Shift 加中键平移，滚轮缩放。视口有焦点时按 G、R、S 切换工具，拖动 X/Y/Z 字母操作。按 Esc 取消拖动，按 F 聚焦。右侧调整对象、变换和材质，工具栏可切换局部坐标与吸附。
- 场景历史保留 64 步。单个 OBJ 上限 8 MiB 和 15 万三角面，工程上限 64 MiB、64 个导入网格及合计 30 万导入三角面。含内置形体时，预览限制为 1 万个对象和 150 万三角面。

## 验证与差异

tests/v1.tao 是用旧版默认场景和 OBJ 导入器生成的固定样本。测试核对旧工程往返、原网格移走后重开、损坏文件保护、鼠标手柄、深度拾取和 10 万三角面合成样本。设置 TAO_VERIFY_DIR 为已有临时目录可生成 native.tao 供旧版复核。

视口为 Qt Quick 中的 C++ 软件光栅化器，包含透视、深度、法线和近裁剪。默认箱体的圆角、光照和阴影与 Three.js 有差异。大网格性能仍需在实际显卡与第三方模型上对照。OBJ 沿用扇形三角化，不解析外部材质或贴图。首次迁移请另存副本，旧入口仍可用。
