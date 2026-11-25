// File-backed NVS emulation. Each put is written atomically (tmp + rename),
// like one NVS key write. Path from ST_NVS. SIMULATED.
#pragma once
#include <map>
#include <string>
class Preferences {
 public:
  bool begin(const char *ns, bool readOnly);
  void end();
  float getFloat(const char *key, float def);
  long getLong(const char *key, long def);
  bool getBool(const char *key, bool def);
  size_t putFloat(const char *key, float v);
  size_t putLong(const char *key, long v);
  size_t putBool(const char *key, bool v);

 private:
  std::string ns_;
  bool ro_ = true;
  bool open_ = false;
  std::map<std::string, std::string> load();
  void store(const std::map<std::string, std::string> &m);
  size_t put(const char *key, const std::string &v);
};
