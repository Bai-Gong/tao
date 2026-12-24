#pragma once
#include "scene.hpp"
#include <QImage>

namespace tao {
struct Camera {
  V focus{.12f, 1.08f, 0};
  float yaw = 36.6f, pitch = 20.2f, distance = 7.3f;
  V right() const;
  V back() const;
  V up() const;
  void frame(const Project &p, bool single, QSizeF size);
  void navigate(QPointF delta, bool pan, float height);
};
struct Projection {
  V eye, h, v, forward;
  float lens, nearPlane;
  QPointF center;
  Projection(const Camera &c, QSizeF size);
  V camera(V world) const;
  V project(V local) const;
  QPointF screen(V world) const;
};
struct Raster {
  QImage image;
  QList<int> ids;
  int pick(QPointF point, QSizeF surface) const;
};
Raster render(const Project &project, const Camera &camera, QSize size,
              bool grid, bool dark);
} // namespace tao
