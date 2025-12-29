// services/FingerprintService.js
const fs = require("fs").promises;
const path = require("path");
const { exec } = require("child_process");
const { promisify } = require("util");

const execPromise = promisify(exec);

class FingerprintService {
  constructor(uploadDir, templateDir) {
    // Resolve these to absolute paths immediately for secure comparison later
    this.uploadDir = path.resolve(uploadDir);
    this.templateDir = path.resolve(templateDir);
    this.bozorth3Path = "bozorth3";
    this.mindtctPath = "mindtct";
  }

  // ... (createTemplate and match methods remain the same) ...

  async createTemplate(userId, fingerName, base64Image) {
    const { imagePath, templatePath } = await this.processFingerprint(
      userId,
      fingerName,
      base64Image
    );
    try {
      await fs.unlink(imagePath);
    } catch (e) {}
    return { success: true, imagePath: null, templatePath };
  }

  async match(userId, base64Image, enrolledTemplates) {
    if (!enrolledTemplates || enrolledTemplates.length === 0)
      throw new Error("No enrolled templates");
    const { imagePath, templatePath: probeTemplate } =
      await this.processFingerprint(userId, "probe_" + Date.now(), base64Image);

    try {
      let bestMatch = { score: 0, finger: null };
      const THRESHOLD = 40;
      for (const enrolled of enrolledTemplates) {
        const score = await this.runBozorth3(
          probeTemplate,
          enrolled.template_path
        );
        if (score > bestMatch.score)
          bestMatch = { score, finger: enrolled.finger_name };
      }
      return {
        match: bestMatch.score >= THRESHOLD,
        score: bestMatch.score,
        finger: bestMatch.finger,
      };
    } finally {
      try {
        await fs.unlink(imagePath);
        await fs.unlink(probeTemplate);
      } catch (e) {}
    }
  }

  /**
   * DELETE TEMPLATES (SECURED)
   * Accepts an array of file paths and deletes them ONLY if they are inside the template directory.
   */
  async deleteTemplates(filePaths) {
    if (!filePaths || !Array.isArray(filePaths) || filePaths.length === 0)
      return;

    const deletePromises = filePaths.map(async (filePath) => {
      if (!filePath || typeof filePath !== "string") return;

      try {
        // 1. Resolve to absolute path to remove any '..' or relative tricks
        const absolutePath = path.resolve(filePath);

        // 2. Security Check: Ensure the path is actually inside our allowed template directory
        if (!absolutePath.startsWith(this.templateDir)) {
          console.warn(
            `Security Warning: Attempted to delete file outside template directory: ${absolutePath}`
          );
          return; // Skip this file
        }

        // 3. Check existence and delete
        await fs.access(absolutePath);
        await fs.unlink(absolutePath);
        console.log(`Deleted: ${absolutePath}`);
      } catch (error) {
        if (error.code !== "ENOENT") {
          console.warn(`Failed to delete ${filePath}:`, error.message);
        }
      }
    });

    await Promise.all(deletePromises);
  }

  // ... (processFingerprint helper) ...
  async processFingerprint(userId, fingerPrefix, base64Image) {
    const timestamp = Date.now();

    // Sanitize inputs for filename to prevent weird characters
    const safeUserId = String(userId).replace(/[^a-zA-Z0-9_-]/g, "");
    const safeFinger = String(fingerPrefix).replace(/[^a-zA-Z0-9_-]/g, "");

    const cleanBase64 = base64Image.replace(/^data:image\/\w+;base64,/, "");
    const imageBuffer = Buffer.from(cleanBase64, "base64");

    const imageName = `${safeUserId}_${safeFinger}_${timestamp}.png`;
    const imagePath = path.join(this.uploadDir, imageName);

    const templateName = `${safeUserId}_${safeFinger}_${timestamp}`;
    const templatePathFull = path.join(this.templateDir, templateName);

    await fs.writeFile(imagePath, imageBuffer);
    try {
      await execPromise(
        `${this.mindtctPath} "${imagePath}" "${templatePathFull}"`
      );
      return { imagePath, templatePath: `${templatePathFull}.xyt` };
    } catch (e) {
      throw new Error("Failed to extract fingerprint template");
    }
  }

  async runBozorth3(probePath, galleryPath) {
    try {
      // Double check paths for security before execution
      const safeProbe = path.resolve(probePath);
      const safeGallery = path.resolve(galleryPath);

      if (
        !safeProbe.startsWith(this.templateDir) ||
        !safeGallery.startsWith(this.templateDir)
      ) {
        console.error(
          "Security Block: Bozorth3 attempted to access files outside template dir"
        );
        return 0;
      }

      const { stdout } = await execPromise(
        `${this.bozorth3Path} "${safeProbe}" "${safeGallery}"`
      );
      const score = parseInt(stdout.trim());
      return isNaN(score) ? 0 : score;
    } catch (error) {
      return 0;
    }
  }
}

module.exports = FingerprintService;
