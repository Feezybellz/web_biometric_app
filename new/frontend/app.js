// app.js - Main Application Logic with Socket.IO and Digital Persona Integration

const BACKEND_URL = "http://localhost:3000";
const WS_URL = "http://localhost:3000";

let socket;
let test = null;
let myVal = "";
let currentFormat = Fingerprint.SampleFormat.PngImage;
let captureActive = false;
let enrollmentProgress = {
  thumb: 0,
  forefinger: 0,
};

// --- Fingerprint SDK Test Class ---
var FingerprintSdkTest = (function () {
  function FingerprintSdkTest() {
    var _instance = this;
    this.operationToRestart = null;
    this.acquisitionStarted = false;
    this.sdk = new Fingerprint.WebApi();

    this.sdk.onDeviceConnected = function (e) {
      updateReaderStatus("Scanner connected and ready", true);
      console.log("Device connected:", e);
    };

    this.sdk.onDeviceDisconnected = function (e) {
      updateReaderStatus("Scanner disconnected", false);
      console.log("Device disconnected:", e);
    };

    this.sdk.onCommunicationFailed = function (e) {
      updateStatus(
        "Communication with scanner failed. Please check connection.",
        "danger"
      );
      console.error("Communication failed:", e);
    };

    this.sdk.onSamplesAcquired = function (s) {
      sampleAcquired(s);
    };

    this.sdk.onQualityReported = function (e) {
      const qualityEl = document.getElementById("qualityInputBox");
      if (qualityEl) {
        qualityEl.value = Fingerprint.QualityCode[e.quality];

        // Show quality indicator
        const qualityBox = document.getElementById("qualityBox");
        if (qualityBox) qualityBox.style.display = "block";
      }
    };
  }

  FingerprintSdkTest.prototype.startCapture = function () {
    if (this.acquisitionStarted) return;

    var _instance = this;
    this.operationToRestart = this.startCapture;

    this.sdk.startAcquisition(currentFormat, myVal).then(
      function () {
        _instance.acquisitionStarted = true;
        captureActive = true;
        updateStatus(
          "Ready to scan. Please place your finger on the scanner.",
          "info"
        );
        showCaptureStep(true);
      },
      function (error) {
        updateStatus("Failed to start capture: " + error.message, "danger");
        console.error("Start capture error:", error);
      }
    );
  };

  FingerprintSdkTest.prototype.stopCapture = function () {
    if (!this.acquisitionStarted) return;

    var _instance = this;
    this.sdk.stopAcquisition().then(
      function () {
        _instance.acquisitionStarted = false;
        captureActive = false;
        showCaptureStep(false);
        updateStatus("Capture stopped.", "warning");
      },
      function (error) {
        updateStatus("Failed to stop capture: " + error.message, "danger");
        console.error("Stop capture error:", error);
      }
    );
  };

  FingerprintSdkTest.prototype.getInfo = function () {
    return this.sdk.enumerateDevices();
  };

  return FingerprintSdkTest;
})();

// --- UI Management Functions ---
function updateStatus(message, type = "info") {
  const statusEl = document.getElementById("status-message");
  statusEl.textContent = message;
  statusEl.className = `alert alert-${type}`;
}

function updateReaderStatus(message, isConnected) {
  const statusEl = document.getElementById("reader-status");
  statusEl.innerHTML = `<small><i class="fas ${
    isConnected ? "fa-check-circle" : "fa-exclamation-circle"
  }"></i> ${message}</small>`;
  statusEl.className = isConnected
    ? "alert alert-success mt-2"
    : "alert alert-danger mt-2";
}

function showCaptureStep(show) {
  const captureStep = document.getElementById("capture-step");
  if (captureStep) {
    captureStep.style.display = show ? "block" : "none";
  }
}

function updateFingerIndicator(finger, count = 0, total = 3) {
  const indicatorEl = document.getElementById("finger-indicator");
  const fingerNames = {
    thumb: "Left Thumb",
    forefinger: "Left Index Finger",
    verify: "Enrolled Finger",
  };

  const fingerName = fingerNames[finger] || "";

  if (fingerName) {
    const progress = total > 0 ? `(${count}/${total} captures)` : "";
    indicatorEl.innerHTML = `
            <div class="p-4 border font-weight-bold">
                <i class="fas fa-hand-point-up fa-2x mb-2"></i><br>
                Place ${fingerName} on scanner ${progress}
            </div>
        `;

    // Update SVG visualization
    highlightFinger(finger);
  } else {
    indicatorEl.innerHTML = "";
    clearFingerHighlights();
  }
}

function highlightFinger(finger) {
  // Clear previous highlights
  clearFingerHighlights();

  // Highlight current finger
  const fingerElements = {
    thumb: document.getElementById("thumb-circle"),
    forefinger: document.getElementById("forefinger-circle"),
  };

  if (fingerElements[finger]) {
    fingerElements[finger].classList.add("current");
  }
}

function clearFingerHighlights() {
  document.querySelectorAll(".finger-svg").forEach((el) => {
    el.classList.remove("current", "active");
  });
}

function markFingerComplete(finger) {
  const fingerElements = {
    thumb: document.getElementById("thumb-circle"),
    forefinger: document.getElementById("forefinger-circle"),
  };

  if (fingerElements[finger]) {
    fingerElements[finger].classList.remove("current");
    fingerElements[finger].classList.add("active");
  }
}

function updateCaptureProgress(current, total) {
  const progressBar = document.getElementById("capture-progress");
  if (progressBar) {
    const percentage = (current / total) * 100;
    progressBar.style.width = percentage + "%";
    progressBar.textContent = `${current}/${total}`;
  }
}

async function fetchAndPopulateUsers() {
  try {
    const response = await fetch(`${BACKEND_URL}/users`);
    const users = await response.json();
    const userList = document.getElementById("user-list");

    userList.innerHTML = '<option value="">Select an enrolled user...</option>';

    users.forEach((user) => {
      if (user.isEnrolled) {
        const option = new Option(user.name, user._id);
        userList.add(option);
      }
    });

    if (users.filter((u) => u.isEnrolled).length === 0) {
      userList.innerHTML =
        '<option value="">No enrolled users available</option>';
    }
  } catch (error) {
    updateStatus("Failed to load users from server.", "danger");
    console.error("Fetch users error:", error);
  }
}

function resetUI() {
  document.getElementById("new-user-form").reset();
  document.getElementById("start-verification-btn").disabled = true;
  document.getElementById("fingerprint-display").innerHTML =
    '<span class="text-muted"><i class="fas fa-hand-point-up fa-3x"></i><br>Image will appear here</span>';

  updateFingerIndicator(null);
  clearFingerHighlights();
  showCaptureStep(false);

  enrollmentProgress = { thumb: 0, forefinger: 0 };
  updateCaptureProgress(0, 3);

  fetchAndPopulateUsers();
  updateStatus(
    "Welcome! Please create a new user or select one for verification.",
    "info"
  );
}

// --- WebSocket/Socket.IO Communication ---
function connectSocketIO() {
  socket = io(WS_URL);

  socket.on("connect", () => {
    console.log("Socket.IO connection established. ID:", socket.id);
    updateStatus("Connected to server successfully.", "success");
  });

  socket.on("disconnect", () => {
    console.log("Socket.IO connection lost.");
    updateStatus(
      "Disconnected from server. Please refresh the page.",
      "warning"
    );
  });

  socket.on("connect_error", (error) => {
    console.error("Socket.IO connection error:", error);
    updateStatus(
      "Could not connect to the server. Please ensure the server is running.",
      "danger"
    );
  });

  // Server event listeners
  socket.on("status", (payload) => {
    updateStatus(payload.message, payload.type);
  });

  socket.on("fingerprint_image", (payload) => {
    displayFingerprintImage(payload.image);
  });

  socket.on("enrollment_step", (payload) => {
    const { step } = payload;
    enrollmentProgress[step] = 0;
    updateFingerIndicator(step, 0, 3);
    updateCaptureProgress(0, 3);

    if (step === "forefinger") {
      markFingerComplete("thumb");
    }
  });

  socket.on("enrollment_progress", (payload) => {
    const { finger, count, total } = payload;
    enrollmentProgress[finger] = count;
    updateFingerIndicator(finger, count, total);
    updateCaptureProgress(count, total);
  });

  socket.on("enrollment_complete", () => {
    markFingerComplete("forefinger");
    updateStatus(
      "✓ Enrollment completed successfully! Redirecting...",
      "success"
    );

    if (test && test.acquisitionStarted) {
      test.stopCapture();
    }

    setTimeout(resetUI, 3000);
  });

  socket.on("verification_result", (payload) => {
    const { match, score, threshold, message } = payload;

    updateStatus(message, match ? "success" : "danger");

    if (test && test.acquisitionStarted) {
      test.stopCapture();
    }

    setTimeout(resetUI, 4000);
  });
}

function sendToServer(event, data = {}) {
  if (socket && socket.connected) {
    socket.emit(event, data);
  } else {
    updateStatus("Not connected to server. Please refresh the page.", "danger");
  }
}

// --- Fingerprint Capture Handling ---
function sampleAcquired(s) {
  if (currentFormat === Fingerprint.SampleFormat.PngImage) {
    try {
      const samples = JSON.parse(s.samples);
      const base64Image = Fingerprint.b64UrlTo64(samples[0]);

      // Display locally
      displayFingerprintImage(`data:image/png;base64,${base64Image}`);

      // Send to backend via Socket.IO
      if (captureActive && socket && socket.connected) {
        sendToServer("fingerprint_captured", {
          base64Image: base64Image,
        });
      }

      // Save to gallery (optional)
      saveToGallery(`data:image/png;base64,${base64Image}`);
    } catch (error) {
      console.error("Sample processing error:", error);
      updateStatus("Failed to process fingerprint sample.", "danger");
    }
  }
}

function displayFingerprintImage(imageDataUrl) {
  const displayEl = document.getElementById("fingerprint-display");
  displayEl.innerHTML = `<img src="${imageDataUrl}" alt="Fingerprint" class="img-fluid">`;
}

function saveToGallery(imageDataUrl) {
  const gallery = document.getElementById("imageGallery");

  if (gallery.children.length === 0 || gallery.querySelector("p")) {
    gallery.innerHTML = "";
  }

  if (gallery.children.length < 6) {
    const img = document.createElement("img");
    img.src = imageDataUrl;
    img.className = "img-thumbnail";
    img.alt = "Captured fingerprint";
    gallery.appendChild(img);
  } else {
    // Reset gallery if full
    gallery.innerHTML = "";
    saveToGallery(imageDataUrl);
  }
}

// --- Reader Detection & Management ---
async function readersDropDownPopulate() {
  try {
    const allReaders = await test.getInfo();
    const readersDropDown = document.getElementById("readersDropDown");

    readersDropDown.innerHTML = '<option value="">Select Reader</option>';

    allReaders.forEach((reader, index) => {
      const option = document.createElement("option");
      option.value = reader;
      option.text = `Digital Persona (${reader})`;
      readersDropDown.add(option);
    });

    if (allReaders.length === 0) {
      updateReaderStatus(
        "No fingerprint reader detected. Please connect a device.",
        false
      );
      readersDropDown.innerHTML = '<option value="">No readers found</option>';
    } else if (allReaders.length === 1) {
      readersDropDown.selectedIndex = 1;
      selectChangeEvent();
      updateReaderStatus(
        `Found ${allReaders.length} reader. Auto-selected.`,
        true
      );
    } else {
      updateReaderStatus(
        `Found ${allReaders.length} readers. Please select one.`,
        true
      );
    }
  } catch (error) {
    console.error("Reader enumeration error:", error);
    updateReaderStatus(
      "Failed to detect readers. Please check DigitalPersona software.",
      false
    );
  }
}

function selectChangeEvent() {
  const readersDropDown = document.getElementById("readersDropDown");
  myVal = readersDropDown.options[readersDropDown.selectedIndex].value;

  if (myVal) {
    updateReaderStatus(`Reader selected: ${myVal}`, true);
  }
}

// --- Event Handlers ---
document
  .getElementById("new-user-form")
  .addEventListener("submit", async (e) => {
    e.preventDefault();

    const name = document.getElementById("name").value;
    const dateOfBirth = document.getElementById("dob").value;
    const gender = document.getElementById("gender").value;

    if (!myVal) {
      updateStatus("Please select a fingerprint reader first.", "warning");
      return;
    }

    try {
      const response = await fetch(`${BACKEND_URL}/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, dateOfBirth, gender }),
      });

      const newUser = await response.json();

      if (!response.ok) throw new Error(newUser.message);

      updateStatus(
        `User '${name}' created successfully. Starting enrollment...`,
        "success"
      );

      // Start fingerprint capture
      test.startCapture();

      // Initialize enrollment
      updateFingerIndicator("thumb", 0, 3);
      updateCaptureProgress(0, 3);

      // Notify backend
      sendToServer("start_enrollment", { userId: newUser._id });
    } catch (error) {
      updateStatus(`Failed to create user: ${error.message}`, "danger");
      console.error("User creation error:", error);
    }
  });

document.getElementById("user-list").addEventListener("change", (e) => {
  document.getElementById("start-verification-btn").disabled = !e.target.value;
});

document
  .getElementById("start-verification-btn")
  .addEventListener("click", () => {
    const userId = document.getElementById("user-list").value;

    if (!userId) {
      updateStatus("Please select a user first.", "warning");
      return;
    }

    if (!myVal) {
      updateStatus("Please select a fingerprint reader first.", "warning");
      return;
    }

    test.startCapture();
    updateFingerIndicator("verify");
    updateStatus("Please scan your enrolled finger for verification.", "info");

    sendToServer("start_verification", { userId });
  });

document.getElementById("stop-capture-btn").addEventListener("click", () => {
  if (test) {
    test.stopCapture();
  }
  sendToServer("stop_capture");
  updateStatus("Capture stopped by user.", "warning");
});

document.getElementById("reset-btn").addEventListener("click", () => {
  if (test && test.acquisitionStarted) {
    test.stopCapture();
  }
  sendToServer("stop_capture");
  resetUI();
});

document
  .getElementById("readersDropDown")
  .addEventListener("change", selectChangeEvent);

// --- Initialization ---
window.onload = async () => {
  console.log("Application initializing...");

  // Initialize Fingerprint SDK
  test = new FingerprintSdkTest();

  // Connect to Socket.IO server
  connectSocketIO();

  // Populate readers
  await readersDropDownPopulate();

  // Load users
  await fetchAndPopulateUsers();

  // Initial UI state
  resetUI();

  console.log("Application initialized successfully.");
};

// Handle page unload
window.addEventListener("beforeunload", () => {
  if (test && test.acquisitionStarted) {
    test.stopCapture();
  }
});
