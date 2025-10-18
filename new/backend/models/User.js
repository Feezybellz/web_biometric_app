// models/User.js
const mongoose = require("mongoose");

const fingerprintSchema = new mongoose.Schema({
  finger: {
    type: String,
    enum: ["thumb", "forefinger"],
    required: true,
  },
  templatePath: {
    type: String,
    required: true,
  },
  imagePath: {
    type: String,
    required: true,
  },
  quality: {
    type: Number,
    default: 0,
  },
  capturedAt: {
    type: Date,
    default: Date.now,
  },
});

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    dateOfBirth: {
      type: Date,
      required: true,
    },
    gender: {
      type: String,
      enum: ["male", "female", "other"],
      required: true,
    },
    fingerprints: [fingerprintSchema],
    isEnrolled: {
      type: Boolean,
      default: false,
    },
    enrolledAt: {
      type: Date,
    },
    lastVerifiedAt: {
      type: Date,
    },
    verificationAttempts: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for faster queries
userSchema.index({ name: 1 });
userSchema.index({ isEnrolled: 1 });

module.exports = mongoose.model("User", userSchema);
