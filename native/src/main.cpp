#include "studio.hpp"
#include "viewport.hpp"
#include <fang/application.hpp>
int main(int argc, char **argv) {
  fang::Application app(argc, argv, QStringLiteral("百工·陶"));
  qmlRegisterType<Viewport>("Baigong.Tao", 1, 0, "Viewport");
  Studio studio;
  return app.run(studio);
}
