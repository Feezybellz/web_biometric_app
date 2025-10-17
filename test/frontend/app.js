// app.js

// --------------------------------------------------------------------------------
// #region Global State and Configuration
// --------------------------------------------------------------------------------
const BACKEND_URL = "http://localhost:3000";
const SAMPLES_REQUIRED = 3;
const FINGERS_TO_ENROLL = [
  { id: 'thumb', name: 'Thumb', image: 'https://via.placeholder.com/150x250.png?text=Place+Left+Thumb' },
  { id: 'index', name: 'Index Finger', image: 'https://via.placeholder.com/150x250.png?text=Place+Left+Index' },
  { id: 'middle', name: 'Middle Finger', image: 'https://via.placeholder.com/150x250.png?text=Place+Left+Middle' }
];

let sdk = new Fingerprint.WebApi();
let appState = {
  mode: "idle",
  captureType: "image", // We need this state again for the two-step logic
  currentFingerIndex: 0,
  currentUserId: null,
  selectedReader: null,
  samplesCollected: 0,
  enrollmentData: [],
};
// #endregion

// --------------------------------------------------------------------------------
// #region UI Management (No changes in this section)
// --------------------------------------------------------------------------------
function updateStatus(message, type = "info") {
  const statusEl = document.getElementById("status-message");
  statusEl.textContent = message;
  statusEl.className = `alert alert-${type}`;
}
function showStep(stepId) {
  document.querySelectorAll(".workflow-step").forEach((el) => el.classList.remove("active"));
  if (stepId) { document.getElementById(stepId).classList.add("active"); }
}
function updateFingerIndicator(imageUrl) {
  const indicatorEl = document.getElementById("finger-indicator");
  if (!imageUrl) { indicatorEl.innerHTML = ""; }
  else { indicatorEl.innerHTML = `<img src="${imageUrl}" alt="Finger to scan" style="width:150px; height:250px;"/>`; }
}
function displayFingerprintImage(base64Image) {
  const standardBase64 = Fingerprint.b64UrlTo64(base64Image);
  const imgSrc = "data:image/png;base64," + standardBase64;
  document.getElementById("fingerprint-display").innerHTML =
    `<img src="${imgSrc}" alt="Fingerprint" style="max-width: 100%; height: auto;" />`;
}
async function fetchAndPopulateUsers() {
  try {
    const response = await fetch(`${BACKEND_URL}/users`);
    const users = await response.json();
    const userList = document.getElementById("user-list");
    userList.innerHTML = '<option value="">Select an enrolled user...</option>';
    users.forEach((user) => { if (user.isEnrolled) { userList.add(new Option(user.name, user._id)); } });
  } catch (error) { updateStatus("Failed to load users from server.", "danger"); }
}
async function populateReaderDropdown() {
  const readerSelect = document.getElementById("reader-select");
  readerSelect.innerHTML = '<option value="">Discovering readers...</option>';
  try {
    const devices = await sdk.enumerateDevices();
    readerSelect.innerHTML = '<option value="">-- Select a Reader --</option>';
    devices.forEach((d) => readerSelect.add(new Option(d, d)));
  } catch (error) { updateStatus("Failed to discover readers. Is the service running?", "danger"); }
}
function resetUI() {
  appState = {
    mode: "idle", captureType: "image", currentFingerIndex: 0, currentUserId: null,
    selectedReader: null, samplesCollected: 0, enrollmentData: [],
  };
  document.getElementById("new-user-form").reset();
  document.getElementById("start-verification-btn").disabled = true;
  document.getElementById("fingerprint-display").innerHTML = "<span>Image will appear here</span>";
  document.getElementById("quality-display").value = "";
  updateFingerIndicator(null);
  fetchAndPopulateUsers();
  showStep(null);
  updateStatus("Welcome! Please create a new user or select one to start verification.", "info");
}
// #endregion

// --------------------------------------------------------------------------------
// #region Event Handlers (No changes in this section)
// --------------------------------------------------------------------------------
document.getElementById("new-user-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = document.getElementById("name").value;
  const dateOfBirth = document.getElementById("dob").value;
  const gender = document.getElementById("gender").value;
  try {
    const response = await fetch(`${BACKEND_URL}/users`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, dateOfBirth, gender }),
    });
    const newUser = await response.json();
    if (!response.ok) throw new Error(newUser.message);
    appState.mode = "enrolling"; appState.currentUserId = newUser._id;
    updateStatus(`User '${name}' created. Let's enroll fingerprints.`, "success");
    showStep("reader-selection-step"); await populateReaderDropdown();
  } catch (error) { updateStatus(`Failed to create user: ${error.message}`, "danger"); }
});
document.getElementById("user-list").addEventListener("change", (e) => {
  document.getElementById("start-verification-btn").disabled = !e.target.value;
});
document.getElementById("start-verification-btn").addEventListener("click", async () => {
  const userId = document.getElementById("user-list").value;
  if (!userId) return;
  appState.mode = "verifying"; appState.currentUserId = userId;
  updateStatus("Verification started. Please select a reader.", "info");
  showStep("reader-selection-step"); await populateReaderDropdown();
});
document.getElementById("reader-select").addEventListener("change", async (e) => {
  appState.selectedReader = e.target.value;
  if (!appState.selectedReader) return;
  if (appState.mode === "enrolling") {
    appState.currentFingerIndex = 0; appState.samplesCollected = 0; appState.enrollmentData = [];
    const currentFinger = FINGERS_TO_ENROLL[appState.currentFingerIndex];
    document.getElementById("capture-title").textContent = `Step 2: Enroll Left ${currentFinger.name}`;
    updateStatus(`Please scan your Left ${currentFinger.name} ${SAMPLES_REQUIRED} times. (1 of ${SAMPLES_REQUIRED})`, "info");
    updateFingerIndicator(currentFinger.image);
  } else if (appState.mode === "verifying") {
    document.getElementById("capture-title").textContent = "Scan Finger for Verification";
    updateStatus("Please scan your enrolled finger.", "info");
    updateFingerIndicator('https://via.placeholder.com/150x250.png?text=Place+Enrolled+Finger');
  }
  showStep("capture-step"); await startCapture();
});
document.getElementById("refresh-readers-btn").addEventListener("click", populateReaderDropdown);
document.getElementById("stop-capture-btn").addEventListener("click", stopCapture);
document.getElementById("reset-btn").addEventListener("click", resetUI);
// #endregion

// --------------------------------------------------------------------------------
// #region SDK and Capture Logic
// --------------------------------------------------------------------------------

async function startCapture() {
  if (!appState.selectedReader || appState.mode === "idle") return;

  // Set the state to expect an image first.
  appState.captureType = "image";
  
  if (appState.mode === 'enrolling') {
      const currentFinger = FINGERS_TO_ENROLL[appState.currentFingerIndex];
      updateFingerIndicator(currentFinger.image);
  }

  try {
    // Always start by requesting the PNG image.
    await sdk.startAcquisition(Fingerprint.SampleFormat.PngImage, appState.selectedReader);
    console.log("Rapid Two-Step: Requesting IMAGE.");
  } catch (error) {
    updateStatus(`Failed to start capture: ${error.message}`, "danger");
  }
}

async function stopCapture() {
  try {
    await sdk.stopAcquisition();
  } catch (error) { /* Ignore */ }
}

sdk.onSamplesAcquired = (sampleObject) => {
  if (appState.captureType === "image") {
    // --- Step 1: Image Acquired ---
    console.log("Rapid Two-Step: IMAGE received.");
    const imageSample = JSON.parse(sampleObject.samples)[0];
    displayFingerprintImage(imageSample);
    
    // --- The Magic Trick ---
    // Immediately request the feature set. The user's finger is still on the scanner.
    appState.captureType = "features";
    sdk.startAcquisition(Fingerprint.SampleFormat.Intermediate, appState.selectedReader);
    console.log("Rapid Two-Step: Requesting FEATURES.");

  } else if (appState.captureType === "features") {
    // --- Step 2: Features Acquired ---
    console.log("Rapid Two-Step: FEATURES received.");
    stopCapture();
    const featureSample = JSON.parse(sampleObject.samples)[0];
    const featureSetString = featureSample.Data;
    
    const dataForBackend = { template: featureSetString, quality: 90 };

    if (appState.mode === "enrolling") {
      handleEnrollmentSample(dataForBackend);
    } else if (appState.mode === "verifying") {
      handleVerificationSample(dataForBackend);
    }
  }
};

// The rest of the functions below this line do not need any changes.
// They already correctly handle the logic for looping 3 times and moving between fingers.

async function handleEnrollmentSample(dataForBackend) {
  appState.samplesCollected++;
  appState.enrollmentData.push(dataForBackend);
  const remaining = SAMPLES_REQUIRED - appState.samplesCollected;
  const currentFinger = FINGERS_TO_ENROLL[appState.currentFingerIndex];

  if (remaining > 0) {
    updateStatus(`Good scan of Left ${currentFinger.name}! Please lift and scan again ${remaining} more time(s).`, "info");
    setTimeout(startCapture, 1000);
  } else {
    await enrollCurrentFinger();
  }
}

async function enrollCurrentFinger() {
  const currentFinger = FINGERS_TO_ENROLL[appState.currentFingerIndex];
  updateStatus(`All samples for Left ${currentFinger.name} collected. Enrolling...`, "info");
  
  const fingerType = `left${currentFinger.name.replace(' Finger', '')}`;

  try {
    const response = await fetch(`${BACKEND_URL}/enroll-multi`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: appState.currentUserId,
        fingerType: fingerType,
        fingerprintDataArray: appState.enrollmentData,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    updateStatus(result.message, "success");
    moveToNextFingerOrFinish();
  } catch (error) {
    updateStatus(`Enrollment for Left ${currentFinger.name} failed: ${error.message}`, "danger");
  }
}

function moveToNextFingerOrFinish() {
  appState.currentFingerIndex++;
  if (appState.currentFingerIndex < FINGERS_TO_ENROLL.length) {
    appState.samplesCollected = 0;
    appState.enrollmentData = [];
    const nextFinger = FINGERS_TO_ENROLL[appState.currentFingerIndex];
    const stepNumber = appState.currentFingerIndex + 2;

    document.getElementById("capture-title").textContent = `Step ${stepNumber}: Enroll Left ${nextFinger.name}`;
    updateStatus(`Now, please scan your Left ${nextFinger.name} ${SAMPLES_REQUIRED} times. (1 of ${SAMPLES_REQUIRED})`, "info");
    setTimeout(startCapture, 1000);
  } else {
    updateStatus("Enrollment complete for all fingers! Resetting...", "success");
    setTimeout(resetUI, 3000);
  }
}

async function handleVerificationSample(dataForBackend) {
  updateStatus("Verifying sample with server...", "info");
  try {
    const response = await fetch(`${BACKEND_URL}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: appState.currentUserId,
        fingerprintData: dataForBackend,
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
  updateStatus("Communication with WebAPI failed. Is the U.are.U service running?", "danger");
};
// #endregion

// --------------------------------------------------------------------------------
// #region Initialization
// --------------------------------------------------------------------------------
window.onload = () => {
  resetUI();
};
// #endregion