#include "studio.hpp"
#include "viewport.hpp"
#include <QElapsedTimer>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QMouseEvent>
#include <QSignalSpy>
#include <QTemporaryDir>
#include <QTest>
#include <fang/files.hpp>
using namespace tao;
namespace {
const QByteArray quad = "o 底面\nv 2 1 0\nv 4 1 0\nv 4 3 0\nv 2 3 0\nvt 0\nvt "
                        "1 0\nvt 1 1\nvt 0 1\nf -4/1 -3/2 -2/3 -1/4 # quad\n";
const QByteArray triangle = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
} // namespace
class TestScene : public QObject {
  Q_OBJECT
private slots:
  void legacy() {
    auto data = fang::read(QUrl::fromLocalFile(QFINDTESTDATA("v1.tao")), {},
                           MaxProject);
    auto project = parse(data);
    QCOMPARE(project.objects.size(), 3);
    QCOMPARE(project.objects.last().rotation, V(12, 15, 22));
    QCOMPARE(QJsonDocument::fromJson(encode(project)),
             QJsonDocument::fromJson(data));
    auto dir = qEnvironmentVariable("TAO_VERIFY_DIR");
    if (!dir.isEmpty()) {
      project.append(parseObj(triangle, "三角形"));
      project.objects.last().scale.setX(.01f);
      save(QUrl::fromLocalFile(dir + "/native.tao"), project, false);
    }
  }
  void roundtrip() {
    QTemporaryDir dir;
    QVERIFY(dir.isValid());
    auto path = QUrl::fromLocalFile(dir.filePath("面片.OBJ"));
    fang::save(path, {}, quad);
    auto p = load(path, {});
    auto &first = p.objects.first();
    QCOMPARE(first.position, V(3, 2, 0));
    auto &mesh = first.meshes.first();
    QCOMPARE(mesh.points.size(), 6);
    QVERIFY(mesh.mapped);
    QCOMPARE(mesh.points.first().pos, V(-1, -1, 0));
    QCOMPARE(mesh.points.first().uv, UV());
    QCOMPARE(mesh.points.last().normal, V(0, 0, 1));
    first.position.setX(8);
    p.append(parseObj(triangle, "面片"));
    QCOMPARE(p.objects.last().name, "面片 01");
    p.objects.last().position.setZ(4);
    p.objects.last().scale.setX(2);
    auto project = QUrl::fromLocalFile(dir.filePath("保存.tao"));
    save(project, p, false);
    QVERIFY(QFile::remove(path.toLocalFile()));
    auto reopened = load(project, {});
    QCOMPARE(encode(reopened), encode(p));
    auto result = obj(reopened);
    QCOMPARE(result.count("\nf "), 3);
    QCOMPARE(result.count("\nvt "), 6);
    QVERIFY(result.contains("v 7 1 0\n"));
    QVERIFY(result.contains("v -0.5 0 4\n"));
    reopened.objects.last().visible = false;
    QCOMPARE(parseObj(obj(reopened), "").faces(), 2);
    reopened.objects.first().visible = false;
    QVERIFY_THROWS_EXCEPTION(std::runtime_error, save(path, reopened, true));
    QVERIFY_THROWS_EXCEPTION(std::runtime_error, save(project, p, true));
    QCOMPARE(encode(load(project, {})), encode(p));
  }
  void reject() {
    for (auto item : QList<QByteArray>{
             "v 0 0 0\np 1", QByteArray(triangle).replace("1 2 3", "1 2 99"),
             QByteArray(triangle).replace("1 2 3", "0 2 3"),
             QByteArray(triangle).replace("1 2 3", "-4 -2 -1"),
             QByteArray(triangle).replace("0 1 0", "NaN 1 0"),
             "v 0 0 0\nv 1 0 0\nv 2 0 0\nf 1 2 3",
             QByteArray("\xff") + triangle, QByteArray(MaxFile + 1, ' '),
             triangle + QByteArray("f 1 2 3\n").repeated(MaxFaces)})
      QVERIFY_THROWS_EXCEPTION(std::runtime_error, parseObj(item, "x"));
    Project p;
    p.append(parseObj(triangle, "file"));
    auto encoded = encode(p);
    auto content = QJsonDocument::fromJson(encoded).object();
    auto o = content["objects"].toArray().first().toObject();
    auto geo = o["geometry"].toObject();
    geo["positions"] = QString(geo["positions"].toString().size(), '!');
    o["geometry"] = geo;
    content["objects"] = QJsonArray{o};
    QVERIFY_THROWS_EXCEPTION(std::runtime_error,
                             parse(QJsonDocument(content).toJson()));
    QVERIFY_THROWS_EXCEPTION(
        std::runtime_error,
        parse(encoded.replace("\"version\":1", "\"version\":2")));
    for (int i = 1; i < 64; i++) {
      auto copy = p.objects.first();
      copy.id = uuid();
      p.append(copy);
    }
    QVERIFY_THROWS_EXCEPTION(std::runtime_error,
                             p.append(parseObj(triangle, "x")));
    QCOMPARE(p.objects.size(), 64);
  }
  void overlap() {
    auto p = initial(false);
    auto front = make("sphere");
    front.position.setZ(1);
    p.append(front);
    auto camera = Camera{{0, .5, 0}, 0, 0, 5};
    auto size = QSize(400, 320);
    auto pick = [&] {
      return render(p, camera, size, true, false).pick({200, 160}, size);
    };
    QCOMPARE(pick(), 1);
    p.objects[1].visible = false;
    QCOMPARE(pick(), 0);
    p.objects[0].position.setX(-9);
    QCOMPARE(pick(), -1);
    camera.frame(p, false, size);
    QCOMPARE(pick(), 0);
    camera.distance = .45;
    QVERIFY(!render(p, camera, size, false, true).image.isNull());
  }
  void handles() {
    Studio work;
    work.reset(false);
    Viewport viewport;
    viewport.setWidth(640);
    viewport.setHeight(480);
    viewport.setStudio(&work);
    viewport.view("frame");
    Camera camera;
    camera.frame(work.project(), true, viewport.size());
    Projection projection(camera, viewport.size());
    auto start = work.project().objects.first().position;
    auto tip = projection.screen(
        start + V(1, 0, 0) * (85 * camera.distance / projection.lens));
    auto mouse = [&](QEvent::Type action, QPointF point) {
      QMouseEvent event(action, point, point, Qt::LeftButton,
                        action == QEvent::MouseButtonRelease ? Qt::NoButton
                                                             : Qt::LeftButton,
                        Qt::NoModifier);
      QCoreApplication::sendEvent(&viewport, &event);
    };
    for (auto tool : {"translate", "rotate", "scale"}) {
      viewport.setProperty("tool", tool);
      mouse(QEvent::MouseButtonPress, tip);
      mouse(QEvent::MouseMove, tip + QPointF(50, 0));
      mouse(QEvent::MouseButtonRelease, tip + QPointF(50, 0));
      auto &changed = work.project().objects.first();
      if (QString(tool) == "translate")
        QVERIFY(changed.position.x() > .1);
      if (QString(tool) == "rotate")
        QVERIFY(changed.rotation.x() > 20);
      if (QString(tool) == "scale")
        QVERIFY(changed.scale.x() > 1.1);
      work.act("undo");
      QVERIFY(!work.canUndo());
    }
  }
  void largeMesh() {
    QByteArray source;
    constexpr int width = 251, height = 201;
    for (int y = 0; y < height; y++)
      for (int x = 0; x < width; x++)
        source += "v " + QByteArray::number(x) + " " + QByteArray::number(y) +
                  " " + QByteArray::number((x + y) % 4) + "\n";
    for (int y = 1; y < height; y++)
      for (int x = 1; x < width; x++) {
        int first = (y - 1) * width + x;
        source += "f " + QByteArray::number(first) + " " +
                  QByteArray::number(first + 1) + " " +
                  QByteArray::number(first + width + 1) + " " +
                  QByteArray::number(first + width) + "\n";
      }
    QElapsedTimer clock;
    clock.start();
    Project p;
    p.append(parseObj(source, "网格"));
    QCOMPARE(p.objects.first().faces(), 100000);
    auto parseMillis = clock.restart();
    Camera c;
    QSize size(960, 600);
    c.frame(p, true, size);
    for (int i = 0; i < 10; i++) {
      c.navigate({2, 0}, false, 600);
      auto frame = render(p, c, size, false, false);
      QCOMPARE(frame.pick({480, 300}, size), 0);
    }
    qInfo() << "100k triangles, parse ms" << parseMillis << "10 frames ms"
            << clock.elapsed();
  }
  void changes() {
    Studio work;
    QSignalSpy errors(&work, &Studio::failed);
    work.reset(false);
    work.act("duplicate");
    QCOMPARE(work.objects().size(), 2);
    work.axis(0, 1, 9);
    work.set("color", "#aabbcc");
    QCOMPARE(work.project().objects.first().position.y(), .5f);
    QCOMPARE(work.project().objects.last().position.y(), 9.f);
    work.act("reset");
    QCOMPARE(work.project().objects.last().position, V());
    work.act("undo");
    QCOMPARE(work.project().objects.last().position.y(), 9.f);
    work.act("redo");
    QTemporaryDir dir;
    auto scene = QUrl::fromLocalFile(dir.filePath("scene.tao"));
    work.save(scene, false);
    QTRY_VERIFY(!work.busy());
    QVERIFY(!work.dirty());
    work.act("delete");
    QVERIFY(work.dirty());
    work.act("undo");
    QVERIFY(!work.dirty());
    auto before = encode(work.project());
    fang::save(scene, {}, "{}");
    work.open(scene);
    QTRY_VERIFY(!work.busy());
    QCOMPARE(errors.size(), 1);
    QCOMPARE(encode(work.project()), before);
  }
};
QTEST_MAIN(TestScene)
#include "scene.moc"
