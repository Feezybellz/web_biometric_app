// app.js (Frontend with Socket.IO)

const BACKEND_URL = "http://localhost:3000";
const WS_URL = "http://localhost:3000"; // Socket.IO connects to the HTTP server

let socket; // Holds the Socket.IO client connection

// --- UI Management ---
function updateStatus(message, type = "info") {
  const statusEl = document.getElementById("status-message");
  statusEl.textContent = message;
  statusEl.className = `alert alert-${type}`;
}

function showStep(stepId) {
  document
    .querySelectorAll(".workflow-step")
    .forEach((el) => el.classList.remove("active"));
  if (stepId) document.getElementById(stepId).classList.add("active");
}

function updateFingerIndicator(finger) {
  const indicatorEl = document.getElementById("finger-indicator");
  const text =
    {
      thumb: "Place Left Thumb",
      forefinger: "Place Left Forefinger",
      verify: "Place Enrolled Finger",
    }[finger] || "";
  indicatorEl.innerHTML = text
    ? `<div class="p-4 border font-weight-bold">${text}</div>`
    : "";
}

async function fetchAndPopulateUsers() {
  try {
    const response = await fetch(`${BACKEND_URL}/users`);
    const users = await response.json();
    const userList = document.getElementById("user-list");
    userList.innerHTML = '<option value="">Select an enrolled user...</option>';
    users.forEach((user) => {
      if (user.isEnrolled) userList.add(new Option(user.name, user._id));
    });
  } catch (error) {
    updateStatus("Failed to load users from server.", "danger");
  }
}

function resetUI() {
  document.getElementById("new-user-form").reset();
  document.getElementById("start-verification-btn").disabled = true;
  document.getElementById("fingerprint-display").innerHTML =
    "<span>Image will appear here</span>";
  updateFingerIndicator(null);
  fetchAndPopulateUsers();
  showStep(null);
  updateStatus(
    "Welcome! Please create a new user or select one for verification.",
    "info"
  );
}

// --- WebSocket Communication ---
function connectSocketIO() {
  socket = io(WS_URL);

  socket.on("connect", () => {
    console.log("Socket.IO connection established.");
    updateStatus("Connected to local server.", "success");
  });

  socket.on("disconnect", () => {
    console.log("Socket.IO connection lost.");
    updateStatus("Disconnected from local server. Please refresh.", "warning");
  });

  socket.on("connect_error", (error) => {
    console.error("Socket.IO connection error:", error);
    updateStatus(
      "Could not connect to the local server. Is it running?",
      "danger"
    );
  });

  // Listen for custom events from the server
  socket.on("status", (payload) => updateStatus(payload.message, payload.type));
  socket.on("fingerprint_image", (payload) => {
    document.getElementById("fingerprint-display").innerHTML =
      `<img src="${payload.image}" alt="Fingerprint" />`;
  });
  socket.on("enrollment_step", (payload) => {
    updateFingerIndicator(payload.step);
    updateStatus(`Now, please scan your Left Forefinger ${3} times.`, "info");
  });
  socket.on("enrollment_complete", () => {
    updateStatus("Enrollment complete! Resetting...", "success");
    setTimeout(resetUI, 3000);
  });
  socket.on("verification_result", (payload) => {
    const { match, message } = payload;
    updateStatus(message, match ? "success" : "danger");
    setTimeout(resetUI, 3000);
  });
}

function sendToServer(event, data = {}) {
  if (socket && socket.connected) {
    socket.emit(event, data);
  } else {
    updateStatus("Not connected to the server.", "danger");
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

    try {
      const response = await fetch(`${BACKEND_URL}/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, dateOfBirth, gender }),
      });
      const newUser = await response.json();
      if (!response.ok) throw new Error(newUser.message);

      showStep("capture-step");
      updateFingerIndicator("thumb");
      updateStatus(
        `User '${name}' created. Please scan your Left Thumb ${3} times.`,
        "info"
      );
      sendToServer("start_enrollment", { userId: newUser._id });
    } catch (error) {
      updateStatus(`Failed to create user: ${error.message}`, "danger");
    }
  });

document.getElementById("user-list").addEventListener("change", (e) => {
  document.getElementById("start-verification-btn").disabled = !e.target.value;
});

document
  .getElementById("start-verification-btn")
  .addEventListener("click", () => {
    const userId = document.getElementById("user-list").value;
    if (!userId) return;

    showStep("capture-step");
    updateFingerIndicator("verify");
    updateStatus("Please scan your enrolled finger for verification.", "info");
    sendToServer("start_verification", { userId });
  });

document.getElementById("stop-capture-btn").addEventListener("click", () => {
  sendToServer("stop_capture");
});

document.getElementById("reset-btn").addEventListener("click", () => {
  sendToServer("stop_capture");
  resetUI();
});

// --- Initialization ---
window.onload = () => {
  resetUI();
  connectSocketIO();
};
