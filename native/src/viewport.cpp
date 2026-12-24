#include "viewport.hpp"
#include <QPainter>
#include <QQuickWindow>
#include <QtMath>
#include <cmath>
using namespace tao;
namespace {
V direction(int axis, const Object &object, bool local) {
  V dir;
  dir[axis] = 1;
  return local ? object.matrix().mapVector(dir).normalized() : dir;
}
V rotated(const Object &object, int axis, float angle, bool local) {
  auto pure = object;
  pure.scale = {1, 1, 1};
  pure.position = {};
  QMatrix4x4 turn;
  V dir;
  dir[axis] = 1;
  turn.rotate(angle, dir);
  auto basis = pure.matrix();
  auto r = local ? basis * turn : turn * basis;
  // Inverse of Rx * Ry * Rz, including the singularity at +/-90 degrees.
  float y = std::asin(std::clamp(r(0, 2), -1.f, 1.f)), x, z;
  if (std::abs(r(0, 2)) < .9999999f) {
    x = std::atan2(-r(1, 2), r(2, 2));
    z = std::atan2(-r(0, 1), r(0, 0));
  } else {
    x = std::atan2(r(2, 1), r(1, 1));
    z = 0;
  }
  return {qRadiansToDegrees(x), qRadiansToDegrees(y), qRadiansToDegrees(z)};
}
} // namespace
Viewport::Viewport() {
  setAcceptedMouseButtons(Qt::LeftButton | Qt::RightButton | Qt::MiddleButton);
  setAntialiasing(true);
  setOpaquePainting(true);
  connect(this, &Viewport::optionsChanged, this, [this] { update(); });
}
void Viewport::setStudio(Studio *value) {
  if (owner == value)
    return;
  if (owner)
    disconnect(owner, nullptr, this, nullptr);
  owner = value;
  if (owner) {
    display = owner->project();
    connect(owner, &Studio::changed, this, [this] {
      axis = -1;
      display = owner->project();
      update();
    });
    connect(owner, &Studio::focusRequested, this, &Viewport::view);
  }
  emit studioChanged();
  update();
}
void Viewport::view(QString choice) {
  if (choice == "frame" || choice == "scene")
    orbit.frame(display, choice == "frame", size());
  else if (choice == "reset")
    orbit = Camera{};
  else if (choice == "top") {
    orbit.pitch = 89.99;
    orbit.yaw = 0;
  } else if (choice == "right") {
    orbit.pitch = 0;
    orbit.yaw = 90;
  } else if (choice == "front") {
    orbit.pitch = 0;
    orbit.yaw = 0;
  } else if (choice == "+" || choice == "-")
    orbit.distance = std::clamp(orbit.distance * (choice == "+" ? .8f : 1.25f),
                                .0001f, 1.e8f);
  update();
}
QLineF Viewport::handle(int index, const Object &o) const {
  Projection cam(orbit, size());
  auto origin = cam.camera(o.position);
  if (origin.z() < cam.nearPlane)
    return {};
  auto center = cam.project(origin).toPointF();
  auto dir = direction(index, o, local || tool == "scale");
  auto end = cam.screen(o.position +
                        dir * (85.f * origin.z() / std::max(1.f, cam.lens)));
  return {center, end};
}
void Viewport::paint(QPainter *p) {
  if (size().isEmpty())
    return;
  qreal scale =
      std::min({1.6, 2400. / width(), 1600. / height(),
                window() ? window()->effectiveDevicePixelRatio() : 1.});
  if (axis >= 0 || orbiting || pan)
    scale = std::min(scale, 1.);
  raster = render(display, orbit, (size() * scale).toSize(), grid, dark);
  p->setRenderHint(QPainter::SmoothPixmapTransform);
  p->drawImage(boundingRect(), raster.image);
  if (display.selected < 0 ||
      !(tool == "rotate" || tool == "translate" || tool == "scale"))
    return;
  auto &item = display.objects.at(display.selected);
  if (!item.visible)
    return;
  p->setRenderHint(QPainter::Antialiasing, true);
  QFont font = p->font();
  font.setPixelSize(11);
  font.setBold(true);
  p->setFont(font);
  for (int i = 0; i < 3; i++) {
    auto ray = handle(i, item);
    if (ray.length() < 8)
      continue;
    auto color = QColor(i == 0 ? "#c94035" : i == 1 ? "#238444" : "#2877cc");
    auto tip = ray.p2();
    p->setPen(QPen(QColor(255, 255, 255, 180), 4));
    p->drawLine(ray);
    p->setPen(QPen(color, axis == i ? 4 : 2));
    p->drawLine(ray);
    p->setBrush(color);
    p->setPen(QPen(Qt::white, 1));
    QRectF rect(tip - QPointF(10, 10), QSizeF(20, 20));
    if (tool == "scale")
      p->drawRoundedRect(rect, 3, 3);
    else
      p->drawEllipse(rect);
    p->drawText(rect, Qt::AlignCenter, QString("XYZ").mid(i, 1));
  }
}
void Viewport::mousePressEvent(QMouseEvent *e) {
  forceActiveFocus();
  start = last = e->position();
  if (!owner || owner->busy())
    return;
  bool middle = e->button() == Qt::MiddleButton;
  pan = e->button() == Qt::RightButton ||
        (middle && e->modifiers().testFlag(Qt::ShiftModifier)) ||
        (!middle && tool == "pan");
  orbiting = !pan && (middle || e->modifiers().testFlag(Qt::AltModifier) ||
                      tool == "orbit");
  if (orbiting || pan)
    return;
  if (display.selected >= 0 && tool != "select" &&
      display.objects.at(display.selected).visible) {
    base = display.objects.at(display.selected);
    for (int i = 0; i < 3; i++) {
      auto ray = handle(i, base);
      if (ray.length() >= 8 && QLineF(start, ray.p2()).length() <= 14) {
        axis = i;
        update();
        return;
      }
    }
  }
  owner->choose(raster.pick(start, size()));
}
void Viewport::change(QPointF position) {
  auto ray = handle(axis, base);
  if (ray.length() < 8)
    return;
  float pixels =
      QPointF::dotProduct(position - start, ray.p2() - ray.p1()) / ray.length();
  auto step = [this](float number, float factor) {
    return snap ? std::round(number / factor) * factor : number;
  };
  auto copy = base;
  if (tool == "translate") {
    auto depth = Projection(orbit, size()).camera(base.position).z();
    float delta = step(pixels * depth * 85.f /
                           (std::max(1., height()) * 1.688f * ray.length()),
                       .25f);
    copy.position += direction(axis, base, local) * delta;
    for (int i = 0; i < 3; i++)
      copy.position[i] = limit(0, copy.position[i]);
  } else if (tool == "rotate")
    copy.rotation = rotated(base, axis, step(pixels, 15), local);
  else if (tool == "scale")
    copy.scale[axis] = limit(2, base.scale[axis] + step(pixels / 80, .1));
  display.objects[display.selected] = copy;
}
void Viewport::mouseMoveEvent(QMouseEvent *e) {
  auto pos = e->position();
  if (orbiting || pan)
    orbit.navigate(pos - last, pan, height());
  else if (axis >= 0)
    change(pos);
  else
    return;
  last = pos;
  update();
}
void Viewport::mouseReleaseEvent(QMouseEvent *e) {
  if (axis >= 0 && owner) {
    change(e->position());
    auto obj = display.objects.at(display.selected);
    axis = -1;
    if (base.position != obj.position || base.rotation != obj.rotation ||
        base.scale != obj.scale)
      owner->transform(obj);
  }
  pan = orbiting = false;
  update();
}
void Viewport::mouseUngrabEvent() {
  axis = -1;
  pan = orbiting = false;
  if (owner)
    display = owner->project();
  update();
}
void Viewport::wheelEvent(QWheelEvent *e) {
  float amount = e->pixelDelta().isNull() ? e->angleDelta().y() / 120.f
                                          : e->pixelDelta().y() / 40.f;
  orbit.distance =
      std::clamp(orbit.distance * std::pow(.865f, amount), .0001f, 1.e8f);
  e->accept();
  update();
}
void Viewport::keyPressEvent(QKeyEvent *e) {
  if (e->key() == Qt::Key_Escape) {
    mouseUngrabEvent();
    return;
  }
  QQuickPaintedItem::keyPressEvent(e);
}
