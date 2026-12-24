#include "renderer.hpp"
#include <QPainter>
#include <QtMath>
#include <cmath>
namespace tao {
namespace {
constexpr float lensFactor = 1.688f;
float dot(V a, V b) { return V::dotProduct(a, b); }
} // namespace
V Camera::right() const {
  float a = qDegreesToRadians(yaw);
  return {std::cos(a), 0, -std::sin(a)};
}
V Camera::back() const {
  float a = qDegreesToRadians(yaw), b = qDegreesToRadians(pitch);
  return {std::sin(a) * std::cos(b), std::sin(b), std::cos(a) * std::cos(b)};
}
V Camera::up() const { return V::crossProduct(back(), right()); }
void Camera::frame(const Project &p, bool single, QSizeF size) {
  Bounds bounds;
  for (int i = 0; i < p.objects.size(); i++) {
    auto &o = p.objects[i];
    if (!o.visible || (single && i != p.selected))
      continue;
    auto item = o.bounds();
    if (!item.empty) {
      bounds.add(item.lo);
      bounds.add(item.hi);
    }
  }
  if (bounds.empty)
    return;
  focus = bounds.center();
  float ratio = std::max(1., size.height() / std::max(1., size.width()));
  distance = std::clamp(bounds.radius() * 3.95f * ratio, .001f, 1.e8f);
}
void Camera::navigate(QPointF delta, bool pan, float height) {
  if (pan)
    focus -= (right() * delta.x() - up() * delta.y()) *
             (distance / (lensFactor * std::max(1.f, height)));
  else {
    yaw = std::remainder(yaw - float(delta.x()) * .32f, 360.f);
    pitch = std::clamp(pitch + float(delta.y()) * .32f, -89.99f, 89.99f);
  }
}
Projection::Projection(const Camera &c, QSizeF size)
    : eye(c.focus + c.back() * c.distance), h(c.right()), v(c.up()),
      forward(-c.back()), lens(size.height() * lensFactor),
      nearPlane(c.distance * .001f),
      center(size.width() / 2., size.height() / 2.) {}
V Projection::camera(V world) const {
  V d = world - eye;
  return {dot(h, d), dot(v, d), dot(forward, d)};
}
V Projection::project(V local) const {
  float depth = 1.f / local.z();
  return {float(center.x()) + local.x() * lens * depth,
          float(center.y()) - local.y() * lens * depth, depth};
}
QPointF Projection::screen(V world) const {
  auto p = camera(world);
  if (p.z() < nearPlane)
    return {-1e6, -1e6};
  return project(p).toPointF();
}
int Raster::pick(QPointF point, QSizeF surface) const {
  if (image.isNull() || surface.isEmpty() || point.x() < 0 || point.y() < 0 ||
      point.x() >= surface.width() || point.y() >= surface.height())
    return -1;
  int x = point.x() * image.width() / surface.width(),
      y = point.y() * image.height() / surface.height();
  return ids.value(y * image.width() + x, -1);
}
namespace {
void floorGrid(QPainter &p, const Projection &cam, const Camera &orbit,
               bool dark) {
  float step =
      std::pow(10.f, std::floor(std::log10(orbit.distance / 3.f))) * .25f;
  V origin(std::round(orbit.focus.x() / (step * 4)) * step * 4, 0,
           std::round(orbit.focus.z() / (step * 4)) * step * 4);
  auto line = [&](V a, V b, QColor color) {
    a = cam.camera(a);
    b = cam.camera(b);
    auto near = orbit.distance * .07f;
    if (a.z() < near && b.z() < near)
      return;
    if (a.z() < near)
      a += (b - a) * ((near - a.z()) / (b.z() - a.z()));
    if (b.z() < near)
      b += (a - b) * ((near - b.z()) / (a.z() - b.z()));
    p.setPen(QPen(color, 1));
    p.drawLine(cam.project(a).toPointF(), cam.project(b).toPointF());
  };
  for (int i = -80; i <= 80; i++) {
    auto base = dark ? QColor(199, 216, 222) : QColor(48, 71, 80);
    base.setAlpha(i % 4 ? 18 : 36);
    float x = origin.x() + i * step, z = origin.z() + i * step, end = step * 80;
    line({x, 0, origin.z() - end}, {x, 0, origin.z() + end},
         std::abs(x) < step * .01 ? QColor(64, 135, 193, 150) : base);
    line({origin.x() - end, 0, z}, {origin.x() + end, 0, z},
         std::abs(z) < step * .01 ? QColor(203, 98, 67, 145) : base);
  }
}
struct Corner {
  V position, shade;
};
struct Buffer {
  int width, height;
  float *depth;
  QRgb *pixels;
  int *ids;
  int id;
  const Projection &projection;
  void triangle(Corner a, Corner b, Corner c) {
    auto u = projection.project(a.position), v = projection.project(b.position),
         w = projection.project(c.position);
    float x1 = v.x() - u.x(), x2 = w.x() - u.x(), y1 = v.y() - u.y(),
          y2 = w.y() - u.y();
    float area = x1 * y2 - x2 * y1;
    if (std::abs(area) < .0001f || !std::isfinite(area))
      return;
    auto bound = [](float f, int n) {
      return int(std::clamp(f, 0.f, float(n)));
    };
    int left = bound(std::floor(std::min({u.x(), v.x(), w.x()})), width);
    int right = bound(std::ceil(std::max({u.x(), v.x(), w.x()})), width);
    int top = bound(std::floor(std::min({u.y(), v.y(), w.y()})), height);
    int bottom = bound(std::ceil(std::max({u.y(), v.y(), w.y()})), height);
    if (left == right || top == bottom)
      return;
    float inverse = 1.f / area;
    auto at = a.shade * u.z(), bt = b.shade * v.z(), ct = c.shade * w.z();
    for (int y = top; y < bottom; ++y) {
      auto dy = y + .5f - u.y();
      for (int x = left; x < right; ++x) {
        float dx = x + .5f - u.x(), s = (dx * y2 - dy * x2) * inverse,
              t = (dy * x1 - dx * y1) * inverse, r = 1 - s - t;
        if (std::min({s, t, r}) < -.00001f)
          continue;
        auto z = u.z() * r + v.z() * s + w.z() * t;
        int pixel = y * width + x;
        if (!(z > depth[pixel]))
          continue;
        depth[pixel] = z;
        ids[pixel] = id;
        auto color = (r * at + s * bt + t * ct) / z;
        pixels[pixel] =
            qRgb(qBound(0, int(color.x()), 255), qBound(0, int(color.y()), 255),
                 qBound(0, int(color.z()), 255));
      }
    }
  }
  void clip(Corner a, Corner b, Corner c) {
    const auto near = projection.nearPlane;
    if (std::min({a.position.z(), b.position.z(), c.position.z()}) >= near)
      return triangle(a, b, c);
    Corner prev = c, poly[4];
    int n = 0;
    for (auto v : {a, b, c}) {
      if ((prev.position.z() >= near) != (v.position.z() >= near)) {
        float t =
            (near - prev.position.z()) / (v.position.z() - prev.position.z());
        auto p = prev.position + (v.position - prev.position) * t;
        p.setZ(near);
        poly[n++] = {p, prev.shade + (v.shade - prev.shade) * t};
      }
      if (v.position.z() >= near)
        poly[n++] = v;
      prev = v;
    }
    for (int j = 2; j < n; j++)
      triangle(poly[0], poly[j - 1], poly[j]);
  }
};
} // namespace
Raster render(const Project &project, const Camera &camera, QSize size,
              bool grid, bool dark) {
  int w = size.width(), h = size.height();
  if (w <= 0 || h <= 0 || qint64(w) * h > 16000000)
    return {};
  Projection cam(camera, size);
  Raster result{QImage(size, QImage::Format_RGB32), QList<int>(w * h, -1)};
  {
    QPainter p(&result.image);
    p.setRenderHint(QPainter::Antialiasing);
    QLinearGradient gradient(0, 0, 0, h);
    gradient.setColorAt(0, QColor(dark ? "#23333d" : "#d6dfe1"));
    gradient.setColorAt(1, QColor(dark ? "#19282e" : "#f4f6f3"));
    p.fillRect(result.image.rect(), gradient);
    if (grid)
      floorGrid(p, cam, camera, dark);
    for (auto &item : project.objects)
      if (item.visible && item.kind != "obj" && item.kind != "plane" &&
          item.kind != "speakers") {
        float radius = (item.kind == "cabinet" ? 2.45f : .95f) *
                       std::max(item.scale.x(), item.scale.z());
        V ground(item.position.x(), 0, item.position.z());
        V projected = cam.camera(ground);
        if (projected.z() <= cam.nearPlane)
          continue;
        auto center = cam.project(projected).toPointF();
        float r = std::min(3.f * w, radius * cam.lens / projected.z());
        QRadialGradient shade(center, r);
        shade.setColorAt(0, QColor(15, 26, 29, 75));
        shade.setColorAt(1, QColor(15, 26, 29, 0));
        p.save();
        p.translate(center);
        p.scale(1, std::abs(cam.forward.y()) + .02f);
        p.translate(-center);
        p.setPen(Qt::NoPen);
        p.setBrush(shade);
        p.drawEllipse(center, r, r);
        p.restore();
      }
  }
  QList<float> depth(w * h, 0);
  Buffer buffer{w,
                h,
                depth.data(),
                reinterpret_cast<QRgb *>(result.image.bits()),
                result.ids.data(),
                0,
                cam};
  const V light = V(-.42, .8, .75).normalized(),
          rim = V(.9, .55, -.6).normalized();
  V half = (light - cam.forward).normalized();
  for (int i = 0; i < project.objects.size(); i++) {
    const auto &item = project.objects[i];
    if (!item.visible)
      continue;
    auto model = item.matrix();
    auto normal = model.inverted().transposed();
    buffer.id = i;
    for (auto &mesh : item.meshes) {
      auto color = mesh.fixed.isValid() ? mesh.fixed : item.color;
      V rgb(color.red(), color.green(), color.blue());
      float rough = mesh.fixed.isValid() ? .54 : item.roughness,
            metal = mesh.fixed.isValid() ? .1 : item.metalness;
      float exponent = 5 + 95 * (1 - rough) * (1 - rough);
      auto project = [&](const Vertex &v) {
        V pos = cam.camera(model.map(v.pos));
        V n = normal.mapVector(v.normal).normalized();
        if (dot(n, cam.forward) > 0 && item.kind == "obj")
          n = -n;
        float key = std::max(0.f, dot(light, n));
        float fill = std::max(0.f, dot(rim, n));
        float shine = std::pow(std::max(0.f, dot(half, n)), exponent) *
                      (.9f - .78f * rough);
        float ambient = .55f + .12f * n.y();
        V shade =
            rgb * ((ambient + .63f * key + .3f * fill) * (1 - .38f * metal)) +
            (V(130, 142, 146) * (1 - metal) + rgb * metal * 1.6f) * shine;
        return Corner{pos, shade};
      };
      auto *v = mesh.points.constData();
      for (qsizetype offset = 0; offset + 2 < mesh.points.size(); offset += 3)
        buffer.clip(project(v[offset]), project(v[offset + 1]),
                    project(v[offset + 2]));
    }
  }
  int active = project.selected;
  if (active >= 0)
    for (int y = 1; y < h - 1; ++y)
      for (int x = 1; x < w - 1; ++x) {
        int i = y * w + x;
        auto ids = buffer.ids;
        if (ids[i] == active && (ids[i - 1] != active || ids[i + 1] != active ||
                                 ids[i + w] != active || ids[i - w] != active))
          buffer.pixels[i] = qRgb(255, 161, 51);
      }
  return result;
}
} // namespace tao
