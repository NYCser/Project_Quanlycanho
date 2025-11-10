// server.js
import coap from "coap";
import express from "express";
import bodyParser from "body-parser";
import path from "path";
import { fileURLToPath } from "url";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import cors from "cors";


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

let TIMEOUT_MS = 60000; // mặc định 5s (reduced to lower perceived latency)
let lastUpdateTime = Date.now();

// Chỉ định static folder
const staticPath = path.join(__dirname, "../frontend");
console.log("Serving static files from:", staticPath);
app.use(express.static(staticPath));
app.use(bodyParser.json());
app.use(cors({
  origin: true, // Cho phép tất cả các origin
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

let esp32Status = {};
let clientIP = "";

// mở database
const dbPromise = open({
	filename: path.join(__dirname, "data/sensors.db"),
	driver: sqlite3.Database,
});

// khởi tạo table nếu chưa có
(async () => {
	const db = await dbPromise;
	await db.exec(`
CREATE TABLE IF NOT EXISTS sensor_data (
id INTEGER PRIMARY KEY AUTOINCREMENT,
room TEXT,
temp REAL,
humi REAL,
voltage REAL,
current REAL,
power REAL,
timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
)
`);
})();

process.on("uncaughtException", (err) => {
	console.error("UNCAUGHT EXCEPTION (will keep running):", err && err.stack ? err.stack : err);
});

process.on("unhandledRejection", (reason, promise) => {
	console.error("UNHANDLED REJECTION (promise):", promise, "reason:", reason);
});

// Hàm gửi lệnh qua CoAP
function sendCommandToESP32(command) {
	const req = coap.request({
		hostname: clientIP, // IP ESP32 của bạn
		port: 5683,
		method: "POST",
		pathname: "/esp32/control",
	});

	// Format command based on action type
	let formattedCommand = command;
	if (command.action === 'control') {
		formattedCommand = {
			action: 'control',
			room: command.room,
			devices: command.devices
		};
	} else if (command.action === 'add') {
		formattedCommand = {
			action: 'add',
			room: command.room
		};
	} else if (command.action === 'remove') {
		formattedCommand = {
			action: 'remove',
			roomName: command.roomName
		};
	}

	console.log("Sending command to ESP32:", formattedCommand);
	const json = JSON.stringify(formattedCommand);
	if (json.length > 512) {
		console.warn("Payload too large, skipping CoAP send");
		return;
	}
	req.write(json);
	req.end();

	req.on("response", (res) => {
		console.log("Response from ESP32:", res.code, res.payload?.toString());
	});

	req.on("error", (err) => {
		console.error("CoAP request error:", err);
	});
}

// HTTP API cho frontend
app.get("/status", (req, res) => {
	res.json(esp32Status);
});

// API trả về dữ liệu lịch sử
app.get("/history", async (req, res) => {
	try {
		const db = await dbPromise;
		// Lấy 50 bản ghi mới nhất, sắp xếp theo thời gian
		const rows = await db.all(
			"SELECT room, temp, humi, voltage, current, power, timestamp FROM sensor_data ORDER BY timestamp DESC LIMIT 50",
		);
		res.json(rows);
	} catch (err) {
		console.error("Error fetching history:", err);
		res.status(500).json({ error: "Database error" });
	}
});

app.post("/control", (req, res) => {
	console.log("Received control command:", req.body);
	// Support two control formats from frontend:
	// 1) Action-based (legacy from earlier client):
	//    { action: 'control', room: 'Room1', devices: { light: true/false, fan: true/false } }
	// 2) Direct room mapping expected by ESP32:
	//    { "Room1": { "light": "ON"/"OFF", "fan": "ON"/"OFF" } }
	try {
		if (req.body && req.body.action === 'control' && req.body.room && req.body.devices) {
			const roomName = req.body.room;
			const devices = req.body.devices;
			const cmd = {};
			cmd[roomName] = {};
			if (devices.light !== undefined) cmd[roomName].light = devices.light ? 'ON' : 'OFF';
			if (devices.fan !== undefined) cmd[roomName].fan = devices.fan ? 'ON' : 'OFF';
			sendCommandToESP32(cmd);
			return res.status(200).json({ status: 'sent' });
		}
		// If body already looks like a room mapping (top-level key is a room name), forward as-is
		const keys = Object.keys(req.body || {});
		if (keys.length > 0 && typeof keys[0] === 'string' && req.body[keys[0]] && (req.body[keys[0]].light || req.body[keys[0]].fan)) {
			sendCommandToESP32(req.body);
			return res.status(200).json({ status: 'sent' });
		}
		// Otherwise reject as bad format
		return res.status(400).json({ error: 'Invalid control command format' });
	} catch (err) {
		console.error('Error handling /control:', err);
		return res.status(500).json({ error: 'server error' });
	}
});

app.post("/addRoom", (req, res) => {
	console.log("Received add room command:", req.body);
	if (!req.body.action || !req.body.room || !req.body.room.name) {
		return res.status(400).json({ error: "Invalid add room format" });
	}
	// Ensure we have a known ESP32 client IP before attempting CoAP send
	if (!clientIP) {
		console.warn('No ESP32 client IP known yet - addRoom will be queued but ESP32 may not receive it immediately');
	}
	// Forward add command to ESP32
	sendCommandToESP32(req.body);
	// Also update the in-memory esp32Status so frontend sees the new room immediately
	try {
		if (!esp32Status.rooms || !Array.isArray(esp32Status.rooms)) esp32Status.rooms = [];
		const r = req.body.room;
		// Push a lightweight placeholder that matches what frontend expects
		esp32Status.rooms.push({
			name: r.name,
			temp: 0,
			humi: 0,
			light: 'OFF',
			fan: 'OFF',
			tempPin: r.tempPin ?? -1,
			lightPin: r.lightPin ?? -1,
			fanPin: r.fanPin ?? -1,
		});
	} catch (err) {
		console.warn('Failed to update esp32Status placeholder for addRoom:', err);
	}
	res.status(200).json({ status: "sent" });
});

app.post("/removeRoom", (req, res) => {
	console.log("Received remove room command:", req.body);
	if (!req.body.roomName) {
		return res.status(400).json({ error: "Missing roomName" });
	}
	sendCommandToESP32({ action: "remove", roomName: req.body.roomName });
	res.status(200).json({ status: "sent" });
});

app.listen(PORT, "0.0.0.0", () => {
	console.log(`HTTP Server running on http://localhost:${PORT}`);
});

app.get("/api/timeout", (req, res) => {
  res.json({ timeout: TIMEOUT_MS });
});

// REST API để frontend thay đổi timeout
app.post("/api/timeout", (req, res) => {
  const { timeout } = req.body;
  if (typeof timeout === "number" && timeout > 1000) {
    TIMEOUT_MS = timeout;
    res.json({ status: "updated", timeout });
  } else {
    res.status(400).json({ error: "Invalid timeout value" });
  }
});

// API kiểm tra trạng thái dữ liệu (cho frontend gọi định kỳ)
app.get("/api/status", (req, res) => {
  const elapsed = Date.now() - lastUpdateTime;
  if (elapsed > TIMEOUT_MS) {
    res.json({ status: "stale", elapsed });
  } else {
    res.json({ status: "ok", elapsed });
  }
});

// CoAP server nhận trạng thái từ ESP32
const coapServer = coap.createServer();

coapServer.on("request", (req, res) => {
	if (req.method === "PUT" && req.url === "/esp32/status") {
		clientIP = req.rsinfo.address;
		console.log("Received CoAP request from:", clientIP);
		let payload = "";
		lastUpdateTime = Date.now();

		req.on("data", (chunk) => {
			payload += chunk;
		});

		req.on("error", (err) => {
			console.error("CoAP request stream error:", err);
		});

		req.on("end", async () => {
			try {
				// 1. Phân tích cú pháp payload
				const newStatus = JSON.parse(payload);
				esp32Status = newStatus; // Cập nhật trạng thái
				console.log("Received status from ESP32 (CoAP):", esp32Status);

				// 2. Lưu vào SQLite
				const db = await dbPromise;

				if (esp32Status.rooms && Array.isArray(esp32Status.rooms)) {
					// Dùng transaction để tăng tốc độ ghi DB (tùy chọn)
					// await db.run('BEGIN TRANSACTION');

					const stmt = await db.prepare(`
INSERT INTO sensor_data (room, temp, humi, voltage, current, power) 
VALUES (?, ?, ?, ?, ?, ?)
`);

					for (const r of esp32Status.rooms) {
						// Thêm dữ liệu cảm biến của từng phòng
						await stmt.run(
							r.name,
							r.temp ?? null,
							r.humi ?? null,
							// Dữ liệu chung
							esp32Status.voltage ?? null,
							esp32Status.current ?? null,
							esp32Status.power ?? null,
						);
					}

					// Chỉ finalize (đóng statement) MỘT LẦN sau khi vòng lặp kết thúc
					await stmt.finalize();

					// await db.run('COMMIT');
				}

				res.code = "2.04"; // Changed
				res.end("OK");
			} catch (e) {
				// await db.run('ROLLBACK'); // Nếu dùng transaction
				console.error("Error processing CoAP payload or inserting to DB:", e);
				res.code = "4.04";
				res.end("Not Found");
			}
		});
	} else {
		res.code = "5.00";
		res.end("Server Error");
	}
});

coapServer.listen(5683, "0.0.0.0", () => {
	console.log("CoAP Server listening on 0.0.0.0:5683");
});

coapServer.on("error", (err) => {
	console.error("CoAP server error:", err);
});
