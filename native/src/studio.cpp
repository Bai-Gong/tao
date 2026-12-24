#include "studio.hpp"
#include <QFileInfo>
#include <QtConcurrentRun>
#include <cmath>
using namespace tao;
namespace {
QVariantList toList(V v) { return {v.x(), v.y(), v.z()}; }
} // namespace
int Studio::faces() const {
  int faces = 0;
  for (auto &o : project().objects)
    if (o.visible)
      faces += o.faces();
  return faces;
}
QVariantList Studio::objects() const {
  QVariantList list;
  for (auto &o : project().objects)
    list << QVariantMap{{"name", o.name},
                        {"visible", o.visible},
                        {"color", o.color},
                        {"faces", o.faces()}};
  return list;
}
QVariantMap Studio::item() const {
  if (selected() < 0)
    return {};
  auto &o = project().objects.at(selected());
  return {{"name", o.name},
          {"color", o.color.name()},
          {"visible", o.visible},
          {"kind", o.kind},
          {"roughness", o.roughness},
          {"metalness", o.metalness},
          {"vectors", QVariantList{toList(o.position), toList(o.rotation),
                                   toList(o.scale)}}};
}
void Studio::update(Project next, bool reset) {
  if (reset) {
    past.clear();
    saved = latest + 1;
  } else {
    if (past.size() >= 64)
      past.removeFirst();
    past << current;
  }
  future.clear();
  current = {std::move(next), ++latest};
  emit changed();
}
void Studio::choose(int index) {
  if (!busy() && index >= -1 && index < project().objects.size() &&
      selected() != index) {
    current.state.selected = index;
    emit changed();
  }
}
void Studio::transform(const Object &value) {
  if (busy() || selected() < 0 ||
      value.id != project().objects.at(selected()).id)
    return;
  auto p = project();
  p.objects[selected()] = value;
  update(p);
}
void Studio::add(QString kind) {
  if (busy())
    return;
  try {
    auto p = project();
    auto o = make(kind);
    float right = -1;
    for (auto &v : project().objects)
      right = std::max(right, v.position.x());
    o.position.setX(limit(0, right + (p.objects.empty() ? 1 : 1.45f)));
    p.append(o);
    update(p);
    emit focusRequested("frame");
  } catch (const std::exception &e) {
    emit failed(QString::fromUtf8(e.what()));
  }
}
void Studio::act(QString action) {
  if (busy())
    return;
  if (action == "undo" || action == "redo") {
    bool redo = action == "redo";
    auto &from = redo ? future : past;
    auto &to = redo ? past : future;
    if (from.isEmpty())
      return;
    to.append(current);
    current = from.takeLast();
    emit changed();
    return;
  }
  if (selected() < 0)
    return;
  auto p = project();
  auto copy = p.objects.at(selected());
  if (action == "duplicate") {
    copy.name += " 副本";
    copy.id = uuid();
    try {
      p.append(copy);
    } catch (const std::exception &e) {
      emit failed(QString::fromUtf8(e.what()));
      return;
    }
  } else if (action == "delete") {
    p.objects.removeAt(p.selected);
    p.selected = std::min(p.selected, int(p.objects.size()) - 1);
  } else if (action == "reset") {
    auto &o = p.objects[p.selected];
    o.position = {};
    o.rotation = {};
    o.scale = {1, 1, 1};
  } else if (action == "toggle") {
    p.objects[p.selected].visible = !copy.visible;
  } else
    return;
  update(p);
}
void Studio::axis(int group, int axis, double value) {
  if (busy() || selected() < 0 || !std::isfinite(value) || group < 0 ||
      group > 2 || axis < 0 || axis > 2)
    return;
  auto copy = project().objects[selected()];
  V &v = group == 0 ? copy.position : group == 1 ? copy.rotation : copy.scale;
  float x = limit(group, value);
  if (v[axis] == x)
    return;
  v[axis] = x;
  transform(copy);
}
void Studio::set(QString prop, QVariant value) {
  if (busy())
    return;
  QString text = value.toString().trimmed();
  if (prop == "title") {
    if (text.isEmpty() || text == title())
      return;
    auto p = project();
    p.title = text;
    update(p);
    return;
  }
  if (selected() < 0)
    return;
  auto copy = project().objects[selected()];
  if (prop == "name" && !text.isEmpty() && copy.name != text)
    copy.name = text;
  else if (prop == "color" && QColor::isValidColorName(text) &&
           text.size() == 7 && text.startsWith('#') &&
           copy.color.name() != text)
    copy.color = QColor(text);
  else if (prop == "roughness" || prop == "metalness") {
    bool ok;
    auto number = value.toDouble(&ok);
    auto &dest = prop == "roughness" ? copy.roughness : copy.metalness;
    if (!ok || !(number >= 0 && number <= 1) || dest == number)
      return;
    dest = number;
  } else
    return;
  transform(copy);
}
void Studio::reset(bool demo) {
  if (busy())
    return;
  update(initial(demo), true);
  emit focusRequested("reset");
}
void Studio::open(QUrl file) {
  run(file, false, QFileInfo(file.toLocalFile()).suffix().toLower() == "obj");
}
void Studio::save(QUrl file, bool asObj) { run(file, true, asObj); }
void Studio::run(QUrl file, bool write, bool obj) {
  if (busy()) {
    emit failed("正在处理上一个文件，请稍后再试");
    return;
  }
  working = true;
  emit changed();
  QObject::disconnect(&worker, nullptr, this, nullptr);
  connect(&worker, &QFutureWatcher<Result>::finished, this, [=, this] {
    auto result = worker.result();
    working = false;
    if (!result.error.isEmpty()) {
      emit changed();
      emit failed(result.error);
      return;
    }
    if (write) {
      if (!obj)
        saved = current.id;
      emit changed();
    } else {
      update(std::move(result.state), !obj);
      emit focusRequested(obj ? "frame" : "scene");
    }
    emit notice((write ? "已写入  " : "已打开  ") + file.fileName());
  });
  worker.setFuture(
      QtConcurrent::run([p = project(), file, write, obj]() -> Result {
        try {
          if (write) {
            tao::save(file, p, obj);
            return {};
          }
          return {load(file, p), {}};
        } catch (const std::exception &e) {
          return {{}, QString::fromUtf8(e.what())};
        }
      }));
}
