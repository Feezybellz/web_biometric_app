# python-backend/app.py

import base64
import io
import json
from flask import Flask, request, jsonify
from flask_cors import CORS
from sourceafis import FingerprintTemplate, FingerprintMatcher
from PIL import Image

# --- Flask App Setup ---
app = Flask(__name__)
CORS(app) # Allow requests from your frontend

# --- In-Memory Database (for demonstration) ---
# In a real application, you would store the serialized templates in MongoDB.
user_database = {}

# --- Fingerprint Processing Functions ---

def create_enrollment_template(base64_images):
    """
    Creates a master enrollment template from multiple PNG images.
    SourceAFIS handles the creation of a template from a single best image.
    For simplicity, we'll use the first image's template. A more advanced
    implementation could check the quality of all images.
    """
    if not base64_images:
        raise ValueError("No images provided for enrollment.")

    # Decode the first Base64 image
    image_data = base64.b64decode(base64_images[0])
    image = Image.open(io.BytesIO(image_data))

    # Create a SourceAFIS template
    template = FingerprintTemplate(image)
    
    # Serialize the template for storage. This converts the template object
    # into a format that can be saved in a database (JSON).
    serialized_template = template.serialize()
    
    print(f"[SDK] Created enrollment template from image.")
    return serialized_template

def verify_fingerprint(base64_verification_image, stored_serialized_template):
    """
    Compares a new fingerprint PNG image against a stored template.
    """
    if not base64_verification_image or not stored_serialized_template:
        raise ValueError("Verification image and stored template are required.")

    # --- Process the stored template ---
    # Deserialize the template from its stored JSON format back into an object
    stored_template = FingerprintTemplate.deserialize(stored_serialized_template)

    # --- Process the new verification image ---
    verification_image_data = base64.b64decode(base64_verification_image)
    verification_image = Image.open(io.BytesIO(verification_image_data))
    verification_template = FingerprintTemplate(verification_image)

    # --- Match the templates ---
    matcher = FingerprintMatcher(stored_template)
    match_score = matcher.match(verification_template)

    # SourceAFIS recommends a threshold of 40 for a confident match.
    match_threshold = 40
    is_match = match_score >= match_threshold

    print(f"[SDK] Verification score: {match_score} (Threshold: {match_threshold}). Match: {is_match}")
    return is_match

# --- API Endpoints ---
# NOTE: These endpoints are designed to be compatible with your existing frontend fetch() calls.

@app.route('/users', methods=['POST'])
def create_user():
    data = request.json
    user_id = str(len(user_database) + 1) # Simple ID generation for demo
    user_database[user_id] = {
        "name": data['name'],
        "dateOfBirth": data['dateOfBirth'],
        "gender": data['gender'],
        "fingerprints": {
            "leftThumb": None,
            "leftForefinger": None
        },
        "isEnrolled": False
    }
    # In a real app, you would save this to MongoDB and get a real _id.
    print("Created user:", user_database[user_id]['name'])
    return jsonify({"_id": user_id, **user_database[user_id]}), 201

@app.route('/enroll', methods=['POST'])
def enroll_finger():
    data = request.json
    user_id = data['userId']
    finger_type = data['fingerType']
    # The 'samples' are now Base64 PNG images
    samples = [s.split(',')[1] for s in data['samples']] # Remove the "data:image/png;base64," part

    if user_id not in user_database:
        return jsonify({"message": "User not found."}), 404

    try:
        master_template = create_enrollment_template(samples)
        user_database[user_id]['fingerprints'][finger_type] = master_template
        
        # Check if fully enrolled
        if user_database[user_id]['fingerprints']['leftThumb'] and user_database[user_id]['fingerprints']['leftForefinger']:
            user_database[user_id]['isEnrolled'] = True

        return jsonify({"success": True, "message": f"{finger_type} enrolled successfully."})
    except Exception as e:
        return jsonify({"message": f"Server error during enrollment: {e}"}), 500

@app.route('/verify', methods=['POST'])
def verify_user():
    data = request.json
    user_id = data['userId']
    sample = data['sample'].split(',')[1] # Remove the "data:image/png;base64," part

    if user_id not in user_database or not user_database[user_id]['isEnrolled']:
        return jsonify({"match": False, "message": "User is not enrolled."}), 404

    try:
        user_templates = user_database[user_id]['fingerprints']
        thumb_match = verify_fingerprint(sample, user_templates['leftThumb'])
        forefinger_match = verify_fingerprint(sample, user_templates['leftForefinger'])

        if thumb_match or forefinger_match:
            return jsonify({"match": True, "message": "Verification successful!"})
        else:
            return jsonify({"match": False, "message": "Fingerprint does not match."})
    except Exception as e:
        return jsonify({"message": f"Server error during verification: {e}"}), 500

if __name__ == '__main__':
    # Use port 5000 for the Python server to avoid conflicts with Node.js if it's running
    app.run(debug=True, port=5000)