// services/FingerprintService.js
const fs = require("fs").promises;
const path = require("path");
const { exec } = require("child_process");
const { promisify } = require("util");

const execPromise = promisify(exec);

class FingerprintService {
  constructor(socket, uploadDir, templateDir) {
    this.socket = socket;
    this.uploadDir = uploadDir;
    this.templateDir = templateDir;
    this.isCapturing = false;
    this.captureInterval = null;
  }

  async startCapture(userId, finger, onCaptureCallback) {
    if (this.isCapturing) {
      await this.stopCapture();
    }

    this.isCapturing = true;
    this.socket.emit("status", {
      message: "Place your finger on the scanner...",
      type: "info",
    });

    // Polling mechanism to check for new fingerprint from scanner
    this.captureInterval = setInterval(async () => {
      try {
        const captureResult = await this.captureFromScanner(userId, finger);

        if (captureResult) {
          await onCaptureCallback(captureResult);
        }
      } catch (error) {
        console.error("Capture error:", error);
      }
    }, 1000); // Poll every second
  }

  async captureFromScanner(userId, finger) {
    try {
      // This integrates with your Digital Persona HID Client
      // The frontend JavaScript already captures and sends base64 image
      // You'll need to modify this to work with your specific scanner integration

      // For now, assuming you receive the image via a different socket event
      // In production, you'd integrate with the scanner's SDK

      return null; // Placeholder - implement scanner integration
    } catch (error) {
      throw error;
    }
  }

  async processFingerprintImage(userId, finger, base64Image) {
    try {
      const timestamp = Date.now();
      const imageName = `${userId}_${finger}_${timestamp}.png`;
      const imagePath = path.join(this.uploadDir, imageName);

      // Save base64 image to file
      const imageBuffer = Buffer.from(base64Image, "base64");
      await fs.writeFile(imagePath, imageBuffer);

      // Extract minutiae using NBIS MINDTCT
      const templatePath = await this.extractMinutiae(
        imagePath,
        userId,
        finger,
        timestamp
      );

      return {
        imagePath,
        templatePath,
        base64Image,
      };
    } catch (error) {
      console.error("Process fingerprint error:", error);
      throw error;
    }
  }

  async extractMinutiae(imagePath, userId, finger, timestamp) {
    try {
      const templateName = `${userId}_${finger}_${timestamp}`;
      const templatePath = path.join(this.templateDir, templateName);

      // Run NBIS MINDTCT to extract minutiae
      const command = `mindtct ${imagePath} ${templatePath}`;
      await execPromise(command);

      // MINDTCT creates a .xyt file with minutiae data
      const xytFile = `${templatePath}.xyt`;

      // Verify the file was created
      await fs.access(xytFile);

      return xytFile;
    } catch (error) {
      console.error("MINDTCT extraction error:", error);
      throw new Error("Failed to extract fingerprint features");
    }
  }

  stopCapture() {
    this.isCapturing = false;
    if (this.captureInterval) {
      clearInterval(this.captureInterval);
      this.captureInterval = null;
    }
  }
}

module.exports = FingerprintService;
