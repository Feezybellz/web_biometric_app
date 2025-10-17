// app.js

// const { log } = require("console");

// --------------------------------------------------------------------------------
// #region Global State and Configuration
// --------------------------------------------------------------------------------
const BACKEND_URL = "http://localhost:3000";
const SAMPLES_REQUIRED = 3;

// const FINGERPRINT_CAPTURE_FORMAT = Fingerprint.SampleFormat.PngImage;

// ACTION: Place your image URLs here. You can find free icons online.
// Example icon source: https://www.flaticon.com/
const FINGER_INDICATOR_IMGS = {
  thumb: "https://via.placeholder.com/150x250.png?text=Place+Left+Thumb", // Replace with your thumb image URL
  forefinger:
    "https://via.placeholder.com/150x250.png?text=Place+Left+Forefinger", // Replace with your forefinger image URL
  verify: "https://via.placeholder.com/150x250.png?text=Place+Enrolled+Finger", // Replace with a generic scan image URL
};

let sdk = new Fingerprint.WebApi();
let appState = {
  mode: "idle", // 'idle', 'enrolling', 'verifying'
  captureType: "image", // 'image', 'features'
  enrollmentStep: "thumb", // 'thumb', 'forefinger'
  currentUserId: null,
  selectedReader: null,
  samplesCollected: 0,
  enrollmentData: [],
};

// #endregion

// --------------------------------------------------------------------------------
// #region UI Management
// --------------------------------------------------------------------------------

function updateStatus(message, type = "info") {
  const statusEl = document.getElementById("status-message");
  statusEl.textContent = message;
  statusEl.className = `alert alert-${type}`;
}

function showStep(stepId) {
  document
    .querySelectorAll(".workflow-step")
    .forEach((el) => el.classList.remove("active"));
  if (stepId) {
    document.getElementById(stepId).classList.add("active");
  }
}

function updateFingerIndicator(finger) {
  const indicatorEl = document.getElementById("finger-indicator");
  if (!finger || !FINGER_INDICATOR_IMGS[finger]) {
    indicatorEl.innerHTML = "";
  } else {
    indicatorEl.innerHTML = `<img src="${FINGER_INDICATOR_IMGS[finger]}" alt="Scan ${finger}">`;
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
        userList.add(new Option(user.name, user._id));
      }
    });
  } catch (error) {
    updateStatus("Failed to load users from server.", "danger");
  }
}

async function populateReaderDropdown() {
  const readerSelect = document.getElementById("reader-select");
  readerSelect.innerHTML = '<option value="">Discovering readers...</option>';
  try {
    const devices = await sdk.enumerateDevices();
    readerSelect.innerHTML = '<option value="">-- Select a Reader --</option>';
    devices.forEach((d) => readerSelect.add(new Option(d, d)));
  } catch (error) {
    updateStatus(
      "Failed to discover readers. Is the service running?",
      "danger"
    );
  }
}

function resetUI() {
  appState = {
    mode: "idle",
    captureType: "image",
    enrollmentStep: "thumb",
    currentUserId: null,
    selectedReader: null,
    samplesCollected: 0,
    enrollmentData: [],
  };
  document.getElementById("new-user-form").reset();
  document.getElementById("start-verification-btn").disabled = true;
  document.getElementById("fingerprint-display").innerHTML =
    "<span>Image will appear here</span>";
  document.getElementById("quality-display").value = "";
  updateFingerIndicator(null); // Clear the indicator
  fetchAndPopulateUsers();
  showStep(null);
  updateStatus(
    "Welcome! Please create a new user or select one to start verification.",
    "info"
  );
}

// #endregion

// --------------------------------------------------------------------------------
// #region Event Handlers
// --------------------------------------------------------------------------------

document
  .getElementById("new-user-form")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("name").value;
    const dateOfBirth = document.getElementById("dob").value;
    const gender = document.getElementById("gender").value;

    try {
      const response = await fetch(`${BACKEND_URL}/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, dateOfBirth, gender }),
      });
      const newUser = await response.json();
      if (!response.ok) throw new Error(newUser.message);

      appState.mode = "enrolling";
      appState.currentUserId = newUser._id;
      updateStatus(
        `User '${name}' created. Let's enroll fingerprints.`,
        "success"
      );
      showStep("reader-selection-step");
      await populateReaderDropdown();
    } catch (error) {
      updateStatus(`Failed to create user: ${error.message}`, "danger");
    }
  });

document.getElementById("user-list").addEventListener("change", (e) => {
  document.getElementById("start-verification-btn").disabled = !e.target.value;
});

document
  .getElementById("start-verification-btn")
  .addEventListener("click", async () => {
    const userId = document.getElementById("user-list").value;
    if (!userId) return;

    appState.mode = "verifying";
    appState.currentUserId = userId;
    updateStatus("Verification started. Please select a reader.", "info");
    showStep("reader-selection-step");
    await populateReaderDropdown();
  });

document
  .getElementById("reader-select")
  .addEventListener("change", async (e) => {
    appState.selectedReader = e.target.value;
    if (!appState.selectedReader) return;

    if (appState.mode === "enrolling") {
      appState.enrollmentStep = "thumb";
      appState.samplesCollected = 0;
      document.getElementById("capture-title").textContent =
        "Step 2: Enroll Left Thumb";
      updateStatus(
        `Please scan your Left Thumb ${SAMPLES_REQUIRED} times.`,
        "info"
      );
      updateFingerIndicator("thumb");
    } else if (appState.mode === "verifying") {
      document.getElementById("capture-title").textContent =
        "Scan Finger for Verification";
      updateStatus("Please scan your enrolled finger.", "info");
      updateFingerIndicator("verify");
    }
    showStep("capture-step");
    await startDualCapture();
  });

document
  .getElementById("refresh-readers-btn")
  .addEventListener("click", populateReaderDropdown);
document
  .getElementById("stop-capture-btn")
  .addEventListener("click", stopCapture);
document.getElementById("reset-btn").addEventListener("click", resetUI);

// #endregion

// --------------------------------------------------------------------------------
// #region SDK and Capture Logic
// --------------------------------------------------------------------------------

async function startDualCapture() {
  if (!appState.selectedReader || appState.mode === "idle") return;

  appState.captureType = "image"; // Start with the image capture
  try {
    await sdk.startAcquisition(
      Fingerprint.SampleFormat.PngImage,
      appState.selectedReader
    );

    console.log("Capture started with reader:", sdk);
  } catch (error) {
    updateStatus(`Failed to start capture: ${error.message}`, "danger");
  }
}

async function stopCapture() {
  try {
    await sdk.stopAcquisition();
  } catch (error) {
    console.error("Error stopping capture:", error);
  }
}

sdk.onSamplesAcquired = (sampleObject) => {
  console.log("Capture Type:", appState.captureType);
  console.log("Samples acquired:", sampleObject);

  if (appState.captureType === "image") {
    // --- Image has been acquired ---
    const samples = JSON.parse(sampleObject.samples);
    console.log("Acquired samples:", samples);

    if (samples[0]) {
      const imgSrc =
        "data:image/png;base64," + Fingerprint.b64UrlTo64(samples[0]);

      console.log("Displaying fingerprint image:", imgSrc);

      document.getElementById("fingerprint-display").innerHTML =
        `<img src="${imgSrc}" alt="Fingerprint" />`;
    }

    // Now, immediately capture the feature set in the background
    appState.captureType = "features";
    sdk.startAcquisition(
      Fingerprint.SampleFormat.Intermediate,
      appState.selectedReader
    );

    console.log("Started feature set capture in background...");
    console.log(sdk);
    

    // if (appState.mode === "enrolling") handleEnrollmentSample(imgSrc);
    // if (appState.mode === "verifying") handleVerificationSample(imgSrc);
  } else if (appState.captureType === "features") {
    // --- Feature set has been acquired ---
    const samples = JSON.parse(sampleObject.samples);
    const featureSet = Fingerprint.b64UrlTo64(samples[0].Data);

    // Stop capture as we have what we need for this round
    stopCapture();

    // // Process the feature set based on the application mode
    if (appState.mode === "enrolling") handleEnrollmentSample(featureSet);
    if (appState.mode === "verifying") handleVerificationSample(featureSet);
  }
};

async function handleEnrollmentSample(featureSet) {
  appState.samplesCollected++;
  appState.enrollmentData.push(featureSet);

  const remaining = SAMPLES_REQUIRED - appState.samplesCollected;
  if (remaining > 0) {
    updateStatus(
      `Scan successful! Please scan ${remaining} more time(s).`,
      "info"
    );
    await startDualCapture(); // Start capture for the next sample
  } else {
    updateStatus("Samples collected. Saving to server...", "info");
    try {
      console.log(appState.enrollmentData);

      const fingerType = `left${appState.enrollmentStep.charAt(0).toUpperCase() + appState.enrollmentStep.slice(1)}`;
      const response = await fetch(`${BACKEND_URL}/enroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: appState.currentUserId,
          fingerType: fingerType,
          fingerprintData: appState.enrollmentData,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);

      updateStatus(result.message, "success");

      if (appState.enrollmentStep === "thumb") {
        // Move to the next finger
        appState.enrollmentStep = "forefinger";
        appState.samplesCollected = 0;
        appState.enrollmentData = [];
        document.getElementById("capture-title").textContent =
          "Step 3: Enroll Left Forefinger";
        updateStatus(
          `Now, please scan your Left Forefinger ${SAMPLES_REQUIRED} times.`,
          "info"
        );
        updateFingerIndicator("forefinger");
        await startDualCapture();
      } else {
        updateStatus("Enrollment complete! Resetting in 3 seconds.", "success");
        setTimeout(resetUI, 3000);
      }
    } catch (error) {
      updateStatus(`Failed to enroll finger: ${error.message}`, "danger");
    }
  }
}

async function handleVerificationSample(featureSet) {
  updateStatus("Verifying sample with server...", "info");
  try {
    const response = await fetch(`${BACKEND_URL}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: appState.currentUserId,
        fingerprintData: featureSet,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);

    updateStatus(result.message, result.match ? "success" : "warning");
    setTimeout(resetUI, 3000);
  } catch (error) {
    updateStatus(`Verification failed: ${error.message}`, "danger");
  }
}

sdk.onQualityReported = (e) => {
  const quality = Fingerprint.QualityCode[e.quality] || "N/A";
  document.getElementById("quality-display").value = `Quality: ${quality}`;
};

sdk.onCommunicationFailed = () => {
  updateStatus(
    "Communication with WebAPI failed. Is the U.are.U service running?",
    "danger"
  );
};

// --------------------------------------------------------------------------------
// #region Initialization
// --------------------------------------------------------------------------------
window.onload = () => {
  resetUI();
};
// #endregion
