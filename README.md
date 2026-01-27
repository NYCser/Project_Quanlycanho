# Apartment-management-project

link : https://drive.google.com/drive/folders/1nEHvBauV1rQuQMjQr8dnFTSzBrpdgsRu?usp=sharing

Hệ thống nhúng điều khiển và giám sát căn hộ thông minh, tập trung vào việc quản lý năng lượng, môi trường và điều khiển thiết bị thông qua vi điều khiển ESP32 và giao thức truyền tin hiệu năng cao.

---

##  Kiến trúc Hệ thống (Embedded Architecture)

Hệ thống được thiết kế theo mô hình các Node độc lập, mỗi Node đại diện cho một căn hộ/phòng, thực hiện nhiệm vụ thu thập dữ liệu và phản hồi lệnh điều khiển từ Gateway.

### 1. Vi điều khiển trung tâm (MCU)
- **Model:** ESP32-WROOM-32 (Dual-core 240MHz).
- **Tính năng:** Tích hợp Wi-Fi stack, hỗ trợ bộ nhớ Flash SPIFFS để lưu cấu hình, và khả năng đa luồng (FreeRTOS) để xử lý song song các tác vụ cảm biến/truyền thông.

### 2. Danh mục linh kiện & Cảm biến
| Linh kiện | Chức năng | Giao tiếp |
| :--- | :--- | :--- |
| **INA219** | Giám sát điện năng (Dòng điện, Điện áp, Công suất) | I2C |
| **DHT11** | Cảm biến nhiệt độ và độ ẩm môi trường | Digital (Single-wire) |
| **LCD 16x2** | Hiển thị thông số tại chỗ (Nhiệt độ, Độ ẩm, Trạng thái) | I2C |
| **Relay 5V** | Đóng ngắt nguồn điện cho thiết bị (Quạt, Đèn) | GPIO |

---

##  Giao thức & Xử lý Dữ liệu

Dự án tối ưu hóa việc truyền tin cho thiết bị tài nguyên thấp bằng các công nghệ:

* **CoAP (Constrained Application Protocol):** Chạy trên nền UDP, giảm thiểu overhead so với HTTP truyền thống, phù hợp cho giao tiếp nội bộ trong mạng căn hộ.
* **Cơ chế Observe (CoAP):** Cho phép thiết bị nhúng nhận lệnh điều khiển từ Server ngay lập tức mà không cần thực hiện polling liên tục.
* **JSON Packaging:** Dữ liệu cảm biến được đóng gói tối giản để giảm tải cho MCU:
    ```json
    {
      "temp": 28.5,
      "humi": 65,
      "power": 12.4,
      "relay_status": 1
    }
    ```

---

##  Firmware Flow (Luồng xử lý)

Firmware của ESP32 được chia thành 2 Task chính chạy song song trên FreeRTOS:

1.  **Sensing Task:** - Đọc dữ liệu từ **INA219** (Power) và **DHT11** (Env).
    - Tính toán giá trị trung bình để loại bỏ nhiễu.
    - Cập nhật màn hình LCD cục bộ.
2.  **Network Task:**
    - Duy trì kết nối Wi-Fi ổn định.
    - Thực hiện bản tin `POST` gửi dữ liệu lên Server định kỳ.
    - Lắng nghe bản tin `GET/PUT` từ Server để thay đổi trạng thái chân GPIO (Relay).

---

##  Sơ đồ chân kết nối (Pinout)

| Linh kiện | Chân ESP32 |
| :--- | :--- |
| **I2C SDA (LCD/INA219)** | GPIO 21 |
| **I2C SCL (LCD/INA219)** | GPIO 22 |
| **DHT11 Data** | GPIO 4 |
| **Relay 1 (Quạt)** | GPIO 18 |
| **Relay 2 (Đèn)** | GPIO 19 |

---

##  Hướng dẫn cài đặt (Quick Start)

### Yêu cầu phần mềm
- **Arduino IDE** hoặc **VS Code + PlatformIO**.
- Cài đặt Board Manager cho **ESP32**.
- Các thư viện: `DHT sensor library`, `Adafruit INA219`, `LiquidCrystal_I2C`, `coap-simple`.

### Các bước triển khai
1. Mở file mã nguồn nhúng (`/firmware/main.ino`).
2. Thay đổi thông tin kết nối trong `config.h`:
   ```cpp
   const char* ssid = "YOUR_WIFI_NAME";
   const char* password = "YOUR_WIFI_PASSWORD";
   const char* server_ip = "192.168.1.x"; // IP của CoAP Server
