import asyncio
import websockets
import json
import base64
import ctypes
import platform
import os

# --- Configuration ---
HOST = 'localhost'
PORT = 9001

# --- Real Biometric Scanner Integration using ctypes ---
# This section replaces the simulation with a class that interacts
# with the Digital Persona SDK's native libraries (DLLs).

# ==============================================================================
# IMPORTANT: UPDATE THIS PATH
# You must have the Digital Persona SDK installed.
# Update this path to where the SDK libraries are located on your system.
# Use double backslashes (\\) in the path.
# ==============================================================================
DLL_PATH = "C:\\Program Files\\DigitalPersona\\U.are.U SDK\\Windows\\Lib\\x64"

class UareUScanner:
    """
    A wrapper class for the Digital Persona U.are.U SDK using ctypes.
    This provides a high-level interface to the scanner hardware.
    """
    def __init__(self):
        # Determine the library extension based on the OS
        if platform.system() == 'Windows':
            ext = '.dll'
        else:
            # For Linux, you would use .so and the path would be different
            ext = '.so'
            
        # Load the required SDK libraries
        try:
            # Device Driver Discovery library
            self.dpfpdd = ctypes.cdll.LoadLibrary(os.path.join(DLL_PATH, 'dpfpdd' + ext))
            # FingerJet (Template creation) library
            self.dpfj = ctypes.cdll.LoadLibrary(os.path.join(DLL_PATH, 'dpfj' + ext))
            print("Successfully loaded Digital Persona SDK libraries.")
        except OSError as e:
            print(f"Error loading SDK libraries from '{DLL_PATH}': {e}")
            print("Please ensure the Digital Persona SDK is installed and the DLL_PATH is correct.")
            self.dpfpdd = self.dpfj = None

    def initialize(self):
        """Initializes the scanner drivers."""
        if not self.dpfpdd: return -1
        # Call the SDK's initialization function
        return self.dpfpdd.dpfpdd_init()

    def exit(self):
        """De-initializes the scanner drivers."""
        if not self.dpfpdd: return
        self.dpfpdd.dpfpdd_exit()

    def capture_fingerprint(self):
        """
        Captures a fingerprint and returns the raw image data and its size.
        This is a multi-step process.
        """
        if not self.dpfpdd: return None, "SDK not loaded."

        # 1. Open the first available scanner
        scanner_handle = ctypes.c_void_p()
        # The first argument 'None' means any available scanner
        ret = self.dpfpdd.dpfpdd_open(None, ctypes.byref(scanner_handle))
        if ret != 0:
            return None, "Could not open scanner. Is it connected and not in use?"

        # 2. Prepare for capture
        # These constants are typically found in the SDK's C/C++ header files
        DPFPDD_CAPTURE_PRIORITY_NORMAL = 2
        DPFPDD_IMG_FMT_PIXEL_BUFFER = 1
        
        capture_param = ctypes.c_void_p() 
        capture_result = ctypes.c_void_p()
        
        # 3. Capture the fingerprint with a timeout of -1 (waits forever)
        print("Waiting for finger...")
        ret = self.dpfpdd.dpfpdd_capture(scanner_handle, ctypes.byref(capture_param), -1, ctypes.byref(capture_result))
        
        if ret != 0:
            self.dpfpdd.dpfpdd_close(scanner_handle)
            return None, "Fingerprint capture failed. Please try again."

        # 4. Extract image data from the result
        image_size = ctypes.c_uint()
        image_buffer_ptr = ctypes.c_void_p()
        
        ret = self.dpfpdd.dpfpdd_get_image_data(capture_result, ctypes.byref(image_size), ctypes.byref(image_buffer_ptr))
        
        if ret != 0:
            self.dpfpdd.dpfpdd_close(scanner_handle)
            return None, "Failed to get image data from capture."
            
        # Copy data from the SDK's buffer into a Python-managed bytearray
        image_data = bytearray(ctypes.string_at(image_buffer_ptr, image_size.value))
        
        # 5. Clean up and close the scanner handle
        self.dpfpdd.dpfpdd_close(scanner_handle)
        print("Capture successful.")
        return image_data, None

    def create_template(self, raw_image_data):
        """
        Creates a biometric template (Feature Set) from raw fingerprint image data.
        """
        if not self.dpfj or not raw_image_data: return None, "SDK or image data not available."

        # Constants for template format. ANSI is a common standard.
        DPFJ_FMD_ANSI_378_2004 = 2
        
        # Pre-allocate a buffer to hold the created template. 2048 bytes is usually safe.
        fmd_buffer = ctypes.create_string_buffer(2048)
        fmd_size = ctypes.c_uint(2048)
        
        # This is the core function that creates the template (Feature Set)
        ret = self.dpfj.dpfj_create_fmd_from_raw(
            raw_image_data, 
            len(raw_image_data),
            500, # Image resolution in DPI
            DPFJ_FMD_ANSI_378_2004,
            ctypes.byref(fmd_buffer), 
            ctypes.byref(fmd_size)
        )

        if ret != 0:
            return None, "Failed to create template from image."
            
        # Extract the actual template data from the buffer using its final size
        template_data = fmd_buffer.raw[:fmd_size.value]
        
        # Base64 encode the binary template data for easy transport over JSON
        template_b64 = base64.b64encode(template_data).decode('utf-8')
        print("Template created successfully.")
        return template_b64, None

def perform_biometric_scan():
    """
    Uses the UareUScanner class to perform a complete scan operation.
    Returns a tuple: (status_code, data) where status 0 is success.
    """
    scanner = UareUScanner()
    if scanner.initialize() != 0:
        return 1, "Failed to initialize scanner SDK."

    try:
        image_data, error = scanner.capture_fingerprint()
        if error:
            return 1, error
        
        template, error = scanner.create_template(image_data)
        if error:
            return 1, error
            
        return 0, template
    finally:
        # Always ensure the SDK is de-initialized
        scanner.exit()


# --- WebSocket Server Logic ---

async def handler(websocket, path):
    """
    This function is called for each new client that connects.
    It listens for messages, processes them, and sends responses.
    """
    print(f"Frontend client connected from {websocket.remote_address}")
    
    try:
        async for message in websocket:
            try:
                data = json.loads(message)
                print(f"Received command: {data.get('command')}")

                if data.get('command') == 'scan':
                    # Let the frontend know we are starting
                    await websocket.send(json.dumps({
                        "status": "prompt",
                        "message": "Place your finger on the scanner now..."
                    }))
                    
                    # Perform the real scan
                    status_code, result_data = perform_biometric_scan()

                    # Send the result back to the frontend
                    if status_code == 0: # Success
                        await websocket.send(json.dumps({
                            "status": "success",
                            "template": result_data
                        }))
                    else: # Failure
                        await websocket.send(json.dumps({
                            "status": "error",
                            "message": result_data
                        }))

            except json.JSONDecodeError:
                print(f"Error: Received invalid JSON: {message}")
            except Exception as e:
                print(f"An error occurred: {e}")
                if websocket.open:
                    await websocket.send(json.dumps({
                        "status": "error",
                        "message": "An internal server error occurred."
                    }))

    except websockets.exceptions.ConnectionClosed:
        print(f"Client disconnected.")
    finally:
        print("Connection handler finished.")


# --- Main Entry Point ---

async def main():
    async with websockets.serve(handler, HOST, PORT):
        print(f"WebSocket agent started. Listening on ws://{HOST}:{PORT}")
        await asyncio.Future()

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nServer is shutting down.")
