#pragma once
#include <QColor>
#include <QJsonArray>
#include <QList>
#include <QMatrix4x4>
#include <QUrl>
#include <QUuid>
#include <QVector2D>
#include <QVector3D>
#include <stdexcept>

namespace tao {
using V = QVector3D;
using UV = QVector2D;
constexpr int MaxFaces = 150000, MaxVertices = 3 * MaxFaces, MaxFile = 8 << 20,
              MaxProject = 64 << 20;
inline void ensure(bool test, const QString &message = "工程中的对象属性无效") {
  if (!test)
    throw std::runtime_error(message.toStdString());
}
inline QString uuid() {
  return QUuid::createUuid().toString(QUuid::WithoutBraces);
}
struct Vertex {
  V pos, normal;
  UV uv;
};
struct Mesh {
  QList<Vertex> points;
  bool mapped = false;
  QColor fixed;
};
struct Bounds {
  V lo, hi;
  bool empty = true;
  void add(V v);
  V center() const { return (lo + hi) * .5f; }
  float radius() const { return (hi - lo).length() * .5f; }
};
struct Object {
  QString id = uuid(), name, kind;
  bool visible = true;
  V position, rotation, scale{1, 1, 1};
  QJsonArray original[3];
  QColor color{"#bb825f"};
  double roughness = .44, metalness = 0;
  QList<Mesh> meshes;
  QMatrix4x4 matrix() const;
  int faces() const;
  Bounds bounds() const;
};
struct Project {
  QString title = "未命名场景";
  QList<Object> objects;
  int selected = -1;
  void append(Object obj);
  void check() const;
};
Project initial(bool demo);
Object make(QString kind);
Object parseObj(const QByteArray &data, QString name);
Project parse(const QByteArray &data);
QByteArray encode(const Project &p);
QByteArray obj(const Project &p);
Project load(QUrl url, Project prior);
void save(QUrl url, const Project &p, bool asObj);
float limit(int key, float n);
} // namespace tao
