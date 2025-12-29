// server.js
const express = require("express");
const mysql = require("mysql2/promise");
const cors = require("cors");
const path = require("path");
const fs = require("fs").promises;
const FingerprintService = require("./services/FingerprintService");

/*
CREATE TABLE IF NOT EXISTS fingerprints (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL,  -- Matches the ID from your other app
    finger_name VARCHAR(50),
    image_path VARCHAR(255),
    template_path VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX (user_id) -- Important for fast verification lookups
);

*/

const PORT = 3000;
const DB_CONFIG = {
  host: "localhost",
  user: "root",
  password: "vagrant",
  database: "exhibit_app",
};

// Use resolve to guarantee absolute paths from the start
const UPLOAD_DIR = path.resolve(__dirname, "uploads");
const TEMPLATE_DIR = path.resolve(__dirname, "templates");

const app = express();
const fingerprintService = new FingerprintService(UPLOAD_DIR, TEMPLATE_DIR);

app.use(cors());
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use("/uploads", express.static(UPLOAD_DIR));

async function startServer() {
  try {
    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    await fs.mkdir(TEMPLATE_DIR, { recursive: true });
    const connection = await mysql.createConnection(DB_CONFIG);
    await connection.end();
    app.listen(PORT, () => console.log(`✓ Server running on port ${PORT}`));
  } catch (error) {
    console.error("Startup Error:", error);
    process.exit(1);
  }
}

// --- ROUTES ---

// 1. ENROLL
app.post("/api/enroll", async (req, res) => {
  try {
    const { userId, fingerName, image } = req.body;
    if (!userId || !image)
      return res.status(400).json({ status: "error", message: "Missing data" });

    const result = await fingerprintService.createTemplate(
      userId,
      fingerName || "unknown",
      image
    );

    const connection = await mysql.createConnection(DB_CONFIG);
    await connection.execute(
      "INSERT INTO fingerprints (user_id, finger_name, image_path, template_path) VALUES (?, ?, ?, ?)",
      [userId, fingerName, null, result.templatePath]
    );
    await connection.end();

    res.json({ status: "success", message: "Enrolled", data: result });
  } catch (error) {
    res.status(500).json({ status: "error", message: error.message });
  }
});

// 2. VERIFY
app.post("/api/verify", async (req, res) => {
  try {
    const { userId, image } = req.body;
    if (!userId || !image)
      return res.status(400).json({ status: "error", message: "Missing data" });

    const connection = await mysql.createConnection(DB_CONFIG);
    const [enrolled] = await connection.execute(
      "SELECT finger_name, template_path FROM fingerprints WHERE user_id = ?",
      [userId]
    );
    await connection.end();

    if (enrolled.length === 0)
      return res
        .status(404)
        .json({ status: "failed", message: "No fingerprints found" });

    const result = await fingerprintService.match(userId, image, enrolled);
    if (result.match)
      res.json({ status: "success", message: "Verified", data: result });
    else
      res
        .status(401)
        .json({ status: "failed", message: "No match", data: result });
  } catch (error) {
    res.status(500).json({ status: "error", message: error.message });
  }
});

// 3. DELETE FINGERPRINT(S)
// Body: { "userId": 1, "fingerName": "right-thumb" } (Optional fingerName to delete specific finger)
app.delete("/api/fingerprint", async (req, res) => {
  try {
    const { userId, fingerName } = req.body;
    // Validate input to be strictly integers/strings
    if (!userId || isNaN(userId))
      return res
        .status(400)
        .json({ status: "error", message: "Invalid userId" });

    const connection = await mysql.createConnection(DB_CONFIG);

    let query = "SELECT template_path FROM fingerprints WHERE user_id = ?";
    let params = [userId];

    if (fingerName) {
      query += " AND finger_name = ?";
      params.push(fingerName);
    }

    const [rows] = await connection.execute(query, params);

    if (rows.length === 0) {
      await connection.end();
      return res.json({
        status: "success",
        message: "No records found to delete",
      });
    }

    // Pass paths to secure delete function
    const filePaths = rows.map((row) => row.template_path);
    await fingerprintService.deleteTemplates(filePaths);

    let deleteQuery = "DELETE FROM fingerprints WHERE user_id = ?";
    let deleteParams = [userId];

    if (fingerName) {
      deleteQuery += " AND finger_name = ?";
      deleteParams.push(fingerName);
    }

    await connection.execute(deleteQuery, deleteParams);
    await connection.end();

    res.json({
      status: "success",
      message: `Deleted ${rows.length} fingerprint records`,
    });
  } catch (error) {
    console.error("Delete Error:", error);
    res.status(500).json({ status: "error", message: error.message });
  }
});

// 4. GET ENROLLMENT STATUS
// Returns status object: { "right-thumb": 1, "right-index": 0.5, ... }
app.get("/api/status/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const connection = await mysql.createConnection(DB_CONFIG);

    // Get count of fingerprints grouped by finger name
    const [rows] = await connection.execute(
      "SELECT finger_name, COUNT(*) as count FROM fingerprints WHERE user_id = ? GROUP BY finger_name",
      [userId]
    );
    await connection.end();

    // Standard Finger List (You can expand this list as needed)
    const allFingers = [
      "left-thumb",
      "left-forefinger",
      "left-middle",
      "left-ring",
      "left-pinky",
      "right-thumb",
      "right-forefinger",
      "right-middle",
      "right-ring",
      "right-pinky",
    ];

    let statusObj = {};

    // 1. Initialize all to 0
    allFingers.forEach((f) => (statusObj[f] = 0));

    // 2. Update based on DB counts
    rows.forEach((row) => {
      const count = row.count;
      const finger = row.finger_name;

      if (count >= 3) {
        statusObj[finger] = 1; // Complete (Green)
      } else if (count >= 1) {
        statusObj[finger] = 0.5; // Partial (Yellow)
      } else {
        statusObj[finger] = 0; // Empty (Gray)
      }
    });

    res.json({
      status: "success",
      data: statusObj,
    });
  } catch (error) {
    console.error("Status Error:", error);
    res.status(500).json({ status: "error", message: error.message });
  }
});

startServer();
