#pragma once
#include "renderer.hpp"
#include "studio.hpp"
#include <QPointer>
#include <QQuickPaintedItem>

class Viewport : public QQuickPaintedItem {
  Q_OBJECT
  Q_PROPERTY(Studio *studio READ studio WRITE setStudio NOTIFY studioChanged)
  Q_PROPERTY(bool dark MEMBER dark NOTIFY optionsChanged)
  Q_PROPERTY(bool grid MEMBER grid NOTIFY optionsChanged)
  Q_PROPERTY(bool local MEMBER local NOTIFY optionsChanged)
  Q_PROPERTY(bool snap MEMBER snap NOTIFY optionsChanged)
  Q_PROPERTY(QString tool MEMBER tool NOTIFY optionsChanged)
  QPointer<Studio> owner;
  bool dark = false, grid = true, local = false, snap = false;
  QString tool = "translate";
  tao::Camera orbit;
  tao::Raster raster;
  tao::Project display;
  int axis = -1;
  bool pan = false, orbiting = false;
  QPointF start, last;
  tao::Object base;
  QLineF handle(int axis, const tao::Object &object) const;
  void change(QPointF position);

public:
  Viewport();
  Studio *studio() const { return owner; }
  void setStudio(Studio *value);
  void paint(QPainter *p) override;
  Q_INVOKABLE void view(QString choice);
signals:
  void studioChanged();
  void optionsChanged();

protected:
  void mousePressEvent(QMouseEvent *) override;
  void mouseMoveEvent(QMouseEvent *) override;
  void mouseReleaseEvent(QMouseEvent *) override;
  void mouseUngrabEvent() override;
  void wheelEvent(QWheelEvent *) override;
  void keyPressEvent(QKeyEvent *) override;
};
