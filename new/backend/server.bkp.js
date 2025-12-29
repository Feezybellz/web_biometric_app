// server.js
const express = require("express");
const http = require("http");
const socketIO = require("socket.io");
const mongoose = require("mongoose");
const cors = require("cors");
const path = require("path");
const fs = require("fs").promises;
const { exec, execSync } = require("child_process");
const { promisify } = require("util");

const User = require("./models/User");
const FingerprintService = require("./services/FingerprintService");

const execPromise = promisify(exec);

// Get Windows host IP (WSL gateway)
function getWindowsHostIP() {
  try {
    const ip = execSync("ip route show | grep -i default | awk '{ print $3}'")
      .toString()
      .trim();
    return ip || "localhost";
  } catch (error) {
    console.error("Error detecting Windows IP:", error.message);
    return "localhost";
  }
}

// Configuration
const PORT = 3000;
const WINDOWS_HOST = getWindowsHostIP();
const MONGODB_URI = `mongodb://${WINDOWS_HOST}:27017/fingerprint_system`;
const UPLOAD_DIR = path.join(__dirname, "uploads");
const TEMPLATE_DIR = path.join(__dirname, "templates");

// Initialize Express app
const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

// Middleware
app.use(cors());
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use("/uploads", express.static(UPLOAD_DIR));

// Create necessary directories
async function initializeDirectories() {
  try {
    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    await fs.mkdir(TEMPLATE_DIR, { recursive: true });
    console.log("✓ Directories initialized");
  } catch (error) {
    console.error("Error creating directories:", error);
  }
}

// Connect to MongoDB
mongoose
  .connect(MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  })
  .then(() => console.log("✓ MongoDB connected"))
  .catch((err) => console.error("MongoDB connection error:", err));

// REST API Routes
app.get("/users", async (req, res) => {
  try {
    const users = await User.find().select("name isEnrolled createdAt");
    res.json(users);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/users", async (req, res) => {
  try {
    const { name, dateOfBirth, gender } = req.body;

    const user = new User({
      name,
      dateOfBirth: new Date(dateOfBirth),
      gender,
    });

    await user.save();
    res.status(201).json(user);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

app.get("/users/:id", async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// WebSocket Connection Management
const activeSessions = new Map();

io.on("connection", (socket) => {
  console.log(`Client connected: ${socket.id}`);

  const session = {
    socketId: socket.id,
    userId: null,
    currentFinger: null,
    captureCount: 0,
    mode: null, // 'enrollment' or 'verification'
    fingerprintService: new FingerprintService(
      socket,
      UPLOAD_DIR,
      TEMPLATE_DIR
    ),
  };

  activeSessions.set(socket.id, session);

  // Start Enrollment
  socket.on("start_enrollment", async (data) => {
    try {
      const { userId } = data;
      const user = await User.findById(userId);

      if (!user) {
        socket.emit("status", { message: "User not found", type: "danger" });
        return;
      }

      session.userId = userId;
      session.mode = "enrollment";
      session.currentFinger = "thumb";
      session.captureCount = 0;

      // Start capture with fingerprint scanner
      await session.fingerprintService.startCapture(
        userId,
        "thumb",
        async (fingerprintData) => {
          await handleEnrollmentCapture(session, user, fingerprintData);
        }
      );
    } catch (error) {
      console.error("Enrollment error:", error);
      socket.emit("status", {
        message: `Error: ${error.message}`,
        type: "danger",
      });
    }
  });

  // Start Verification
  socket.on("start_verification", async (data) => {
    try {
      const { userId } = data;
      const user = await User.findById(userId);

      if (!user || !user.isEnrolled) {
        socket.emit("status", { message: "User not enrolled", type: "danger" });
        return;
      }

      session.userId = userId;
      session.mode = "verification";

      await session.fingerprintService.startCapture(
        userId,
        "verify",
        async (fingerprintData) => {
          await handleVerificationCapture(session, user, fingerprintData);
        }
      );
    } catch (error) {
      console.error("Verification error:", error);
      socket.emit("status", {
        message: `Error: ${error.message}`,
        type: "danger",
      });
    }
  });

  // Add this socket event handler in the io.on('connection') section

  socket.on("fingerprint_captured", async (data) => {
    const session = activeSessions.get(socket.id);
    if (!session || !session.fingerprintService.isCapturing) return;

    try {
      const { base64Image } = data;
      const user = await User.findById(session.userId);

      const fingerprintData =
        await session.fingerprintService.processFingerprintImage(
          session.userId,
          session.currentFinger || "verify",
          base64Image
        );

      // Route to appropriate handler
      if (session.mode === "enrollment") {
        await handleEnrollmentCapture(session, user, fingerprintData);
      } else if (session.mode === "verification") {
        await handleVerificationCapture(session, user, fingerprintData);
      }
    } catch (error) {
      console.error("Fingerprint processing error:", error);
      socket.emit("status", {
        message: `Processing error: ${error.message}`,
        type: "danger",
      });
    }
  });

  // Stop Capture
  socket.on("stop_capture", () => {
    if (session.fingerprintService) {
      session.fingerprintService.stopCapture();
    }
  });

  // Disconnect
  socket.on("disconnect", () => {
    console.log(`Client disconnected: ${socket.id}`);
    if (session.fingerprintService) {
      session.fingerprintService.stopCapture();
    }
    activeSessions.delete(socket.id);
  });
});

// Enrollment Handler
async function handleEnrollmentCapture(session, user, fingerprintData) {
  const { imagePath, templatePath, base64Image } = fingerprintData;

  session.captureCount++;

  // Send image to frontend
  session.fingerprintService.socket.emit("fingerprint_image", {
    image: `data:image/png;base64,${base64Image}`,
  });

  // Save fingerprint data
  user.fingerprints.push({
    finger: session.currentFinger,
    templatePath,
    imagePath,
    capturedAt: new Date(),
  });

  await user.save();

  // Check if we need 3 captures per finger
  if (session.captureCount >= 3) {
    if (session.currentFinger === "thumb") {
      // Move to forefinger
      session.currentFinger = "forefinger";
      session.captureCount = 0;

      session.fingerprintService.socket.emit("enrollment_step", {
        step: "forefinger",
      });

      // Restart capture for forefinger
      await session.fingerprintService.startCapture(
        user._id,
        "forefinger",
        async (fpData) => {
          await handleEnrollmentCapture(session, user, fpData);
        }
      );
    } else {
      // Enrollment complete
      user.isEnrolled = true;
      user.enrolledAt = new Date();
      await user.save();

      session.fingerprintService.stopCapture();
      session.fingerprintService.socket.emit("enrollment_complete", {});
      session.fingerprintService.socket.emit("status", {
        message: "Enrollment completed successfully!",
        type: "success",
      });
    }
  }
}

// Verification Handler
async function handleVerificationCapture(session, user, fingerprintData) {
  const { templatePath } = fingerprintData;

  try {
    // Compare against all enrolled fingerprints
    let bestMatch = { score: 0, finger: null };

    for (const enrolledFp of user.fingerprints) {
      const score = await compareFingerprints(
        templatePath,
        enrolledFp.templatePath
      );

      if (score > bestMatch.score) {
        bestMatch = { score, finger: enrolledFp.finger };
      }
    }

    const THRESHOLD = 40; // Adjust based on your security needs
    const isMatch = bestMatch.score >= THRESHOLD;

    // Update user verification records
    user.verificationAttempts += 1;
    if (isMatch) {
      user.lastVerifiedAt = new Date();
    }
    await user.save();

    session.fingerprintService.stopCapture();
    session.fingerprintService.socket.emit("verification_result", {
      match: isMatch,
      score: bestMatch.score,
      threshold: THRESHOLD,
      message: isMatch
        ? `✓ Verified! Match score: ${bestMatch.score}`
        : `✗ Not verified. Score: ${bestMatch.score} (threshold: ${THRESHOLD})`,
    });
  } catch (error) {
    console.error("Verification comparison error:", error);
    session.fingerprintService.socket.emit("status", {
      message: "Verification failed",
      type: "danger",
    });
  }
}

// NBIS Fingerprint Comparison using BOZORTH3
async function compareFingerprints(template1Path, template2Path) {
  try {
    const bozorth3Path = "/usr/local/nbis/bin/bozorth3";
    const command = `${bozorth3Path} ${template1Path} ${template2Path}`;
    // const command = `bozorth3 ${template1Path} ${template2Path}`;
    const { stdout } = await execPromise(command);

    const score = parseInt(stdout.trim());
    return isNaN(score) ? 0 : score;
  } catch (error) {
    console.error("BOZORTH3 comparison error:", error);
    return 0;
  }
}

// Start server
async function startServer() {
  await initializeDirectories();

  server.listen(PORT, () => {
    console.log(`✓ Server running on http://localhost:${PORT}`);
    console.log(`✓ WebSocket server ready`);
  });
}

startServer();
