// backend/server.js
require("dotenv").config();
const express = require("express");
const http = require("http");
const cors = require("cors");
const mongoose = require("mongoose");
const { Server } = require("socket.io"); // Import the Socket.IO Server
const { UareU } = require("uareu-node"); // Your local capture library

const app = express();
const PORT = process.env.PORT || 3000;

// --- Middleware & Basic Setup ---
app.use(cors());
app.use(express.json({ limit: "10mb" }));

const server = http.createServer(app);

// --- Socket.IO Server Setup ---
// Socket.IO v3+ requires explicit CORS configuration.
const io = new Server(server, {
  cors: {
    origin: "*", // Allow all origins for local development
    methods: ["GET", "POST"],
  },
});

// --- MongoDB Connection & Schema ---
mongoose
  .connect(process.env.MONGO_URI, {
    /* options */
  })
  .then(() => console.log("Successfully connected to MongoDB."))
  .catch((err) => {
    console.error("MongoDB connection error:", err);
    process.exit(1);
  });

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    dateOfBirth: { type: String, required: true },
    gender: { type: String, required: true },
    fingerprints: {
      leftThumb: { type: String, default: null },
      leftForefinger: { type: String, default: null },
    },
    isEnrolled: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const User = mongoose.model("User", userSchema);

// --- DIGITALPERSONA SERVER SDK INTEGRATION (Still Required for Matching) ---
const FingerprintMatcherSDK = {
  createEnrollmentTemplate: async (samples) => {
    console.log(
      `[SDK SIMULATION] Creating master template from ${samples.length} samples.`
    );
    return Buffer.from(`ENROLLED_TEMPLATE_${Date.now()}`).toString("base64");
  },
  verify: async (verificationSample, storedTemplate) => {
    console.log(`[SDK SIMULATION] Verifying sample...`);
    return Math.random() > 0.3; // Simulate success
  },
};

// --- Real-time Communication and State ---
let connectedSocket = null; // Will hold the active client socket
let uareu;
let captureState = { active: false, mode: "idle" };

io.on("connection", (socket) => {
  console.log(`Client connected: ${socket.id}`);
  if (connectedSocket) {
    // If another client connects, disconnect the old one. Kiosk model.
    connectedSocket.disconnect(true);
  }
  connectedSocket = socket;

  // --- Event Listeners for messages from the frontend ---
  socket.on("start_enrollment", (data) =>
    handleStartCapture(data.userId, "enrolling", "thumb")
  );
  socket.on("start_verification", (data) =>
    handleStartCapture(data.userId, "verifying")
  );
  socket.on("stop_capture", () => handleStopCapture("User canceled capture."));

  socket.on("disconnect", () => {
    console.log(`Client disconnected: ${socket.id}`);
    if (connectedSocket && connectedSocket.id === socket.id) {
      handleStopCapture("Client disconnected.");
      connectedSocket = null;
    }
  });
});

// --- Fingerprint Capture Logic (using uareu-node) ---
function handleStartCapture(userId, mode, enrollmentStep = "thumb") {
  if (captureState.active) {
    connectedSocket.emit("status", {
      message: "Capture is already in progress.",
      type: "warning",
    });
    return;
  }

  captureState = {
    active: true,
    mode,
    userId,
    enrollmentStep,
    samplesCollected: 0,
    enrollmentData: [],
  };

  try {
    uareu = new UareU();
    uareu.start();

    uareu.on("data", (data) => processScannedData(data.fmd, data.image));
    uareu.on("error", (err) =>
      handleStopCapture(`Hardware Error: ${err.message}`, "danger")
    );

    console.log(
      `Fingerprint capture started for User ${userId} in ${mode} mode.`
    );
  } catch (err) {
    handleStopCapture(
      `Failed to initialize hardware: ${err.message}`,
      "danger"
    );
  }
}

function handleStopCapture(reason, type = "warning") {
  if (!captureState.active) return;

  if (uareu) {
    uareu.stop();
    uareu.close();
    uareu = null;
  }
  captureState.active = false;
  console.log(`Fingerprint capture stopped: ${reason}`);
  if (connectedSocket) {
    connectedSocket.emit("status", { message: reason, type });
  }
}

async function processScannedData(fmd, image) {
  if (!captureState.active) return;

  if (connectedSocket) {
    connectedSocket.emit("fingerprint_image", { image: image.dataURL });
  }

  if (captureState.mode === "enrolling") {
    await handleEnrollmentSample(fmd);
  } else if (captureState.mode === "verifying") {
    await handleVerificationSample(fmd);
  }
}

// --- Specific Logic for Enrollment and Verification ---
async function handleEnrollmentSample(fmd) {
  captureState.samplesCollected++;
  captureState.enrollmentData.push(fmd);

  const remaining = 3 - captureState.samplesCollected;
  if (remaining > 0) {
    connectedSocket.emit("status", {
      message: `Scan successful! Please scan ${remaining} more time(s).`,
      type: "info",
    });
  } else {
    connectedSocket.emit("status", {
      message: "Samples collected. Saving to server...",
      type: "info",
    });

    try {
      const fingerType =
        captureState.enrollmentStep === "thumb"
          ? "leftThumb"
          : "leftForefinger";
      const masterTemplate =
        await FingerprintMatcherSDK.createEnrollmentTemplate(
          captureState.enrollmentData
        );

      const user = await User.findById(captureState.userId);
      user.fingerprints[fingerType] = masterTemplate;

      if (user.fingerprints.leftThumb && user.fingerprints.leftForefinger) {
        user.isEnrolled = true;
      }
      await user.save();
      connectedSocket.emit("status", {
        message: `${fingerType.replace(/([A-Z])/g, " $1")} enrolled successfully.`,
        type: "success",
      });

      if (captureState.enrollmentStep === "thumb") {
        captureState.enrollmentStep = "forefinger";
        captureState.samplesCollected = 0;
        captureState.enrollmentData = [];
        connectedSocket.emit("enrollment_step", { step: "forefinger" });
      } else {
        connectedSocket.emit("enrollment_complete", {});
        handleStopCapture("Enrollment finished.", "success");
      }
    } catch (error) {
      handleStopCapture(`Failed to enroll finger: ${error.message}`, "danger");
    }
  }
}

async function handleVerificationSample(fmd) {
  connectedSocket.emit("status", {
    message: "Verifying sample...",
    type: "info",
  });
  try {
    const user = await User.findById(captureState.userId);
    if (!user || !user.isEnrolled) {
      throw new Error("User not found or not fully enrolled.");
    }

    const thumbMatch = await FingerprintMatcherSDK.verify(
      fmd,
      user.fingerprints.leftThumb
    );
    const forefingerMatch = await FingerprintMatcherSDK.verify(
      fmd,
      user.fingerprints.leftForefinger
    );

    if (thumbMatch || forefingerMatch) {
      connectedSocket.emit("verification_result", {
        match: true,
        message: "Verification Successful!",
      });
    } else {
      connectedSocket.emit("verification_result", {
        match: false,
        message: "Fingerprint does not match.",
      });
    }
  } catch (error) {
    connectedSocket.emit("verification_result", {
      match: false,
      message: `Server error: ${error.message}`,
    });
  } finally {
    handleStopCapture("Verification finished.", "info");
  }
}

// --- Standard REST API Endpoints ---
app.get("/users", async (req, res) => {
  try {
    const users = await User.find({}, "name isEnrolled");
    res.json(users);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to fetch users.", error: error.message });
  }
});
app.post("/users", async (req, res) => {
  try {
    const { name, dateOfBirth, gender } = req.body;
    if (!name || !dateOfBirth || !gender) {
      return res
        .status(400)
        .json({ message: "All user details are required." });
    }
    const newUser = new User({ name, dateOfBirth, gender });
    await newUser.save();
    res.status(201).json(newUser);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to create user.", error: error.message });
  }
});

// --- Start the Server ---
server.listen(PORT, () => {
  console.log(`Fingerprint backend server running on http://localhost:${PORT}`);
});
