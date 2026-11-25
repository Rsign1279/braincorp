#pragma once
#define WIFI_OFF 0
struct HostWiFi {
  void persistent(bool) {}
  void mode(int) {}
  void disconnect(bool) {}
};
extern HostWiFi WiFi;
