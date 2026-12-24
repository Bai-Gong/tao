#include "scene.hpp"
#include <QHash>
#include <cmath>
#include <numbers>
namespace tao {
namespace {
constexpr float pi = std::numbers::pi_v<float>;
void face(Mesh &mesh, V a, V b, V c, V normal = {}) {
  if (normal.isNull())
    normal = V::normal(a, b, c);
  for (auto pos : {a, b, c})
    mesh.points.append(Vertex{pos, normal, {}});
}
void quad(Mesh &mesh, V a, V b, V c, V d) {
  face(mesh, a, b, c);
  face(mesh, a, c, d);
}
Mesh box(V center, V size, QColor fixed = {}, float radius = 0) {
  Mesh mesh;
  mesh.fixed = fixed;
  // Sample the bevel with a rounded cuboid normal, keeping the large faces
  // planar.
  V half = size * .5f;
  for (int axis = 0; axis < 3; ++axis)
    for (int side : {-1, 1}) {
      int s = (axis + 1) % 3, t = (axis + 2) % 3;
      auto vertex = [&](int i, int j) {
        V point;
        point[axis] = side * half[axis];
        auto coord = [&](int axis, int k) {
          auto h = half[axis];
          return (k < 3 ? -1.f : 1.f) * (h - radius * std::min(k, 5 - k) / 2.f);
        };
        point[s] = side * coord(s, i);
        point[t] = coord(t, j);
        V dir;
        dir[axis] = side;
        if (radius > 0) {
          V inner;
          for (int k = 0; k < 3; k++)
            inner[k] =
                std::clamp(point[k], -half[k] + radius, half[k] - radius);
          dir = (point - inner).normalized();
          point = inner + dir * radius;
        }
        return Vertex{center + point, dir, {}};
      };
      int step = radius > 0 ? 1 : 5;
      for (int i = 0; i < 5; i += step)
        for (int j = 0; j < 5; j += step) {
          auto a = vertex(i, j), b = vertex(i + step, j),
               c = vertex(i + step, j + step), d = vertex(i, j + step);
          mesh.points << a << b << c << a << c << d;
        }
    }
  return mesh;
}
Mesh ball(V center, V axes, QColor fixed = {}, int rings = 24) {
  Mesh mesh;
  mesh.fixed = fixed;
  auto vertex = [&](int i, int j) {
    float a = i * pi / 24, b = (float(j) / rings - .5f) * pi;
    V n(std::cos(a) * std::cos(b), std::sin(b), std::sin(a) * std::cos(b));
    return Vertex{center + n * axes, (n / axes).normalized(), {}};
  };
  for (int i = 0; i < 48; i++)
    for (int j = 0; j < rings; j++) {
      auto a = vertex(i, j), b = vertex(i, j + 1), c = vertex(i + 1, j + 1),
           d = vertex(i + 1, j);
      if (j < rings - 1)
        mesh.points << a << b << c;
      if (j > 0)
        mesh.points << a << c << d;
    }
  return mesh;
}
Mesh disk(V center, float r, float depth, QColor fixed = {}, float inner = 1,
          bool vertical = false) {
  Mesh mesh;
  mesh.fixed = fixed;
  auto rotate = [&](V v) { return vertical ? V(v.x(), v.z(), -v.y()) : v; };
  V axis = rotate({0, 0, 1});
  V top = center + axis * (depth / 2), bottom = center - axis * (depth / 2);
  auto radial = [&](int step) {
    float a = step * pi / 24;
    return rotate({std::cos(a), std::sin(a), 0});
  };
  for (int i = 0; i < 48; i++) {
    auto a = radial(i), b = radial(i + 1);
    auto normal = [&](V ray) {
      return (ray * depth + axis * (r * (1 - inner))).normalized();
    };
    Vertex t1{top + a * r * inner, normal(a), {}},
        t2{top + b * r * inner, normal(b), {}},
        b1{bottom + a * r, normal(a), {}}, b2{bottom + b * r, normal(b), {}};
    mesh.points << b1 << b2 << t2 << b1 << t2 << t1;
    face(mesh, top, t1.pos, t2.pos, axis);
    face(mesh, bottom, b2.pos, b1.pos, -axis);
  }
  return mesh;
}
Object model(QString kind) {
  Object o;
  o.kind = kind;
  auto &m = o.meshes;
  o.position.setY(.5f);
  if (kind == "cube") {
    o.name = "立方体";
    m << box({}, {1, 1, 1});
  } else if (kind == "sphere") {
    o.name = "球体";
    m << ball({}, {.5, .5, .5});
  } else if (kind == "cylinder") {
    o.name = "圆柱体";
    m << disk({}, .5, 1, {}, 1, true);
  } else if (kind == "plane") {
    o.name = "平面";
    o.position.setY(.005f);
    Mesh p;
    quad(p, {-.625, 0, .625}, {.625, 0, .625}, {.625, 0, -.625},
         {-.625, 0, -.625});
    m << p;
  } else if (kind == "cabinet") {
    o.name = "箱体";
    o.color = QColor("#ad7654");
    o.roughness = .63;
    o.position = {0, 1.07, 0};
    m << box({}, {2.95, 2.0, 1.27}, {}, .095)
      << box({0, 0, .63}, {2.718, 1.778, .138}, QColor("#292c2e"), .06)
      << box({0, 0, .677}, {2.614, 1.674, .069}, QColor("#3b4040"), .03);
    for (float x : {-1.02f, 1.02f})
      for (float z : {-.38f, .4f})
        m << box({x, -1.01f, z}, {.24, .15, .25}, QColor("#292522"), .02);
    for (int i = -3; i <= 3; i++)
      m << box({0, 1.0003f, i * .126f}, {2.76, .002, .004}, QColor("#946346"))
        << box({1.4753f, i * .196f, 0}, {.003, .004, 1.12}, QColor("#946346"));
  } else if (kind == "speakers") {
    o.name = "扬声单元";
    o.color = QColor("#404748");
    o.position = {0, 1.07, .67};
    for (auto driver :
         {V(-.43, .05, .70), V(.86, .26, .29), V(.86, -.38, .12)}) {
      float x = driver.x(), y = driver.y(), r = driver.z();
      m << disk({x, y, .045}, r, .035, QColor("#232b2e"))
        << disk({x, y, .056}, r * .94, .034, QColor("#747c77"), .91)
        << disk({x, y, .072}, r * .88, .046, QColor("#3f494a"), .82)
        << disk({x, y, .09}, r * .78, .048, {}, .65)
        << disk({x, y, .118}, r * .64, .022, QColor("#232b2e"))
        << disk({x, y, .133}, r * .49, .028)
        << ball({x, y, .151}, V(1, 1, .31) * r * .265, QColor("#606e6d"), 12);
      if (r > .4f)
        for (float a : {.7f, 2.3f, 3.9f, 5.44f})
          m << disk(
              {x + std::cos(a) * r * .93f, y + std::sin(a) * r * .93f, .079},
              .023, .01, QColor("#c3aa8e"));
    }
    m << disk({.94, -.63, .05}, .022, .015, QColor("#a4c4a4"));
  } else
    ensure(false, "不支持的对象类型");
  return o;
}
} // namespace
Object make(QString kind) {
  // Implicitly shared mesh arrays keep copies and undo history inexpensive.
  static const auto shapes = [] {
    QHash<QString, Object> values;
    for (auto key :
         {"cabinet", "speakers", "sphere", "plane", "cylinder", "cube"})
      values.insert(key, model(key));
    return values;
  }();
  ensure(shapes.contains(kind), "不支持的对象类型");
  auto obj = shapes.value(kind);
  obj.id = uuid();
  return obj;
}
Project initial(bool demo) {
  Project p;
  if (demo) {
    p.title = "弧箱 A01 · 桌面音箱";
    p.append(make("cabinet"));
    p.append(make("speakers"));
    p.selected = 0;
  } else
    p.append(make("cube"));
  return p;
}
} // namespace tao
