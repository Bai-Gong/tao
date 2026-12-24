import QtQuick
import QtQuick.Controls
import QtQuick.Dialogs
import QtQuick.Layouts
import Baigong.Fang
import Baigong.Tao

Workspace {
    id: root
    title: (backend.dirty ? "●  " : "") + backend.title + "  —  百工·陶"
    openFilters: ["陶工程及网格 (*.tao *.obj)", "陶工程 (*.tao)", "Wavefront (*.obj)"]
    onFilesChosen: files => {
        if (!files.length) return
        const file=files[0]
        if (String(file).toLowerCase().endsWith(".obj")) backend.open(file)
        else confirm(() => backend.open(file))
    }
    property string activeTool: "translate"
    property string message: ""
    property bool closingAfterDiscard: false
    readonly property bool selected: backend.selected >= 0
    statusText: backend.busy ? "正在处理文件…" : message || "左键选择    ·    中键环绕    ·    右键平移    ·    滚轮缩放    ·    F 聚焦"
    detailText: backend.objects.length + " 个对象    " + backend.faces.toLocaleString(Qt.locale(), 'f', 0) + " 个可见三角面"
    acceptDrops: !backend.busy
    function confirm(callback) {
        if (backend.busy) return
        if (!backend.dirty) { callback(); return }
        discard.next = callback
        discard.open()
    }
    onClosing: event => {
        if (backend.busy) { event.accepted = false; return }
        if (!backend.dirty || closingAfterDiscard) return
        event.accepted = false
        confirm(() => { closingAfterDiscard=true; close() })
    }
    Dialog {
        id: discard
        property var next
        title: "放弃当前场景的未保存改动？"
        anchors.centerIn: parent
        modal: true
        standardButtons: Dialog.Discard | Dialog.Cancel
        onDiscarded: { close(); if (next) next() }
    }
    Connections {
        target: backend
        function onFailed(reason) { root.report(reason) }
        function onNotice(info) { root.message=info; timer.restart() }
        function onFocusRequested(target) { search.clear(); canvas.forceActiveFocus() }
    }
    Timer { id: timer; interval: 3200; onTriggered: root.message="" }
    function save(asObj) { output.obj=asObj; output.open() }
    FileDialog {
        id: output
        property bool obj: false
        title: obj ? "导出可见网格" : "另存陶工程"
        fileMode: FileDialog.SaveFile
        nameFilters: obj ? ["Wavefront (*.obj)"] : ["陶工程 (*.tao)"]
        defaultSuffix: obj ? "obj" : "tao"
        onAccepted: backend.save(selectedFile, obj)
    }
    Action { id: fresh; text: "新建工程"; shortcut: StandardKey.New; onTriggered: root.confirm(() => backend.reset(false)) }
    Action { id: open; text: "打开 / 导入 OBJ"; shortcut: StandardKey.Open; onTriggered: root.chooseFiles() }
    Action { id: saveProject; text: "另存工程"; shortcut: StandardKey.Save; onTriggered: root.save(false) }
    Action { id: undo; text: "撤销"; enabled: backend.canUndo && !backend.busy; shortcut: StandardKey.Undo; onTriggered: backend.act("undo") }
    Action { id: redo; text: "重做"; enabled: backend.canRedo && !backend.busy; shortcut: StandardKey.Redo; onTriggered: backend.act("redo") }
    Action { id: duplicate; text: "复制对象"; enabled: root.selected && !backend.busy; shortcut: "Ctrl+D"; onTriggered: backend.act("duplicate") }
    menuBar: MenuBar {
        enabled: !backend.busy
        Menu {
            title: "文件"
            MenuItem { action: fresh }
            MenuItem { action: open }
            MenuItem { action: saveProject }
            MenuItem { text: "导出 OBJ"; enabled: backend.faces>0; onTriggered: root.save(true) }
            MenuSeparator {}
            MenuItem { text: "载入弧箱示例"; onTriggered: root.confirm(() => backend.reset(true)) }
        }
        Menu {
            title: "编辑"
            MenuItem { action: undo }
            MenuItem { action: redo }
            MenuItem { action: duplicate }
            MenuItem { text: "重置变换"; enabled: root.selected; onTriggered: backend.act("reset") }
            MenuItem { text: "删除对象"; enabled: root.selected; onTriggered: backend.act("delete") }
        }
        Menu {
            title: "视图"
            MenuItem { text: "前视图"; onTriggered: canvas.view("front") }
            MenuItem { text: "右视图"; onTriggered: canvas.view("right") }
            MenuItem { text: "顶视图"; onTriggered: canvas.view("top") }
            MenuItem { text: "聚焦所选"; onTriggered: canvas.view("frame") }
            MenuItem { text: "查看全部"; onTriggered: canvas.view("scene") }
            MenuItem { text: "重置视图"; onTriggered: canvas.view("reset") }
        }
    }
    header: Strip {
        enabled: !backend.busy
        Command { text: "新建"; onClicked: fresh.trigger() }
        Command { text: "打开"; onClicked: open.trigger() }
        Command { text: "另存工程"; onClicked: saveProject.trigger() }
        ToolSeparator {}
        Command { text: "撤销"; enabled: undo.enabled; onClicked: undo.trigger() }
        Command { text: "重做"; enabled: redo.enabled; onClicked: redo.trigger() }
        Item { Layout.fillWidth: true }
        Command { text: "＋ 添加"; onClicked: shapes.popup(0,height)
            Menu {
                id: shapes
                Repeater {
                    model: ["立方体","球体","圆柱体","平面"]
                    MenuItem {
                        required property int index
                        required property string modelData
                        text: modelData
                        onTriggered: backend.add(["cube","sphere","cylinder","plane"][index])
                    }
                }
            }
        }
        Command { id: space; text: checked ? "局部" : "世界"; checkable: true; hint: "在世界或局部坐标系变换" }
        Command { id: snapping; text: "吸附"; checkable: true; hint: "移动 0.25 · 旋转 15° · 缩放 0.1" }
        Command { id: gridToggle; text: "网格"; checkable: true; checked: true }
        ToolSeparator {}
        Command { text: "导入 OBJ"; onClicked: root.chooseFiles() }
        Command { text: "导出 OBJ"; enabled: backend.faces>0; primary: true; onClicked: root.save(true) }
    }
    RowLayout {
        anchors.fill: parent
        spacing: 1
        enabled: !backend.busy
        Rectangle {
            Layout.preferredWidth: 70
            Layout.fillHeight: true
            color: Theme.panel
            ColumnLayout {
                anchors.horizontalCenter: parent.horizontalCenter
                y: 14
                spacing: 8
                Repeater {
                    model: ["选择","移动","旋转","缩放","环绕","平移"]
                    Command {
                        required property int index
                        required property string modelData
                        readonly property string name: ["select","translate","rotate","scale","orbit","pan"][index]
                        text: modelData
                        hint: ["选择","移动  G","旋转  R","缩放  S","环绕","平移"][index]
                        checked: root.activeTool===name
                        onClicked: { root.activeTool=name; canvas.forceActiveFocus() }
                    }
                }
                Command { text: "聚焦"; enabled: root.selected; onClicked: canvas.view("frame") }
            }
        }
        Item {
            Layout.fillHeight: true
            Layout.fillWidth: true
            clip: true
            Viewport {
                id: canvas
                anchors.fill: parent
                studio: backend
                focus: true
                dark: Theme.dark || Theme.contrast
                grid: gridToggle.checked
                snap: snapping.checked
                local: space.checked
                tool: root.activeTool
                Keys.onPressed: e => {
                    if (e.modifiers !== Qt.NoModifier) return
                    if (e.key===Qt.Key_G) root.activeTool="translate"
                    else if (e.key===Qt.Key_R) root.activeTool="rotate"
                    else if (e.key===Qt.Key_S) root.activeTool="scale"
                    else if (e.key===Qt.Key_F) canvas.view("frame")
                    else if ((e.key===Qt.Key_Backspace || e.key===Qt.Key_Delete) && !e.isAutoRepeat) backend.act("delete")
                    else return
                    e.accepted=true
                }
            }
            Rectangle {
                anchors { right: parent.right; top: parent.top; margins: 14 }
                width: views.implicitWidth+8; height: 38
                radius: 8; color: Qt.alpha(Theme.panel,.94)
                Row {
                    id: views
                    anchors.centerIn: parent
                    Repeater {
                        model: ["前","右","顶","全部","重置","−","+"]
                        Command { required property string modelData; required property int index; text: modelData; onClicked: canvas.view(["front","right","top","scene","reset","-","+"][index]) }
                    }
                }
            }
            Label {
                anchors { left: parent.left; bottom: parent.bottom; margins: 18 }
                color: Theme.ink
                textFormat: Text.PlainText
                elide: Text.ElideMiddle
                width: parent.width-36
                text: root.selected ? backend.item.name + "    /    拖动轴端的字母调整对象" : "透视 · 未选择对象"
            }
        }
        Rectangle {
            Layout.preferredWidth: 292
            Layout.fillHeight: true
            color: Theme.panel
            ColumnLayout {
                anchors { fill: parent; margins: 14 }
                spacing: 10
                Field {
                    Layout.fillWidth: true
                    text: backend.title
                    Accessible.name: "工程名称"
                    maximumLength: 128
                    onEditingFinished: { backend.set("title",text); text=Qt.binding(() => backend.title) }
                }
                Field { id: search; Layout.fillWidth: true; placeholderText: "搜索场景对象"; Accessible.name: "搜索场景对象" }
                ListView {
                    id: tree
                    Layout.fillWidth: true
                    Layout.preferredHeight: Math.max(85,Math.min(200,root.height*.21))
                    clip: true
                    ScrollBar.vertical: ScrollBar {}
                    model: backend.objects
                    currentIndex: backend.selected
                    delegate: Rectangle {
                        id: node
                        required property var modelData
                        required property int index
                        width: tree.width
                        visible: modelData.name.toLowerCase().includes(search.text.trim().toLowerCase())
                        height: visible ? 36 : 0
                        color: backend.selected===index ? Theme.soft : "transparent"
                        radius: 5
                        RowLayout {
                            anchors { fill: parent; leftMargin: 10; rightMargin: 6 }
                            Rectangle { implicitWidth: 12; implicitHeight: 12; radius: 3; color: node.modelData.color; border.color: Theme.line }
                            Label {
                                Layout.fillWidth: true
                                text: node.modelData.name
                                textFormat: Text.PlainText
                                elide: Text.ElideRight
                                opacity: node.modelData.visible ? 1 : .55
                                MouseArea {
                                    anchors.fill: parent
                                    onClicked: { backend.choose(node.index); canvas.forceActiveFocus() }
                                    onDoubleClicked: canvas.view("frame")
                                }
                            }
                            Command {
                                text: node.modelData.visible ? "显示" : "隐藏"
                                onClicked: { backend.choose(node.index); backend.act("toggle") }
                            }
                        }
                    }
                }
                Rectangle { color: Theme.line; Layout.fillWidth: true; implicitHeight: 1 }
                ScrollView {
                    id: inspector
                    Layout.fillHeight: true
                    Layout.fillWidth: true
                    contentWidth: availableWidth
                    clip: true
                    ColumnLayout {
                        width: inspector.availableWidth-8
                        spacing: 10
                        visible: root.selected
                        Field {
                            Layout.fillWidth: true
                            text: backend.item.name || ""
                            Accessible.name: "对象名"
                            maximumLength: 128
                            onEditingFinished: { backend.set("name",text); text=Qt.binding(() => backend.item.name || "") }
                        }
                        RowLayout {
                            Label { text: "变换"; font.bold: true; Layout.fillWidth: true }
                            Command { text: "重置"; onClicked: backend.act("reset") }
                        }
                        RowLayout {
                            Item { implicitWidth: 36 }
                            Repeater {
                                model: ["X","Y","Z"]
                                Caption { required property string modelData; text: modelData; Layout.fillWidth: true; horizontalAlignment: Text.AlignHCenter }
                            }
                        }
                        Repeater {
                            model: ["位置","旋转","缩放"]
                            RowLayout {
                                id: group
                                required property int index
                                required property string modelData
                                Caption { text: group.modelData; Layout.preferredWidth: 34 }
                                Repeater {
                                    model: 3
                                    Field {
                                        required property int index
                                        Layout.fillWidth: true
                                        Layout.preferredWidth: 62
                                        leftPadding: 5; rightPadding: 5
                                        Accessible.name: group.modelData + " XYZ"[index+1]
                                        validator: DoubleValidator { locale: "C" }
                                        function currentValue() {
                                            const vectors=backend.item.vectors
                                            return vectors ? String(Number(vectors[group.index][index].toFixed(4))) : ""
                                        }
                                        text: currentValue()
                                        onEditingFinished: {
                                            if (text.trim().length) backend.axis(group.index,index,Number(text))
                                            text=Qt.binding(currentValue)
                                        }
                                    }
                                }
                            }
                        }
                        Label { text: "材质"; font.bold: true; Layout.topMargin: 8 }
                        RowLayout {
                            Rectangle {
                                implicitWidth: 44; implicitHeight: 28; radius: 5
                                color: backend.item.color || "#ffffff"
                                border.color: Theme.line
                                MouseArea { anchors.fill: parent; onClicked: { tint.selectedColor=parent.color; tint.open() } }
                                ColorDialog { id: tint; title: "基础颜色"; onAccepted: backend.set("color",selectedColor.toString()) }
                            }
                            Field {
                                Layout.fillWidth: true
                                Accessible.name: "基础颜色"
                                text: backend.item.color || ""
                                maximumLength: 7
                                onEditingFinished: { backend.set("color",text); text=Qt.binding(() => backend.item.color || "") }
                            }
                        }
                        Repeater {
                            model: ["roughness","metalness"]
                            RowLayout {
                                id: finish
                                required property string modelData
                                required property int index
                                Caption { text: finish.index ? "金属度" : "粗糙度" }
                                Slider {
                                    id: amount
                                    Layout.fillWidth: true
                                    stepSize: .01
                                    value: backend.item[finish.modelData] || 0
                                    onPressedChanged: if (!pressed) backend.set(finish.modelData,value)
                                    onMoved: if (!pressed) backend.set(finish.modelData,value)
                                }
                                Caption { text: amount.value.toFixed(2) }
                            }
                        }
                        RowLayout {
                            Command { text: "复制对象"; onClicked: duplicate.trigger() }
                            Item { Layout.fillWidth: true }
                            Command { text: "删除"; destructive: true; onClicked: backend.act("delete") }
                        }
                    }
                }
                Caption { visible: !root.selected; text: "选择对象以编辑属性" }
            }
        }
    }
}
