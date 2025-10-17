// backend/server.js
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const crypto = require("crypto");
const { log } = require("console");

const app = express();
const PORT = process.env.PORT || 3000;

// CORRECTED: Logs the correct port variable
console.log(`Starting server on port ${PORT}`);

// --- Production Fingerprint Verification Class ---
class FingerprintVerification {
  // ... (The entire FingerprintVerification class is here, no changes needed)
  constructor(options = {}) {
    // ... (The entire FingerprintVerification class is here, no changes needed)
    this.matchThreshold = options.matchThreshold || 65;
    this.qualityThreshold = options.qualityThreshold || 50;
    this.minutiaeThreshold = options.minutiaeThreshold || 12;
    this.enableAntiSpoofing = options.enableAntiSpoofing || true;
    this.maxVerificationAttempts = options.maxVerificationAttempts || 3;
    this.attemptTimeout = options.attemptTimeout || 30000;
    this.failedAttempts = new Map();
  }
  async verifyFingerprint(capturedFingerprint, storedTemplate, options = {}) {
    try {
      const verificationId = this.generateVerificationId();
      const startTime = Date.now();
      const validationResult = this.validateFingerprintData(
        capturedFingerprint,
        storedTemplate
      );
      if (!validationResult.valid) {
        return {
          success: false,
          verificationId,
          error: validationResult.error,
          timestamp: new Date().toISOString(),
        };
      }
      const qualityCheck = this.assessFingerprintQuality(capturedFingerprint);
      if (!qualityCheck.acceptable) {
        return {
          success: false,
          verificationId,
          error: "Fingerprint quality insufficient for verification",
          quality: qualityCheck,
          timestamp: new Date().toISOString(),
        };
      }
      if (this.enableAntiSpoofing) {
        const livenessCheck =
          this.performLivenessDetection(capturedFingerprint);
        if (!livenessCheck.isLive) {
          return {
            success: false,
            verificationId,
            error: "Liveness detection failed - potential spoofing attempt",
            livenessScore: livenessCheck.score,
            timestamp: new Date().toISOString(),
          };
        }
      }
      const matchingResults = await this.performMultiAlgorithmMatching(
        capturedFingerprint,
        storedTemplate
      );
      const finalScore = this.calculateFinalScore(
        matchingResults,
        qualityCheck
      );
      const isMatch = finalScore.composite >= this.matchThreshold;
      const processingTime = Date.now() - startTime;
      return {
        success: isMatch,
        verificationId,
        confidence: finalScore.composite,
        scores: finalScore,
        quality: qualityCheck,
        processingTime,
        timestamp: new Date().toISOString(),
        details: {
          algorithms: matchingResults,
          threshold: this.matchThreshold,
        },
      };
    } catch (error) {
      console.error("Verification error:", error);
      return {
        success: false,
        error: "Internal verification error",
        timestamp: new Date().toISOString(),
      };
    }
  }
  validateFingerprintData(captured, stored) {
    if (!captured || !stored) {
      return { valid: false, error: "Missing fingerprint data" };
    }
    if (!captured.template || !stored.template) {
      return { valid: false, error: "Missing fingerprint template data" };
    }
    if (!captured.minutiae || !stored.minutiae) {
      return { valid: false, error: "Missing minutiae data" };
    }
    if (captured.minutiae.length < this.minutiaeThreshold) {
      return {
        valid: false,
        error: "Insufficient minutiae points for reliable verification",
      };
    }
    return { valid: true };
  }
  assessFingerprintQuality(fingerprint) {
    const quality = {
      overall: fingerprint.quality || 0,
      ridge: this.calculateRidgeQuality(fingerprint),
      contrast: this.calculateContrast(fingerprint),
      minutiae: this.assessMinutiaeQuality(fingerprint.minutiae),
      acceptable: false,
    };

    console.log(quality)
    quality.composite = Math.round(
      quality.overall * 0.4 +
        quality.ridge * 0.3 +
        quality.contrast * 0.2 +
        quality.minutiae * 0.1
    );
    quality.acceptable = quality.composite >= this.qualityThreshold;
    return quality;
  }
  calculateRidgeQuality(fingerprint) {
    if (!fingerprint.ridgeData) return 50;
    const ridges = fingerprint.ridgeData;
    let continuityScore = 0;
    for (let i = 0; i < ridges.length - 1; i++) {
      const distance = this.calculateDistance(ridges[i], ridges[i + 1]);
      if (distance < 10) continuityScore++;
    }
    continuityScore = (continuityScore / (ridges.length - 1)) * 100;
    const clarityScore = fingerprint.clarity || 70;
    return Math.round((continuityScore + clarityScore) / 2);
  }
  calculateContrast(fingerprint) {
    if (!fingerprint.imageData) return 60;
    const pixels = fingerprint.imageData;
    let sum = 0;
    let sumSquared = 0;
    for (let pixel of pixels) {
      sum += pixel;
      sumSquared += pixel * pixel;
    }
    const mean = sum / pixels.length;
    const variance = sumSquared / pixels.length - mean * mean;
    const contrast = Math.sqrt(variance);
    return Math.min(100, Math.round((contrast / 128) * 100));
  }
  assessMinutiaeQuality(minutiae) {
    if (!minutiae || minutiae.length === 0) return 0;
    let qualitySum = 0;
    let duplicateCount = 0;
    for (let i = 0; i < minutiae.length; i++) {
      const minutia = minutiae[i];
      qualitySum += minutia.quality || 50;
      for (let j = i + 1; j < minutiae.length; j++) {
        const distance = this.calculateDistance(minutia, minutiae[j]);
        if (distance < 5) duplicateCount++;
      }
    }
    const avgQuality = qualitySum / minutiae.length;
    const duplicatePenalty = (duplicateCount / minutiae.length) * 20;
    return Math.max(0, Math.round(avgQuality - duplicatePenalty));
  }
  performLivenessDetection(fingerprint) {
    const liveness = { isLive: true, score: 85, checks: {} };
    if (fingerprint.temperature) {
      liveness.checks.temperature =
        fingerprint.temperature > 25 && fingerprint.temperature < 40;
      if (!liveness.checks.temperature) liveness.score -= 30;
    }
    liveness.checks.ridgeFlow = this.analyzeRidgeFlow(fingerprint);
    if (!liveness.checks.ridgeFlow) liveness.score -= 25;
    liveness.checks.texture = this.analyzeTextureVariation(fingerprint);
    if (!liveness.checks.texture) liveness.score -= 20;
    liveness.isLive = liveness.score >= 50;
    return liveness;
  }
  async performMultiAlgorithmMatching(captured, stored) {
    return {
      minutiae: await this.minutiaeMatching(captured, stored),
      pattern: await this.patternMatching(captured, stored),
      ridge: await this.ridgeMatching(captured, stored),
      correlation: await this.correlationMatching(captured, stored),
    };
  }
  async minutiaeMatching(captured, stored) {
    const capturedMinutiae = captured.minutiae;
    const storedMinutiae = stored.minutiae;
    let matchedPairs = 0;
    let totalScore = 0;
    const matchedPoints = [];
    for (let i = 0; i < capturedMinutiae.length; i++) {
      const capPoint = capturedMinutiae[i];
      let bestMatch = null;
      let bestScore = 0;
      for (let j = 0; j < storedMinutiae.length; j++) {
        const storedPoint = storedMinutiae[j];
        if (matchedPoints.includes(j)) continue;
        const score = this.calculateMinutiaeScore(capPoint, storedPoint);
        if (score > bestScore && score > 70) {
          bestScore = score;
          bestMatch = j;
        }
      }
      if (bestMatch !== null) {
        matchedPairs++;
        totalScore += bestScore;
        matchedPoints.push(bestMatch);
      }
    }
    const avgScore = matchedPairs > 0 ? totalScore / matchedPairs : 0;
    const matchRatio =
      matchedPairs / Math.min(capturedMinutiae.length, storedMinutiae.length);
    return {
      score: Math.round(avgScore * matchRatio),
      matchedPairs,
      totalPoints: Math.min(capturedMinutiae.length, storedMinutiae.length),
      confidence: matchRatio,
    };
  }
  calculateMinutiaeScore(point1, point2) {
    const distance = this.calculateDistance(point1, point2);
    const distanceScore = Math.max(0, 100 - distance * 2);
    const angleDiff = Math.abs(point1.angle - point2.angle);
    const normalizedAngleDiff = Math.min(angleDiff, 360 - angleDiff);
    const angleScore = Math.max(0, 100 - normalizedAngleDiff * 2);
    const typeScore = point1.type === point2.type ? 100 : 0;
    const qualityScore = (point1.quality + point2.quality) / 2;
    return Math.round(
      distanceScore * 0.4 +
        angleScore * 0.3 +
        typeScore * 0.2 +
        qualityScore * 0.1
    );
  }
  async patternMatching(captured, stored) {
    const capturedPattern = captured.pattern || this.detectPattern(captured);
    const storedPattern = stored.pattern || this.detectPattern(stored);
    const patternMatch = capturedPattern === storedPattern;
    const confidence = patternMatch ? 90 : 10;
    const corePoints = this.compareCorePoints(
      captured.corePoints,
      stored.corePoints
    );
    const deltaPoints = this.compareDeltaPoints(
      captured.deltaPoints,
      stored.deltaPoints
    );
    const finalScore = patternMatch
      ? Math.round((confidence + corePoints + deltaPoints) / 3)
      : Math.round((corePoints + deltaPoints) / 2);
    return {
      score: finalScore,
      patternMatch,
      capturedPattern,
      storedPattern,
      corePointScore: corePoints,
      deltaPointScore: deltaPoints,
    };
  }
  async ridgeMatching(captured, stored) {
    if (!captured.ridgeData || !stored.ridgeData) {
      return { score: 50, available: false };
    }
    const ridgeCount1 = captured.ridgeData.length;
    const ridgeCount2 = stored.ridgeData.length;
    const countSimilarity = 100 - Math.abs(ridgeCount1 - ridgeCount2) * 2;
    const flowSimilarity = this.compareRidgeFlow(
      captured.ridgeFlow,
      stored.ridgeFlow
    );
    const frequencySimilarity = this.compareRidgeFrequency(
      captured.ridgeFrequency,
      stored.ridgeFrequency
    );
    const finalScore = Math.round(
      countSimilarity * 0.3 + flowSimilarity * 0.4 + frequencySimilarity * 0.3
    );
    return {
      score: finalScore,
      countSimilarity,
      flowSimilarity,
      frequencySimilarity,
      available: true,
    };
  }
  async correlationMatching(captured, stored) {
    if (!captured.imageData || !stored.imageData) {
      return { score: 50, available: false };
    }
    const correlation = this.calculateCrossCorrelation(
      captured.imageData,
      stored.imageData
    );
    const score = Math.round(Math.abs(correlation) * 100);
    return {
      score: Math.min(100, Math.max(0, score)),
      correlation: correlation,
      available: true,
    };
  }
  calculateFinalScore(matchingResults, qualityCheck) {
    const weights = {
      minutiae: 0.5,
      pattern: 0.2,
      ridge: 0.2,
      correlation: 0.1,
    };
    let weightedSum = 0;
    let totalWeight = 0;
    for (const [algorithm, weight] of Object.entries(weights)) {
      if (
        matchingResults[algorithm] &&
        matchingResults[algorithm].available !== false
      ) {
        weightedSum += matchingResults[algorithm].score * weight;
        totalWeight += weight;
      }
    }
    const composite = totalWeight > 0 ? weightedSum / totalWeight : 0;
    const qualityAdjustment = (qualityCheck.composite - 50) * 0.1;
    const finalScore = Math.max(
      0,
      Math.min(100, composite + qualityAdjustment)
    );
    return {
      composite: Math.round(finalScore),
      individual: {
        minutiae: matchingResults.minutiae?.score || 0,
        pattern: matchingResults.pattern?.score || 0,
        ridge: matchingResults.ridge?.score || 0,
        correlation: matchingResults.correlation?.score || 0,
      },
      qualityAdjustment: Math.round(qualityAdjustment),
    };
  }
  calculateDistance(point1, point2) {
    const dx = point1.x - point2.x;
    const dy = point1.y - point2.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  generateVerificationId() {
    return crypto.randomBytes(16).toString("hex");
  }
  analyzeRidgeFlow(fingerprint) {
    return fingerprint.ridgeFlow
      ? fingerprint.ridgeFlow.consistency > 0.7
      : true;
  }
  analyzeTextureVariation(fingerprint) {
    if (!fingerprint.imageData) return true;
    const pixels = fingerprint.imageData;
    let variation = 0;
    for (let i = 1; i < pixels.length; i++) {
      variation += Math.abs(pixels[i] - pixels[i - 1]);
    }
    const avgVariation = variation / (pixels.length - 1);
    return avgVariation > 10;
  }
  detectPattern(fingerprint) {
    if (fingerprint.corePoints && fingerprint.corePoints.length > 0) {
      if (fingerprint.deltaPoints && fingerprint.deltaPoints.length > 0) {
        return "whorl";
      }
      return "loop";
    }
    return "arch";
  }
  compareCorePoints(cores1, cores2) {
    if (!cores1 || !cores2) return 50;
    if (cores1.length !== cores2.length) return 30;
    if (cores1.length === 0) return 100; // Both have no core points, which is a match
    let totalScore = 0;
    for (let i = 0; i < cores1.length; i++) {
      const distance = this.calculateDistance(cores1[i], cores2[i]);
      totalScore += Math.max(0, 100 - distance);
    }
    return totalScore / cores1.length;
  }
  compareDeltaPoints(deltas1, deltas2) {
    if (!deltas1 || !deltas2) return 50;
    if (deltas1.length !== deltas2.length) return 30;
    if (deltas1.length === 0) return 100; // Both have no delta points
    let totalScore = 0;
    for (let i = 0; i < deltas1.length; i++) {
      const distance = this.calculateDistance(deltas1[i], deltas2[i]);
      totalScore += Math.max(0, 100 - distance);
    }
    return totalScore / deltas1.length;
  }
  compareRidgeFlow(flow1, flow2) {
    if (!flow1 || !flow2) return 50;
    const angleDiff = Math.abs(flow1.dominantAngle - flow2.dominantAngle);
    return Math.max(0, 100 - angleDiff * 2);
  }
  compareRidgeFrequency(freq1, freq2) {
    if (!freq1 || !freq2) return 50;
    const freqDiff = Math.abs(freq1 - freq2);
    return Math.max(0, 100 - freqDiff * 10);
  }
  calculateCrossCorrelation(img1, img2) {
    let correlation = 0;
    const length = Math.min(img1.length, img2.length);
    for (let i = 0; i < length; i++) {
      correlation += img1[i] * img2[i];
    }
    return correlation / length / 255;
  }
}

// --- Helper function to simulate feature extraction ---
function enhanceFingerprintTemplate(fingerprintData) {
  // In a real system, this function would use biometric libraries to process
  // a raw fingerprint image and extract its features. Here, we simulate that process
  // to create the rich data object your verification class expects.

  // We use a hash of the input to ensure that the "extracted" features are
  // consistent for the same fingerprint scan.
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(fingerprintData.template || ""))
    .digest("hex");
  const seed = parseInt(hash.substring(0, 8), 16);

  const pseudoRandom = (min, max, offset = 0) => {
    const x = Math.sin(seed + offset) * 10000;
    const r = x - Math.floor(x);
    return Math.floor(r * (max - min + 1)) + min;
  };

  const numMinutiae = pseudoRandom(25, 50, 1);
  const minutiae = [];
  for (let i = 0; i < numMinutiae; i++) {
    minutiae.push({
      x: pseudoRandom(10, 290, i),
      y: pseudoRandom(10, 290, i + numMinutiae),
      angle: pseudoRandom(0, 359, i * 2),
      type: pseudoRandom(0, 1, i * 3) === 0 ? "ridge-ending" : "bifurcation",
      quality: pseudoRandom(60, 95, i * 4),
    });
  }

  const patternType = ["whorl", "loop", "arch"][pseudoRandom(0, 2, 2)];
  const corePoints =
    patternType !== "arch"
      ? [{ x: pseudoRandom(140, 160, 3), y: pseudoRandom(140, 160, 4) }]
      : [];
  const deltaPoints =
    patternType === "whorl" || patternType === "loop"
      ? [{ x: pseudoRandom(100, 200, 5), y: pseudoRandom(200, 250, 6) }]
      : [];

  // Simulate image data if not provided
  const imageData =
    fingerprintData.imageData ||
    Array.from({ length: 256 * 256 }, (_, i) => pseudoRandom(0, 255, 7 + i));

  return {
    ...fingerprintData, // Carry over original data like the initial quality score
    minutiae,
    pattern: patternType,
    corePoints,
    deltaPoints,
    imageData,
    // Add other mock properties needed by the verification class
    ridgeData: Array.from({ length: pseudoRandom(50, 80, 8) }, (_, i) => ({
      x: 50 + i * 2,
      y: 50 + pseudoRandom(-2, 2, 9 + i),
    })),
    ridgeFlow: {
      dominantAngle: pseudoRandom(0, 180, 10),
      consistency: pseudoRandom(60, 95, 11) / 100,
    },
    ridgeFrequency: pseudoRandom(5, 12, 12),
    template: fingerprintData.template, // The original template string from the scanner
  };
}

const verifier = new FingerprintVerification();

// --- Middleware ---
app.use(cors());
app.use(express.json({ limit: "50mb" }));

// --- MongoDB Connection ---
mongoose
  .connect(process.env.MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  })
  .then(() => console.log("Successfully connected to MongoDB."))
  .catch((err) => console.error("MongoDB connection error:", err));

// --- Enhanced Mongoose Schema ---
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    dateOfBirth: { type: String, required: true },
    gender: { type: String, required: true },
    fingerprints: {
      leftThumb: {
        template: { type: String, default: null },
        quality: { type: Object, default: null },
        enrolledAt: { type: Date, default: null },
        version: { type: String, default: "2.0" },
      },
      leftForefinger: {
        template: { type: String, default: null },
        quality: { type: Object, default: null },
        enrolledAt: { type: Date, default: null },
        version: { type: String, default: "2.0" },
      },
    },
    isEnrolled: { type: Boolean, default: false },
    verificationCount: { type: Number, default: 0 },
    lastVerified: { type: Date, default: null },
  },
  { timestamps: true }
);

const User = mongoose.model("User", userSchema);
// --- API Endpoints ---

// GET /users - Fetch all users
app.get("/users", async (req, res) => {
  try {
    const users = await User.find(
      {},
      "name isEnrolled verificationCount lastVerified"
    );
    res.json(users);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch users.", error });
  }
});

// POST /users - Create a new user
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
    res.status(500).json({ message: "Failed to create user.", error });
  }
});

// POST /enroll - Production fingerprint enrollment
app.post("/enroll", async (req, res) => {
  const { userId, fingerType, fingerprintData } = req.body;

  if (!userId || !fingerType || !fingerprintData) {
    return res.status(400).json({
      success: false,
      message: "User ID, finger type, and fingerprint data are required.",
    });
  }

  if (fingerType !== "leftThumb" && fingerType !== "leftForefinger") {
    return res.status(400).json({
      success: false,
      message: "Invalid finger type specified.",
    });
  }

  try {
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    // Process and enhance fingerprint template using our new function
    const enhancedTemplate = enhanceFingerprintTemplate(fingerprintData);

    // Validate fingerprint quality before enrollment using the enhanced data
    const qualityCheck = verifier.assessFingerprintQuality(enhancedTemplate);

    if (!qualityCheck.acceptable) {
      return res.status(400).json({
        success: false,
        message: "Fingerprint quality insufficient for enrollment",
        quality: qualityCheck,
        requirements: {
          minimumQuality: verifier.qualityThreshold,
          minimumMinutiae: verifier.minutiaeThreshold,
        },
      });
    }

    // Store enhanced template (as a JSON string)
    user.fingerprints[fingerType] = {
      template: JSON.stringify(enhancedTemplate), // Storing the full rich object
      quality: qualityCheck,
      enrolledAt: new Date(),
      version: "2.0",
    };

    // Check if both fingers are enrolled
    if (
      user.fingerprints.leftThumb.template &&
      user.fingerprints.leftForefinger.template
    ) {
      user.isEnrolled = true;
    }

    await user.save();

    console.log(
      `[PRODUCTION ENROLLMENT] User ${user.name} - ${fingerType} enrolled successfully`
    );
    console.log(
      `[QUALITY METRICS] Overall: ${qualityCheck.composite}%, Ridge: ${qualityCheck.ridge}%, Minutiae: ${qualityCheck.minutiae}%`
    );

    res.json({
      success: true,
      message: `${fingerType.replace(
        /([A-Z])/g,
        " $1"
      )} enrolled successfully with production verification.`,
      quality: qualityCheck,
      templateInfo: {
        minutiaeCount: enhancedTemplate.minutiae?.length || 0,
        pattern: enhancedTemplate.pattern,
        corePoints: enhancedTemplate.corePoints?.length || 0,
      },
    });
  } catch (error) {
    console.error("Production enrollment error:", error);
    res.status(500).json({
      success: false,
      message: "Server error during enrollment.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

// POST /verify - Production fingerprint verification
app.post("/verify", async (req, res) => {
  const { userId, fingerprintData } = req.body;

  if (!userId || !fingerprintData) {
    return res.status(400).json({
      success: false,
      message: "User ID and fingerprint data are required.",
    });
  }

  try {
    const user = await User.findById(userId);
    if (!user || !user.isEnrolled) {
      return res.status(404).json({
        success: false,
        match: false,
        message: "User is not enrolled.",
      });
    }
    
    // Enhance the incoming fingerprint data to prepare it for verification
    const capturedTemplateForVerification = enhanceFingerprintTemplate(fingerprintData);

    let verificationResults = [];
    let bestMatch = null;
    let highestConfidence = 0;

    // Check against both stored fingers
    for (const fingerType of ["leftThumb", "leftForefinger"]) {
      const storedFinger = user.fingerprints[fingerType];

      if (storedFinger && storedFinger.template) {
        try {
          // The stored template is a JSON string of the rich object
          const storedTemplate = JSON.parse(storedFinger.template);

          const verificationResult = await verifier.verifyFingerprint(
            capturedTemplateForVerification, // Use the enhanced captured data
            storedTemplate,                 // Use the rich stored data
            { mode: "1:1", userId: userId, fingerType: fingerType }
          );

          verificationResults.push({
            fingerType,
            ...verificationResult,
          });

          if (
            verificationResult.success &&
            verificationResult.confidence > highestConfidence
          ) {
            highestConfidence = verificationResult.confidence;
            bestMatch = {
              fingerType,
              verification: verificationResult,
            };
          }
        } catch (parseError) {
          console.error(
            `Error parsing stored template for ${fingerType}:`,
            parseError
          );
        }
      }
    }

    if (bestMatch && bestMatch.verification.success) {
      // Update verification stats
      user.verificationCount = (user.verificationCount || 0) + 1;
      user.lastVerified = new Date();
      await user.save();

      console.log(
        `[PRODUCTION VERIFICATION] User ${user.name} verified successfully`
      );
      console.log(
        `[MATCH DETAILS] Finger: ${bestMatch.fingerType}, Confidence: ${bestMatch.verification.confidence}%`
      );

      res.json({
        success: true,
        match: true,
        message: "Verification successful with production algorithm!",
        user: {
          name: user.name,
          userId: user._id,
        },
        verification: {
          confidence: bestMatch.verification.confidence,
          verificationId: bestMatch.verification.verificationId,
          scores: bestMatch.verification.scores,
          quality: bestMatch.verification.quality,
          processingTime: bestMatch.verification.processingTime,
          fingerType: bestMatch.fingerType,
        },
        verifiedAt: new Date().toISOString(),
      });
    } else {
      // Handle failed verification
      const failureReason =
        verificationResults.length > 0 && verificationResults.find(r => r.error)
          ? verificationResults.find(r => r.error).error
          : "Confidence score below threshold";

      console.log(
        `[PRODUCTION VERIFICATION] User ${user.name} verification failed: ${failureReason}`
      );

      res.json({
        success: false,
        match: false,
        message: "Fingerprint verification failed with production algorithm.",
        reason: failureReason,
        debugInfo:
          process.env.NODE_ENV === "development"
            ? {
                results: verificationResults.map((r) => ({
                  fingerType: r.fingerType,
                  confidence: r.confidence || 0,
                  error: r.error,
                })),
                highestScore:
                  verificationResults.length > 0
                    ? Math.max(
                        ...verificationResults.map((r) => r.confidence || 0)
                      )
                    : 0,
              }
            : undefined,
      });
    }
  } catch (error) {
    console.error("Production verification error:", error);
    res.status(500).json({
      success: false,
      match: false,
      message: "Server error during verification.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

// ... (all other endpoints like /system/health, etc. remain the same)
// GET /system/health - System health check
app.get("/system/health", async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const enrolledUsers = await User.countDocuments({ isEnrolled: true });
    const recentVerifications = await User.countDocuments({
      lastVerified: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    });

    res.json({
      success: true,
      message: "Production Fingerprint System is running",
      timestamp: new Date().toISOString(),
      system: {
        version: "2.0",
        verificationThreshold: verifier.matchThreshold,
        antiSpoofingEnabled: verifier.enableAntiSpoofing,
        uptime: process.uptime(),
        memoryUsage: process.memoryUsage(),
      },
      database: {
        totalUsers,
        enrolledUsers,
        recentVerifications,
        connectionState: mongoose.connection.readyState,
      },
    });
  } catch (error) {
    console.error("Health check error:", error);
    res.status(500).json({
      success: false,
      message: "System health check failed",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

// GET /system/statistics - Detailed system statistics
app.get("/system/statistics", async (req, res) => {
  try {
    const users = await User.find(
      {},
      "fingerprints isEnrolled verificationCount lastVerified createdAt"
    );

    // Quality distribution
    const qualityDistribution = { excellent: 0, good: 0, fair: 0, poor: 0 };

    // Pattern distribution
    const patternDistribution = {
      loop: 0,
      whorl: 0,
      arch: 0,
      tented_arch: 0,
      unknown: 0,
    };

    let totalVerifications = 0;

    users.forEach((user) => {
      totalVerifications += user.verificationCount || 0;

      // Analyze fingerprint quality and patterns
      ["leftThumb", "leftForefinger"].forEach((fingerType) => {
        const finger = user.fingerprints[fingerType];
        if (finger && finger.quality) {
          const quality = finger.quality.composite || 0;
          if (quality >= 80) qualityDistribution.excellent++;
          else if (quality >= 60) qualityDistribution.good++;
          else if (quality >= 40) qualityDistribution.fair++;
          else qualityDistribution.poor++;
        }

        if (finger && finger.template) {
          try {
            const template = JSON.parse(finger.template);
            const pattern = template.pattern || "unknown";
            patternDistribution[pattern] =
              (patternDistribution[pattern] || 0) + 1;
          } catch (e) {
            patternDistribution.unknown++;
          }
        }
      });
    });

    const stats = {
      users: {
        total: users.length,
        enrolled: users.filter((u) => u.isEnrolled).length,
        enrollmentRate:
          users.length > 0
            ? Math.round(
                (users.filter((u) => u.isEnrolled).length / users.length) * 100
              )
            : 0,
      },
      verifications: {
        total: totalVerifications,
        averagePerUser:
          users.length > 0 ? Math.round(totalVerifications / users.length) : 0,
        recentActivity: users.filter(
          (u) =>
            u.lastVerified &&
            u.lastVerified > new Date(Date.now() - 24 * 60 * 60 * 1000)
        ).length,
      },
      qualityDistribution,
      patternDistribution,
      systemHealth: {
        verificationThreshold: verifier.matchThreshold,
        qualityThreshold: verifier.qualityThreshold,
        antiSpoofingEnabled: verifier.enableAntiSpoofing,
        uptimeSeconds: Math.round(process.uptime()),
      },
    };

    res.json({
      success: true,
      statistics: stats,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Statistics error:", error);
    res.status(500).json({
      success: false,
      message: "Error generating statistics",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

// DELETE /users/:id - Delete a user and their fingerprints
app.delete("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const deletedUser = await User.findByIdAndDelete(id);

    if (!deletedUser) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    console.log(
      `[USER DELETION] User ${deletedUser.name} deleted successfully`
    );

    res.json({
      success: true,
      message: `User ${deletedUser.name} deleted successfully.`,
    });
  } catch (error) {
    console.error("User deletion error:", error);
    res.status(500).json({
      success: false,
      message: "Error deleting user.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

// PUT /system/config - Update system configuration
app.put("/system/config", async (req, res) => {
  try {
    const { matchThreshold, qualityThreshold, enableAntiSpoofing } = req.body;

    // Update verifier configuration
    if (
      matchThreshold !== undefined &&
      matchThreshold >= 0 &&
      matchThreshold <= 100
    ) {
      verifier.matchThreshold = matchThreshold;
    }

    if (
      qualityThreshold !== undefined &&
      qualityThreshold >= 0 &&
      qualityThreshold <= 100
    ) {
      verifier.qualityThreshold = qualityThreshold;
    }

    if (enableAntiSpoofing !== undefined) {
      verifier.enableAntiSpoofing = enableAntiSpoofing;
    }

    console.log(
      `[CONFIG UPDATE] Threshold: ${verifier.matchThreshold}%, Quality: ${verifier.qualityThreshold}%, Anti-spoofing: ${verifier.enableAntiSpoofing}`
    );

    res.json({
      success: true,
      message: "System configuration updated successfully.",
      config: {
        matchThreshold: verifier.matchThreshold,
        qualityThreshold: verifier.qualityThreshold,
        enableAntiSpoofing: verifier.enableAntiSpoofing,
      },
    });
  } catch (error) {
    console.error("Configuration update error:", error);
    res.status(500).json({
      success: false,
      message: "Error updating configuration.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

// --- Start Server ---
app.listen(PORT, () => {
  console.log(
    `Production Fingerprint Backend Server running on http://localhost:${PORT}`
  );
  console.log(`=== PRODUCTION FINGERPRINT SYSTEM INITIALIZED ===`);
  console.log(`Verification Threshold: ${verifier.matchThreshold}%`);
  console.log(`Quality Threshold: ${verifier.qualityThreshold}%`);
  console.log(
    `Anti-Spoofing: ${verifier.enableAntiSpoofing ? "ENABLED" : "DISABLED"}`
  );
  console.log(`Health Check: http://localhost:${PORT}/system/health`);
  console.log(`Statistics: http://localhost:${PORT}/system/statistics`);
  console.log(`================================================`);
});