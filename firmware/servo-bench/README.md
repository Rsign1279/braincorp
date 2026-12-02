# StockTrace camera tilt and vision bench

The current cart design has two strain-gauge bars with HX711 boards, cradle indicator LEDs and an ESP32 status link to the Pi over USB. Its printed wheels are passive. The servo sketch here is a separate, optional camera-tilt bench that runs on a dedicated ESP32. The public simulator previews the proposed signals. [Current cart wiring](../WIRING.md) · [Cart CAD source](../../cad/mini.py)

## ESP32 servo bench

Use an ESP32 DevKitC, a small positional servo that accepts 3.3 V PWM inputs, a data-capable USB cable and a separate regulated servo supply sized to the servo's voltage and stall current. Connect **GPIO18 → servo signal**, **servo V+ → servo supply**, and **servo ground → supply negative and ESP32 GND**. The Pi's USB connection powers the ESP32 and handles serial. Keep the servo supply off while wiring and start with an unloaded horn and clear travel. GPIO18 is also assigned to the optional B3 LED in the original cradle firmware, so use a separate, unwired bench board for this sketch. [DevKitC pinout](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/hw-reference/esp32/get-started-devkitc.html) · [Espressif LEDC API](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/ledc.html)

Build `servo_bench/` for `esp32:esp32:esp32` with Arduino-ESP32 3.x. On the Pi, use a Python environment with `pyserial`, and pass the bench's serial port explicitly. The probe only requests the identification line. A move waits for the firmware to report timeout and the output to report off.

```sh
python3 firmware/servo-bench/bench.py --port /dev/ttyUSB0 probe
python3 firmware/servo-bench/bench.py --port /dev/ttyUSB0 move --pulse-us 1500 --hold-ms 350
```

The firmware emits 50 Hz pulses in the **1,200–1,800 µs** interval for **100–800 ms**. `1500 µs` is a typical center pulse. The angle depends on the specific servo and the linkage. Subsequent move requests while active return `ERR BUSY` and leave the original deadline intact. Explicit stop and expiry both set duty to zero. USB disconnection does not cancel the ESP32 timer when the board remains powered. PWM off indicates the command signal has stopped. Actual camera angle, motion and holding torque depend on the servo and require physical testing.

| Serial command at 115200 baud | Successful reply |
| --- | --- |
| `HELLO` | `HELLO ST-SERVO/1` |
| `STATUS` | `STATUS OFF` or `STATUS PWM 1500` |
| `MOVE 1500 350` | `OK MOVE 1500 350`, followed by `EVENT TIMEOUT` |
| `STOP` | `OK STOP` |

The serial interface is local to the Pi. It is separate from the original cradle firmware and the simulated store's motion planner. The mount, power budget and feedback for a future driven base require separate design and testing.

### Local tests

The C++ test drives the shared parser, PWM conversion and timeout policy with a fake output. The Python test exercises the serial client with an in-memory port.

```sh
g++ -std=c++11 -Wall -Wextra -Werror -pedantic firmware/servo-bench/test/control.cpp -o /tmp/stocktrace-servo-test
/tmp/stocktrace-servo-test
python3 -m unittest discover -s firmware/servo-bench/test -v
```

## Three ways to inspect a frame

| Path | Runs where | Evidence |
| --- | --- | --- |
| OpenCV QR | Pi CPU or development machine | QR strings and pixel outlines |
| Pi NPU detector | Pi 5 with a Hailo AI HAT and compatible camera stack | Labels and bounding boxes from a supported detection model |
| LocateAnything grounding | Configured GPU host | Advisory object localization from a prompt and image |

**OpenCV QR on Pi.** Install OpenCV into a Python environment, then run the existing decoder on an exported StockTrace frame or a real camera image. Use `--virtual-frame` for the tiled QR export. OpenCV decodes the QR identity on the CPU. [OpenCV QRCodeDetector](https://docs.opencv.org/4.x/de/dc3/classcv_1_1QRCodeDetector.html)

```sh
python3 tools/autonomy-opencv.py shelf.png --virtual-frame
rpicam-still -n -o shelf-capture.png --encoding png
python3 tools/autonomy-opencv.py shelf-capture.png
```

**Pi NPU.** A Pi 5 uses the optional PCIe AI HAT+ or AI HAT+ 2 for accelerated inference. AI HAT+ has Hailo-8L and Hailo-8 variants rated at 13 and 26 TOPS. AI HAT+ 2 uses Hailo-10H, rated at 40 TOPS. Confirm the camera and AI HAT against a physical mount before finalizing the cart. Follow the official board setup and install the matching software stack for the accelerator. On a configured Pi, these commands identify the board, then run the packaged YOLOv8 camera example for five seconds. Generic object detections still require a stockroom model or QR and inventory data to establish SKU and count. [Raspberry Pi AI HAT documentation](https://www.raspberrypi.com/documentation/accessories/ai-hat-plus.html) · [Raspberry Pi inference examples](https://www.raspberrypi.com/documentation/computers/ai.html)

```sh
hailortcli fw-control identify
rpicam-hello -n -t 5000 -v 2 --post-process-file /usr/share/rpi-camera-assets/hailo_yolov8_inference.json
```

**LocateAnything.** Serve the model on a GPU host by following its model card. Set `STOCKTRACE_GROUNDING_URL` locally to that host's chat completions endpoint and optionally set `STOCKTRACE_GROUNDING_KEY`. The existing adapter returns model output for a supplied frame. Keep provider credentials in the Pi's environment. This endpoint is for review of visual evidence. The local decoder and rules engine still establish QR identity and verification. [LocateAnything-3B model card](https://huggingface.co/nvidia/LocateAnything-3B)

```sh
node tools/autonomy-advisory.mjs grounding shelf.png
```

The sketch compiled for `esp32:esp32:esp32` with Arduino-ESP32 3.3.8. The host tests exercise simulated serial behavior. Servo travel, camera capture, Hailo inference and GPU endpoint latency still need measurements on their respective hardware.
