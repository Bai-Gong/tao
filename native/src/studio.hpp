#pragma once
#include "scene.hpp"
#include <QFutureWatcher>
#include <QVariantMap>
class Studio : public QObject {
  Q_OBJECT
  Q_PROPERTY(QVariantList objects READ objects NOTIFY changed)
  Q_PROPERTY(QVariantMap item READ item NOTIFY changed)
  Q_PROPERTY(QString title READ title NOTIFY changed)
  Q_PROPERTY(int selected READ selected NOTIFY changed)
  Q_PROPERTY(bool dirty READ dirty NOTIFY changed)
  Q_PROPERTY(bool busy READ busy NOTIFY changed)
  Q_PROPERTY(bool canUndo READ canUndo NOTIFY changed)
  Q_PROPERTY(bool canRedo READ canRedo NOTIFY changed)
  Q_PROPERTY(int faces READ faces NOTIFY changed)
  struct Result {
    tao::Project state;
    QString error;
  };
  struct Revision {
    tao::Project state;
    quint64 id;
  };
  Revision current{tao::initial(true), 1};
  quint64 latest = 1, saved = 1;
  QList<Revision> past, future;
  QFutureWatcher<Result> worker;
  bool working = false;
  void update(tao::Project next, bool reset = false);
  void run(QUrl file, bool write, bool obj);

public:
  const tao::Project &project() const { return current.state; }
  int selected() const { return project().selected; }
  QString title() const { return project().title; }
  bool canUndo() const { return !past.isEmpty(); }
  bool canRedo() const { return !future.isEmpty(); }
  bool dirty() const { return current.id != saved; }
  bool busy() const { return working; }
  int faces() const;
  QVariantList objects() const;
  QVariantMap item() const;
  void transform(const tao::Object &value);
  Q_INVOKABLE void choose(int index);
  Q_INVOKABLE void add(QString kind);
  Q_INVOKABLE void act(QString action);
  Q_INVOKABLE void axis(int group, int axis, double value);
  Q_INVOKABLE void set(QString prop, QVariant value);
  Q_INVOKABLE void reset(bool demo);
  Q_INVOKABLE void open(QUrl file);
  Q_INVOKABLE void save(QUrl file, bool asObj);
signals:
  void changed();
  void focusRequested(QString target);
  void failed(QString reason);
  void notice(QString message);
};
