#include "scene.hpp"
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QRegularExpression>
#include <QSet>
#include <QStringDecoder>
#include <QtEndian>
#include <bit>
#include <cmath>
#include <fang/files.hpp>
namespace tao {
void Bounds::add(V v) {
  if (empty) {
    lo = hi = v;
    empty = false;
  } else
    for (int i = 0; i < 3; i++) {
      lo[i] = std::min(lo[i], v[i]);
      hi[i] = std::max(hi[i], v[i]);
    }
}
QMatrix4x4 Object::matrix() const {
  QMatrix4x4 result;
  result.translate(position);
  // The v1 editor uses intrinsic XYZ Euler angles in degrees.
  for (int axis = 0; axis < 3; ++axis) {
    V dir;
    dir[axis] = 1;
    result.rotate(rotation[axis], dir);
  }
  result.scale(scale);
  return result;
}
int Object::faces() const {
  int n = 0;
  for (auto &mesh : meshes)
    n += mesh.points.size() / 3;
  return n;
}
Bounds Object::bounds() const {
  auto transform = matrix();
  Bounds result;
  for (auto &mesh : meshes)
    for (auto &p : mesh.points)
      result.add(transform.map(p.pos));
  return result;
}
float limit(int key, float n) {
  return key == 2 ? std::clamp(n, .01f, 100.f)
                  : (key == 1 ? std::clamp(n, -360000.f, 360000.f)
                              : std::clamp(n, -10000.f, 10000.f));
}
void Project::check() const {
  int count = 0, faces = 0;
  qint64 total = 0;
  QSet<QString> seen;
  for (auto &item : objects) {
    ensure(!seen.contains(item.id), "工程中有重复对象 ID");
    seen.insert(item.id);
    if (item.kind == "obj") {
      ++count;
      faces += item.faces();
    }
    total += item.faces();
  }
  ensure(count <= 64, "陶工程最多可包含 64 个 OBJ 网格");
  ensure(faces <= 2 * MaxFaces, "工程中的 OBJ 三角面总数不能超过 30 万");
  ensure(total <= 1500000 && objects.size() <= 10000,
         "工程超过预览版的渲染容量");
}
void Project::append(Object item) {
  auto name = item.name;
  QSet<QString> used;
  for (auto &o : objects)
    used.insert(o.name);
  for (int i = 1; used.contains(item.name); i++)
    item.name = name + " " + QString::number(i).rightJustified(2, '0');
  objects.append(item);
  try {
    check();
  } catch (...) {
    objects.removeLast();
    throw;
  }
  selected = objects.size() - 1;
}
namespace {
QString text(const QByteArray &data) {
  QStringDecoder d(QStringDecoder::Utf8, QStringDecoder::Flag::Stateless);
  QString s = d.decode(data);
  ensure(!d.hasError() && !s.contains(QChar::Null), "请选择 UTF-8 编码的文件");
  return s;
}
struct Index {
  int p = -1, t = -1, n = -1;
};
Index corner(const QString &token, int p, int t, int n, const QString &line) {
  auto parts = token.split('/');
  ensure(parts.size() <= 3 && !parts.first().isEmpty(),
         line + "面索引格式错误");
  auto index = [&](int offset, int size) {
    auto value = parts.value(offset);
    if (value.isEmpty())
      return -1;
    bool ok;
    int id = value.toInt(&ok);
    ensure(ok && id && id >= -size && id <= size,
           line + "面索引超出已定义的顶点、UV 或法线");
    return id < 0 ? id + size : id - 1;
  };
  return {index(0, p), index(1, t), index(2, n)};
}
} // namespace
Object parseObj(const QByteArray &data, QString name) {
  ensure(data.size() <= MaxFile, "OBJ 超过 8 MiB");
  QString s = text(data);
  s.replace("\r\n", "\n").replace('\r', '\n').replace("\\\n", " ");
  QList<V> positions, normals;
  QList<UV> coords;
  Mesh mesh;
  Bounds box;
  bool valid = false;
  int group = 0, number = 0;
  for (auto source : QStringView(s).tokenize(u'\n')) {
    const auto error = QString("OBJ 第 %1 行：").arg(++number);
    ensure(source.size() <= 65536, error + "内容过长");
    auto row = source.toString().section('#', 0, 0).simplified();
    if (row.isEmpty())
      continue;
    auto fields = row.split(' ');
    auto kind = fields.takeFirst();
    if (kind == "v" || kind == "vn" || kind == "vt") {
      V v;
      if (kind == "vt" && fields.size() == 1)
        fields << "0";
      for (int i = 0; i < (kind == "vt" ? 2 : 3); ++i) {
        bool ok;
        double f = fields.value(i).toDouble(&ok);
        ensure(ok && std::isfinite(f) &&
                   std::abs(f) <= (kind == "v" ? 10000 : 1000000),
               error + "顶点、法线或 UV 含无效数值");
        v[i] = float(f);
      }
      if (kind == "vt")
        coords.append(v.toVector2D());
      else if (kind == "vn")
        normals.append(v);
      else
        positions.append(v);
    } else if (kind == "o" || kind == "g")
      ensure(++group <= 1024, error + "分组超过 1024 个");
    else if (kind == "f") {
      ensure(fields.size() >= 3 && fields.size() <= 1024,
             error + "面必须包含 3 到 1024 个顶点");
      ensure(mesh.points.size() + 3 * (fields.size() - 2) <= MaxVertices,
             error + "三角面超过 15 万");
      QList<Index> indices;
      for (auto &token : fields)
        indices.append(corner(token, positions.size(), coords.size(),
                              normals.size(), error));
      for (int j = 2; j < indices.size(); j++) {
        auto a = indices[0], b = indices[j - 1], c = indices[j];
        auto direction = V::crossProduct(positions[b.p] - positions[a.p],
                                         positions[c.p] - positions[a.p]);
        valid |= !direction.isNull();
        direction.normalize();
        for (auto idx : {a, b, c}) {
          auto point = positions[idx.p];
          box.add(point);
          mesh.mapped |= idx.t >= 0;
          mesh.points.append(Vertex{point,
                                    idx.n < 0 ? direction : normals[idx.n],
                                    idx.t < 0 ? UV() : coords[idx.t]});
        }
      }
    }
  }
  ensure(!box.empty, "OBJ 中没有可导入的多边形");
  ensure(valid, "OBJ 没有可显示的多边形");
  Object result;
  result.kind = "obj";
  result.color = QColor("#b4a08c");
  result.name = name.trimmed().isEmpty() ? "导入网格" : name.trimmed();
  result.position = box.center();
  for (auto &v : mesh.points)
    v.pos -= result.position;
  result.meshes.append(mesh);
  return result;
}
namespace {
const QString invalid = "工程中的 OBJ 几何数据不完整";
constexpr const char *keys[] = {"position", "rotation", "scale"};
QJsonArray vector(V v, const QJsonArray &original) {
  QJsonArray out;
  // Qt draws with floats. Preserve the v1 doubles of every untouched axis.
  for (int axis = 0; axis < 3; axis++)
    out.append(original.size() == 3 &&
                       float(original.at(axis).toDouble()) == v[axis]
                   ? original.at(axis).toDouble()
                   : double(v[axis]));
  return out;
}
V readVector(const QJsonValue &value, int key) {
  auto a = value.toArray();
  ensure(a.size() == 3, "工程中的对象变换无效");
  V v;
  for (int i = 0; i < 3; i++) {
    auto x = a[i].toDouble(NAN);
    ensure(std::isfinite(x) &&
               x >= (key == 2   ? .01
                     : key == 1 ? -360000.
                                : -10000.) &&
               x <= (key == 2   ? 100.
                     : key == 1 ? 360000.
                                : 10000.),
           "工程中的对象变换无效");
    v[i] = float(x);
  }
  return v;
}
QString pack(const Mesh &m, int field) {
  int stride = field == 2 ? 2 : 3;
  QByteArray data(m.points.size() * 4 * stride, Qt::Uninitialized);
  char *dst = data.data();
  for (auto &point : m.points) {
    for (int axis = 0; axis < stride; axis++) {
      float f = field == 2
                    ? point.uv[axis]
                    : (field == 1 ? point.normal[axis] : point.pos[axis]);
      qToLittleEndian(std::bit_cast<quint32>(f), dst);
      dst += 4;
    }
  }
  return QString::fromLatin1(data.toBase64());
}
void unpack(Mesh &m, const QJsonValue &input, int field) {
  int stride = field == 2 ? 2 : 3;
  int bytes = m.points.size() * 4 * stride;
  auto source = input.toString();
  ensure(source.size() == 4 * ((bytes + 2) / 3), invalid);
  auto decoded = QByteArray::fromBase64Encoding(
      source.toLatin1(), QByteArray::AbortOnBase64DecodingErrors);
  ensure(decoded && decoded.decoded.size() == bytes, invalid);
  auto src = decoded.decoded.constData();
  for (auto &point : m.points)
    for (int axis = 0; axis < stride; axis++) {
      auto f = std::bit_cast<float>(qFromLittleEndian<quint32>(src));
      src += 4;
      ensure(std::isfinite(f) && std::abs(f) <= (field ? 1000000 : 10000),
             "工程中的 OBJ 几何数值超出范围");
      if (field == 2)
        point.uv[axis] = f;
      else
        (field ? point.normal : point.pos)[axis] = f;
    }
}
} // namespace
Project parse(const QByteArray &data) {
  ensure(data.size() <= MaxProject, "工程超过 64 MiB");
  auto doc = QJsonDocument::fromJson(text(data).toUtf8()).object();
  auto list = doc["objects"].toArray();
  ensure(doc["title"].isString() && doc["version"].toInt() == 1 &&
             doc["objects"].isArray() && list.size() <= 10000,
         "无法读取此工程文件");
  Project p;
  p.title = doc["title"].toString();
  static const QRegularExpression color("^#[a-fA-F0-9]{6}$");
  int count = 0, total = 0;
  qint64 all = 0;
  for (auto entry : list) {
    auto o = entry.toObject();
    ensure(o["name"].isString() && o["id"].isString() &&
           o["visible"].isBool() &&
           color.match(o["color"].toString()).hasMatch());
    Object item;
    item.kind = o["kind"].toString();
    if (item.kind == "obj") {
      auto geometry = o["geometry"].toObject();
      int n = geometry["vertexCount"].toInt();
      ensure(n > 0 && n % 3 == 0 && n <= MaxVertices, invalid);
      ensure(++count <= 64 && (total += n) <= MaxVertices * 2,
             "工程中的网格总数或三角面超限");
      Mesh mesh;
      mesh.points.resize(n);
      mesh.mapped = geometry.contains("uvs");
      unpack(mesh, geometry["positions"], 0);
      unpack(mesh, geometry["normals"], 1);
      if (mesh.mapped)
        unpack(mesh, geometry["uvs"], 2);
      item.meshes.append(mesh);
    } else {
      ensure(!o.contains("geometry"));
      item = make(item.kind);
    }
    all += item.faces();
    ensure(all <= 1500000, "工程超过预览版的渲染容量");
    item.id = o["id"].toString();
    item.name = o["name"].toString();
    item.visible = o["visible"].toBool();
    for (int i = 0; i < 3; i++)
      item.original[i] = o[keys[i]].toArray();
    item.position = readVector(o[keys[0]], 0);
    item.rotation = readVector(o[keys[1]], 1);
    item.scale = readVector(o[keys[2]], 2);
    item.color = QColor(o["color"].toString());
    item.roughness = o["roughness"].toDouble(-1);
    item.metalness = o["metalness"].toDouble(-1);
    ensure(item.roughness >= 0 && item.roughness <= 1 && item.metalness >= 0 &&
           item.metalness <= 1);
    p.objects.append(item);
  }
  p.check();
  p.selected = p.objects.empty() ? -1 : 0;
  return p;
}
QByteArray encode(const Project &p) {
  p.check();
  QJsonArray objects;
  for (auto &item : p.objects) {
    QJsonObject o{{"id", item.id},
                  {"name", item.name},
                  {"kind", item.kind},
                  {"visible", item.visible},
                  {"color", item.color.name()},
                  {"roughness", item.roughness},
                  {"metalness", item.metalness},
                  {"position", vector(item.position, item.original[0])},
                  {"rotation", vector(item.rotation, item.original[1])},
                  {"scale", vector(item.scale, item.original[2])}};
    // Keep the exact lower bound accepted by v1, despite float rounding.
    auto scale = o["scale"].toArray();
    for (int i = 0; i < 3; i++)
      scale[i] = std::max(.01, scale[i].toDouble());
    o["scale"] = scale;
    if (item.kind == "obj") {
      const auto &m = item.meshes.front();
      QJsonObject geometry{{"vertexCount", int(m.points.size())},
                           {"positions", pack(m, 0)},
                           {"normals", pack(m, 1)}};
      if (m.mapped)
        geometry["uvs"] = pack(m, 2);
      o["geometry"] = geometry;
    }
    objects.append(o);
  }
  auto result =
      QJsonDocument(
          QJsonObject{{"title", p.title}, {"version", 1}, {"objects", objects}})
          .toJson(QJsonDocument::Compact);
  ensure(result.size() <= MaxProject, "工程超过 64 MiB");
  return result;
}
QByteArray obj(const Project &p) {
  QByteArray out;
  int vertex = 1, uv = 1;
  auto xyz = [&](V v) {
    for (int axis = 0; axis < 3; axis++) {
      out += ' ';
      out += QByteArray::number(v[axis], 'g', 9);
    }
    out += '\n';
  };
  for (auto &item : p.objects)
    if (item.visible) {
      auto transform = item.matrix();
      auto normals = transform.inverted().transposed();
      out +=
          "o " +
          item.name.simplified().replace('#', '_').replace('\\', '_').toUtf8() +
          '\n';
      for (auto &m : item.meshes) {
        for (auto &v : m.points) {
          out += 'v';
          xyz(transform.map(v.pos));
          out += "vn";
          xyz(normals.mapVector(v.normal).normalized());
          if (m.mapped)
            out += "vt " + QByteArray::number(v.uv.x(), 'g', 9) + ' ' +
                   QByteArray::number(v.uv.y(), 'g', 9) + '\n';
        }
        for (int i = 0; i < m.points.size(); i += 3) {
          out += 'f';
          for (int j = 0; j < 3; j++) {
            auto id = QByteArray::number(vertex++);
            out += ' ';
            out += id;
            out += '/';
            if (m.mapped)
              out += QByteArray::number(uv++);
            out += '/';
            out += id;
          }
          out += '\n';
        }
      }
    }
  ensure(!out.isEmpty(), "没有可导出的可见网格");
  return out;
}
Project load(QUrl url, Project prior) {
  if (QFileInfo(fang::localPath(url, {"tao", "obj"})).suffix().toLower() ==
      "tao")
    return parse(fang::read(url, {"tao"}, MaxProject));
  prior.append(parseObj(fang::read(url, {"obj"}, MaxFile),
                        QFileInfo(url.toLocalFile()).completeBaseName()));
  return prior;
}
void save(QUrl url, const Project &p, bool asObj) {
  if (asObj)
    fang::save(url, {"obj"}, obj(p));
  else {
    auto data = encode(p);
    parse(data);
    fang::save(url, {"tao"}, data);
  }
}
} // namespace tao
